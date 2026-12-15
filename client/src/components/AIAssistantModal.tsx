import React, { useState, useEffect, useRef } from 'react';
import {
  Bot,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Calendar,
  Volume2,
  VolumeX,
  MapPin,
  Users,
  Wallet
} from 'lucide-react';
import { AIChatMessage, AIResponse, Trip } from '../types';

interface AIAssistantModalProps {
  assistantName?: string;
  activeTrip: Trip | null;
  chatHistory?: AIChatMessage[];
  onChatHistoryChange?: React.Dispatch<React.SetStateAction<AIChatMessage[]>>;
  onSendQuery: (query: string) => Promise<AIResponse>;
  onExecuteAction: (action: string, data: any, navigateTo?: boolean) => void;
}

export const AIAssistantModal: React.FC<AIAssistantModalProps> = ({
  assistantName = 'Nexus',
  activeTrip,
  chatHistory: controlledHistory,
  onChatHistoryChange,
  onSendQuery,
  onExecuteAction
}) => {
  const [inputQuery, setInputQuery] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [localHistory, setLocalHistory] = useState<AIChatMessage[]>([
    {
      sender: 'ai',
      text: `Vanakkam! I am ${assistantName}, your AI travel co-pilot. Ask me for vegetarian food, petrol/EV stops, best meeting points for your group, member locations, or trip plans!`
    }
  ]);
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const chatHistory = controlledHistory || localHistory;
  const setChatHistory = onChatHistoryChange || setLocalHistory;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatHistory.length, isLoading]);

  const toggleListening = () => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      alert('Voice typing is not supported on this device. Please type your message below.');
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = 'en-IN';

      if (isListening) {
        recognition.stop();
        setIsListening(false);
        return;
      }

      setIsListening(true);
      recognition.onresult = (event: any) => {
        const transcript = event.results?.[0]?.[0]?.transcript || '';
        setInputQuery(transcript);
        setIsListening(false);
        if (transcript.trim()) handleSend(transcript);
      };
      recognition.onerror = () => setIsListening(false);
      recognition.onend = () => setIsListening(false);
      recognition.start();
    } catch {
      setIsListening(false);
    }
  };

  const speakText = (text: string) => {
    if (!voiceEnabled) return;
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 1.0;
        window.speechSynthesis.speak(utterance);
      }
    } catch {}
  };

  const handleSend = async (queryText?: string) => {
    const textToSend = (queryText ?? inputQuery).trim();
    if (!textToSend || isLoading) return;

    setChatHistory((prev) => [...prev, { sender: 'user', text: textToSend }]);
    if (!queryText) setInputQuery('');
    setIsLoading(true);

    try {
      const aiRes = await onSendQuery(textToSend);
      const replyText =
        aiRes?.response ||
        `I checked "${textToSend}". Try asking about group status, meeting points, nearby food/fuel, or trip plans!`;

      setChatHistory((prev) => [
        ...prev,
        {
          sender: 'ai',
          text: replyText,
          action: aiRes?.action,
          data: aiRes?.data
        }
      ]);
      speakText(replyText);
      if (aiRes?.action) {
        // Apply data updates without forcibly switching away from the Nexus AI chat
        onExecuteAction(aiRes.action, aiRes.data, false);
      }
    } catch {
      setChatHistory((prev) => [
        ...prev,
        {
          sender: 'ai',
          text: 'Sorry Sago, I had trouble reaching the AI service. Please try again!'
        }
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const promptChips = [
    'Find vegetarian restaurant within 5 km',
    'Suggest a place where everyone can meet',
    'Where is everyone in our group?',
    'Plan a 2-day trip under ₹8000',
    'Traffic & weather update'
  ];

  const getActionButton = (msg: AIChatMessage) => {
    if (!msg.action) return null;
    if (msg.action === 'SHOW_MEETING_POINT_SUGGESTION') {
      return (
        <button
          type="button"
          onClick={() => onExecuteAction(msg.action!, msg.data, true)}
          className="mt-2 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1"
        >
          <Users className="w-3.5 h-3.5" /> View Meeting Points in Group
        </button>
      );
    }
    if (msg.action === 'FILTER_MAP_PLACES' || msg.action === 'FOCUS_LIVE_GROUP_MAP') {
      return (
        <button
          type="button"
          onClick={() => onExecuteAction(msg.action!, msg.data, true)}
          className="mt-2 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1"
        >
          <MapPin className="w-3.5 h-3.5" /> Open Map
        </button>
      );
    }
    if (msg.action === 'ADD_EXPENSE' || msg.action === 'OPEN_ADD_EXPENSE_MODAL') {
      return (
        <button
          type="button"
          onClick={() => onExecuteAction(msg.action!, msg.data, true)}
          className="mt-2 px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1"
        >
          <Wallet className="w-3.5 h-3.5" /> Open Split Expenses
        </button>
      );
    }
    return null;
  };

  return (
    <div className="h-full flex flex-col p-3 max-w-4xl mx-auto gap-3 overflow-hidden">
      {/* Header */}
      <div className="shrink-0 bg-gradient-to-r from-indigo-900/80 via-purple-900/80 to-slate-900 border border-purple-500/30 p-3.5 rounded-2xl shadow-xl flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-purple-500 to-indigo-500 flex items-center justify-center shadow-lg shadow-purple-500/40 shrink-0">
            <Bot className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-black text-white flex items-center gap-1.5 truncate">
              <span>{assistantName} AI</span>
              <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
            </h2>
            <p className="text-[11px] text-purple-200 truncate">
              {activeTrip ? `Helping on "${activeTrip.name}"` : 'Voice & Text Travel Co-Pilot'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setVoiceEnabled((v) => !v)}
            className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
            title={voiceEnabled ? 'Mute Voice Reply' : 'Enable Voice Reply'}
          >
            {voiceEnabled ? <Volume2 className="w-4 h-4 text-indigo-300" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
          </button>
          <button
            type="button"
            onClick={toggleListening}
            className={`p-2.5 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-all shadow-lg ${
              isListening
                ? 'bg-rose-600 text-white animate-pulse'
                : 'bg-purple-600 hover:bg-purple-500 text-white'
            }`}
            title="Voice Command"
          >
            {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Quick Suggestion Chips */}
      <div className="shrink-0 flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
        {promptChips.map((chip, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => handleSend(chip)}
            className="px-3 py-1.5 rounded-full bg-slate-900/80 hover:bg-indigo-950 text-slate-300 hover:text-indigo-300 border border-slate-700/80 text-[11px] font-medium whitespace-nowrap transition-all shrink-0"
          >
            💬 {chip}
          </button>
        ))}
      </div>

      {/* Chat Messages Stream */}
      <div className="flex-1 min-h-0 bg-slate-900/90 border border-slate-800 rounded-2xl p-3.5 overflow-y-auto space-y-3">
        {chatHistory.map((msg, idx) => (
          <div
            key={idx}
            className={`flex items-start gap-2.5 ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            {msg.sender === 'ai' && (
              <div className="w-7 h-7 rounded-xl bg-purple-600 flex items-center justify-center shrink-0 mt-0.5">
                <Bot className="w-4 h-4 text-white" />
              </div>
            )}

            <div
              className={`max-w-[82%] p-3 rounded-2xl text-xs space-y-2 leading-relaxed ${
                msg.sender === 'user'
                  ? 'bg-indigo-600 text-white rounded-tr-none'
                  : 'bg-slate-800/95 border border-slate-700 text-slate-200 rounded-tl-none'
              }`}
            >
              <p className="whitespace-pre-wrap">{msg.text}</p>

              {/* Inline Places Card */}
              {Array.isArray(msg.data?.places) && msg.data.places.length > 0 && (
                <div className="bg-slate-950/70 border border-slate-700/70 rounded-xl p-2.5 space-y-1.5">
                  {msg.data.places.map((pl: any, pIdx: number) => (
                    <div key={pIdx} className="text-[11px] border-b last:border-b-0 border-slate-800 pb-1 last:pb-0">
                      <span className="font-bold text-emerald-300">{pl.name}</span>
                      <span className="text-slate-400"> • {pl.address}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Action Widget Rendering if AI Returned Itinerary Data */}
              {msg.data?.days && (
                <div className="mt-2 bg-slate-950/80 border border-purple-500/30 p-3 rounded-xl space-y-2">
                  <h4 className="font-bold text-amber-400 text-xs flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5" /> {msg.data.title} ({msg.data.budgetEst})
                  </h4>
                  {msg.data.days.map((d: any) => (
                    <div key={d.day} className="border-t border-slate-800 pt-2 space-y-1">
                      <span className="text-[11px] font-bold text-indigo-400">
                        Day {d.day}: {d.title}
                      </span>
                      <ul className="text-[10px] text-slate-300 space-y-1">
                        {d.schedule.map((item: any, i: number) => (
                          <li key={i} className="flex items-center justify-between gap-2">
                            <span className="text-slate-400 shrink-0">{item.time}</span>
                            <span className="font-semibold text-slate-200 text-right">{item.activity}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}

              {msg.sender === 'ai' && getActionButton(msg)}
            </div>

            {msg.sender === 'user' && (
              <div className="w-7 h-7 rounded-xl bg-indigo-600 flex items-center justify-center shrink-0 font-bold text-[10px] text-white mt-0.5">
                You
              </div>
            )}
          </div>
        ))}
        {isLoading && (
          <div className="flex items-center gap-2 text-xs text-purple-400 font-semibold italic">
            <Bot className="w-4 h-4 animate-spin" /> {assistantName} is thinking...
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input Box */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSend();
        }}
        className="shrink-0 flex items-center gap-2 bg-slate-900 border border-slate-800 p-2 rounded-2xl shadow-xl"
      >
        <input
          type="text"
          placeholder={`Ask ${assistantName} anything about your trip...`}
          value={inputQuery}
          onChange={(e) => setInputQuery(e.target.value)}
          className="flex-1 bg-transparent text-sm text-white placeholder-slate-400 focus:outline-none px-2.5"
        />
        <button
          type="submit"
          disabled={!inputQuery.trim() || isLoading}
          className="p-3 bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 text-white rounded-xl shadow-lg transition-all"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
};
