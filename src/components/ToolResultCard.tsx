"use client";

import React from "react";
import type {
  CalendarMeeting,
  StockAnalysisResult,
  ToolExecutionRecord,
  YouTubeChannelStats,
  YouTubeCommentItem,
} from "@/lib/types";

interface ToolResultCardProps {
  tool: ToolExecutionRecord;
}

export function ToolResultCard({ tool }: ToolResultCardProps) {
  const data = tool.data as Record<string, unknown> | undefined;

  return (
    <div className="tool-card">
      <div className="tool-card-head">
        <span className="tool-name">{tool.name}</span>
        <span className={`tool-badge ${tool.status}`}>
          {tool.status === "needs_config" ? "needs key" : tool.status}
        </span>
      </div>
      <div className="tool-summary">{tool.summary}</div>

      {tool.status === "ok" &&
        tool.name === "get_youtube_channel_stats" &&
        data &&
        renderYouTubeStats(data as unknown as YouTubeChannelStats)}

      {tool.status === "ok" &&
        tool.name === "get_youtube_latest_comments" &&
        data &&
        Array.isArray(data.comments) &&
        renderComments(data.comments as YouTubeCommentItem[])}

      {tool.status === "ok" &&
        tool.name === "generate_youtube_upload_ideas" &&
        data &&
        Boolean(data.stats) &&
        renderYouTubeStats(data.stats as YouTubeChannelStats)}

      {tool.status === "ok" &&
        tool.name === "list_calendar_meetings" &&
        Array.isArray(tool.data) &&
        renderMeetings(tool.data as CalendarMeeting[])}

      {tool.status === "ok" &&
        tool.name === "get_stock_analysis" &&
        data &&
        renderStock(data as unknown as StockAnalysisResult)}
    </div>
  );
}

function renderYouTubeStats(stats: YouTubeChannelStats) {
  return (
    <div className="tool-grid">
      <div className="metric-box">
        <div className="metric-label">Subscribers</div>
        <div className="metric-value">
          {Number(stats.subscriberCount || 0).toLocaleString()}
        </div>
      </div>
      <div className="metric-box">
        <div className="metric-label">Total Views</div>
        <div className="metric-value">
          {Number(stats.viewCount || 0).toLocaleString()}
        </div>
      </div>
      <div className="metric-box">
        <div className="metric-label">Videos</div>
        <div className="metric-value">
          {Number(stats.videoCount || 0).toLocaleString()}
        </div>
      </div>
    </div>
  );
}

function renderComments(comments: YouTubeCommentItem[]) {
  if (!comments.length) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {comments.slice(0, 3).map((c) => (
        <div key={c.commentId} className="metric-box">
          <div className="metric-label">{c.author}</div>
          <div style={{ fontSize: "0.8rem", color: "#e5d5d7", marginTop: 2 }}>
            {c.text.slice(0, 140)}
          </div>
        </div>
      ))}
    </div>
  );
}

function renderMeetings(meetings: CalendarMeeting[]) {
  if (!meetings.length) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {meetings.slice(0, 4).map((m) => (
        <div key={m.id} className="metric-box">
          <div className="metric-label">
            {m.start ? new Date(m.start).toLocaleString() : "Scheduled"}
          </div>
          <div style={{ fontSize: "0.84rem", fontWeight: 600, marginTop: 2 }}>
            {m.summary}
          </div>
        </div>
      ))}
    </div>
  );
}

function renderStock(stock: StockAnalysisResult) {
  const positive = stock.change >= 0;
  return (
    <div className="tool-grid">
      <div className="metric-box">
        <div className="metric-label">{stock.symbol} Price</div>
        <div className="metric-value">
          {stock.currency} {stock.price.toFixed(2)}
        </div>
      </div>
      <div className="metric-box">
        <div className="metric-label">Day Change</div>
        <div
          className="metric-value"
          style={{ color: positive ? "#34d399" : "#f87171" }}
        >
          {positive ? "+" : ""}
          {stock.changePercent.toFixed(2)}%
        </div>
      </div>
      <div className="metric-box">
        <div className="metric-label">Signal (Info Only)</div>
        <div className="metric-value" style={{ textTransform: "uppercase" }}>
          {stock.trendSignal}
        </div>
      </div>
    </div>
  );
}
