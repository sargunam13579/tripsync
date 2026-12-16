import React, { useState } from 'react';
import { MessageSquare, Send, Vote, Users } from 'lucide-react';
import { Message, Poll, Trip } from '../types';

interface GroupChatProps {
  activeTrip: Trip | null;
  messages: Message[];
  polls: Poll[];
  currentUser: any;
  onSendMessage: (text: string, attachment?: any) => void;
  onCreatePoll: (question: string, options: string[]) => void;
  onVotePoll: (pollId: string, optionIndex: number) => void;
  onOpenGroupTab?: () => void;
}

export const GroupChat: React.FC<GroupChatProps> = ({
  activeTrip,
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

  const handleSend = () => {
    if (!activeTrip || !inputText.trim()) return;
    onSendMessage(inputText);
    setInputText('');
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
            No messages yet. Say hello to your trip group!
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.sender_id === currentUser?.id ? 'items-end' : 'items-start'}`}
            >
              <div className="flex items-center gap-2 mb-1">
                <span className="text-[11px] font-bold text-slate-400">{msg.sender_name}</span>
                <span className="text-[10px] text-slate-600">
                  {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>

              <div
                className={`p-3 rounded-2xl text-xs max-w-md ${
                  msg.sender_id === currentUser?.id
                    ? 'bg-indigo-600 text-white rounded-tr-none'
                    : 'bg-slate-800 text-slate-200 rounded-tl-none border border-slate-700'
                }`}
              >
                {msg.text}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Input controls */}
      <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 p-2 rounded-2xl shadow-xl">
        <input
          type="text"
          placeholder="Send message to trip members..."
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSend()}
          className="flex-1 bg-transparent text-sm text-white placeholder-slate-400 focus:outline-none px-3"
        />
        <button
          onClick={handleSend}
          className="p-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl shadow-lg transition-all"
        >
          <Send className="w-4 h-4" />
        </button>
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
