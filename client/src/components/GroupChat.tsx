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
  Share2,
  Reply,
  Copy,
  Star,
  Pin,
  PinOff,
  Pencil,
  Ban,
  Check,
  Search
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import QRCode from 'qrcode';
import { Message, MessageReply, Poll, Trip, TripMember } from '../types';
import { useBackHandler } from '../utils/backNavigation';
import { sortTripMembers } from '../utils/memberOrder';

interface GroupChatProps {
  activeTrip: Trip | null;
  members?: TripMember[];
  messages: Message[];
  polls: Poll[];
  currentUser: any;
  onSendMessage: (text: string, attachment?: { type: string; data: any }, replyTo?: MessageReply | null) => void;
  onEditMessage?: (messageId: string, newText: string) => void;
  onDeleteMessageForEveryone?: (messageId: string) => void;
  onTogglePinMessage?: (messageId: string, pinned: boolean) => void;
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

function loadIdSet(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr) : new Set();
  } catch {
    return new Set();
  }
}

function saveIdSet(key: string, set: Set<string>) {
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(set)));
  } catch {}
}

export const GroupChat: React.FC<GroupChatProps> = ({
  activeTrip,
  members = [],
  messages,
  polls,
  currentUser,
  onSendMessage,
  onEditMessage,
  onDeleteMessageForEveryone,
  onTogglePinMessage,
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

  // Chat actions state (reply, edit, star, delete for me, pin, copy)
  const [selectedMessage, setSelectedMessage] = useState<Message | null>(null);
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [editingMsg, setEditingMsg] = useState<Message | null>(null);
  const [showStarredOnly, setShowStarredOnly] = useState(false);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [miniToast, setMiniToast] = useState<string | null>(null);
  const [starredIds, setStarredIds] = useState<Set<string>>(() =>
    activeTrip?.id ? loadIdSet(`tripsync_starred_msgs_${activeTrip.id}`) : new Set()
  );
  const [deletedForMeIds, setDeletedForMeIds] = useState<Set<string>>(() =>
    activeTrip?.id ? loadIdSet(`tripsync_deleted_msgs_${activeTrip.id}`) : new Set()
  );

  // @Mention picker state
  const [showMentions, setShowMentions] = useState(false);
  const [mentionQuery, setMentionQuery] = useState('');

  // In-chat message search state
  const [showChatSearch, setShowChatSearch] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Voice recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const headerMenuRef = useRef<HTMLDivElement | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressFiredRef = useRef(false);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const msgElsRef = useRef<Record<string, HTMLDivElement | null>>({});
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const shouldSendVoiceRef = useRef(false);
  const recordSecondsRef = useRef(0);

  // Android back button stack
  useBackHandler(Boolean(selectedMessage), () => setSelectedMessage(null), 92);
  useBackHandler(showMentions, () => setShowMentions(false), 91);
  useBackHandler(showHeaderMenu, () => setShowHeaderMenu(false), 90);
  useBackHandler(Boolean(callPickerType), () => setCallPickerType(null), 86);
  useBackHandler(showPollModal, () => setShowPollModal(false), 85);
  useBackHandler(showStarredOnly, () => setShowStarredOnly(false), 62);
  useBackHandler(
    showChatSearch,
    () => {
      setShowChatSearch(false);
      setChatSearchQuery('');
    },
    61
  );
  useBackHandler(chatView !== 'chat', () => setChatView('chat'), 60);

  useEffect(() => {
    setChatView('chat');
    setShowHeaderMenu(false);
    setCallPickerType(null);
    setSelectedMessage(null);
    setReplyingTo(null);
    setEditingMsg(null);
    setShowStarredOnly(false);
    setShowChatSearch(false);
    setChatSearchQuery('');
    if (activeTrip?.id) {
      setStarredIds(loadIdSet(`tripsync_starred_msgs_${activeTrip.id}`));
      setDeletedForMeIds(loadIdSet(`tripsync_deleted_msgs_${activeTrip.id}`));
    } else {
      setStarredIds(new Set());
      setDeletedForMeIds(new Set());
    }
  }, [activeTrip?.id]);

  useEffect(() => {
    if (chatView === 'chat' && !showStarredOnly) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, chatView, showStarredOnly]);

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
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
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

  const showToast = (msg: string) => {
    setMiniToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setMiniToast(null), 1800);
  };

  const scrollToMessage = (messageId: string) => {
    if (showStarredOnly) setShowStarredOnly(false);
    requestAnimationFrame(() => {
      const el = msgElsRef.current[messageId];
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedMsgId(messageId);
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = setTimeout(() => setHighlightedMsgId(null), 1600);
    });
  };

  const currentMember = members.find((m) => m.id === currentUser?.id);
  const isAdmin = currentMember
    ? currentMember.role === 'admin'
    : activeTrip
      ? activeTrip.owner_id === currentUser?.id
      : false;
  const orderedMembers = sortTripMembers(members, currentUser?.id);
  const otherMembers = orderedMembers.filter((m) => m.id !== currentUser?.id);
  const normalizedSearch = chatSearchQuery.trim().toLowerCase();

  const visibleMessages = messages.filter((m) => {
    if (deletedForMeIds.has(m.id)) return false;
    if (showStarredOnly && !starredIds.has(m.id)) return false;
    if (normalizedSearch) {
      const hayText = (m.text || '').toLowerCase();
      const haySender = (m.sender_name || '').toLowerCase();
      if (!hayText.includes(normalizedSearch) && !haySender.includes(normalizedSearch)) return false;
    }
    return true;
  });

  const pinnedMessage = messages.find(
    (m) => Boolean(m.is_pinned) && !m.is_deleted && !deletedForMeIds.has(m.id)
  );

  const handleToggleStar = (msg: Message) => {
    if (!activeTrip?.id) return;
    setStarredIds((prev) => {
      const next = new Set(prev);
      const willStar = !next.has(msg.id);
      if (willStar) next.add(msg.id);
      else next.delete(msg.id);
      saveIdSet(`tripsync_starred_msgs_${activeTrip.id}`, next);
      showToast(willStar ? 'Message starred' : 'Star removed');
      return next;
    });
    setSelectedMessage(null);
  };

  const handleDeleteForMe = (msg: Message) => {
    if (!activeTrip?.id) return;
    setDeletedForMeIds((prev) => {
      const next = new Set(prev);
      next.add(msg.id);
      saveIdSet(`tripsync_deleted_msgs_${activeTrip.id}`, next);
      return next;
    });
    if (editingMsg?.id === msg.id) {
      setEditingMsg(null);
      setInputText('');
    }
    if (replyingTo?.id === msg.id) setReplyingTo(null);
    setSelectedMessage(null);
    showToast('Deleted for you');
  };

  const handleCopyMessage = async (msg: Message) => {
    try {
      await navigator.clipboard.writeText(msg.text);
      showToast('Message copied');
    } catch {
      showToast('Unable to copy');
    }
    setSelectedMessage(null);
  };

  const handleStartReply = (msg: Message) => {
    setEditingMsg(null);
    setReplyingTo(msg);
    setSelectedMessage(null);
    inputRef.current?.focus();
  };

  const handleStartEdit = (msg: Message) => {
    setReplyingTo(null);
    setEditingMsg(msg);
    setInputText(msg.text);
    setSelectedMessage(null);
    inputRef.current?.focus();
  };

  const handleDeleteEveryone = (msg: Message) => {
    setSelectedMessage(null);
    if (window.confirm('Delete this message for everyone in the group?')) {
      onDeleteMessageForEveryone?.(msg.id);
      if (editingMsg?.id === msg.id) {
        setEditingMsg(null);
        setInputText('');
      }
      if (replyingTo?.id === msg.id) setReplyingTo(null);
    }
  };

  const handlePinAction = (msg: Message) => {
    const nextPinned = !Boolean(msg.is_pinned);
    onTogglePinMessage?.(msg.id, nextPinned);
    setSelectedMessage(null);
    showToast(nextPinned ? 'Message pinned' : 'Message unpinned');
  };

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
    setChatView('chat');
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
    if (editingMsg) {
      onEditMessage?.(editingMsg.id, inputText.trim());
      setEditingMsg(null);
      setInputText('');
      setShowMentions(false);
      setMentionQuery('');
      return;
    }
    const replyPayload: MessageReply | null = replyingTo
      ? {
          id: replyingTo.id,
          sender_name: replyingTo.sender_name,
          text: replyingTo.text,
          attachment_type: replyingTo.attachment_type
        }
      : null;
    onSendMessage(inputText.trim(), undefined, replyPayload);
    setInputText('');
    setReplyingTo(null);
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
    if (!activeTrip || isRecording || editingMsg) return;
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

      const replySnapshot: MessageReply | null = replyingTo
        ? {
            id: replyingTo.id,
            sender_name: replyingTo.sender_name,
            text: replyingTo.text,
            attachment_type: replyingTo.attachment_type
          }
        : null;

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
            onSendMessage(
              'Voice message',
              {
                type: 'voice',
                data: {
                  audioDataUrl: reader.result,
                  durationSec: duration,
                  mimeType: mime
                }
              },
              replySnapshot
            );
            setReplyingTo(null);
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

  const startBubblePress = (msg: Message) => {
    longPressFiredRef.current = false;
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      longPressFiredRef.current = true;
      setSelectedMessage(msg);
    }, 450);
  };

  const cancelBubblePress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  if (!activeTrip) {
    return (
      <div className="h-full flex items-center justify-center p-4">
        <div className="bg-slate-900/90 border border-slate-800 p-8 rounded-3xl text-center space-y-4 shadow-xl max-w-md w-full">
          <div className="w-14 h-14 rounded-full bg-indigo-500/15 border border-indigo-400/35 flex items-center justify-center text-indigo-400 mx-auto">
            <MessageSquare className="w-7 h-7" />
          </div>
          <h3 className="text-lg font-bold text-white">No Active Group Trip Chat</h3>
          <p className="text-xs text-slate-400 leading-relaxed">
            Create or join a group trip in the Group section to start chatting with your trip members. Group chat clears automatically when you finish the trip.
          </p>
          {onOpenGroupTab && (
            <button
              type="button"
              onClick={onOpenGroupTab}
              className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs rounded-full shadow-lg inline-flex items-center gap-2"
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
      <div className="h-full overflow-y-auto p-4 pb-24 max-w-2xl mx-auto w-full space-y-5">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setChatView('chat')}
            className="w-9 h-9 rounded-full bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 flex items-center justify-center transition-all active:scale-95"
            title="Back"
            aria-label="Back"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
        </div>

        <div className="text-center space-y-1 py-2">
          <div className="w-14 h-14 rounded-full bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-300 mx-auto mb-2">
            <Users className="w-7 h-7" />
          </div>
          <h2 className="text-2xl font-black text-white">{activeTrip.name}</h2>
          <p className="text-xs text-slate-400">
            {activeTrip.start_location} ➔ <span className="text-emerald-400 font-semibold">{activeTrip.destination}</span>
          </p>
        </div>

        {/* One-line Quick Actions: Voice Call, Video Call, Search */}
        <div className="grid grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={() => handleHeaderCall('voice')}
            className="bg-slate-900/90 hover:bg-slate-800 border border-slate-800 rounded-2xl py-3 px-2 flex flex-col items-center justify-center gap-1.5 transition-all active:scale-95"
            title="Voice Call"
            aria-label="Voice Call"
          >
            <span className="w-10 h-10 rounded-full bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 flex items-center justify-center">
              <Phone className="w-4 h-4" />
            </span>
            <span className="text-[11px] font-bold text-slate-200">Voice Call</span>
          </button>

          <button
            type="button"
            onClick={() => handleHeaderCall('video')}
            className="bg-slate-900/90 hover:bg-slate-800 border border-slate-800 rounded-2xl py-3 px-2 flex flex-col items-center justify-center gap-1.5 transition-all active:scale-95"
            title="Video Call"
            aria-label="Video Call"
          >
            <span className="w-10 h-10 rounded-full bg-indigo-600/20 border border-indigo-500/40 text-indigo-300 flex items-center justify-center">
              <Video className="w-4 h-4" />
            </span>
            <span className="text-[11px] font-bold text-slate-200">Video Call</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowChatSearch(true);
              setChatView('chat');
              setTimeout(() => searchInputRef.current?.focus(), 80);
            }}
            className="bg-slate-900/90 hover:bg-slate-800 border border-slate-800 rounded-2xl py-3 px-2 flex flex-col items-center justify-center gap-1.5 transition-all active:scale-95"
            title="Search Messages"
            aria-label="Search Messages"
          >
            <span className="w-10 h-10 rounded-full bg-cyan-600/20 border border-cyan-500/40 text-cyan-300 flex items-center justify-center">
              <Search className="w-4 h-4" />
            </span>
            <span className="text-[11px] font-bold text-slate-200">Search</span>
          </button>
        </div>

        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 space-y-3 shadow-xl">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Group Members ({orderedMembers.length})
          </h3>
          <div className="space-y-2.5">
            {orderedMembers.map((member) => {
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
                        className="w-8 h-8 rounded-full bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/40 flex items-center justify-center transition-colors"
                        title={`Voice Call ${member.name}`}
                      >
                        <Phone className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onCallMember(member, 'video')}
                        className="w-8 h-8 rounded-full bg-indigo-600/20 hover:bg-indigo-600 text-indigo-300 hover:text-white border border-indigo-500/40 flex items-center justify-center transition-colors"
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

        <div className="space-y-2.5">
          {onLeaveTrip && (
            <button
              type="button"
              onClick={() => {
                if (window.confirm(`Leave "${activeTrip.name}" group trip?`)) {
                  onLeaveTrip(activeTrip.id);
                }
              }}
              className="w-full py-3.5 bg-amber-600/20 hover:bg-amber-600 text-amber-300 hover:text-white border border-amber-500/40 rounded-full text-sm font-bold flex items-center justify-center gap-2 transition-colors"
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
              className="w-full py-3.5 bg-rose-600/20 hover:bg-rose-600 text-rose-400 hover:text-white border border-rose-500/40 rounded-full text-sm font-bold flex items-center justify-center gap-2 transition-colors"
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
      <div className="h-full overflow-y-auto p-4 pb-24 max-w-md mx-auto w-full space-y-5">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setChatView('chat')}
            className="w-9 h-9 rounded-full bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 flex items-center justify-center transition-all active:scale-95"
            title="Back"
            aria-label="Back"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <h2 className="text-base font-extrabold text-white">Scan &amp; Join Trip</h2>
          <div className="w-9" />
        </div>

        <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 text-center space-y-4 shadow-xl">
          <p className="text-xs text-slate-300">
            Friends can scan this QR code or use the Trip Code to join <strong className="text-white">{activeTrip.name}</strong>.
          </p>
          {qrDataUrl && (
            <img
              src={qrDataUrl}
              alt="Trip Join QR Code"
              className="mx-auto rounded-2xl border-4 border-white shadow-xl"
            />
          )}
          <div className="bg-slate-950/80 border border-indigo-500/35 rounded-2xl py-2.5 px-5 inline-block">
            <span className="text-[10px] text-slate-400 block font-bold tracking-widest">TRIP CODE</span>
            <span className="text-xl font-mono font-black text-indigo-300">{activeTrip.trip_code}</span>
          </div>
          <button
            type="button"
            onClick={handleShareInvite}
            className="w-full py-3 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-full text-sm flex items-center justify-center gap-2 shadow-lg transition-all active:scale-95"
          >
            <Share2 className="w-4 h-4" />
            <span>Share</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full w-full max-w-4xl mx-auto flex flex-col bg-slate-950/90 md:border-x md:border-slate-800/80 relative overflow-hidden">
      {/* Header INSIDE Top of Message Area */}
      <div className="shrink-0 relative z-20 bg-slate-900/90 backdrop-blur-md border-b border-slate-800/80 px-3 py-2.5 flex items-center justify-between gap-2">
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
          <span className="text-base font-extrabold text-white truncate">
            {activeTrip.name}
          </span>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => handleHeaderCall('voice')}
            className="w-9 h-9 rounded-full bg-slate-800/90 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-slate-700 flex items-center justify-center transition-colors"
            title="Voice Call"
            aria-label="Voice Call"
          >
            <Phone className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => handleHeaderCall('video')}
            className="w-9 h-9 rounded-full bg-slate-800/90 hover:bg-indigo-600 text-indigo-300 hover:text-white border border-slate-700 flex items-center justify-center transition-colors"
            title="Video Call"
            aria-label="Video Call"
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
              className="w-9 h-9 rounded-full bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-700 flex items-center justify-center transition-colors"
              title="Chat Options"
              aria-label="Chat Options"
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {showHeaderMenu && (
              <div
                className="absolute right-0 top-11 z-40 w-52 bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-1.5 space-y-1"
                style={{ backgroundColor: '#0f172a' }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setShowHeaderMenu(false);
                    setShowPollModal(true);
                  }}
                  className="w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold text-purple-300 hover:bg-purple-600/20 flex items-center gap-2 transition-colors"
                >
                  <Vote className="w-4 h-4" />
                  <span>Poll</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowHeaderMenu(false);
                    setShowStarredOnly((v) => !v);
                  }}
                  className="w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold text-amber-300 hover:bg-amber-600/20 flex items-center justify-between gap-2 transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <Star className="w-4 h-4" />
                    <span>{showStarredOnly ? 'Show All Messages' : 'Starred Messages'}</span>
                  </span>
                  {starredIds.size > 0 && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-200 font-bold">
                      {starredIds.size}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowHeaderMenu(false);
                    setChatView('scan_join');
                  }}
                  className="w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold text-indigo-300 hover:bg-indigo-600/20 flex items-center gap-2 transition-colors"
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
                    className="w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold text-emerald-300 hover:bg-emerald-600/20 flex items-center gap-2 transition-colors"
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

      {/* In-Chat Message Search Bar */}
      {showChatSearch && (
        <div className="shrink-0 bg-slate-900/95 border-b border-slate-800 px-3 py-2 flex items-center gap-2 z-10">
          <div className="flex-1 flex items-center gap-2 bg-slate-800/90 border border-slate-700 rounded-full px-3 py-1.5">
            <Search className="w-4 h-4 text-cyan-400 shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              value={chatSearchQuery}
              onChange={(e) => setChatSearchQuery(e.target.value)}
              placeholder="Search messages..."
              className="flex-1 bg-transparent text-xs text-white placeholder-slate-400 focus:outline-none min-w-0"
            />
            {chatSearchQuery && (
              <span className="text-[10px] font-bold text-slate-400 shrink-0">
                {visibleMessages.length}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setShowChatSearch(false);
              setChatSearchQuery('');
            }}
            className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center shrink-0"
            aria-label="Close search"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Member Picker when tapping Voice/Video Call with >1 other member */}
      {callPickerType && (
        <div className="shrink-0 bg-slate-900/95 border-b border-slate-800 px-3 py-2.5 space-y-2 z-10">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-200">
              Select member for {callPickerType === 'video' ? 'Video' : 'Voice'} Call
            </span>
            <button
              type="button"
              onClick={() => setCallPickerType(null)}
              className="w-7 h-7 rounded-full bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center"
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
                className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-800 hover:bg-indigo-600/30 border border-slate-700 text-xs font-semibold text-white transition-colors"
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

      {/* Pinned Message Banner (inside top of message area) */}
      {pinnedMessage && (
        <div className="shrink-0 bg-slate-900/90 backdrop-blur-md border-b border-indigo-500/30 px-3 py-2 flex items-center justify-between gap-2 z-10">
          <button
            type="button"
            onClick={() => scrollToMessage(pinnedMessage.id)}
            className="flex items-center gap-2 min-w-0 flex-1 text-left"
          >
            <div className="w-7 h-7 rounded-full bg-indigo-500/20 text-indigo-300 flex items-center justify-center shrink-0">
              <Pin className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-[10px] font-bold text-indigo-300 block leading-tight">
                Pinned • {pinnedMessage.sender_name}
              </span>
              <span className="text-xs text-slate-200 truncate block leading-tight">
                {pinnedMessage.attachment_type === 'voice' ? '🎤 Voice message' : pinnedMessage.text}
              </span>
            </div>
          </button>
          <button
            type="button"
            onClick={() => {
              onTogglePinMessage?.(pinnedMessage.id, false);
              showToast('Message unpinned');
            }}
            className="w-7 h-7 rounded-full bg-slate-800/80 hover:bg-slate-700 text-slate-300 flex items-center justify-center shrink-0"
            title="Unpin message"
            aria-label="Unpin message"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Starred Filter Active Banner */}
      {showStarredOnly && (
        <div className="shrink-0 bg-amber-950/60 border-b border-amber-500/30 px-3 py-1.5 flex items-center justify-between gap-2 text-xs z-10">
          <span className="text-amber-300 font-bold flex items-center gap-1.5">
            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
            Starred Messages ({visibleMessages.length})
          </span>
          <button
            type="button"
            onClick={() => setShowStarredOnly(false)}
            className="px-2.5 py-1 rounded-full bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-semibold text-[11px]"
          >
            Show All
          </button>
        </div>
      )}

      {/* Scrollable Chat Messages Stream — fills ALL available space */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 py-2.5 space-y-2.5">
        {/* Active Group Polls inside scroll area */}
        {!showStarredOnly && polls.length > 0 && (
          <div className="space-y-2.5 pb-1">
            {polls.map((poll) => {
              const totalVotes = (poll.responses || []).reduce((sum, r) => sum + r.count, 0);
              return (
                <div key={poll.id} className="bg-slate-900 border border-purple-500/30 p-3.5 rounded-2xl shadow-xl space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/40">
                      ACTIVE POLL • {totalVotes} VOTES
                    </span>
                    <span className="text-[11px] text-slate-400 truncate">{poll.creator_name}</span>
                  </div>
                  <h4 className="text-sm font-bold text-white">🗳️ {poll.question}</h4>
                  <div className="space-y-1.5">
                    {poll.options.map((opt, idx) => {
                      const voteCount = poll.responses?.find((r) => r.option_index === idx)?.count || 0;
                      const pct = totalVotes > 0 ? Math.round((voteCount / totalVotes) * 100) : 0;
                      return (
                        <button
                          key={idx}
                          onClick={() => onVotePoll(poll.id, idx)}
                          className="relative overflow-hidden w-full bg-slate-800/80 hover:bg-purple-950 border border-slate-700/80 hover:border-purple-500/50 p-2.5 rounded-xl flex items-center justify-between text-xs font-semibold text-slate-200 transition-all"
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

        {visibleMessages.length === 0 ? (
          <div className="h-full min-h-[160px] flex items-center justify-center text-xs text-slate-500 text-center px-6">
            {showStarredOnly
              ? 'No starred messages yet. Tap any message to star it.'
              : 'No messages yet. Say hello or tag a member with @'}
          </div>
        ) : (
          visibleMessages.map((msg) => {
            const isSelf = msg.sender_id === currentUser?.id;
            const isDeleted = Boolean(msg.is_deleted);
            const isVoice = !isDeleted && msg.attachment_type === 'voice' && msg.attachment_data?.audioDataUrl;
            const isStarred = starredIds.has(msg.id);
            const isPinned = Boolean(msg.is_pinned) && !isDeleted;
            const isHighlighted = highlightedMsgId === msg.id;

            return (
              <div
                key={msg.id}
                ref={(el) => {
                  msgElsRef.current[msg.id] = el;
                }}
                className={`flex flex-col ${isSelf ? 'items-end' : 'items-start'} transition-all duration-300 ${
                  isHighlighted ? 'scale-[1.01]' : ''
                }`}
              >
                <div className="flex items-center gap-1.5 mb-0.5 px-1">
                  <span className="text-[11px] font-bold text-slate-400">{msg.sender_name}</span>
                  <span className="text-[10px] text-slate-500">
                    {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                  {msg.edited_at && !isDeleted && (
                    <span className="text-[9px] text-slate-400 italic">edited</span>
                  )}
                  {isStarred && (
                    <Star className="w-3 h-3 text-amber-400 fill-amber-400" />
                  )}
                  {isPinned && (
                    <Pin className="w-3 h-3 text-indigo-400" />
                  )}
                </div>

                <div
                  role="button"
                  tabIndex={0}
                  onPointerDown={() => startBubblePress(msg)}
                  onPointerUp={cancelBubblePress}
                  onPointerLeave={cancelBubblePress}
                  onPointerCancel={cancelBubblePress}
                  onClick={() => {
                    if (longPressFiredRef.current) {
                      longPressFiredRef.current = false;
                      return;
                    }
                    setSelectedMessage(msg);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setSelectedMessage(msg);
                  }}
                  className={`p-2.5 px-3 rounded-2xl text-xs max-w-[85%] sm:max-w-md select-none cursor-pointer transition-all active:scale-[0.99] ${
                    isHighlighted ? 'ring-2 ring-amber-400' : ''
                  } ${
                    isDeleted
                      ? 'bg-slate-900/70 border border-slate-800 text-slate-400 italic'
                      : isSelf
                        ? 'bg-indigo-600 text-white rounded-tr-none shadow-md'
                        : 'bg-slate-800 text-slate-100 rounded-tl-none border border-slate-700/80 shadow-md'
                  }`}
                >
                  {/* Quoted Reply Block */}
                  {!isDeleted && msg.reply_to && (
                    <div
                      onClick={(e) => {
                        e.stopPropagation();
                        scrollToMessage(msg.reply_to!.id);
                      }}
                      className={`mb-2 px-2.5 py-1.5 rounded-xl border-l-2 text-[11px] cursor-pointer ${
                        isSelf
                          ? 'bg-black/20 border-amber-300 text-indigo-100'
                          : 'bg-slate-900/80 border-indigo-400 text-slate-300'
                      }`}
                    >
                      <span className={`font-bold block text-[10px] ${isSelf ? 'text-amber-200' : 'text-indigo-300'}`}>
                        {msg.reply_to.sender_name}
                      </span>
                      <span className="line-clamp-1 opacity-90">
                        {msg.reply_to.attachment_type === 'voice' ? '🎤 Voice message' : msg.reply_to.text}
                      </span>
                    </div>
                  )}

                  {isDeleted ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Ban className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <span>This message was deleted</span>
                    </span>
                  ) : isVoice ? (
                    <div
                      className="space-y-1.5"
                      onClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => e.stopPropagation()}
                    >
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
                    <span className="whitespace-pre-wrap break-words leading-relaxed">
                      {renderMessageText(msg.text, isSelf)}
                    </span>
                  )}
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Mini Feedback Toast */}
      {miniToast && (
        <div className="pointer-events-none absolute bottom-20 left-1/2 -translate-x-1/2 z-30 px-3.5 py-1.5 rounded-full bg-slate-900/95 border border-slate-700 text-slate-100 text-[11px] font-bold shadow-2xl">
          {miniToast}
        </div>
      )}

      {/* Bottom Area INSIDE Message Area: Reply/Edit Preview + Mentions + Transparent Message Bar */}
      <div className="shrink-0 relative z-20 px-2.5 pb-2 pt-1.5 bg-gradient-to-t from-slate-950 via-slate-950/90 to-transparent">
        {showMentions && filteredMentionMembers.length > 0 && (
          <div
            className="absolute left-2.5 right-2.5 bottom-full mb-2 z-30 bg-slate-900/95 backdrop-blur-md border border-slate-700 rounded-2xl p-2 shadow-2xl max-h-48 overflow-y-auto space-y-1"
            style={{ backgroundColor: '#0f172a' }}
          >
            <div className="flex items-center justify-between px-2 py-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-300">
                Mention Group Member
              </span>
              <button
                type="button"
                onClick={() => setShowMentions(false)}
                className="w-6 h-6 rounded-full bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center"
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
                  <span className="text-[9px] uppercase font-bold px-1.5 py-0.5 rounded-full bg-indigo-500/25 text-indigo-300 border border-indigo-500/40">
                    Admin
                  </span>
                )}
              </button>
            ))}
          </div>
        )}

        {/* Reply / Edit Context Preview */}
        {(replyingTo || editingMsg) && (
          <div className="mb-1.5 px-3 py-2 rounded-2xl bg-slate-900/95 border border-indigo-500/40 flex items-center justify-between gap-2 shadow-lg">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <div className="w-7 h-7 rounded-full bg-indigo-500/20 text-indigo-300 flex items-center justify-center shrink-0">
                {editingMsg ? <Pencil className="w-3.5 h-3.5" /> : <Reply className="w-3.5 h-3.5" />}
              </div>
              <div className="min-w-0 flex-1">
                <span className="text-[10px] font-bold text-indigo-300 block leading-tight">
                  {editingMsg ? 'Editing message' : `Replying to ${replyingTo?.sender_name}`}
                </span>
                <span className="text-xs text-slate-300 truncate block leading-tight">
                  {editingMsg
                    ? editingMsg.text
                    : replyingTo?.attachment_type === 'voice'
                      ? '🎤 Voice message'
                      : replyingTo?.text}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (editingMsg) {
                  setEditingMsg(null);
                  setInputText('');
                } else {
                  setReplyingTo(null);
                }
              }}
              className="w-7 h-7 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center shrink-0"
              aria-label="Cancel"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Transparent Glass Message Bar */}
        {isRecording ? (
          <div className="flex items-center gap-2 bg-transparent backdrop-blur-md border border-rose-500/60 px-2 py-1.5 rounded-full shadow-xl">
            <button
              type="button"
              onClick={handleCancelVoice}
              className="w-9 h-9 rounded-full bg-slate-800/80 hover:bg-rose-600/30 text-rose-400 flex items-center justify-center transition-colors shrink-0"
              title="Cancel voice message"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="flex-1 flex items-center gap-2 px-1">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse shrink-0" />
              <span className="text-xs font-bold text-rose-300">
                Recording... {formatDuration(recordSeconds)}
              </span>
            </div>
            <button
              type="button"
              onClick={handleStopAndSendVoice}
              className="w-10 h-10 bg-emerald-600 hover:bg-emerald-500 text-white rounded-full shadow-lg flex items-center justify-center transition-all shrink-0"
              title="Send Voice Message"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 bg-transparent backdrop-blur-md border border-slate-600/60 px-1.5 py-1.5 rounded-full shadow-xl">
            <button
              type="button"
              onClick={handleToggleMentionPicker}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors shrink-0 ${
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
              placeholder="Message"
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

            {inputText.trim().length > 0 || editingMsg ? (
              <button
                type="button"
                onClick={handleSend}
                className="w-10 h-10 bg-indigo-600 hover:bg-indigo-500 text-white rounded-full shadow-lg flex items-center justify-center transition-all shrink-0"
                title={editingMsg ? 'Save Edit' : 'Send Message'}
              >
                {editingMsg ? <Check className="w-4 h-4" /> : <Send className="w-4 h-4" />}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStartVoiceRecord}
                className="w-10 h-10 bg-emerald-600/90 hover:bg-emerald-500 text-white rounded-full shadow-lg flex items-center justify-center transition-all shrink-0"
                title="Record Voice Message"
              >
                <Mic className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Message Action Sheet (Edit, Delete for Everyone, Delete for Me, Reply, Star, Copy, Pin) */}
      {selectedMessage && (() => {
        const isSelf = selectedMessage.sender_id === currentUser?.id;
        const isDeleted = Boolean(selectedMessage.is_deleted);
        const isVoice = selectedMessage.attachment_type === 'voice';
        const canEdit = isSelf && !isDeleted && !isVoice;
        const canDeleteEveryone = !isDeleted && (isSelf || isAdmin);
        const isStarred = starredIds.has(selectedMessage.id);
        const isPinned = Boolean(selectedMessage.is_pinned) && !isDeleted;

        return (
          <div
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-3"
            onClick={() => setSelectedMessage(null)}
          >
            <div
              className="bg-slate-900 border border-slate-700 rounded-3xl p-4 w-full max-w-sm space-y-2.5 shadow-2xl"
              style={{ backgroundColor: '#0f172a' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-800">
                <div className="min-w-0">
                  <span className="text-[11px] font-bold text-indigo-300 block">{selectedMessage.sender_name}</span>
                  <p className="text-xs text-slate-300 line-clamp-2 mt-0.5">
                    {isDeleted
                      ? 'This message was deleted'
                      : isVoice
                        ? '🎤 Voice message'
                        : selectedMessage.text}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedMessage(null)}
                  className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-1">
                {!isDeleted && (
                  <button
                    type="button"
                    onClick={() => handleStartReply(selectedMessage)}
                    className="w-full px-3 py-2.5 rounded-2xl hover:bg-slate-800 text-slate-100 text-xs font-semibold flex items-center gap-3 transition-colors"
                  >
                    <span className="w-8 h-8 rounded-full bg-sky-500/20 text-sky-300 flex items-center justify-center shrink-0">
                      <Reply className="w-4 h-4" />
                    </span>
                    <span>Reply</span>
                  </button>
                )}

                {!isDeleted && !isVoice && (
                  <button
                    type="button"
                    onClick={() => handleCopyMessage(selectedMessage)}
                    className="w-full px-3 py-2.5 rounded-2xl hover:bg-slate-800 text-slate-100 text-xs font-semibold flex items-center gap-3 transition-colors"
                  >
                    <span className="w-8 h-8 rounded-full bg-slate-700 text-slate-200 flex items-center justify-center shrink-0">
                      <Copy className="w-4 h-4" />
                    </span>
                    <span>Copy</span>
                  </button>
                )}

                {!isDeleted && (
                  <button
                    type="button"
                    onClick={() => handleToggleStar(selectedMessage)}
                    className="w-full px-3 py-2.5 rounded-2xl hover:bg-slate-800 text-slate-100 text-xs font-semibold flex items-center gap-3 transition-colors"
                  >
                    <span className="w-8 h-8 rounded-full bg-amber-500/20 text-amber-300 flex items-center justify-center shrink-0">
                      <Star className={`w-4 h-4 ${isStarred ? 'fill-amber-400 text-amber-400' : ''}`} />
                    </span>
                    <span>{isStarred ? 'Unstar' : 'Star'}</span>
                  </button>
                )}

                {!isDeleted && (
                  <button
                    type="button"
                    onClick={() => handlePinAction(selectedMessage)}
                    className="w-full px-3 py-2.5 rounded-2xl hover:bg-slate-800 text-slate-100 text-xs font-semibold flex items-center gap-3 transition-colors"
                  >
                    <span className="w-8 h-8 rounded-full bg-indigo-500/20 text-indigo-300 flex items-center justify-center shrink-0">
                      {isPinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
                    </span>
                    <span>{isPinned ? 'Unpin' : 'Pin'}</span>
                  </button>
                )}

                {canEdit && (
                  <button
                    type="button"
                    onClick={() => handleStartEdit(selectedMessage)}
                    className="w-full px-3 py-2.5 rounded-2xl hover:bg-slate-800 text-slate-100 text-xs font-semibold flex items-center gap-3 transition-colors"
                  >
                    <span className="w-8 h-8 rounded-full bg-emerald-500/20 text-emerald-300 flex items-center justify-center shrink-0">
                      <Pencil className="w-4 h-4" />
                    </span>
                    <span>Edit</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleDeleteForMe(selectedMessage)}
                  className="w-full px-3 py-2.5 rounded-2xl hover:bg-amber-600/15 text-amber-300 text-xs font-semibold flex items-center gap-3 transition-colors"
                >
                  <span className="w-8 h-8 rounded-full bg-amber-500/15 text-amber-300 flex items-center justify-center shrink-0">
                    <Trash2 className="w-4 h-4" />
                  </span>
                  <span>Delete for me</span>
                </button>

                {canDeleteEveryone && (
                  <button
                    type="button"
                    onClick={() => handleDeleteEveryone(selectedMessage)}
                    className="w-full px-3 py-2.5 rounded-2xl hover:bg-rose-600/15 text-rose-400 text-xs font-semibold flex items-center gap-3 transition-colors"
                  >
                    <span className="w-8 h-8 rounded-full bg-rose-500/15 text-rose-400 flex items-center justify-center shrink-0">
                      <Trash2 className="w-4 h-4" />
                    </span>
                    <span>Delete for everyone</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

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
              <button onClick={() => setShowPollModal(false)} className="px-4 py-2 bg-slate-800 text-slate-300 rounded-full text-xs font-semibold">
                Cancel
              </button>
              <button
                onClick={() => {
                  if (!pollQuestion.trim() || pollOptions.length < 2) return;
                  onCreatePoll(pollQuestion, pollOptions);
                  setShowPollModal(false);
                }}
                className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-full text-xs font-bold shadow-lg"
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
