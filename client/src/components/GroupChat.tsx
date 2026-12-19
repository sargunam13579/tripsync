import React, { useEffect, useRef, useState } from 'react';
import {
  MessageSquare,
  Send,
  Vote,
  Users,
  Mic,
  AtSign,
  X,
  Phone,
  Video,
  MoreVertical,
  QrCode,
  CheckCircle2,
  LogOut,
  Trash2,
  ArrowLeft,
  Share2
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import QRCode from 'qrcode';
import { Message, Poll, Trip, TripMember } from '../types';
import { useBackHandler } from '../utils/backNavigation';

interface GroupChatProps {
  activeTrip: Trip | null;
  members?: TripMember[];
  messages: Message[];
  polls: Poll[];
  currentUser: any;
  onSendMessage: (text: string, attachment?: { type: string; data: any }) => void;
  onCreatePoll: (question: string, options: string[]) => void;
  onVotePoll: (pollId: string, optionIndex: number) => void;
  onCallMember?: (member: TripMember, callType: 'voice' | 'video') => void;
  onFinishTrip?: (tripId: string) => void;
  onLeaveTrip?: (tripId: string) => void;
  onDeleteTrip?: (tripId: string) => void;
  onOpenGroupTab?: () => void;
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export const GroupChat: React.FC<GroupChatProps> = ({
  activeTrip,
  members = [],
  messages,
  polls,
  currentUser,
  onSendMessage,
  onCreatePoll,
  onVotePoll,
  onCallMember,
  onFinishTrip,
  onLeaveTrip,
  onDeleteTrip,
  onOpenGroupTab
}) => {
  const [chatView, setChatView] = useState<'chat' | 'group_info' | 'scan_join'>('chat');
  const [showHeaderMenu, setShowHeaderMenu] = useState(false);
  const [callPickerType, setCallPickerType] = useState<'voice' | 'video' | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState('');

  const [inputText, setInputText] = useState('');
  const [showPollModal, setShowPollModal] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('Where should we stop for lunch?');
  const [pollOptions, setPollOptions] = useState([
    'Annapoorna Veg Restaurant',
    'Highway Bites & Cafe',
    'Grand Highway Rest Stop'
  ]);

  // @Mention picker state
  const [showMentions, setShowMentions] = useState(false);
  const [mentionQuery, setMentionQuery] = useState('');

  // Voice recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const headerMenuRef = useRef<HTMLDivElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const shouldSendVoiceRef = useRef(false);
  const recordSecondsRef = useRef(0);

  // Android back button stack
  useBackHandler(showMentions, () => setShowMentions(false), 91);
  useBackHandler(showHeaderMenu, () => setShowHeaderMenu(false), 90);
  useBackHandler(Boolean(callPickerType), () => setCallPickerType(null), 86);
  useBackHandler(showPollModal, () => setShowPollModal(false), 85);
  useBackHandler(chatView !== 'chat', () => setChatView('chat'), 60);

  useEffect(() => {
    setChatView('chat');
    setShowHeaderMenu(false);
    setCallPickerType(null);
  }, [activeTrip?.id]);

  useEffect(() => {
    if (chatView === 'chat') {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, chatView]);

  useEffect(() => {
    if (!showHeaderMenu) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (headerMenuRef.current && !headerMenuRef.current.contains(e.target as Node)) {
        setShowHeaderMenu(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [showHeaderMenu]);

  useEffect(() => {
    if (chatView === 'scan_join' && activeTrip?.trip_code) {
      const params = new URLSearchParams({
        code: activeTrip.trip_code,
        name: activeTrip.name,
        start: activeTrip.start_location || '',
        dest: activeTrip.destination || '',
        dlat: String(activeTrip.dest_lat || 11.9416),
        dlng: String(activeTrip.dest_lng || 79.8083)
      });
      QRCode.toDataURL(`tripsync://join?${params.toString()}`, { width: 250, margin: 2 })
        .then(setQrDataUrl)
        .catch(() => setQrDataUrl(''));
    }
  }, [chatView, activeTrip?.trip_code, activeTrip?.name, activeTrip?.start_location, activeTrip?.destination, activeTrip?.dest_lat, activeTrip?.dest_lng]);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        shouldSendVoiceRef.current = false;
        try {
          mediaRecorderRef.current.stop();
        } catch {}
      }
      mediaStreamRef.current?.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
    };
  }, []);

  const currentMember = members.find((m) => m.id === currentUser?.id);
  const isAdmin = currentMember
    ? currentMember.role === 'admin'
    : activeTrip
      ? activeTrip.owner_id === currentUser?.id
      : false;
  const otherMembers = members.filter((m) => m.id !== currentUser?.id);

  const handleHeaderCall = (callType: 'voice' | 'video') => {
    setShowHeaderMenu(false);
    if (otherMembers.length === 0) {
      alert('No other group members yet. Invite friends to start a call!');
      return;
    }
    if (otherMembers.length === 1) {
      onCallMember?.(otherMembers[0], callType);
      return;
    }
    setCallPickerType((cur) => (cur === callType ? null : callType));
  };

  const handleShareInvite = async () => {
    if (!activeTrip) return;
    const deepParams = new URLSearchParams({
      code: activeTrip.trip_code,
      name: activeTrip.name,
      start: activeTrip.start_location || '',
      dest: activeTrip.destination || '',
      dlat: String(activeTrip.dest_lat || 11.9416),
      dlng: String(activeTrip.dest_lng || 79.8083)
    });
    const deepLink = `tripsync://join?${deepParams.toString()}`;
    const webUrl = `https://tripsync-5z4z.onrender.com/?join=${encodeURIComponent(activeTrip.trip_code)}&name=${encodeURIComponent(activeTrip.name)}`;
    const shareMessage = `Join my TripSync group trip "${activeTrip.name}"!\n\nOpen in TripSync App: ${deepLink}\nWeb Link: ${webUrl}\nTrip Code: ${activeTrip.trip_code}`;

    if (Capacitor.isNativePlatform()) {
      try {
        await Share.share({
          title: `Join ${activeTrip.name} on TripSync`,
          text: shareMessage,
          dialogTitle: 'Share Trip Invite'
        });
        return;
      } catch {}
    }

    if (navigator.share) {
      try {
        await navigator.share({ title: `Join ${activeTrip.name}`, text: shareMessage, url: webUrl });
        return;
      } catch {}
    }

    try {
      await navigator.clipboard.writeText(shareMessage);
      alert('Trip invite copied!');
    } catch {}
  };

  const handleInputChange = (val: string) => {
    setInputText(val);
    const match = /(?:^|\s)@([^\s@]*)$/.exec(val);
    if (match) {
      setMentionQuery(match[1].toLowerCase());
      setShowMentions(true);
    } else if (showMentions && !val.endsWith('@')) {
      setShowMentions(false);
      setMentionQuery('');
    }
  };

  const handleToggleMentionPicker = () => {
    if (showMentions) {
      setShowMentions(false);
      setMentionQuery('');
      return;
    }
    setMentionQuery('');
    setShowMentions(true);
    inputRef.current?.focus();
  };

  const handleSelectMention = (member: TripMember) => {
    const tag = `@${member.name.trim()} `;
    const trailingMention = /(?:^|\s)@([^\s@]*)$/.exec(inputText);
    let nextText = '';
    if (trailingMention) {
      const prefixEnd = inputText.length - trailingMention[1].length - 1;
      nextText = inputText.slice(0, prefixEnd) + tag;
    } else {
      const needsSpace = inputText.length > 0 && !/\s$/.test(inputText);
      nextText = inputText + (needsSpace ? ' ' : '') + tag;
    }
    setInputText(nextText);
    setShowMentions(false);
    setMentionQuery('');
    inputRef.current?.focus();
  };

  const handleSend = () => {
    if (!activeTrip || !inputText.trim()) return;
    onSendMessage(inputText.trim());
    setInputText('');
    setShowMentions(false);
    setMentionQuery('');
  };

  const cleanupRecordingHandles = () => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    mediaStreamRef.current?.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {}
    });
    mediaStreamRef.current = null;
    mediaRecorderRef.current = null;
    setIsRecording(false);
    setRecordSeconds(0);
  };

  const handleStartVoiceRecord = async () => {
    if (!activeTrip || isRecording) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      alert('Voice recording is not supported on this device.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
      const chosenMime = mimeCandidates.find((t) => MediaRecorder.isTypeSupported?.(t));

      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(
          stream,
          chosenMime ? { mimeType: chosenMime, audioBitsPerSecond: 32000 } : { audioBitsPerSecond: 32000 }
        );
      } catch {
        recorder = new MediaRecorder(stream);
      }

      audioChunksRef.current = [];
      shouldSendVoiceRef.current = false;
      recordSecondsRef.current = 0;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const sendIt = shouldSendVoiceRef.current;
        const duration = Math.max(1, recordSecondsRef.current);
        const chunks = [...audioChunksRef.current];
        const mime = recorder.mimeType || chosenMime || 'audio/webm';
        cleanupRecordingHandles();

        if (!sendIt || chunks.length === 0) return;

        const blob = new Blob(chunks, { type: mime });
        const reader = new FileReader();
        reader.onloadend = () => {
          if (typeof reader.result === 'string' && reader.result.startsWith('data:')) {
            onSendMessage('Voice message', {
              type: 'voice',
              data: {
                audioDataUrl: reader.result,
                durationSec: duration,
                mimeType: mime
              }
            });
          }
        };
        reader.readAsDataURL(blob);
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);
      setRecordSeconds(0);
      setShowMentions(false);

      recordTimerRef.current = setInterval(() => {
        recordSecondsRef.current += 1;
        setRecordSeconds(recordSecondsRef.current);
        if (recordSecondsRef.current >= 90) {
          shouldSendVoiceRef.current = true;
          try {
            recorder.stop();
          } catch {}
        }
      }, 1000);
    } catch {
      cleanupRecordingHandles();
      alert('Microphone permission is required to record voice messages.');
    }
  };

  const handleStopAndSendVoice = () => {
    if (!mediaRecorderRef.current) return;
    shouldSendVoiceRef.current = true;
    try {
      mediaRecorderRef.current.stop();
    } catch {
      cleanupRecordingHandles();
    }
  };

  const handleCancelVoice = () => {
    shouldSendVoiceRef.current = false;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        cleanupRecordingHandles();
      }
    } else {
      cleanupRecordingHandles();
    }
  };

  const filteredMentionMembers = members.filter((m) =>
    !mentionQuery ? true : m.name.toLowerCase().includes(mentionQuery)
  );

  const renderMessageText = (text: string, isSelf: boolean) => {
    const memberNames = members
      .map((m) => m.name?.trim())
      .filter(Boolean)
      .sort((a, b) => b.length - a.length);

    if (memberNames.length === 0) return <span>{text}</span>;

    const escaped = memberNames.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const regex = new RegExp(`(@(?:${escaped.join('|')}))`, 'gi');
    const parts = text.split(regex);

    return parts.map((part, idx) => {
      if (part.startsWith('@') && memberNames.some((n) => `@${n}`.toLowerCase() === part.toLowerCase())) {
        return (
          <span
            key={idx}
            className={`font-bold px-1 rounded ${
              isSelf ? 'bg-white/20 text-amber-200' : 'bg-indigo-500/25 text-indigo-300'
            }`}
          >
            {part}
          </span>
        );
      }
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
  };

  if (!activeTrip) {
    return (
      <div className="p-4 max-w-2xl mx-auto">
        <div className="bg-slate-900/90 border border-slate-800 p-10 rounded-2xl text-center space-y-4 shadow-xl">
          <MessageSquare className="w-12 h-12 text-indigo-400 mx-auto" />
          <h3 className="text-lg font-bold text-white">No Active Group Trip Chat</h3>
          <p className="text-xs text-slate-400 max-w-sm mx-auto leading-relaxed">
            Create or join a group trip in the Group section to start chatting with your trip members. Group chat clears automatically when you finish the trip.
          </p>
          {onOpenGroupTab && (
            <button
              type="button"
              onClick={onOpenGroupTab}
              className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs rounded-xl shadow-lg inline-flex items-center gap-2"
            >
              <Users className="w-4 h-4" /> Go to Group Section
            </button>
          )}
        </div>
      </div>
    );
  }

  // Group Info View (Opened when clicking Group Name at top-left)
  if (chatView === 'group_info') {
    return (
      <div className="p-4 pb-24 max-w-2xl mx-auto space-y-5">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setChatView('chat')}
            className="px-3 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-xs font-bold text-slate-200 flex items-center gap-1.5"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
        </div>

        {/* Top Center Group Name */}
        <div className="text-center space-y-1 py-2">
          <div className="w-14 h-14 rounded-2xl bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-300 mx-auto mb-2">
            <Users className="w-7 h-7" />
          </div>
          <h2 className="text-2xl font-black text-white">{activeTrip.name}</h2>
          <p className="text-xs text-slate-400">
            {activeTrip.start_location} ➔ <span className="text-emerald-400 font-semibold">{activeTrip.destination}</span>
          </p>
        </div>

        {/* All Group Members */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 space-y-3 shadow-xl">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Group Members ({members.length})
          </h3>
          <div className="space-y-2.5">
            {members.map((member) => {
              const memberIsAdmin = member.role === 'admin';
              return (
                <div
                  key={member.id}
                  className={`relative bg-slate-800/80 border-2 p-3 ${
                    memberIsAdmin ? 'pt-6' : ''
                  } rounded-xl flex items-center justify-between gap-2 ${
                    member.is_online ? 'border-emerald-500' : 'border-rose-500'
                  }`}
                >
                  {memberIsAdmin && (
                    <span className="absolute top-1.5 left-2 text-[8px] leading-none px-1.5 py-0.5 rounded bg-indigo-500/25 text-indigo-300 font-bold border border-indigo-500/40 tracking-wider">
                      ADMIN
                    </span>
                  )}
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={member.avatar}
                      alt={member.name}
                      className="w-10 h-10 rounded-full object-cover bg-slate-700 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white truncate">
                        {member.name} {member.id === currentUser?.id ? '(You)' : ''}
                      </p>
                      <span className={`text-[10px] font-semibold ${member.is_online ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {member.is_online ? 'Online' : 'Offline'}
                      </span>
                    </div>
                  </div>
                  {onCallMember && member.id !== currentUser?.id && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onCallMember(member, 'voice')}
                        className="p-2 rounded-lg bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/40"
                        title={`Voice Call ${member.name}`}
                      >
                        <Phone className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onCallMember(member, 'video')}
                        className="p-2 rounded-lg bg-indigo-600/20 hover:bg-indigo-600 text-indigo-300 hover:text-white border border-indigo-500/40"
                        title={`Video Call ${member.name}`}
                      >
                        <Video className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Bottom Actions: Leave from Group Trip & Delete Group Trip */}
        <div className="space-y-2.5">
          {onLeaveTrip && (
            <button
              type="button"
              onClick={() => {
                if (window.confirm(`Leave "${activeTrip.name}" group trip?`)) {
                  onLeaveTrip(activeTrip.id);
                }
              }}
              className="w-full py-3.5 bg-amber-600/20 hover:bg-amber-600 text-amber-300 hover:text-white border border-amber-500/40 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-colors"
            >
              <LogOut className="w-4 h-4" /> Leave from Group Trip
            </button>
          )}
          {onDeleteTrip && isAdmin && (
            <button
              type="button"
              onClick={() => {
                if (window.confirm(`Delete "${activeTrip.name}" for all group members?`)) {
                  onDeleteTrip(activeTrip.id);
                }
              }}
              className="w-full py-3.5 bg-rose-600/20 hover:bg-rose-600 text-rose-400 hover:text-white border border-rose-500/40 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-colors"
            >
              <Trash2 className="w-4 h-4" /> Delete Group Trip
            </button>
          )}
        </div>
      </div>
    );
  }

  // Scan & Join View (Opened from Three-Dot -> Scan & Join)
  if (chatView === 'scan_join') {
    return (
      <div className="p-4 pb-24 max-w-md mx-auto space-y-5">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setChatView('chat')}
            className="px-3 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-xs font-bold text-slate-200 flex items-center gap-1.5"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <h2 className="text-base font-extrabold text-white">Scan &amp; Join Trip</h2>
          <div className="w-12" />
        </div>

        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 text-center space-y-4 shadow-xl">
          <p className="text-xs text-slate-300">
            Friends can scan this QR code or use the Trip Code to join <strong className="text-white">{activeTrip.name}</strong>.
          </p>
          {qrDataUrl && (
            <img
              src={qrDataUrl}
              alt="Trip Join QR Code"
              className="mx-auto rounded-xl border-4 border-white shadow-xl"
            />
          )}
          <div className="bg-slate-800 border border-slate-700 rounded-xl py-2.5 px-4 inline-block">
            <span className="text-[10px] text-slate-400 block font-medium">TRIP CODE</span>
            <span className="text-xl font-mono font-black text-indigo-400">{activeTrip.trip_code}</span>
          </div>
          <button
            type="button"
            onClick={handleShareInvite}
            className="w-full py-3 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-lg"
          >
            <Share2 className="w-4 h-4" /> Share Invite Link
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 max-w-4xl mx-auto space-y-4">
      {/* Header: Left Clickable Group Name | Right Voice Call, Video Call, Three-Dot (Poll, Scan & Join, Finish Group Trip) */}
      <div className="relative bg-slate-900/90 border border-slate-800 px-4 py-3 rounded-2xl shadow-xl flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            setShowHeaderMenu(false);
            setCallPickerType(null);
            setChatView('group_info');
          }}
          className="min-w-0 flex items-center gap-2.5 text-left hover:opacity-85 transition-opacity"
        >
          <div className="w-9 h-9 rounded-full bg-indigo-600/25 border border-indigo-500/40 flex items-center justify-center text-indigo-300 shrink-0">
            <Users className="w-4 h-4" />
          </div>
          <span className="text-base sm:text-lg font-extrabold text-white truncate">
            {activeTrip.name}
          </span>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => handleHeaderCall('voice')}
            className="p-2.5 rounded-xl bg-slate-800/90 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-slate-700 transition-colors"
            title="Voice Call"
          >
            <Phone className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => handleHeaderCall('video')}
            className="p-2.5 rounded-xl bg-slate-800/90 hover:bg-indigo-600 text-indigo-300 hover:text-white border border-slate-700 transition-colors"
            title="Video Call"
          >
            <Video className="w-4 h-4" />
          </button>

          <div className="relative" ref={headerMenuRef}>
            <button
              type="button"
              onClick={() => {
                setCallPickerType(null);
                setShowHeaderMenu((prev) => !prev);
              }}
              className="p-2.5 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
              title="Chat Options"
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {showHeaderMenu && (
              <div className="absolute right-0 top-12 z-40 w-48 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl p-1.5 space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowHeaderMenu(false);
                    setShowPollModal(true);
                  }}
                  className="w-full text-left px-3 py-2.5 rounded-lg text-xs font-semibold text-purple-300 hover:bg-purple-600/20 flex items-center gap-2 transition-colors"
                >
                  <Vote className="w-4 h-4" />
                  <span>Poll</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowHeaderMenu(false);
                    setChatView('scan_join');
                  }}
                  className="w-full text-left px-3 py-2.5 rounded-lg text-xs font-semibold text-indigo-300 hover:bg-indigo-600/20 flex items-center gap-2 transition-colors"
                >
                  <QrCode className="w-4 h-4" />
                  <span>Scan &amp; Join</span>
                </button>
                {onFinishTrip && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowHeaderMenu(false);
                      if (
                        window.confirm(
                          `Finish "${activeTrip.name}"? Full trip details will be saved to Trip History and group chat will be cleared.`
                        )
                      ) {
                        onFinishTrip(activeTrip.id);
                      }
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-lg text-xs font-semibold text-emerald-300 hover:bg-emerald-600/20 flex items-center gap-2 transition-colors"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Finish Group Trip</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Member Picker when tapping Voice/Video Call with >1 other member */}
      {callPickerType && (
        <div className="bg-slate-900/95 border border-slate-700 rounded-2xl p-3 space-y-2 shadow-xl">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-bold text-slate-200">
              Select member for {callPickerType === 'video' ? 'Video' : 'Voice'} Call
            </span>
            <button
              type="button"
              onClick={() => setCallPickerType(null)}
              className="text-slate-400 hover:text-white p-1"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {otherMembers.map((member) => (
              <button
                key={member.id}
                type="button"
                onClick={() => {
                  const chosen = callPickerType;
                  setCallPickerType(null);
                  onCallMember?.(member, chosen);
                }}
                className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-800 hover:bg-indigo-600/30 border border-slate-700 text-xs font-semibold text-white transition-colors"
              >
                <img src={member.avatar} alt={member.name} className="w-5 h-5 rounded-full object-cover" />
                <span>{member.name}</span>
                {callPickerType === 'video' ? (
                  <Video className="w-3.5 h-3.5 text-indigo-400" />
                ) : (
                  <Phone className="w-3.5 h-3.5 text-emerald-400" />
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Active Group Polls */}
      {polls.length > 0 && (
        <div className="space-y-3">
          {polls.map((poll) => {
            const totalVotes = (poll.responses || []).reduce((sum, r) => sum + r.count, 0);
            return (
              <div key={poll.id} className="bg-slate-900 border border-purple-500/30 p-4 rounded-2xl shadow-xl space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/40">
                    ACTIVE POLL • {totalVotes} VOTES
                  </span>
                  <span className="text-xs text-slate-400">Created by {poll.creator_name}</span>
                </div>
                <h4 className="text-base font-bold text-white">🗳️ {poll.question}</h4>

                <div className="space-y-2">
                  {poll.options.map((opt, idx) => {
                    const voteCount = poll.responses?.find((r) => r.option_index === idx)?.count || 0;
                    const pct = totalVotes > 0 ? Math.round((voteCount / totalVotes) * 100) : 0;
                    return (
                      <button
                        key={idx}
                        onClick={() => onVotePoll(poll.id, idx)}
                        className="relative overflow-hidden w-full bg-slate-800/80 hover:bg-purple-950 border border-slate-700/80 hover:border-purple-500/50 p-3 rounded-xl flex items-center justify-between text-xs font-semibold text-slate-200 transition-all"
                      >
                        <div
                          className="absolute inset-y-0 left-0 bg-purple-600/25 transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                        <span className="relative z-10">{opt}</span>
                        <span className="relative z-10 text-purple-300 font-bold">
                          {voteCount} ({pct}%)
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Chat Messages Stream */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 h-[380px] overflow-y-auto space-y-3">
        {messages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-slate-500">
            No messages yet. Say hello or tag a member with @
          </div>
        ) : (
          messages.map((msg) => {
            const isSelf = msg.sender_id === currentUser?.id;
            const isVoice = msg.attachment_type === 'voice' && msg.attachment_data?.audioDataUrl;
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isSelf ? 'items-end' : 'items-start'}`}
              >
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-[11px] font-bold text-slate-400">{msg.sender_name}</span>
                  <span className="text-[10px] text-slate-600">
                    {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>

                <div
                  className={`p-3 rounded-2xl text-xs max-w-md ${
                    isSelf
                      ? 'bg-indigo-600 text-white rounded-tr-none'
                      : 'bg-slate-800 text-slate-200 rounded-tl-none border border-slate-700'
                  }`}
                >
                  {isVoice ? (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                        <Mic className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Voice Message ({formatDuration(Number(msg.attachment_data?.durationSec) || 1)})
                        </span>
                      </div>
                      <audio
                        controls
                        src={msg.attachment_data.audioDataUrl}
                        className="w-56 sm:w-64 h-8"
                      />
                    </div>
                  ) : (
                    renderMessageText(msg.text, isSelf)
                  )}
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* @Mention Suggestions List + Transparent Message Bar */}
      <div className="relative">
        {showMentions && filteredMentionMembers.length > 0 && (
          <div className="absolute left-0 right-0 bottom-full mb-2 z-30 bg-slate-900/95 backdrop-blur-md border border-slate-700 rounded-2xl p-2 shadow-2xl max-h-48 overflow-y-auto space-y-1">
            <div className="flex items-center justify-between px-2 py-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-300">
                Mention Group Member
              </span>
              <button
                type="button"
                onClick={() => setShowMentions(false)}
                className="text-slate-400 hover:text-white p-0.5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {filteredMentionMembers.map((member) => (
              <button
                key={member.id}
                type="button"
                onClick={() => handleSelectMention(member)}
                className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-indigo-600/25 flex items-center gap-2.5 transition-colors"
              >
                <img
                  src={member.avatar}
                  alt={member.name}
                  className="w-7 h-7 rounded-full object-cover bg-slate-700 shrink-0"
                />
                <span className="text-xs font-bold text-white truncate flex-1">{member.name}</span>
                {member.role === 'admin' && (
                  <span className="text-[9px] uppercase font-bold px-1.5 py-0.5 rounded bg-indigo-500/25 text-indigo-300 border border-indigo-500/40">
                    Admin
                  </span>
                )}
              </button>
            ))}
          </div>
        )}

        {/* Transparent Glass Message Bar */}
        {isRecording ? (
          <div className="flex items-center gap-2 bg-transparent backdrop-blur-md border border-rose-500/60 p-2 rounded-2xl shadow-xl">
            <button
              type="button"
              onClick={handleCancelVoice}
              className="p-2.5 rounded-xl bg-slate-800/70 hover:bg-rose-600/30 text-rose-400 transition-colors shrink-0"
              title="Cancel voice message"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="flex-1 flex items-center gap-2 px-2">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse shrink-0" />
              <span className="text-xs font-bold text-rose-300">
                Recording Voice... {formatDuration(recordSeconds)}
              </span>
            </div>
            <button
              type="button"
              onClick={handleStopAndSendVoice}
              className="p-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl shadow-lg transition-all shrink-0"
              title="Send Voice Message"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 bg-transparent backdrop-blur-md border border-slate-600/60 p-1.5 rounded-2xl shadow-xl">
            <button
              type="button"
              onClick={handleToggleMentionPicker}
              className={`p-2.5 rounded-xl transition-colors shrink-0 ${
                showMentions
                  ? 'bg-indigo-600/40 text-indigo-200 border border-indigo-400/50'
                  : 'text-indigo-400 hover:bg-white/10'
              }`}
              title="Mention a group member"
            >
              <AtSign className="w-4 h-4" />
            </button>

            <input
              ref={inputRef}
              type="text"
              placeholder="Message or @mention members..."
              value={inputText}
              onChange={(e) => handleInputChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSend();
                }
              }}
              className="flex-1 min-w-0 bg-transparent text-sm text-white placeholder-slate-400 focus:outline-none px-1.5"
            />

            {inputText.trim().length > 0 ? (
              <button
                type="button"
                onClick={handleSend}
                className="p-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl shadow-lg transition-all shrink-0"
                title="Send Message"
              >
                <Send className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStartVoiceRecord}
                className="p-3 bg-emerald-600/85 hover:bg-emerald-500 text-white rounded-xl shadow-lg transition-all shrink-0"
                title="Record Voice Message"
              >
                <Mic className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Create Poll Modal */}
      {showPollModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 w-full max-w-md space-y-4">
            <h3 className="text-lg font-bold text-white">Create Group Poll</h3>
            <div className="space-y-3">
              <div>
                <label className="text-xs text-slate-400 block mb-1">Question</label>
                <input
                  type="text"
                  value={pollQuestion}
                  onChange={(e) => setPollQuestion(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl p-2.5 text-sm text-white"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">Options (comma separated)</label>
                <input
                  type="text"
                  value={pollOptions.join(', ')}
                  onChange={(e) =>
                    setPollOptions(
                      e.target.value
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean)
                    )
                  }
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl p-2.5 text-sm text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setShowPollModal(false)} className="px-4 py-2 bg-slate-800 text-slate-300 rounded-xl text-xs font-semibold">
                Cancel
              </button>
              <button
                onClick={() => {
                  if (!pollQuestion.trim() || pollOptions.length < 2) return;
                  onCreatePoll(pollQuestion, pollOptions);
                  setShowPollModal(false);
                }}
                className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-xs font-bold shadow-lg"
              >
                Launch Poll
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
