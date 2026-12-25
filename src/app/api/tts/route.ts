import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const DEFAULT_VOICE_ID = "pNInz6obpgDQGcFmaJgB"; // Deep authoritative fallback voice ID

export async function POST(req: NextRequest) {
  try {
    const apiKey = process.env.ELEVENLABS_KEY;
    if (!apiKey) {
      return NextResponse.json(
        {
          error: "ELEVENLABS_KEY is not configured.",
          needsConfig: true,
        },
        { status: 503 }
      );
    }

    const body = (await req.json()) as { text?: string; voiceId?: string };
    const text = body.text?.trim();
    if (!text) {
      return NextResponse.json(
        { error: "Text is required for speech synthesis." },
        { status: 400 }
      );
    }

    const voiceId = (
      body.voiceId ||
      process.env.VOICE_ID ||
      DEFAULT_VOICE_ID
    ).trim();

    const clipped = text.slice(0, 2500);
    const modelId = process.env.ELEVENLABS_MODEL_ID || "eleven_multilingual_v2";

    const upstream = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
      {
        method: "POST",
        headers: {
          "xi-api-key": apiKey,
          "Content-Type": "application/json",
          Accept: "audio/mpeg",
        },
        body: JSON.stringify({
          text: clipped,
          model_id: modelId,
          voice_settings: {
            stability: 0.45,
            similarity_boost: 0.8,
            style: 0.25,
            use_speaker_boost: true,
          },
        }),
        cache: "no-store",
      }
    );

    if (!upstream.ok) {
      const errText = await upstream.text();
      return NextResponse.json(
        {
          error: `ElevenLabs TTS failed (HTTP ${upstream.status}): ${errText.slice(0, 300)}`,
        },
        { status: upstream.status }
      );
    }

    const audioBuffer = await upstream.arrayBuffer();
    return new NextResponse(audioBuffer, {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
