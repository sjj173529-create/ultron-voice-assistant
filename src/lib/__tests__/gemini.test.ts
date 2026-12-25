import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildUltronSystemPrompt,
  executeUltronTool,
  runUltronChat,
} from "@/lib/gemini";

describe("Ultron Gemini brain & tool orchestration", () => {
  let tempDir = "";

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "ultron-brain-test-"));
    process.env.ULTRON_MEMORY_PATH = path.join(tempDir, "memory.json");
  });

  afterEach(async () => {
    delete process.env.ULTRON_MEMORY_PATH;
    delete process.env.GEMINI_KEY;
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  it("injects long-term memories into the system prompt", () => {
    const prompt = buildUltronSystemPrompt([
      {
        id: "m1",
        fact: "Operator is building an AI robotics company",
        category: "profile",
        createdAt: "2026-12-01T00:00:00Z",
        updatedAt: "2026-12-01T00:00:00Z",
      },
    ]);
    expect(prompt).toContain("Operator is building an AI robotics company");
    expect(prompt).toContain("ULTRON");
  });

  it("classifies missing credentials cleanly in executeUltronTool", async () => {
    const res = await executeUltronTool("get_youtube_channel_stats", {});
    expect(res.record.status).toBe("needs_config");
    expect(res.toolResult.ok).toBe(false);
  });

  it("persists memory facts in demo simulation and recalls them", async () => {
    const first = await runUltronChat({
      message: "Remember that I film YouTube videos every Sunday",
      demoMode: true,
    });
    expect(first.mode).toBe("demo");
    expect(first.memories).toHaveLength(1);
    expect(first.memories[0]?.fact).toContain("film YouTube videos every Sunday");

    const second = await runUltronChat({
      message: "Status report",
      demoMode: true,
    });
    expect(second.reply).toContain("film YouTube videos every Sunday");
  });
});
