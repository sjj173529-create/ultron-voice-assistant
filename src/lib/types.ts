export type MemoryCategory =
  | "profile"
  | "preference"
  | "project"
  | "schedule"
  | "finance"
  | "general";

export interface MemoryFact {
  id: string;
  fact: string;
  category: MemoryCategory;
  createdAt: string;
  updatedAt: string;
  source?: "user" | "assistant";
}

export interface MemoryFileSchema {
  version: 1;
  updatedAt: string;
  memories: MemoryFact[];
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
  timestamp?: string;
}

export interface ToolExecutionRecord {
  id: string;
  name: string;
  args: Record<string, unknown>;
  status: "ok" | "error" | "needs_config";
  summary: string;
  data?: unknown;
}

export interface IntegrationStatus {
  gemini: boolean;
  elevenlabs: boolean;
  youtube: boolean;
  googleCalendar: boolean;
  stocks: boolean;
  memoryBackend: "json" | "tmp" | "upstash";
}

export interface YouTubeChannelStats {
  channelId: string;
  title: string;
  handle?: string;
  subscriberCount: number;
  viewCount: number;
  videoCount: number;
  recentVideos: Array<{
    videoId: string;
    title: string;
    publishedAt: string;
    viewCount?: number;
    likeCount?: number;
    commentCount?: number;
  }>;
}

export interface YouTubeCommentItem {
  commentId: string;
  videoId: string;
  videoTitle?: string;
  author: string;
  text: string;
  likeCount: number;
  publishedAt: string;
}

export interface CalendarMeeting {
  id: string;
  summary: string;
  start: string;
  end: string;
  location?: string;
  description?: string;
  htmlLink?: string;
  attendees?: string[];
}

export interface StockAnalysisResult {
  symbol: string;
  name: string;
  currency: string;
  price: number;
  previousClose: number;
  change: number;
  changePercent: number;
  dayHigh?: number;
  dayLow?: number;
  volume?: number;
  fiftyTwoWeekHigh?: number;
  fiftyTwoWeekLow?: number;
  fiveDayChangePercent?: number;
  twentyDayChangePercent?: number;
  trendSignal: "bullish" | "bearish" | "neutral";
  analysis: string;
  disclaimer: string;
  asOf: string;
  source: string;
}
