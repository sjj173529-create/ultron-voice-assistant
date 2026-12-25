import { promises as fs } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type {
  MemoryCategory,
  MemoryFact,
  MemoryFileSchema,
} from "@/lib/types";

const DEFAULT_MEMORY_FILE = path.join(process.cwd(), "data", "memory.json");
const TMP_MEMORY_FILE = path.join("/tmp", "ultron-memory.json");
const UPSTASH_KEY = "ultron:memories:v1";

function isUpstashConfigured(): boolean {
  return Boolean(
    process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
  );
}

export function getMemoryBackend(): "json" | "tmp" | "upstash" {
  if (isUpstashConfigured()) return "upstash";
  if (process.env.VERCEL === "1" && !process.env.ULTRON_MEMORY_PATH) {
    return "tmp";
  }
  return "json";
}

function resolveMemoryFilePath(): string {
  if (process.env.ULTRON_MEMORY_PATH) {
    return path.resolve(process.env.ULTRON_MEMORY_PATH);
  }
  if (process.env.VERCEL === "1") {
    return TMP_MEMORY_FILE;
  }
  return DEFAULT_MEMORY_FILE;
}

async function readUpstashMemories(): Promise<MemoryFact[]> {
  const url = process.env.UPSTASH_REDIS_REST_URL!.replace(/\/$/, "");
  const token = process.env.UPSTASH_REDIS_REST_TOKEN!;
  const res = await fetch(`${url}/get/${encodeURIComponent(UPSTASH_KEY)}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Upstash read failed with HTTP ${res.status}`);
  }
  const payload = (await res.json()) as { result?: string | null };
  if (!payload.result) return [];
  const parsed = JSON.parse(payload.result) as MemoryFileSchema | MemoryFact[];
  return Array.isArray(parsed) ? parsed : parsed.memories ?? [];
}

async function writeUpstashMemories(memories: MemoryFact[]): Promise<void> {
  const url = process.env.UPSTASH_REDIS_REST_URL!.replace(/\/$/, "");
  const token = process.env.UPSTASH_REDIS_REST_TOKEN!;
  const doc: MemoryFileSchema = {
    version: 1,
    updatedAt: new Date().toISOString(),
    memories,
  };
  const res = await fetch(`${url}/set/${encodeURIComponent(UPSTASH_KEY)}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(JSON.stringify(doc)),
  });
  if (!res.ok) {
    throw new Error(`Upstash write failed with HTTP ${res.status}`);
  }
}

async function readFileMemories(): Promise<MemoryFact[]> {
  const primaryPath = resolveMemoryFilePath();
  for (const candidate of [primaryPath, DEFAULT_MEMORY_FILE, TMP_MEMORY_FILE]) {
    try {
      const raw = await fs.readFile(/*turbopackIgnore: true*/ candidate, "utf8");
      const parsed = JSON.parse(raw) as MemoryFileSchema | MemoryFact[];
      if (Array.isArray(parsed)) return parsed;
      if (Array.isArray(parsed.memories)) return parsed.memories;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      if (code === "ENOENT") continue;
    }
  }
  return [];
}

async function writeFileMemories(memories: MemoryFact[]): Promise<void> {
  const doc: MemoryFileSchema = {
    version: 1,
    updatedAt: new Date().toISOString(),
    memories,
  };
  const serialized = JSON.stringify(doc, null, 2) + "\n";
  const target = resolveMemoryFilePath();
  try {
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(/*turbopackIgnore: true*/ target, serialized, "utf8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (
      target !== TMP_MEMORY_FILE &&
      (code === "EROFS" || code === "EACCES" || code === "EPERM")
    ) {
      await fs.writeFile(
        /*turbopackIgnore: true*/ TMP_MEMORY_FILE,
        serialized,
        "utf8"
      );
      return;
    }
    throw error;
  }
}

export async function listMemories(): Promise<MemoryFact[]> {
  if (isUpstashConfigured()) {
    return readUpstashMemories();
  }
  return readFileMemories();
}

export async function saveAllMemories(memories: MemoryFact[]): Promise<void> {
  if (isUpstashConfigured()) {
    await writeUpstashMemories(memories);
    return;
  }
  await writeFileMemories(memories);
}

export function normalizeFact(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

export async function addMemory(
  fact: string,
  category: MemoryCategory = "general",
  source: "user" | "assistant" = "assistant"
): Promise<{ memory: MemoryFact; created: boolean; memories: MemoryFact[] }> {
  const cleaned = fact.trim().replace(/\s+/g, " ");
  if (!cleaned) {
    throw new Error("Memory fact cannot be empty.");
  }

  const memories = await listMemories();
  const normalized = normalizeFact(cleaned);
  const existingIndex = memories.findIndex(
    (m) => normalizeFact(m.fact) === normalized
  );
  const now = new Date().toISOString();

  if (existingIndex >= 0) {
    const updated: MemoryFact = {
      ...memories[existingIndex],
      fact: cleaned,
      category,
      updatedAt: now,
    };
    const next = [...memories];
    next[existingIndex] = updated;
    await saveAllMemories(next);
    return { memory: updated, created: false, memories: next };
  }

  const entry: MemoryFact = {
    id: crypto.randomUUID(),
    fact: cleaned,
    category,
    createdAt: now,
    updatedAt: now,
    source,
  };
  const next = [entry, ...memories];
  await saveAllMemories(next);
  return { memory: entry, created: true, memories: next };
}

export async function deleteMemory(
  idOrQuery: string
): Promise<{ removed: MemoryFact | null; memories: MemoryFact[] }> {
  const query = idOrQuery.trim();
  if (!query) {
    return { removed: null, memories: await listMemories() };
  }

  const memories = await listMemories();
  let index = memories.findIndex((m) => m.id === query);
  if (index === -1) {
    const lower = query.toLowerCase();
    index = memories.findIndex((m) => m.fact.toLowerCase().includes(lower));
  }

  if (index === -1) {
    return { removed: null, memories };
  }

  const removed = memories[index];
  const next = memories.filter((_, i) => i !== index);
  await saveAllMemories(next);
  return { removed, memories: next };
}

export function mergeMemories(
  primary: MemoryFact[],
  secondary: MemoryFact[]
): MemoryFact[] {
  const map = new Map<string, MemoryFact>();
  for (const item of [...secondary, ...primary]) {
    if (!item?.fact) continue;
    const key = normalizeFact(item.fact);
    const existing = map.get(key);
    if (!existing || item.updatedAt > existing.updatedAt) {
      map.set(key, item);
    }
  }
  return Array.from(map.values()).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt)
  );
}

export function formatMemoriesForPrompt(memories: MemoryFact[]): string {
  if (!memories.length) {
    return "No long-term facts stored about the user yet.";
  }
  return memories
    .map((m) => `- [${m.category}] ${m.fact} (id: ${m.id})`)
    .join("\n");
}
