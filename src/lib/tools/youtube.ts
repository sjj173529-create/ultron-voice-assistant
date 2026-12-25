import type { YouTubeChannelStats, YouTubeCommentItem } from "@/lib/types";

const YT_BASE = "https://www.googleapis.com/youtube/v3";

export function isYouTubeConfigured(): boolean {
  return Boolean(
    process.env.YOUTUBE_API_KEY &&
      (process.env.YOUTUBE_CHANNEL_ID || process.env.YOUTUBE_HANDLE)
  );
}

interface ChannelLookupResult {
  channelId: string;
  title: string;
  handle?: string;
  subscriberCount: number;
  viewCount: number;
  videoCount: number;
  uploadsPlaylistId?: string;
}

async function resolveChannel(
  apiKey: string,
  channelOverride?: string
): Promise<ChannelLookupResult> {
  const target = (
    channelOverride ||
    process.env.YOUTUBE_CHANNEL_ID ||
    process.env.YOUTUBE_HANDLE ||
    ""
  ).trim();

  if (!target) {
    throw new Error(
      "Missing YOUTUBE_CHANNEL_ID or YOUTUBE_HANDLE environment variable."
    );
  }

  const params = new URLSearchParams({
    part: "snippet,statistics,contentDetails",
    key: apiKey,
  });

  if (target.startsWith("@")) {
    params.set("forHandle", target);
  } else if (target.startsWith("UC")) {
    params.set("id", target);
  } else {
    params.set("forHandle", `@${target}`);
  }

  const res = await fetch(`${YT_BASE}/channels?${params.toString()}`, {
    cache: "no-store",
  });
  const data = (await res.json()) as {
    items?: Array<{
      id: string;
      snippet?: { title?: string; customUrl?: string };
      statistics?: {
        subscriberCount?: string;
        viewCount?: string;
        videoCount?: string;
      };
      contentDetails?: {
        relatedPlaylists?: { uploads?: string };
      };
    }>;
    error?: { message?: string };
  };

  if (!res.ok) {
    throw new Error(
      data.error?.message || `YouTube channels API failed (HTTP ${res.status})`
    );
  }

  const item = data.items?.[0];
  if (!item) {
    throw new Error(`No YouTube channel found for "${target}".`);
  }

  return {
    channelId: item.id,
    title: item.snippet?.title || "Unknown Channel",
    handle: item.snippet?.customUrl,
    subscriberCount: Number(item.statistics?.subscriberCount || 0),
    viewCount: Number(item.statistics?.viewCount || 0),
    videoCount: Number(item.statistics?.videoCount || 0),
    uploadsPlaylistId: item.contentDetails?.relatedPlaylists?.uploads,
  };
}

export async function getYouTubeChannelStats(
  channelOverride?: string
): Promise<YouTubeChannelStats> {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    throw new Error("YOUTUBE_API_KEY is not configured.");
  }

  const channel = await resolveChannel(apiKey, channelOverride);
  let recentVideos: YouTubeChannelStats["recentVideos"] = [];

  if (channel.uploadsPlaylistId) {
    const playlistParams = new URLSearchParams({
      part: "snippet,contentDetails",
      playlistId: channel.uploadsPlaylistId,
      maxResults: "5",
      key: apiKey,
    });
    const plRes = await fetch(
      `${YT_BASE}/playlistItems?${playlistParams.toString()}`,
      { cache: "no-store" }
    );
    if (plRes.ok) {
      const plData = (await plRes.json()) as {
        items?: Array<{
          snippet?: {
            title?: string;
            publishedAt?: string;
            resourceId?: { videoId?: string };
          };
          contentDetails?: { videoId?: string };
        }>;
      };

      const baseVideos = (plData.items || [])
        .map((entry) => ({
          videoId:
            entry.contentDetails?.videoId ||
            entry.snippet?.resourceId?.videoId ||
            "",
          title: entry.snippet?.title || "Untitled Video",
          publishedAt: entry.snippet?.publishedAt || "",
        }))
        .filter((v) => Boolean(v.videoId));

      if (baseVideos.length > 0) {
        const videoParams = new URLSearchParams({
          part: "statistics",
          id: baseVideos.map((v) => v.videoId).join(","),
          key: apiKey,
        });
        const vRes = await fetch(
          `${YT_BASE}/videos?${videoParams.toString()}`,
          { cache: "no-store" }
        );
        const statsMap = new Map<
          string,
          { viewCount?: number; likeCount?: number; commentCount?: number }
        >();
        if (vRes.ok) {
          const vData = (await vRes.json()) as {
            items?: Array<{
              id: string;
              statistics?: {
                viewCount?: string;
                likeCount?: string;
                commentCount?: string;
              };
            }>;
          };
          for (const v of vData.items || []) {
            statsMap.set(v.id, {
              viewCount: Number(v.statistics?.viewCount || 0),
              likeCount: Number(v.statistics?.likeCount || 0),
              commentCount: Number(v.statistics?.commentCount || 0),
            });
          }
        }
        recentVideos = baseVideos.map((v) => ({
          ...v,
          ...statsMap.get(v.videoId),
        }));
      }
    }
  }

  return {
    channelId: channel.channelId,
    title: channel.title,
    handle: channel.handle,
    subscriberCount: channel.subscriberCount,
    viewCount: channel.viewCount,
    videoCount: channel.videoCount,
    recentVideos,
  };
}

export async function getYouTubeLatestComments(
  maxResults = 8,
  channelOverride?: string
): Promise<{
  channelTitle: string;
  channelId: string;
  comments: YouTubeCommentItem[];
}> {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    throw new Error("YOUTUBE_API_KEY is not configured.");
  }

  const channel = await resolveChannel(apiKey, channelOverride);
  const clamped = Math.min(Math.max(1, maxResults), 20);
  const params = new URLSearchParams({
    part: "snippet",
    allThreadsRelatedToChannelId: channel.channelId,
    maxResults: String(clamped),
    order: "time",
    textFormat: "plainText",
    key: apiKey,
  });

  const res = await fetch(`${YT_BASE}/commentThreads?${params.toString()}`, {
    cache: "no-store",
  });
  const data = (await res.json()) as {
    items?: Array<{
      id: string;
      snippet?: {
        videoId?: string;
        topLevelComment?: {
          snippet?: {
            authorDisplayName?: string;
            textDisplay?: string;
            likeCount?: number;
            publishedAt?: string;
          };
        };
      };
    }>;
    error?: { message?: string };
  };

  if (!res.ok) {
    throw new Error(
      data.error?.message ||
        `YouTube commentThreads API failed (HTTP ${res.status})`
    );
  }

  const comments: YouTubeCommentItem[] = (data.items || []).map((thread) => {
    const top = thread.snippet?.topLevelComment?.snippet;
    return {
      commentId: thread.id,
      videoId: thread.snippet?.videoId || "",
      author: top?.authorDisplayName || "Viewer",
      text: top?.textDisplay || "",
      likeCount: Number(top?.likeCount || 0),
      publishedAt: top?.publishedAt || "",
    };
  });

  return {
    channelTitle: channel.title,
    channelId: channel.channelId,
    comments,
  };
}

export async function getYouTubeUploadIdeasContext(topic?: string): Promise<{
  stats: YouTubeChannelStats;
  comments: YouTubeCommentItem[];
  topicFocus?: string;
  signals: string[];
}> {
  const [stats, commentResult] = await Promise.all([
    getYouTubeChannelStats(),
    getYouTubeLatestComments(10).catch(() => ({
      channelTitle: "",
      channelId: "",
      comments: [] as YouTubeCommentItem[],
    })),
  ]);

  const topRecent = [...stats.recentVideos].sort(
    (a, b) => (b.viewCount || 0) - (a.viewCount || 0)
  );
  const signals: string[] = [];

  if (topRecent[0]) {
    signals.push(
      `Highest-performing recent video: "${topRecent[0].title}" (${(
        topRecent[0].viewCount || 0
      ).toLocaleString()} views).`
    );
  }
  const questionComments = commentResult.comments.filter((c) =>
    c.text.includes("?")
  );
  if (questionComments.length > 0) {
    signals.push(
      `${questionComments.length} recent viewer comments contain direct questions that can inspire follow-up episodes.`
    );
  }
  if (topic) {
    signals.push(`Requested topic angle: ${topic}.`);
  }

  return {
    stats,
    comments: commentResult.comments,
    topicFocus: topic,
    signals,
  };
}
