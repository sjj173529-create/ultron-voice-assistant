import { NextRequest, NextResponse } from "next/server";
import { getGeminiApiKey, runUltronChat } from "@/lib/gemini";
import type { ChatTurn, MemoryFact } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      message?: string;
      history?: ChatTurn[];
      clientMemories?: MemoryFact[];
      demoMode?: boolean;
    };

    const message = body.message?.trim();
    if (!message) {
      return NextResponse.json(
        { error: "Message is required." },
        { status: 400 }
      );
    }

    const geminiConfigured = Boolean(getGeminiApiKey());
    if (!geminiConfigured && !body.demoMode) {
      return NextResponse.json(
        {
          error:
            "GEMINI_KEY is not configured. Add GEMINI_KEY to .env.local or enable Demo Mode.",
          needsConfig: true,
        },
        { status: 503 }
      );
    }

    const result = await runUltronChat({
      message,
      history: Array.isArray(body.history) ? body.history : [],
      clientMemories: Array.isArray(body.clientMemories)
        ? body.clientMemories
        : undefined,
      demoMode: Boolean(body.demoMode),
    });

    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
