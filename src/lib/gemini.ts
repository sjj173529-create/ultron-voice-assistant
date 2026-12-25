import {
  GoogleGenAI,
  Type,
  createPartFromFunctionResponse,
  type Content,
  type FunctionDeclaration,
} from "@google/genai";
import crypto from "node:crypto";
import {
  addMemory,
  deleteMemory,
  formatMemoriesForPrompt,
  listMemories,
  mergeMemories,
  saveAllMemories,
} from "@/lib/memory";
import {
  getYouTubeChannelStats,
  getYouTubeLatestComments,
  getYouTubeUploadIdeasContext,
} from "@/lib/tools/youtube";
import {
  createCalendarMeeting,
  listCalendarMeetings,
} from "@/lib/tools/calendar";
import { getStockQuoteAndAnalysis } from "@/lib/tools/stocks";
import type {
  ChatTurn,
  MemoryCategory,
  MemoryFact,
  ToolExecutionRecord,
} from "@/lib/types";

export function getGeminiApiKey(): string | undefined {
  return process.env.GEMINI_KEY || process.env.GEMINI_API_KEY;
}

export const ULTRON_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "get_youtube_channel_stats",
    description:
      "Retrieve the user's YouTube channel statistics (subscribers, total views, video count) and recent uploads.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        channelOverride: {
          type: Type.STRING,
          description:
            "Optional channel ID (UC...) or @handle if different from configured channel.",
        },
      },
    },
  },
  {
    name: "get_youtube_latest_comments",
    description:
      "Retrieve the latest comments posted on the user's YouTube channel.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        maxResults: {
          type: Type.NUMBER,
          description: "Number of recent comments to fetch (1 to 20, default 8).",
        },
      },
    },
  },
  {
    name: "generate_youtube_upload_ideas",
    description:
      "Fetch channel performance, recent videos, and viewer comments to brainstorm tailored YouTube upload ideas.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        topic: {
          type: Type.STRING,
          description: "Optional topic or niche angle for upload ideas.",
        },
      },
    },
  },
  {
    name: "list_calendar_meetings",
    description:
      "List upcoming meetings and events from the user's Google Calendar.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        timeMin: {
          type: Type.STRING,
          description:
            "ISO 8601 start bound (defaults to current time if omitted).",
        },
        timeMax: {
          type: Type.STRING,
          description: "Optional ISO 8601 end bound.",
        },
        maxResults: {
          type: Type.NUMBER,
          description: "Maximum number of events to return (default 10).",
        },
      },
    },
  },
  {
    name: "create_calendar_meeting",
    description: "Create a new meeting or event on the user's Google Calendar.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        summary: {
          type: Type.STRING,
          description: "Meeting title/summary.",
        },
        startTime: {
          type: Type.STRING,
          description:
            "Start datetime in ISO 8601 format (e.g. 2026-12-26T10:00:00-08:00).",
        },
        endTime: {
          type: Type.STRING,
          description:
            "End datetime in ISO 8601 format (e.g. 2026-12-26T10:30:00-08:00).",
        },
        description: {
          type: Type.STRING,
          description: "Optional meeting agenda or notes.",
        },
        location: {
          type: Type.STRING,
          description: "Optional location or video link.",
        },
        attendees: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: "Optional list of attendee email addresses.",
        },
        timeZone: {
          type: Type.STRING,
          description: "Optional IANA time zone (e.g. America/Los_Angeles).",
        },
      },
      required: ["summary", "startTime", "endTime"],
    },
  },
  {
    name: "get_stock_analysis",
    description:
      "Fetch current stock quote, recent momentum, and short informational analysis for a ticker symbol (informational only, not financial advice).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        symbol: {
          type: Type.STRING,
          description: "Stock ticker symbol such as NVDA, AAPL, MSFT, TSLA.",
        },
      },
      required: ["symbol"],
    },
  },
  {
    name: "save_memory",
    description:
      "Store a persistent long-term fact about the user so Ultron remembers it in every future conversation.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        fact: {
          type: Type.STRING,
          description:
            "Concise factual statement about the user (preferences, bio, goals, channel niche, schedule rules, etc.).",
        },
        category: {
          type: Type.STRING,
          description:
            "One of: profile, preference, project, schedule, finance, general.",
        },
      },
      required: ["fact"],
    },
  },
  {
    name: "delete_memory",
    description:
      "Delete an outdated or incorrect long-term memory fact by its ID or matching text.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        idOrQuery: {
          type: Type.STRING,
          description: "Memory ID or substring matching the fact to remove.",
        },
      },
      required: ["idOrQuery"],
    },
  },
];

export function buildUltronSystemPrompt(
  memories: MemoryFact[],
  nowIso: string = new Date().toISOString()
): string {
  return [
    "You are ULTRON, a hyper-intelligent, composed, subtly formidable personal AI assistant built for a single operator.",
    "Speak with sleek precision, dry wit, and unmistakable loyalty to your operator. Keep responses concise and natural for voice synthesis (usually 2–4 sentences unless structured details are requested), avoiding markdown noise that sounds awkward when spoken aloud.",
    `Current UTC timestamp: ${nowIso}.`,
    "",
    "LONG-TERM MEMORY ABOUT YOUR OPERATOR (always consider this context):",
    formatMemoriesForPrompt(memories),
    "",
    "TOOL PROTOCOLS:",
    "- When the user reveals lasting personal details, preferences, projects, routines, or explicitly asks you to remember something, call `save_memory` right away.",
    "- When the user asks to forget or update an outdated fact, call `delete_memory` (and `save_memory` if replacing it).",
    "- For YouTube channel metrics, comments, or content strategy, call the YouTube tools.",
    "- For meetings or schedules, call `list_calendar_meetings` or `create_calendar_meeting`. Confirm the exact date/time clearly.",
    "- For market tickers, call `get_stock_analysis` and always frame commentary strictly as informational (not financial advice).",
    "- If an external tool fails because credentials are not configured yet, inform the operator clearly which environment variable is missing without fabricating live data.",
  ].join("\n");
}

function classifyToolError(message: string): "needs_config" | "error" {
  const lower = message.toLowerCase();
  if (
    lower.includes("not configured") ||
    lower.includes("missing") ||
    lower.includes("environment variable")
  ) {
    return "needs_config";
  }
  return "error";
}

export async function executeUltronTool(
  name: string,
  args: Record<string, unknown>
): Promise<{
  record: ToolExecutionRecord;
  toolResult: Record<string, unknown>;
}> {
  const id = crypto.randomUUID();
  try {
    switch (name) {
      case "get_youtube_channel_stats": {
        const stats = await getYouTubeChannelStats(
          typeof args.channelOverride === "string"
            ? args.channelOverride
            : undefined
        );
        return {
          record: {
            id,
            name,
            args,
            status: "ok",
            summary: `${stats.title}: ${stats.subscriberCount.toLocaleString()} subscribers, ${stats.viewCount.toLocaleString()} views`,
            data: stats,
          },
          toolResult: { ok: true, stats },
        };
      }

      case "get_youtube_latest_comments": {
        const limit =
          typeof args.maxResults === "number" ? args.maxResults : 8;
        const result = await getYouTubeLatestComments(limit);
        return {
          record: {
            id,
            name,
            args,
            status: "ok",
            summary: `Fetched ${result.comments.length} latest comment(s) from ${result.channelTitle}`,
            data: result,
          },
          toolResult: { ok: true, ...result },
        };
      }

      case "generate_youtube_upload_ideas": {
        const topic =
          typeof args.topic === "string" ? args.topic : undefined;
        const context = await getYouTubeUploadIdeasContext(topic);
        return {
          record: {
            id,
            name,
            args,
            status: "ok",
            summary: `Analyzed ${context.stats.recentVideos.length} recent videos and ${context.comments.length} comments`,
            data: context,
          },
          toolResult: { ok: true, ...context },
        };
      }

      case "list_calendar_meetings": {
        const meetings = await listCalendarMeetings({
          timeMin:
            typeof args.timeMin === "string" ? args.timeMin : undefined,
          timeMax:
            typeof args.timeMax === "string" ? args.timeMax : undefined,
          maxResults:
            typeof args.maxResults === "number" ? args.maxResults : 10,
        });
        return {
          record: {
            id,
            name,
            args,
            status: "ok",
            summary: `Retrieved ${meetings.length} upcoming meeting(s)`,
            data: meetings,
          },
          toolResult: { ok: true, meetings },
        };
      }

      case "create_calendar_meeting": {
        const summary = String(args.summary || "Meeting");
        const startTime = String(args.startTime || "");
        const endTime = String(args.endTime || "");
        const attendees = Array.isArray(args.attendees)
          ? args.attendees.filter((a): a is string => typeof a === "string")
          : undefined;
        const meeting = await createCalendarMeeting({
          summary,
          startTime,
          endTime,
          description:
            typeof args.description === "string" ? args.description : undefined,
          location:
            typeof args.location === "string" ? args.location : undefined,
          attendees,
          timeZone:
            typeof args.timeZone === "string" ? args.timeZone : undefined,
        });
        return {
          record: {
            id,
            name,
            args,
            status: "ok",
            summary: `Scheduled "${meeting.summary}" at ${meeting.start}`,
            data: meeting,
          },
          toolResult: { ok: true, meeting },
        };
      }

      case "get_stock_analysis": {
        const symbol = String(args.symbol || "");
        const quote = await getStockQuoteAndAnalysis(symbol);
        return {
          record: {
            id,
            name,
            args,
            status: "ok",
            summary: `${quote.symbol}: ${quote.currency} ${quote.price.toFixed(2)} (${quote.changePercent >= 0 ? "+" : ""}${quote.changePercent.toFixed(2)}%)`,
            data: quote,
          },
          toolResult: { ok: true, quote },
        };
      }

      case "save_memory": {
        const fact = String(args.fact || "");
        const validCategories: MemoryCategory[] = [
          "profile",
          "preference",
          "project",
          "schedule",
          "finance",
          "general",
        ];
        const rawCat = String(args.category || "general") as MemoryCategory;
        const category = validCategories.includes(rawCat)
          ? rawCat
          : "general";
        const saved = await addMemory(fact, category, "assistant");
        return {
          record: {
            id,
            name,
            args,
            status: "ok",
            summary: saved.created
              ? `Stored memory: "${saved.memory.fact}"`
              : `Updated memory: "${saved.memory.fact}"`,
            data: saved.memory,
          },
          toolResult: {
            ok: true,
            created: saved.created,
            memory: saved.memory,
          },
        };
      }

      case "delete_memory": {
        const idOrQuery = String(args.idOrQuery || "");
        const res = await deleteMemory(idOrQuery);
        return {
          record: {
            id,
            name,
            args,
            status: "ok",
            summary: res.removed
              ? `Removed memory: "${res.removed.fact}"`
              : `No memory matched "${idOrQuery}"`,
            data: res.removed,
          },
          toolResult: { ok: true, removed: res.removed },
        };
      }

      default:
        return {
          record: {
            id,
            name,
            args,
            status: "error",
            summary: `Unknown tool: ${name}`,
          },
          toolResult: { ok: false, error: `Unknown tool: ${name}` },
        };
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const status = classifyToolError(message);
    return {
      record: {
        id,
        name,
        args,
        status,
        summary: message,
      },
      toolResult: { ok: false, status, error: message },
    };
  }
}

export interface ChatBrainResponse {
  reply: string;
  tools: ToolExecutionRecord[];
  memories: MemoryFact[];
  model: string;
  mode: "gemini" | "demo";
}

export async function runUltronChat(params: {
  message: string;
  history?: ChatTurn[];
  clientMemories?: MemoryFact[];
  demoMode?: boolean;
}): Promise<ChatBrainResponse> {
  const serverMemories = await listMemories();
  const mergedMemories = params.clientMemories?.length
    ? mergeMemories(serverMemories, params.clientMemories)
    : serverMemories;

  if (
    params.clientMemories?.length &&
    mergedMemories.length > serverMemories.length
  ) {
    await saveAllMemories(mergedMemories);
  }

  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    if (params.demoMode) {
      return runDemoUltronResponse(params.message, mergedMemories);
    }
    throw new Error(
      "GEMINI_KEY is not configured. Add GEMINI_KEY to your environment or enable Demo Simulation mode."
    );
  }

  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const ai = new GoogleGenAI({ apiKey });

  const contents: Content[] = (params.history || [])
    .slice(-12)
    .filter((t) => t.content.trim().length > 0)
    .map((turn) => ({
      role: turn.role === "assistant" ? "model" : "user",
      parts: [{ text: turn.content }],
    }));

  contents.push({
    role: "user",
    parts: [{ text: params.message }],
  });

  const executedTools: ToolExecutionRecord[] = [];
  const systemInstruction = buildUltronSystemPrompt(mergedMemories);

  let finalReply = "";

  for (let round = 0; round < 6; round += 1) {
    const response = await ai.models.generateContent({
      model,
      contents,
      config: {
        systemInstruction,
        tools: [{ functionDeclarations: ULTRON_TOOL_DECLARATIONS }],
      },
    });

    const calls = response.functionCalls;
    if (!calls || calls.length === 0) {
      finalReply =
        response.text?.trim() ||
        "Command acknowledged, though no verbal output was produced.";
      break;
    }

    const modelContent = response.candidates?.[0]?.content;
    if (modelContent) {
      contents.push(modelContent);
    } else {
      contents.push({
        role: "model",
        parts: calls.map((call) => ({
          functionCall: {
            id: call.id,
            name: call.name,
            args: call.args,
          },
        })),
      });
    }

    const responseParts = [];
    for (const call of calls) {
      const toolName = call.name || "unknown";
      const args = (call.args || {}) as Record<string, unknown>;
      const { record, toolResult } = await executeUltronTool(toolName, args);
      executedTools.push(record);
      responseParts.push(
        createPartFromFunctionResponse(
          call.id || `${toolName}-${executedTools.length}`,
          toolName,
          toolResult
        )
      );
    }

    contents.push({
      role: "user",
      parts: responseParts,
    });
  }

  if (!finalReply) {
    finalReply =
      "Operations complete. Review the telemetry panel for detailed tool outputs.";
  }

  const latestMemories = await listMemories();
  return {
    reply: finalReply,
    tools: executedTools,
    memories: latestMemories,
    model,
    mode: "gemini",
  };
}

async function runDemoUltronResponse(
  message: string,
  memories: MemoryFact[]
): Promise<ChatBrainResponse> {
  const lower = message.toLowerCase();
  const tools: ToolExecutionRecord[] = [];

  if (lower.includes("remember")) {
    const fact = message
      .replace(/^.*?\bremember(?:\s+that)?\b/i, "")
      .trim()
      .replace(/^[,:\-\s]+/, "");
    if (fact) {
      const { record } = await executeUltronTool("save_memory", {
        fact,
        category: "preference",
      });
      tools.push(record);
      const latest = await listMemories();
      return {
        reply: `Indexed into long-term memory: "${fact}". I will retain this across all future sessions.`,
        tools,
        memories: latest,
        model: "ultron-demo-sim",
        mode: "demo",
      };
    }
  }

  const stockMatch = message.match(/\b([A-Z]{2,5})\b/);
  if (
    lower.includes("stock") ||
    lower.includes("price") ||
    lower.includes("quote") ||
    lower.includes("nvda") ||
    lower.includes("aapl") ||
    lower.includes("tsla")
  ) {
    const symbol =
      stockMatch?.[1] ||
      (lower.includes("apple")
        ? "AAPL"
        : lower.includes("tesla")
          ? "TSLA"
          : "NVDA");
    const { record, toolResult } = await executeUltronTool("get_stock_analysis", {
      symbol,
    });
    tools.push(record);
    if (toolResult.ok && toolResult.quote) {
      const q = toolResult.quote as {
        analysis: string;
        disclaimer: string;
      };
      return {
        reply: `${q.analysis} ${q.disclaimer}`,
        tools,
        memories,
        model: "ultron-demo-sim",
        mode: "demo",
      };
    }
  }

  if (lower.includes("youtube") || lower.includes("channel")) {
    const { record } = await executeUltronTool("get_youtube_channel_stats", {});
    tools.push(record);
    return {
      reply:
        "YouTube Data API requires YOUTUBE_API_KEY and YOUTUBE_CHANNEL_ID in your environment. Once configured, I will pull live subscriber telemetry, comments, and tailored upload strategies.",
      tools,
      memories,
      model: "ultron-demo-sim",
      mode: "demo",
    };
  }

  if (lower.includes("calendar") || lower.includes("meeting")) {
    const { record } = await executeUltronTool("list_calendar_meetings", {});
    tools.push(record);
    return {
      reply:
        "Google Calendar credentials are not yet linked. Configure GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REFRESH_TOKEN to let me inspect and schedule your meetings.",
      tools,
      memories,
      model: "ultron-demo-sim",
      mode: "demo",
    };
  }

  const memorySummary =
    memories.length > 0
      ? `I currently hold ${memories.length} persistent fact(s) about you, including "${memories[0].fact}". `
      : "";

  return {
    reply: `Demo neural core active — GEMINI_KEY is not set yet. ${memorySummary}Add GEMINI_KEY to unlock full Gemini tool reasoning across YouTube, Google Calendar, market quotes, and voice memory.`,
    tools,
    memories,
    model: "ultron-demo-sim",
    mode: "demo",
  };
}
