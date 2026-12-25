# ULTRON — Personal Voice AI Assistant

A futuristic, dark-red personal voice AI assistant built with **Next.js (App Router) + TypeScript**, featuring a real-time audio-reactive glowing reactor core, **"Hey Ultron"** wake-phrase detection, push-to-talk, **Gemini** tool calling, **ElevenLabs** speech synthesis, and persistent long-term memory.

## Features

- **Dark-Red Futuristic HUD & Glowing Core**: Canvas-rendered reactor core with harmonic frequency bars and orbital containment rings that pulse in real time with Web Audio `AnalyserNode` output while Ultron speaks or listens.
- **Dual Voice Input**:
  - **Wake Phrase**: Toggle `"Hey Ultron"` continuous listening via the browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`).
  - **Push-to-Talk**: Hold the **Hold to Talk** button, press and hold the reactor core, or hold `Space` anywhere outside text fields.
  - **Text Command Fallback**: Always-available command bar for silent environments or browsers without SpeechRecognition.
- **Gemini Brain + Function Calling (`GEMINI_KEY`)**: Multi-turn tool orchestration using `@google/genai` (`gemini-2.5-flash` by default).
- **ElevenLabs TTS (`ELEVENLABS_KEY`, `VOICE_ID`)**: Streams synthesized `audio/mpeg` speech via `/api/tts` (with browser `speechSynthesis` fallback if ElevenLabs is not yet configured).
- **Integrated Tools**:
  1. **YouTube Data API v3**: Channel stats (subscribers, views, recent videos), latest comments, and data-backed upload ideas.
  2. **Google Calendar**: List upcoming meetings and create new calendar events (supports OAuth2 refresh token, Service Account JSON, or direct access token).
  3. **Stock Quote + Short Analysis**: Live/latest price, day & multi-day momentum, 52-week range position, and informational-only trend summary (Yahoo Finance built-in + optional Alpha Vantage).
- **Long-Term Memory**: Stores facts about you in JSON (`data/memory.json` locally, `/tmp` + browser sync fallback on stateless serverless, or durable **Upstash Redis** on Vercel) and injects them into every chat prompt. Ultron also learns and forgets facts conversationally via `save_memory` and `delete_memory` tools.

## Project Structure

```text
ultron/
├── data/memory.json                 # Local persistent JSON memory store
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── chat/route.ts        # Gemini brain + multi-turn tool loop
│   │   │   ├── tts/route.ts         # ElevenLabs TTS synthesis
│   │   │   ├── memory/route.ts      # Long-term memory CRUD & sync
│   │   │   └── status/route.ts      # Integration readiness status
│   │   ├── globals.css              # Dark-red futuristic design system
│   │   ├── layout.tsx               # Typography & metadata
│   │   └── page.tsx                 # Main Ultron console
│   ├── components/
│   │   ├── UltronCore.tsx           # Audio-reactive glowing reactor core
│   │   ├── UltronConsole.tsx        # Main command HUD & feed
│   │   ├── ToolResultCard.tsx       # Structured YouTube/Calendar/Stock cards
│   │   └── MemoryDrawer.tsx         # Long-term memory viewer/editor
│   ├── hooks/
│   │   └── useUltronVoice.ts        # Wake phrase, push-to-talk, TTS audio analyser
│   └── lib/
│       ├── gemini.ts                # Gemini tool declarations & orchestration
│       ├── memory.ts                # JSON / /tmp / Upstash memory store
│       ├── wakeWord.ts              # "Hey Ultron" phrase parser
│       ├── types.ts                 # Shared TypeScript interfaces
│       └── tools/
│           ├── youtube.ts           # YouTube Data API v3 helpers
│           ├── calendar.ts          # Google Calendar API helpers
│           └── stocks.ts            # Stock quote & informational analysis
├── .env.example
└── vercel.json
```

## Local Setup

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment variables**:
   ```bash
   cp .env.example .env.local
   ```
   Fill in your keys in `.env.local`:
   - `GEMINI_KEY` — Google AI Studio / Gemini API key
   - `ELEVENLABS_KEY` & `VOICE_ID` — ElevenLabs API key and voice ID
   - `YOUTUBE_API_KEY` & `YOUTUBE_CHANNEL_ID` (or `YOUTUBE_HANDLE`) — YouTube Data API v3
   - Google Calendar credentials (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, or `GOOGLE_SERVICE_ACCOUNT_JSON`)
   - Optional `ALPHA_VANTAGE_KEY` (stocks work out-of-the-box via Yahoo Finance if omitted)

3. **Run development server**:
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

   > **Note on Demo Simulation**: If `GEMINI_KEY` is not set yet, the UI automatically offers a **Demo Sim** toggle so you can test the glowing core, voice controls, memory persistence, and live stock quotes before adding API keys.

## Testing & Verification

```bash
npm test        # Run Vitest unit & integration tests
npm run typecheck
npm run lint
npm run build
```

## Deploying to Vercel

1. Push this repository to GitHub (or deploy directly via Vercel CLI: `npx vercel`).
2. In Vercel **Project Settings → Environment Variables**, add:
   - `GEMINI_KEY`
   - `ELEVENLABS_KEY`
   - `VOICE_ID`
   - `YOUTUBE_API_KEY`, `YOUTUBE_CHANNEL_ID`
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `GOOGLE_CALENDAR_ID`, `GOOGLE_CALENDAR_TIMEZONE`
   - *(Recommended for durable server memory across cold starts)* `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (without Upstash, Ultron falls back to `/tmp/ultron-memory.json` + browser `localStorage` sync so memories are still recalled in every chat).
3. Deploy! Vercel automatically builds with `next build` using `vercel.json`.
