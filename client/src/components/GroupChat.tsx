import React, { useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, Vote, Users, Mic, AtSign, X } from 'lucide-react';
import { Message, Poll, Trip, TripMember } from '../types';

interface GroupChatProps {
  activeTrip: Trip | null;
  members?: TripMember[];
  messages: Message[];
  polls: Poll[];
  currentUser: any;
  onSendMessage: (text: string, attachment?: { type: string; data: any }) => void;
  onCreatePoll: (question: string, options: string[]) => void;
  onVotePoll: (pollId: string, optionIndex: number) => void;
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
  onOpenGroupTab
}) => {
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
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const shouldSendVoiceRef = useRef(false);
  const recordSecondsRef = useRef(0);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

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

  return (
    <div className="p-4 max-w-4xl mx-auto space-y-4">
      {/* Header */}
      <div className="bg-slate-900/90 border border-slate-800 p-5 rounded-2xl shadow-xl flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <MessageSquare className="w-6 h-6 text-indigo-400 shrink-0" />
            <span className="truncate">{activeTrip.name} Chat</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1 flex items-center gap-2 flex-wrap">
            <span>Real-time group chat &amp; polls</span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
              {activeTrip.trip_code}
            </span>
          </p>
        </div>

        <button
          onClick={() => setShowPollModal(true)}
          className="px-4 py-2.5 bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs rounded-xl shadow-lg shadow-purple-600/30 flex items-center gap-1.5 transition-all shrink-0"
        >
          <Vote className="w-4 h-4" /> Create Poll
        </button>
      </div>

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
