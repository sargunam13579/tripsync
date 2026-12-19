export interface VoiceSearchOptions {
  onResult: (transcript: string) => void;
  onError?: (message: string) => void;
  onEnd?: () => void;
  lang?: string;
}

function getSpeechRecognitionCtor(): any | null {
  if (typeof window === 'undefined') return null;
  const w = window as any;
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function isVoiceSearchSupported(): boolean {
  return Boolean(getSpeechRecognitionCtor());
}

/** Starts browser/WebView speech recognition and returns a cleanup stop function. */
export function startVoiceSearch({
  onResult,
  onError,
  onEnd,
  lang = 'en-IN'
}: VoiceSearchOptions): () => void {
  const RecognitionCtor = getSpeechRecognitionCtor();
  if (!RecognitionCtor) {
    onError?.('Voice search is not supported on this device browser.');
    onEnd?.();
    return () => {};
  }

  let stopped = false;
  let recognition: any;

  try {
    recognition = new RecognitionCtor();
    recognition.lang = lang;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.continuous = false;

    recognition.onresult = (event: any) => {
      if (stopped) return;
      const transcript = event?.results?.[0]?.[0]?.transcript;
      if (transcript && String(transcript).trim()) {
        onResult(String(transcript).trim());
      }
    };

    recognition.onerror = (event: any) => {
      if (stopped) return;
      const code = event?.error || 'unknown';
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        onError?.('Microphone permission denied. Please allow microphone access to use voice search.');
      } else if (code === 'no-speech') {
        onError?.('No speech detected. Try speaking again.');
      } else if (code !== 'aborted') {
        onError?.('Voice search error. Please try again.');
      }
    };

    recognition.onend = () => {
      if (!stopped) {
        stopped = true;
        onEnd?.();
      }
    };

    recognition.start();
  } catch {
    onError?.('Unable to start voice recognition.');
    onEnd?.();
    return () => {};
  }

  return () => {
    stopped = true;
    try {
      recognition?.stop?.();
    } catch {}
    try {
      recognition?.abort?.();
    } catch {}
  };
}
