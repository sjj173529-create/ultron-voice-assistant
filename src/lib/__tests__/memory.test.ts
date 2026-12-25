import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  addMemory,
  deleteMemory,
  formatMemoriesForPrompt,
  listMemories,
  mergeMemories,
} from "@/lib/memory";

describe("Long-term memory store", () => {
  let tempDir = "";
  let tempFile = "";

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "ultron-mem-test-"));
    tempFile = path.join(tempDir, "memory.json");
    process.env.ULTRON_MEMORY_PATH = tempFile;
  });

  afterEach(async () => {
    delete process.env.ULTRON_MEMORY_PATH;
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  it("adds, lists, deduplicates, and deletes memory facts", async () => {
    expect(await listMemories()).toEqual([]);

    const first = await addMemory(
      "My YouTube channel focuses on AI engineering",
      "project",
      "user"
    );
    expect(first.created).toBe(true);
    expect(first.memories).toHaveLength(1);

    // Duplicate fact with whitespace/case differences updates in place
    const dup = await addMemory(
      "my youtube channel focuses on ai engineering",
      "profile",
      "assistant"
    );
    expect(dup.created).toBe(false);
    expect(dup.memories).toHaveLength(1);
    expect(dup.memory.category).toBe("profile");

    await addMemory("Prefer meetings after 10 AM", "schedule", "user");
    const all = await listMemories();
    expect(all).toHaveLength(2);

    const promptBlock = formatMemoriesForPrompt(all);
    expect(promptBlock).toContain("[schedule] Prefer meetings after 10 AM");
    expect(promptBlock).toContain("[profile]");

    const del = await deleteMemory("meetings after 10 AM");
    expect(del.removed?.fact).toBe("Prefer meetings after 10 AM");
    expect(await listMemories()).toHaveLength(1);
  });

  it("merges client and server memories without duplicates", () => {
    const older = [
      {
        id: "1",
        fact: "Likes dark red UI",
        category: "preference" as const,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ];
    const newer = [
      {
        id: "2",
        fact: "likes dark red ui",
        category: "preference" as const,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-02-01T00:00:00.000Z",
      },
      {
        id: "3",
        fact: "Tracks NVDA stock",
        category: "finance" as const,
        createdAt: "2026-02-01T00:00:00.000Z",
        updatedAt: "2026-02-01T00:00:00.000Z",
      },
    ];

    const merged = mergeMemories(older, newer);
    expect(merged).toHaveLength(2);
    expect(merged.find((m) => m.id === "2")).toBeDefined();
    expect(merged.find((m) => m.id === "3")).toBeDefined();
  });
});
