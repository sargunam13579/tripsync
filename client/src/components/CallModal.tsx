import React, { useEffect, useRef, useState } from 'react';
import { Phone, PhoneOff, Video, VideoOff, Mic, MicOff, User as UserIcon } from 'lucide-react';

export interface ActiveCallSession {
  status: 'incoming' | 'outgoing' | 'connected';
  callType: 'voice' | 'video';
  peerId: string;
  peerName: string;
  peerAvatar?: string;
  statusNote?: string;
}

interface CallModalProps {
  call: ActiveCallSession | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  onAccept: () => void;
  onRejectOrEnd: () => void;
}

export const CallModal: React.FC<CallModalProps> = ({
  call,
  localStream,
  remoteStream,
  onAccept,
  onRejectOrEnd
}) => {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);

  const [isMuted, setIsMuted] = useState(false);
  const [isCamOff, setIsCamOff] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    setIsMuted(false);
    setIsCamOff(false);
    setElapsedSeconds(0);
  }, [call?.peerId, call?.callType]);

  useEffect(() => {
    if (call?.status !== 'incoming') return;
    let audioCtx: any = null;
    const ringOnce = () => {
      try {
        navigator.vibrate?.([350, 200, 350]);
        const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
        if (!Ctx) return;
        audioCtx = audioCtx || new Ctx();
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(660, audioCtx.currentTime);
        gain.gain.setValueAtTime(0.08, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.45);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.45);
      } catch {}
    };
    ringOnce();
    const ringTimer = setInterval(ringOnce, 2200);
    return () => {
      clearInterval(ringTimer);
      try {
        navigator.vibrate?.(0);
        audioCtx?.close?.();
      } catch {}
    };
  }, [call?.status]);

  useEffect(() => {
    if (call?.status !== 'connected') {
      setElapsedSeconds(0);
      return;
    }
    const timer = setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [call?.status]);

  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream, call?.status]);

  useEffect(() => {
    if (remoteStream) {
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = remoteStream;
      }
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = remoteStream;
      }
    }
  }, [remoteStream, call?.status]);

  if (!call) return null;

  const toggleMute = () => {
    if (!localStream) return;
    const nextMuted = !isMuted;
    localStream.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    setIsMuted(nextMuted);
  };

  const toggleCamera = () => {
    if (!localStream) return;
    const nextOff = !isCamOff;
    localStream.getVideoTracks().forEach((t) => {
      t.enabled = !nextOff;
    });
    setIsCamOff(nextOff);
  };

  const formatTime = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  const isVideo = call.callType === 'video';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-md flex flex-col justify-between p-5 text-white">
      {/* Hidden audio element ensures audio plays cleanly even in voice-only mode */}
      <audio ref={remoteAudioRef} autoPlay playsInline />

      {/* Video Stream Stage (when video call is active) */}
      {isVideo && call.status === 'connected' ? (
        <div className="relative flex-1 min-h-0 rounded-3xl overflow-hidden bg-black border border-slate-800 shadow-2xl">
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            className="w-full h-full object-cover"
          />
          {!remoteStream && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/80 gap-3">
              <div className="w-20 h-20 rounded-full overflow-hidden border-2 border-indigo-500 bg-slate-800 flex items-center justify-center">
                {call.peerAvatar ? (
                  <img src={call.peerAvatar} alt={call.peerName} className="w-full h-full object-cover" />
                ) : (
                  <UserIcon className="w-9 h-9 text-indigo-300" />
                )}
              </div>
              <p className="text-sm font-bold text-slate-200">Connecting video with {call.peerName}...</p>
            </div>
          )}

          {/* Top-left Peer Name & Timer */}
          <div className="absolute top-3 left-3 bg-black/60 backdrop-blur-md px-3 py-1.5 rounded-full flex items-center gap-2 text-xs font-bold">
            <span>{call.peerName}</span>
            <span className="text-emerald-400 font-mono">{formatTime(elapsedSeconds)}</span>
          </div>

          {/* Picture-in-Picture Local Preview */}
          <div className="absolute top-3 right-3 w-24 h-36 rounded-2xl overflow-hidden bg-slate-900 border-2 border-indigo-500/70 shadow-xl">
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className="w-full h-full object-cover"
            />
          </div>
        </div>
      ) : (
        /* Voice / Ringing Center Stage */
        <div className="flex-1 flex flex-col items-center justify-center text-center space-y-4">
          <span className="px-3 py-1 rounded-full bg-indigo-500/20 border border-indigo-500/40 text-indigo-300 text-xs font-bold uppercase tracking-wider">
            {isVideo ? 'Video Call' : 'Voice Call'}
          </span>

          <div className="relative">
            <div
              className={`w-28 h-28 rounded-full overflow-hidden border-4 shadow-2xl bg-slate-800 flex items-center justify-center ${
                call.status === 'connected'
                  ? 'border-emerald-500'
                  : 'border-indigo-500 animate-pulse'
              }`}
            >
              {call.peerAvatar ? (
                <img src={call.peerAvatar} alt={call.peerName} className="w-full h-full object-cover" />
              ) : (
                <UserIcon className="w-12 h-12 text-indigo-300" />
              )}
            </div>
          </div>

          <div>
            <h3 className="text-2xl font-black text-white">{call.peerName}</h3>
            <p className="text-sm text-slate-300 mt-1">
              {call.status === 'incoming'
                ? `Incoming ${isVideo ? 'video' : 'voice'} call...`
                : call.status === 'outgoing'
                  ? call.statusNote || 'Calling...'
                  : formatTime(elapsedSeconds)}
            </p>
          </div>

          {isVideo && localStream && call.status === 'outgoing' && (
            <div className="w-28 h-36 rounded-2xl overflow-hidden border border-slate-700 bg-black shadow-lg">
              <video ref={localVideoRef} autoPlay muted playsInline className="w-full h-full object-cover" />
            </div>
          )}
        </div>
      )}

      {/* Call Action Controls */}
      <div className="shrink-0 pt-5 pb-3 flex items-center justify-center gap-5">
        {call.status === 'incoming' ? (
          <>
            <button
              type="button"
              onClick={onRejectOrEnd}
              className="w-16 h-16 rounded-full bg-rose-600 hover:bg-rose-500 text-white shadow-2xl flex items-center justify-center active:scale-95 transition-transform"
              title="Decline Call"
            >
              <PhoneOff className="w-7 h-7" />
            </button>
            <button
              type="button"
              onClick={onAccept}
              className="w-16 h-16 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white shadow-2xl flex items-center justify-center active:scale-95 transition-transform animate-bounce"
              title="Accept Call"
            >
              {isVideo ? <Video className="w-7 h-7" /> : <Phone className="w-7 h-7" />}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={toggleMute}
              className={`w-13 h-13 p-3.5 rounded-full border shadow-lg flex items-center justify-center transition-colors ${
                isMuted
                  ? 'bg-amber-600 border-amber-400 text-white'
                  : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
              }`}
              title={isMuted ? 'Unmute Mic' : 'Mute Mic'}
            >
              {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>

            {isVideo && (
              <button
                type="button"
                onClick={toggleCamera}
                className={`w-13 h-13 p-3.5 rounded-full border shadow-lg flex items-center justify-center transition-colors ${
                  isCamOff
                    ? 'bg-amber-600 border-amber-400 text-white'
                    : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                }`}
                title={isCamOff ? 'Turn Camera On' : 'Turn Camera Off'}
              >
                {isCamOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
              </button>
            )}

            <button
              type="button"
              onClick={onRejectOrEnd}
              className="w-16 h-16 rounded-full bg-rose-600 hover:bg-rose-500 text-white shadow-2xl flex items-center justify-center active:scale-95 transition-transform"
              title="End Call"
            >
              <PhoneOff className="w-7 h-7" />
            </button>
          </>
        )}
      </div>
    </div>
  );
};
