const WAKE_REGEX =
  /\b(?:hey|okay|ok|hi|a)?\s*,?\s*ultron\b[:,\s-]*(.*)$/i;

export interface WakeDetectionResult {
  matched: boolean;
  command: string;
}

/**
 * Checks whether a spoken transcript contains the wake phrase ("Hey Ultron" or "Ultron")
 * and extracts any trailing command spoken in the same phrase.
 */
export function detectWakePhrase(transcript: string): WakeDetectionResult {
  const cleaned = transcript.trim();
  if (!cleaned) {
    return { matched: false, command: "" };
  }

  const match = cleaned.match(WAKE_REGEX);
  if (!match) {
    return { matched: false, command: "" };
  }

  const command = (match[1] || "").trim();
  return { matched: true, command };
}
