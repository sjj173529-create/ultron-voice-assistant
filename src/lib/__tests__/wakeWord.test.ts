import { describe, expect, it } from "vitest";
import { detectWakePhrase } from "@/lib/wakeWord";

describe("detectWakePhrase", () => {
  it("matches bare wake phrase", () => {
    expect(detectWakePhrase("Hey Ultron")).toEqual({
      matched: true,
      command: "",
    });
    expect(detectWakePhrase("okay ultron")).toEqual({
      matched: true,
      command: "",
    });
  });

  it("extracts trailing command after wake phrase", () => {
    expect(
      detectWakePhrase("Hey Ultron, what are my meetings today?")
    ).toEqual({
      matched: true,
      command: "what are my meetings today?",
    });

    expect(detectWakePhrase("Ultron: analyze NVDA stock")).toEqual({
      matched: true,
      command: "analyze NVDA stock",
    });
  });

  it("does not trigger on unrelated phrases", () => {
    expect(detectWakePhrase("Check my calendar for tomorrow")).toEqual({
      matched: false,
      command: "",
    });
    expect(detectWakePhrase("")).toEqual({
      matched: false,
      command: "",
    });
  });
});
