import { NextResponse } from "next/server";
import { getGeminiApiKey } from "@/lib/gemini";
import { getMemoryBackend } from "@/lib/memory";
import { isCalendarConfigured } from "@/lib/tools/calendar";
import { isYouTubeConfigured } from "@/lib/tools/youtube";
import type { IntegrationStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  const status: IntegrationStatus = {
    gemini: Boolean(getGeminiApiKey()),
    elevenlabs: Boolean(process.env.ELEVENLABS_KEY),
    youtube: isYouTubeConfigured(),
    googleCalendar: isCalendarConfigured(),
    stocks: true, // Yahoo Finance works out-of-the-box; Alpha Vantage optional
    memoryBackend: getMemoryBackend(),
  };
  return NextResponse.json(status);
}
