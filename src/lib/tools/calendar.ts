import crypto from "node:crypto";
import type { CalendarMeeting } from "@/lib/types";

const CALENDAR_BASE = "https://www.googleapis.com/calendar/v3";
const OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";

export function isCalendarConfigured(): boolean {
  if (process.env.GOOGLE_CALENDAR_ACCESS_TOKEN) return true;
  if (
    process.env.GOOGLE_CLIENT_ID &&
    process.env.GOOGLE_CLIENT_SECRET &&
    process.env.GOOGLE_REFRESH_TOKEN
  ) {
    return true;
  }
  if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON) return true;
  return false;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

interface ServiceAccountCreds {
  client_email: string;
  private_key: string;
}

function parseServiceAccountJson(raw: string): ServiceAccountCreds {
  const trimmed = raw.trim();
  const jsonStr = trimmed.startsWith("{")
    ? trimmed
    : Buffer.from(trimmed, "base64").toString("utf8");
  const parsed = JSON.parse(jsonStr) as Partial<ServiceAccountCreds>;
  if (!parsed.client_email || !parsed.private_key) {
    throw new Error(
      "GOOGLE_SERVICE_ACCOUNT_JSON must contain client_email and private_key."
    );
  }
  return {
    client_email: parsed.client_email,
    private_key: parsed.private_key.replace(/\\n/g, "\n"),
  };
}

export async function getGoogleCalendarAccessToken(): Promise<string> {
  if (process.env.GOOGLE_CALENDAR_ACCESS_TOKEN) {
    return process.env.GOOGLE_CALENDAR_ACCESS_TOKEN;
  }

  if (
    process.env.GOOGLE_CLIENT_ID &&
    process.env.GOOGLE_CLIENT_SECRET &&
    process.env.GOOGLE_REFRESH_TOKEN
  ) {
    const body = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      refresh_token: process.env.GOOGLE_REFRESH_TOKEN,
      grant_type: "refresh_token",
    });

    const res = await fetch(OAUTH_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      cache: "no-store",
    });
    const data = (await res.json()) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };
    if (!res.ok || !data.access_token) {
      throw new Error(
        data.error_description ||
          data.error ||
          `Failed to refresh Google OAuth token (HTTP ${res.status})`
      );
    }
    return data.access_token;
  }

  if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON) {
    const creds = parseServiceAccountJson(
      process.env.GOOGLE_SERVICE_ACCOUNT_JSON
    );
    const now = Math.floor(Date.now() / 1000);
    const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const claims = base64UrlEncode(
      JSON.stringify({
        iss: creds.client_email,
        scope: "https://www.googleapis.com/auth/calendar",
        aud: OAUTH_TOKEN_URL,
        exp: now + 3600,
        iat: now,
      })
    );
    const signingInput = `${header}.${claims}`;
    const signer = crypto.createSign("RSA-SHA256");
    signer.update(signingInput);
    const signature = base64UrlEncode(signer.sign(creds.private_key));
    const assertion = `${signingInput}.${signature}`;

    const body = new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    });
    const res = await fetch(OAUTH_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      cache: "no-store",
    });
    const data = (await res.json()) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };
    if (!res.ok || !data.access_token) {
      throw new Error(
        data.error_description ||
          data.error ||
          `Service account token exchange failed (HTTP ${res.status})`
      );
    }
    return data.access_token;
  }

  throw new Error(
    "Google Calendar credentials are not configured. Set GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET/GOOGLE_REFRESH_TOKEN, GOOGLE_SERVICE_ACCOUNT_JSON, or GOOGLE_CALENDAR_ACCESS_TOKEN."
  );
}

export async function listCalendarMeetings(options?: {
  timeMin?: string;
  timeMax?: string;
  maxResults?: number;
}): Promise<CalendarMeeting[]> {
  const token = await getGoogleCalendarAccessToken();
  const calendarId = process.env.GOOGLE_CALENDAR_ID || "primary";
  const params = new URLSearchParams({
    singleEvents: "true",
    orderBy: "startTime",
    timeMin: options?.timeMin || new Date().toISOString(),
    maxResults: String(Math.min(Math.max(1, options?.maxResults || 10), 25)),
  });
  if (options?.timeMax) {
    params.set("timeMax", options.timeMax);
  }

  const res = await fetch(
    `${CALENDAR_BASE}/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`,
    {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    }
  );
  const data = (await res.json()) as {
    items?: Array<{
      id: string;
      summary?: string;
      location?: string;
      description?: string;
      htmlLink?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
      attendees?: Array<{ email?: string }>;
    }>;
    error?: { message?: string };
  };

  if (!res.ok) {
    throw new Error(
      data.error?.message || `Google Calendar list failed (HTTP ${res.status})`
    );
  }

  return (data.items || []).map((ev) => ({
    id: ev.id,
    summary: ev.summary || "(Untitled Meeting)",
    start: ev.start?.dateTime || ev.start?.date || "",
    end: ev.end?.dateTime || ev.end?.date || "",
    location: ev.location,
    description: ev.description,
    htmlLink: ev.htmlLink,
    attendees: ev.attendees
      ?.map((a) => a.email)
      .filter((email): email is string => Boolean(email)),
  }));
}

export interface CreateMeetingInput {
  summary: string;
  startTime: string;
  endTime: string;
  description?: string;
  location?: string;
  attendees?: string[];
  timeZone?: string;
}

export async function createCalendarMeeting(
  input: CreateMeetingInput
): Promise<CalendarMeeting> {
  const token = await getGoogleCalendarAccessToken();
  const calendarId = process.env.GOOGLE_CALENDAR_ID || "primary";
  const timeZone =
    input.timeZone || process.env.GOOGLE_CALENDAR_TIMEZONE || "UTC";

  const payload: Record<string, unknown> = {
    summary: input.summary,
    description: input.description,
    location: input.location,
    start: { dateTime: input.startTime, timeZone },
    end: { dateTime: input.endTime, timeZone },
  };
  if (input.attendees && input.attendees.length > 0) {
    payload.attendees = input.attendees.map((email) => ({ email }));
  }

  const res = await fetch(
    `${CALENDAR_BASE}/calendars/${encodeURIComponent(calendarId)}/events`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      cache: "no-store",
    }
  );
  const ev = (await res.json()) as {
    id?: string;
    summary?: string;
    location?: string;
    description?: string;
    htmlLink?: string;
    start?: { dateTime?: string; date?: string };
    end?: { dateTime?: string; date?: string };
    attendees?: Array<{ email?: string }>;
    error?: { message?: string };
  };

  if (!res.ok || !ev.id) {
    throw new Error(
      ev.error?.message || `Google Calendar create failed (HTTP ${res.status})`
    );
  }

  return {
    id: ev.id,
    summary: ev.summary || input.summary,
    start: ev.start?.dateTime || ev.start?.date || input.startTime,
    end: ev.end?.dateTime || ev.end?.date || input.endTime,
    location: ev.location,
    description: ev.description,
    htmlLink: ev.htmlLink,
    attendees: ev.attendees
      ?.map((a) => a.email)
      .filter((email): email is string => Boolean(email)),
  };
}
