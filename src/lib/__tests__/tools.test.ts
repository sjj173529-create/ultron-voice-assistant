import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getYouTubeChannelStats,
  getYouTubeLatestComments,
} from "@/lib/tools/youtube";
import {
  createCalendarMeeting,
  listCalendarMeetings,
} from "@/lib/tools/calendar";
import {
  buildShortStockAnalysis,
  getStockQuoteAndAnalysis,
} from "@/lib/tools/stocks";

describe("External tools integrations", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    delete process.env.YOUTUBE_API_KEY;
    delete process.env.YOUTUBE_CHANNEL_ID;
    delete process.env.GOOGLE_CALENDAR_ACCESS_TOKEN;
    delete process.env.ALPHA_VANTAGE_KEY;
    vi.restoreAllMocks();
  });

  it("fetches YouTube channel stats and latest comments", async () => {
    process.env.YOUTUBE_API_KEY = "yt-test-key";
    process.env.YOUTUBE_CHANNEL_ID = "UC_TEST_CHANNEL";

    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes("/channels?")) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: "UC_TEST_CHANNEL",
                snippet: { title: "Stark Labs", customUrl: "@starklabs" },
                statistics: {
                  subscriberCount: "42500",
                  viewCount: "1200000",
                  videoCount: "88",
                },
                contentDetails: {
                  relatedPlaylists: { uploads: "UU_TEST" },
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes("/playlistItems?")) {
        return new Response(
          JSON.stringify({
            items: [
              {
                contentDetails: { videoId: "vid1" },
                snippet: {
                  title: "Building Ultron Voice AI",
                  publishedAt: "2026-12-20T00:00:00Z",
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes("/videos?")) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: "vid1",
                statistics: {
                  viewCount: "15200",
                  likeCount: "940",
                  commentCount: "64",
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes("/commentThreads?")) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: "c1",
                snippet: {
                  videoId: "vid1",
                  topLevelComment: {
                    snippet: {
                      authorDisplayName: "ViewerOne",
                      textDisplay: "Can you open source the voice core?",
                      likeCount: 12,
                      publishedAt: "2026-12-24T12:00:00Z",
                    },
                  },
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response("Not Found", { status: 404 });
    });

    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const stats = await getYouTubeChannelStats();
    expect(stats.title).toBe("Stark Labs");
    expect(stats.subscriberCount).toBe(42500);
    expect(stats.recentVideos[0]?.viewCount).toBe(15200);

    const comments = await getYouTubeLatestComments(5);
    expect(comments.comments).toHaveLength(1);
    expect(comments.comments[0]?.text).toContain("open source");
  });

  it("lists and creates Google Calendar meetings", async () => {
    process.env.GOOGLE_CALENDAR_ACCESS_TOKEN = "cal-token";

    const fetchMock = vi.fn(
      async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("/events?") && (!init?.method || init.method === "GET")) {
          return new Response(
            JSON.stringify({
              items: [
                {
                  id: "ev-1",
                  summary: "Architecture Review",
                  start: { dateTime: "2026-12-26T10:00:00Z" },
                  end: { dateTime: "2026-12-26T10:45:00Z" },
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (url.endsWith("/events") && init?.method === "POST") {
          return new Response(
            JSON.stringify({
              id: "ev-2",
              summary: "AI Roadmap Sync",
              start: { dateTime: "2026-12-27T15:00:00Z" },
              end: { dateTime: "2026-12-27T15:30:00Z" },
            }),
            { status: 200 }
          );
        }
        return new Response("Unexpected", { status: 500 });
      }
    );

    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const meetings = await listCalendarMeetings();
    expect(meetings).toHaveLength(1);
    expect(meetings[0]?.summary).toBe("Architecture Review");

    const created = await createCalendarMeeting({
      summary: "AI Roadmap Sync",
      startTime: "2026-12-27T15:00:00Z",
      endTime: "2026-12-27T15:30:00Z",
    });
    expect(created.id).toBe("ev-2");
    expect(created.summary).toBe("AI Roadmap Sync");
  });

  it("computes stock quote and informational analysis", async () => {
    const analysis = buildShortStockAnalysis({
      symbol: "NVDA",
      name: "NVIDIA Corp",
      price: 142,
      previousClose: 138,
      fiveDayChangePercent: 4.5,
      twentyDayChangePercent: 8.2,
      fiftyTwoWeekHigh: 150,
      fiftyTwoWeekLow: 80,
    });
    expect(analysis.trendSignal).toBe("bullish");
    expect(analysis.analysis).toContain("NVIDIA Corp (NVDA)");

    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          chart: {
            result: [
              {
                meta: {
                  symbol: "AAPL",
                  shortName: "Apple Inc.",
                  currency: "USD",
                  regularMarketPrice: 250.5,
                  previousClose: 248.0,
                  fiftyTwoWeekHigh: 260,
                  fiftyTwoWeekLow: 170,
                },
                indicators: {
                  quote: [{ close: [240, 242, 244, 246, 248, 250.5] }],
                },
              },
            ],
          },
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const quote = await getStockQuoteAndAnalysis("aapl");
    expect(quote.symbol).toBe("AAPL");
    expect(quote.price).toBe(250.5);
    expect(quote.disclaimer).toContain("not financial advice");
  });
});
