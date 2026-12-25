"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Brain,
  Cpu,
  Mic,
  MicOff,
  Radio,
  Send,
  Volume2,
  VolumeX,
} from "lucide-react";
import { UltronCore, type CoreState } from "@/components/UltronCore";
import { ToolResultCard } from "@/components/ToolResultCard";
import { MemoryDrawer } from "@/components/MemoryDrawer";
import { useUltronVoice } from "@/hooks/useUltronVoice";
import type {
  ChatTurn,
  IntegrationStatus,
  MemoryCategory,
  MemoryFact,
  ToolExecutionRecord,
} from "@/lib/types";

interface FeedItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  tools?: ToolExecutionRecord[];
  mode?: "gemini" | "demo";
}

const LOCAL_MEMORY_KEY = "ultron_memories_v1";

const QUICK_PROMPTS = [
  "Get my YouTube channel stats",
  "Check latest YouTube comments",
  "Suggest 3 YouTube upload ideas",
  "List my upcoming calendar meetings",
  "Analyze NVDA stock",
  "Remember that I prefer morning meetings",
];

export function UltronConsole() {
  const [status, setStatus] = useState<IntegrationStatus | null>(null);
  const [memories, setMemories] = useState<MemoryFact[]>([]);
  const [memoryBackend, setMemoryBackend] = useState<string>("json");
  const [memoryOpen, setMemoryOpen] = useState(false);

  const [feed, setFeed] = useState<FeedItem[]>([
    {
      id: "boot-msg",
      role: "assistant",
      content:
        'Ultron online. Arm "Hey Ultron" wake detection, hold Push-to-Talk, or enter a command below.',
      timestamp: new Date().toISOString(),
    },
  ]);

  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const memoriesRef = useRef<MemoryFact[]>([]);
  const feedRef = useRef<FeedItem[]>(feed);
  const demoModeRef = useRef(demoMode);

  useEffect(() => {
    memoriesRef.current = memories;
  }, [memories]);

  useEffect(() => {
    feedRef.current = feed;
  }, [feed]);

  useEffect(() => {
    demoModeRef.current = demoMode;
  }, [demoMode]);

  const persistLocalMemories = useCallback((items: MemoryFact[]) => {
    try {
      window.localStorage.setItem(LOCAL_MEMORY_KEY, JSON.stringify(items));
    } catch {
      // ignore storage errors
    }
  }, []);

  // Load integration status & sync persistent memory
  useEffect(() => {
    const boot = async () => {
      try {
        const [statusRes, memRes] = await Promise.all([
          fetch("/api/status", { cache: "no-store" }),
          fetch("/api/memory", { cache: "no-store" }),
        ]);

        if (statusRes.ok) {
          const st = (await statusRes.json()) as IntegrationStatus;
          setStatus(st);
          if (!st.gemini) {
            setDemoMode(true);
          }
        }

        let localItems: MemoryFact[] = [];
        try {
          const raw = window.localStorage.getItem(LOCAL_MEMORY_KEY);
          if (raw) localItems = JSON.parse(raw) as MemoryFact[];
        } catch {
          localItems = [];
        }

        if (memRes.ok) {
          const memData = (await memRes.json()) as {
            memories: MemoryFact[];
            backend: string;
          };
          setMemoryBackend(memData.backend || "json");
          if (localItems.length > 0 && memData.memories.length === 0) {
            const syncRes = await fetch("/api/memory", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ syncMemories: localItems }),
            });
            if (syncRes.ok) {
              const synced = (await syncRes.json()) as {
                memories: MemoryFact[];
              };
              setMemories(synced.memories);
              persistLocalMemories(synced.memories);
              return;
            }
          }
          setMemories(memData.memories);
          persistLocalMemories(memData.memories);
        }
      } catch {
        // ignore transient boot error
      }
    };
    void boot();
  }, [persistLocalMemories]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [feed, thinking]);

  const sendCommandRef = useRef<(text: string) => Promise<void>>(async () => {});

  const voice = useUltronVoice({
    onCommand: (spoken) => {
      void sendCommandRef.current(spoken);
    },
    muted,
  });

  const sendCommand = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || thinking) return;

      setErrorBanner(null);
      const userMsg: FeedItem = {
        id: `u-${Date.now()}`,
        role: "user",
        content: text,
        timestamp: new Date().toISOString(),
      };

      const historyPayload: ChatTurn[] = feedRef.current
        .filter((m) => m.id !== "boot-msg")
        .slice(-10)
        .map((m) => ({
          role: m.role,
          content: m.content,
          timestamp: m.timestamp,
        }));

      setFeed((prev) => [...prev, userMsg]);
      setThinking(true);

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: text,
            history: historyPayload,
            clientMemories: memoriesRef.current,
            demoMode: demoModeRef.current,
          }),
        });

        const rawBody = await res.text();
        let data: {
          reply?: string;
          tools?: ToolExecutionRecord[];
          memories?: MemoryFact[];
          mode?: "gemini" | "demo";
          error?: string;
        } = {};
        try {
          data = rawBody ? (JSON.parse(rawBody) as typeof data) : {};
        } catch {
          data = { error: rawBody || `Request failed (HTTP ${res.status})` };
        }

        if (!res.ok) {
          throw new Error(data.error || `Request failed (HTTP ${res.status})`);
        }

        if (Array.isArray(data.memories)) {
          setMemories(data.memories);
          persistLocalMemories(data.memories);
        }

        const replyText = data.reply || "Acknowledged.";
        const assistantMsg: FeedItem = {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: replyText,
          timestamp: new Date().toISOString(),
          tools: data.tools,
          mode: data.mode,
        };
        setFeed((prev) => [...prev, assistantMsg]);
        setThinking(false);
        await voice.speak(replyText);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        setErrorBanner(msg);
        setThinking(false);
      }
    },
    [persistLocalMemories, thinking, voice]
  );

  useEffect(() => {
    sendCommandRef.current = sendCommand;
  }, [sendCommand]);

  // Keyboard Push-to-Talk via Spacebar when not typing in inputs
  useEffect(() => {
    let spaceHeld = false;
    const isTypingTarget = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      return (
        el.tagName === "INPUT" ||
        el.tagName === "TEXTAREA" ||
        el.tagName === "SELECT" ||
        el.isContentEditable
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space" && !e.repeat && !isTypingTarget(e.target)) {
        e.preventDefault();
        spaceHeld = true;
        voice.startPushToTalk();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space" && spaceHeld) {
        e.preventDefault();
        spaceHeld = false;
        voice.stopPushToTalk();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [voice]);

  const handleAddMemory = async (fact: string, category: MemoryCategory) => {
    const res = await fetch("/api/memory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fact, category }),
    });
    if (res.ok) {
      const data = (await res.json()) as { memories: MemoryFact[] };
      setMemories(data.memories);
      persistLocalMemories(data.memories);
    }
  };

  const handleDeleteMemory = async (id: string) => {
    const res = await fetch(`/api/memory?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      const data = (await res.json()) as { memories: MemoryFact[] };
      setMemories(data.memories);
      persistLocalMemories(data.memories);
    }
  };

  const coreState: CoreState = voice.isSpeaking
    ? "speaking"
    : thinking
      ? "thinking"
      : voice.isListeningCommand
        ? "listening"
        : "idle";

  const stateLabel =
    coreState === "speaking"
      ? "VOCALIZING RESPONSE"
      : coreState === "thinking"
        ? "NEURAL SYNTHESIS"
        : coreState === "listening"
          ? "CAPTURING VOICE"
          : voice.wakeArmed
            ? 'WAKE ARMED — SAY "HEY ULTRON"'
            : "CORE STANDBY";

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || thinking) return;
    const text = input;
    setInput("");
    void sendCommand(text);
  };

  return (
    <div className="ultron-shell">
      <header className="ultron-header">
        <div className="brand-group">
          <div className="brand-emblem">
            <Cpu size={18} />
          </div>
          <div>
            <h1 className="brand-title">ULTRON</h1>
            <div className="brand-subtitle">
              Personal Voice Intelligence Interface
            </div>
          </div>
        </div>

        <div className="header-controls">
          {status && (
            <div className="status-strip" aria-label="Integration status">
              <span className="status-dot-item">
                <span
                  className={`status-dot ${status.gemini ? "online" : "offline"}`}
                />
                Gemini
              </span>
              <span className="status-dot-item">
                <span
                  className={`status-dot ${status.elevenlabs ? "online" : "offline"}`}
                />
                ElevenLabs
              </span>
              <span className="status-dot-item">
                <span
                  className={`status-dot ${status.youtube ? "online" : "offline"}`}
                />
                YouTube
              </span>
              <span className="status-dot-item">
                <span
                  className={`status-dot ${status.googleCalendar ? "online" : "offline"}`}
                />
                Calendar
              </span>
            </div>
          )}

          {status && !status.gemini && (
            <button
              id="toggle-demo-mode"
              type="button"
              className={`hud-btn ${demoMode ? "active" : ""}`}
              onClick={() => setDemoMode((d) => !d)}
              title="Run interactive simulation when GEMINI_KEY is not configured"
            >
              Demo Sim: {demoMode ? "ON" : "OFF"}
            </button>
          )}

          <button
            id="open-memory-drawer"
            type="button"
            className="hud-btn"
            onClick={() => setMemoryOpen(true)}
          >
            <Brain size={15} />
            Memory ({memories.length})
          </button>
        </div>
      </header>

      <main className="ultron-workspace">
        <section className="core-stage" aria-label="Ultron Reactor Core">
          <div className="core-stage-header">
            <span className="core-state-label">{stateLabel}</span>
            <span
              style={{
                fontFamily: "var(--font-mono), monospace",
                fontSize: "0.7rem",
                color: "var(--text-muted)",
              }}
            >
              {status?.gemini ? "GEMINI LIVE" : demoMode ? "SIMULATION" : "KEYS NEEDED"}
            </span>
          </div>

          <div className="core-visual-wrap">
            <UltronCore
              state={coreState}
              audioLevelRef={voice.audioLevelRef}
              onPressStart={voice.startPushToTalk}
              onPressEnd={voice.stopPushToTalk}
            />
            <div className="core-caption">
              {voice.interimTranscript ? (
                <p className="core-transcript-live">
                  &ldquo;{voice.interimTranscript}&rdquo;
                </p>
              ) : (
                <p className="core-hint">
                  {voice.speechSupported
                    ? "Hold core / Spacebar to speak, or arm Wake Word"
                    : "Browser speech capture unavailable — type commands on the right"}
                </p>
              )}
              {voice.voiceError && (
                <p
                  style={{
                    fontSize: "0.76rem",
                    color: "#fca5a5",
                    marginTop: 4,
                  }}
                >
                  {voice.voiceError}
                </p>
              )}
            </div>
          </div>

          <div className="voice-dock">
            <button
              id="push-to-talk-button"
              type="button"
              className={`ptt-btn ${voice.isListeningCommand ? "listening" : ""}`}
              onMouseDown={voice.startPushToTalk}
              onMouseUp={voice.stopPushToTalk}
              onMouseLeave={() => {
                if (voice.isListeningCommand) voice.stopPushToTalk();
              }}
              onTouchStart={(e) => {
                e.preventDefault();
                voice.startPushToTalk();
              }}
              onTouchEnd={(e) => {
                e.preventDefault();
                voice.stopPushToTalk();
              }}
            >
              {voice.isListeningCommand ? (
                <>
                  <Mic size={17} /> Listening — Release to Send
                </>
              ) : (
                <>
                  <Mic size={17} /> Hold to Talk (Space)
                </>
              )}
            </button>

            <button
              id="wake-word-toggle"
              type="button"
              className={`hud-btn ${voice.wakeArmed ? "active" : ""}`}
              onClick={voice.toggleWakeWord}
              style={{ justifyContent: "center" }}
            >
              {voice.wakeArmed ? <Radio size={15} /> : <MicOff size={15} />}
              {voice.wakeArmed ? "Hey Ultron: ON" : "Hey Ultron: OFF"}
            </button>

            <button
              id="mute-toggle"
              type="button"
              className={`hud-btn ${!muted ? "active" : ""}`}
              onClick={() => {
                if (!muted) voice.stopSpeaking();
                setMuted((m) => !m);
              }}
              style={{ justifyContent: "center" }}
            >
              {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
              {muted ? "Voice: Muted" : "Voice: Active"}
            </button>
          </div>
        </section>

        <section className="feed-panel" aria-label="Command Stream and Tool Output">
          <div className="feed-topbar">
            <span className="feed-title">Neural Telemetry &amp; Command Log</span>
            <span
              style={{
                fontFamily: "var(--font-mono), monospace",
                fontSize: "0.7rem",
                color: "var(--text-muted)",
              }}
            >
              {memories.length} MEMORIES RECALLED PER TURN
            </span>
          </div>

          <div className="feed-scroll">
            {feed.map((item) => (
              <div key={item.id} className={`msg-row ${item.role}`}>
                <span className="msg-meta">
                  {item.role === "user" ? "OPERATOR" : "ULTRON"}
                  {item.mode === "demo" ? " • DEMO SIM" : ""}
                </span>
                <div className="msg-bubble">{item.content}</div>
                {item.tools &&
                  item.tools.map((tool) => (
                    <ToolResultCard key={tool.id} tool={tool} />
                  ))}
              </div>
            ))}

            {thinking && (
              <div className="msg-row assistant">
                <span className="msg-meta">ULTRON</span>
                <div className="msg-bubble" style={{ color: "var(--text-secondary)" }}>
                  Evaluating tools and recalling long-term memory...
                </div>
              </div>
            )}
            <div ref={feedEndRef} />
          </div>

          {errorBanner && (
            <div className="banner-notice" role="alert">
              <span>{errorBanner}</span>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setErrorBanner(null)}
                style={{ color: "#fde68a", fontSize: "0.75rem" }}
              >
                Dismiss
              </button>
            </div>
          )}

          {status && !status.gemini && (
            <div className="banner-notice">
              <span>
                Add <code>GEMINI_KEY</code> &amp; <code>ELEVENLABS_KEY</code> in{" "}
                <code>.env.local</code> for live AI + voice. Demo Simulation is{" "}
                {demoMode ? "enabled" : "paused"} (Stocks &amp; Memory work live).
              </span>
            </div>
          )}

          <div className="starter-row">
            {QUICK_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                className="starter-chip"
                onClick={() => void sendCommand(prompt)}
                disabled={thinking}
              >
                {prompt}
              </button>
            ))}
          </div>

          <form className="composer-form" onSubmit={handleFormSubmit}>
            <input
              id="command-input"
              type="text"
              className="composer-input"
              placeholder='Issue a command or say "Hey Ultron..."'
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={thinking}
            />
            <button
              id="send-command-button"
              type="submit"
              className="send-btn"
              disabled={thinking || !input.trim()}
            >
              <Send size={15} />
              Execute
            </button>
          </form>
        </section>
      </main>

      <MemoryDrawer
        open={memoryOpen}
        memories={memories}
        backend={memoryBackend}
        onClose={() => setMemoryOpen(false)}
        onAdd={handleAddMemory}
        onDelete={handleDeleteMemory}
      />
    </div>
  );
}
