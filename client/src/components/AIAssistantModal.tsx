import React, { useState, useEffect } from 'react';
import { Bot, Mic, MicOff, Send, Sparkles, Navigation, MapPin, DollarSign, Calendar, Compass, Volume2 } from 'lucide-react';
import { AIResponse, Trip } from '../types';

interface AIAssistantModalProps {
  assistantName?: string;
  activeTrip: Trip | null;
  onSendQuery: (query: string) => Promise<AIResponse>;
  onExecuteAction: (action: string, data: any) => void;
}

export const AIAssistantModal: React.FC<AIAssistantModalProps> = ({
  assistantName = 'Nexus',
  activeTrip,
  onSendQuery,
  onExecuteAction
}) => {
  const [inputQuery, setInputQuery] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [chatHistory, setChatHistory] = useState<{ sender: 'user' | 'ai'; text: string; data?: any }[]>([
    {
      sender: 'ai',
      text: `Hello! I am ${assistantName}, your AI travel assistant. How can I help your trip today? Try asking for vegetarian restaurants, optimal meeting points, or custom 2-day itineraries!`
    }
  ]);
  const [isLoading, setIsLoading] = useState(false);

  // Web Speech Recognition setup
  let recognition: any = null;
  if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = 'en-US';
  }

  const toggleListening = () => {
    if (!recognition) {
      alert('Speech recognition is not supported in this browser. Please type your query below.');
      return;
    }

    if (isListening) {
      recognition.stop();
      setIsListening(false);
    } else {
      setIsListening(true);
      recognition.start();

      recognition.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        setInputQuery(transcript);
        setIsListening(false);
        handleSend(transcript);
      };

      recognition.onerror = () => {
        setIsListening(false);
      };
    }
  };

  const speakText = (text: string) => {
    if ('speechSynthesis' in window) {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.0;
      window.speechSynthesis.speak(utterance);
    }
  };

  const handleSend = async (queryText?: string) => {
    const textToSend = queryText || inputQuery;
    if (!textToSend.trim()) return;

    // Add user message
    setChatHistory(prev => [...prev, { sender: 'user', text: textToSend }]);
    setInputQuery('');
    setIsLoading(true);

    try {
      const aiRes = await onSendQuery(textToSend);
      setChatHistory(prev => [...prev, { sender: 'ai', text: aiRes.response, data: aiRes.data }]);
      speakText(aiRes.response);
      if (aiRes.action) {
        onExecuteAction(aiRes.action, aiRes.data);
      }
    } catch (err) {
      setChatHistory(prev => [...prev, { sender: 'ai', text: 'Sorry, I encountered an issue processing your request.' }]);
    } finally {
      setIsLoading(false);
    }
  };

  const promptChips = [
    'Find vegetarian restaurant within 5 km',
    'Suggest a place where everyone can meet',
    'Plan a 2-day Chennai to Pondicherry trip for 4 under ₹8000',
    'Where is everyone in our group?',
    'Add ₹1200 food expense paid by Alex'
  ];

  return (
    <div className="p-4 max-w-4xl mx-auto space-y-4">
      {/* Header */}
      <div className="bg-gradient-to-r from-indigo-900/80 via-purple-900/80 to-slate-900 border border-purple-500/30 p-5 rounded-2xl shadow-xl flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-purple-500 to-indigo-500 flex items-center justify-center shadow-lg shadow-purple-500/40 animate-pulse">
            <Bot className="w-7 h-7 text-white" />
          </div>
          <div>
            <h2 className="text-xl font-black text-white flex items-center gap-2">
              {assistantName} AI Travel Assistant
              <Sparkles className="w-4 h-4 text-amber-400" />
            </h2>
            <p className="text-xs text-purple-200">
              Natural Language Voice & Text Intelligence for Navigation, Meeting Points & Itineraries
            </p>
          </div>
        </div>

        <button
          onClick={toggleListening}
          className={`p-3 rounded-xl font-bold text-xs flex items-center gap-2 transition-all shadow-lg ${
            isListening
              ? 'bg-rose-600 text-white animate-bounce shadow-rose-600/40'
              : 'bg-purple-600 hover:bg-purple-500 text-white shadow-purple-600/30'
          }`}
        >
          {isListening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          <span className="hidden sm:inline">{isListening ? 'Listening...' : 'Voice Command'}</span>
        </button>
      </div>

      {/* Quick Suggestion Chips */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
        {promptChips.map((chip, idx) => (
          <button
            key={idx}
            onClick={() => handleSend(chip)}
            className="px-3 py-1.5 rounded-full bg-slate-900/80 hover:bg-indigo-950 text-slate-300 hover:text-indigo-300 border border-slate-700/80 hover:border-indigo-500/50 text-xs font-medium whitespace-nowrap transition-all"
          >
            💬 {chip}
          </button>
        ))}
      </div>

      {/* Chat Messages Stream */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 h-[420px] overflow-y-auto space-y-4">
        {chatHistory.map((msg, idx) => (
          <div
            key={idx}
            className={`flex items-start gap-3 ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            {msg.sender === 'ai' && (
              <div className="w-8 h-8 rounded-xl bg-purple-600 flex items-center justify-center shrink-0">
                <Bot className="w-4 h-4 text-white" />
              </div>
            )}

            <div
              className={`max-w-lg p-3.5 rounded-2xl text-xs space-y-2 leading-relaxed ${
                msg.sender === 'user'
                  ? 'bg-indigo-600 text-white rounded-tr-none'
                  : 'bg-slate-800/90 border border-slate-700 text-slate-200 rounded-tl-none'
              }`}
            >
              <p>{msg.text}</p>

              {/* Action Widget Rendering if AI Returned Itinerary Data */}
              {msg.data?.days && (
                <div className="mt-3 bg-slate-950/80 border border-purple-500/30 p-3 rounded-xl space-y-2">
                  <h4 className="font-bold text-amber-400 text-xs flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5" /> {msg.data.title} ({msg.data.budgetEst})
                  </h4>
                  {msg.data.days.map((d: any) => (
                    <div key={d.day} className="border-t border-slate-800 pt-2 space-y-1">
                      <span className="text-[11px] font-bold text-indigo-400">Day {d.day}: {d.title}</span>
                      <ul className="text-[10px] text-slate-300 space-y-1">
                        {d.schedule.map((item: any, i: number) => (
                          <li key={i} className="flex items-center justify-between">
                            <span className="text-slate-400">{item.time}</span>
                            <span className="font-semibold text-slate-200">{item.activity}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {msg.sender === 'user' && (
              <div className="w-8 h-8 rounded-xl bg-indigo-600 flex items-center justify-center shrink-0 font-bold text-xs text-white">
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
      </div>

      {/* Input Box */}
      <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 p-2 rounded-2xl shadow-xl">
        <input
          type="text"
          placeholder={`Ask ${assistantName} anything about your trip...`}
          value={inputQuery}
          onChange={(e) => setInputQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSend()}
          className="flex-1 bg-transparent text-sm text-white placeholder-slate-400 focus:outline-none px-3"
        />
        <button
          onClick={() => handleSend()}
          disabled={!inputQuery.trim()}
          className="p-3 bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 text-white rounded-xl shadow-lg transition-all"
        >
          <Send className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
