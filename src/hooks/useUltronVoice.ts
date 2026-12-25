"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { detectWakePhrase } from "@/lib/wakeWord";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
}

interface SpeechRecognitionInstance extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function playWakeAckChime() {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(860, now + 0.12);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.12, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.24);
    setTimeout(() => void ctx.close().catch(() => {}), 350);
  } catch {
    // Ignore audio context restrictions
  }
}

interface UseUltronVoiceOptions {
  onCommand: (text: string) => void;
  muted: boolean;
}

const emptySubscribe = () => () => {};

export function useUltronVoice({ onCommand, muted }: UseUltronVoiceOptions) {
  const speechSupported = useSyncExternalStore(
    emptySubscribe,
    () => Boolean(getSpeechRecognitionCtor()),
    () => false
  );
  const [wakeArmed, setWakeArmed] = useState(false);
  const [isListeningCommand, setIsListeningCommand] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const audioLevelRef = useRef<number>(0);
  const wakeRecognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const pttRecognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const wakeArmedRef = useRef(false);
  const awaitingWakeCommandRef = useRef(false);
  const isSpeakingRef = useRef(false);
  const onCommandRef = useRef(onCommand);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const ttsMonitorRafRef = useRef<number>(0);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const micRafRef = useRef<number>(0);
  const pttTranscriptRef = useRef<string>("");

  useEffect(() => {
    onCommandRef.current = onCommand;
  }, [onCommand]);

  const stopMicMeter = useCallback(() => {
    if (micRafRef.current) {
      cancelAnimationFrame(micRafRef.current);
      micRafRef.current = 0;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (micCtxRef.current) {
      void micCtxRef.current.close().catch(() => {});
      micCtxRef.current = null;
    }
    if (!isSpeakingRef.current) {
      audioLevelRef.current = 0;
    }
  }, []);

  const startMicMeter = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const ctx = new AudioCtx();
      micCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const sample = () => {
        if (!micStreamRef.current) return;
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length / 255;
        audioLevelRef.current = Math.min(1, avg * 2.4);
        micRafRef.current = requestAnimationFrame(sample);
      };
      sample();
    } catch {
      // Permission denied or unavailable; SpeechRecognition may still handle or surface error
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    if (ttsMonitorRafRef.current) {
      cancelAnimationFrame(ttsMonitorRafRef.current);
      ttsMonitorRafRef.current = 0;
    }
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    isSpeakingRef.current = false;
    setIsSpeaking(false);
    audioLevelRef.current = 0;
  }, []);

  const speakWithBrowserFallback = useCallback(
    (text: string): Promise<void> => {
      return new Promise((resolve) => {
        if (typeof window === "undefined" || !("speechSynthesis" in window)) {
          resolve();
          return;
        }
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 0.96;
        utterance.pitch = 0.82;

        const voices = window.speechSynthesis.getVoices();
        const preferred = voices.find(
          (v) =>
            /en/i.test(v.lang) &&
            /(daniel|alex|google uk english male|david|ryan|onyx)/i.test(v.name)
        );
        if (preferred) utterance.voice = preferred;

        let pulseTimer = 0;
        utterance.onstart = () => {
          isSpeakingRef.current = true;
          setIsSpeaking(true);
          const animate = () => {
            if (!isSpeakingRef.current) return;
            const t = performance.now() * 0.008;
            audioLevelRef.current =
              0.38 + Math.abs(Math.sin(t)) * 0.35 + Math.abs(Math.cos(t * 1.7)) * 0.2;
            pulseTimer = requestAnimationFrame(animate);
          };
          animate();
        };

        const finish = () => {
          if (pulseTimer) cancelAnimationFrame(pulseTimer);
          isSpeakingRef.current = false;
          setIsSpeaking(false);
          audioLevelRef.current = 0;
          resolve();
        };

        utterance.onend = finish;
        utterance.onerror = finish;
        window.speechSynthesis.speak(utterance);
      });
    },
    []
  );

  const speak = useCallback(
    async (text: string) => {
      if (muted || !text.trim()) return;
      stopSpeaking();

      try {
        const res = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text }),
        });

        if (!res.ok) {
          await speakWithBrowserFallback(text);
          return;
        }

        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        activeAudioRef.current = audio;

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        const ctx = new AudioCtx();
        const source = ctx.createMediaElementSource(audio);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        analyser.connect(ctx.destination);
        const bins = new Uint8Array(analyser.frequencyBinCount);

        await new Promise<void>((resolve) => {
          const monitor = () => {
            if (!activeAudioRef.current) return;
            analyser.getByteFrequencyData(bins);
            let sum = 0;
            for (let i = 0; i < bins.length; i++) sum += bins[i];
            const level = Math.min(1, (sum / bins.length / 255) * 2.5);
            audioLevelRef.current = Math.max(0.14, level);
            ttsMonitorRafRef.current = requestAnimationFrame(monitor);
          };

          const cleanup = () => {
            if (ttsMonitorRafRef.current) {
              cancelAnimationFrame(ttsMonitorRafRef.current);
              ttsMonitorRafRef.current = 0;
            }
            activeAudioRef.current = null;
            isSpeakingRef.current = false;
            setIsSpeaking(false);
            audioLevelRef.current = 0;
            URL.revokeObjectURL(url);
            void ctx.close().catch(() => {});
            resolve();
          };

          audio.onplay = () => {
            isSpeakingRef.current = true;
            setIsSpeaking(true);
            monitor();
          };
          audio.onended = cleanup;
          audio.onerror = cleanup;

          audio.play().catch(cleanup);
        });
      } catch {
        await speakWithBrowserFallback(text);
      }
    },
    [muted, speakWithBrowserFallback, stopSpeaking]
  );

  // Continuous Wake Word Listener ("Hey Ultron")
  useEffect(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!wakeArmed || !Ctor) {
      if (wakeRecognitionRef.current) {
        try {
          wakeRecognitionRef.current.abort();
        } catch {
          // ignore
        }
        wakeRecognitionRef.current = null;
      }
      return;
    }

    wakeArmedRef.current = true;
    const recognition = new Ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-US";
    wakeRecognitionRef.current = recognition;

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      if (isSpeakingRef.current) return;
      let latestInterim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const text = result[0]?.transcript?.trim() || "";
        if (!text) continue;

        if (!result.isFinal) {
          latestInterim = text;
          if (awaitingWakeCommandRef.current) {
            setInterimTranscript(text);
          }
          continue;
        }

        if (awaitingWakeCommandRef.current) {
          awaitingWakeCommandRef.current = false;
          setIsListeningCommand(false);
          setInterimTranscript("");
          onCommandRef.current(text);
          continue;
        }

        const wake = detectWakePhrase(text);
        if (wake.matched) {
          playWakeAckChime();
          if (wake.command.length > 1) {
            setInterimTranscript("");
            onCommandRef.current(wake.command);
          } else {
            awaitingWakeCommandRef.current = true;
            setIsListeningCommand(true);
            setInterimTranscript("Listening for command...");
          }
        }
      }

      if (latestInterim && !awaitingWakeCommandRef.current) {
        const wakeInterim = detectWakePhrase(latestInterim);
        if (wakeInterim.matched) {
          setInterimTranscript(
            wakeInterim.command || 'Wake phrase detected — continue speaking...'
          );
        }
      }
    };

    recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setVoiceError(
          "Microphone access denied. Enable microphone permissions or use text input."
        );
        setWakeArmed(false);
        wakeArmedRef.current = false;
      }
    };

    recognition.onend = () => {
      if (wakeArmedRef.current && wakeRecognitionRef.current === recognition) {
        setTimeout(() => {
          if (wakeArmedRef.current) {
            try {
              recognition.start();
            } catch {
              // ignore restart race
            }
          }
        }, 250);
      }
    };

    try {
      recognition.start();
    } catch {
      // ignore initial start conflict
    }

    return () => {
      wakeArmedRef.current = false;
      try {
        recognition.abort();
      } catch {
        // ignore
      }
      if (wakeRecognitionRef.current === recognition) {
        wakeRecognitionRef.current = null;
      }
    };
  }, [wakeArmed]);

  const toggleWakeWord = useCallback(() => {
    setVoiceError(null);
    if (!getSpeechRecognitionCtor()) {
      setVoiceError(
        "Web Speech API is unavailable in this browser. Try Chrome/Edge or use text input."
      );
      return;
    }
    setWakeArmed((prev) => !prev);
  }, []);

  const startPushToTalk = useCallback(() => {
    setVoiceError(null);
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceError(
        "Web Speech API is unavailable in this browser. Use the command input below."
      );
      return;
    }

    if (pttRecognitionRef.current) return;
    stopSpeaking();

    const recognition = new Ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-US";
    pttTranscriptRef.current = "";
    pttRecognitionRef.current = recognition;
    setIsListeningCommand(true);
    setInterimTranscript("Listening...");
    void startMicMeter();

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      let full = "";
      for (let i = 0; i < event.results.length; i++) {
        full += event.results[i][0]?.transcript || "";
      }
      pttTranscriptRef.current = full.trim();
      setInterimTranscript(full.trim() || "Listening...");
    };

    recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
      if (event.error !== "aborted" && event.error !== "no-speech") {
        setVoiceError(`Voice capture error: ${event.error}`);
      }
    };

    recognition.onend = () => {
      stopMicMeter();
      setIsListeningCommand(false);
      const captured = pttTranscriptRef.current.trim();
      pttTranscriptRef.current = "";
      pttRecognitionRef.current = null;
      setInterimTranscript("");
      if (captured) {
        onCommandRef.current(captured);
      }
    };

    try {
      recognition.start();
    } catch {
      stopMicMeter();
      setIsListeningCommand(false);
      pttRecognitionRef.current = null;
    }
  }, [startMicMeter, stopMicMeter, stopSpeaking]);

  const stopPushToTalk = useCallback(() => {
    if (pttRecognitionRef.current) {
      try {
        pttRecognitionRef.current.stop();
      } catch {
        // ignore
      }
    }
  }, []);

  return {
    speechSupported,
    wakeArmed,
    isListeningCommand,
    isSpeaking,
    interimTranscript,
    voiceError,
    audioLevelRef,
    toggleWakeWord,
    startPushToTalk,
    stopPushToTalk,
    speak,
    stopSpeaking,
  };
}
