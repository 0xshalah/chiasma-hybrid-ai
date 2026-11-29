/**
 * Friction scorer - uses on-device LanguageModel when available to score
 * developer stuckness in [0, 1] with a short human reason, falling back to
 * a deterministic weighted heuristic whenever the model is absent or fails.
 */

import { scrubPII } from "./pii-scrubber.js";
import type { DeviceCapability } from "./types.js";

export interface FrictionSignals {
  revisions: number;
  idleMs: number;
  contextSwitches: number;
  tail: string;
}

export interface FrictionAssessment {
  value: number;
  reason: string;
  source: "on-device" | "heuristic";
}

interface LanguageModelSessionLike {
  prompt(input: string, options?: { signal?: AbortSignal }): Promise<string>;
  destroy?: () => void;
}

interface LanguageModelAPILike {
  availability(options?: Record<string, unknown>): Promise<string>;
  create(options?: Record<string, unknown>): Promise<LanguageModelSessionLike>;
}

const SYSTEM_PROMPT =
  "You score developer friction from 0.00 (smooth flow) to 1.00 (genuinely stuck). " +
  "Return ONLY valid JSON: {\"value\": number, \"reason\": \"<=12 words\"}.";

function clamp01(n: number): number {
  return Math.round(Math.min(1, Math.max(0, n)) * 100) / 100;
}

export function heuristicFriction(s: FrictionSignals): FrictionAssessment {
  const revScore = Math.min(1, Math.max(0, s.revisions) * 0.12);
  const idleScore = Math.min(1, Math.max(0, s.idleMs) / 60_000);
  const switchScore = Math.min(1, Math.max(0, s.contextSwitches) * 0.15);
  const value = clamp01(revScore * 0.45 + idleScore * 0.35 + switchScore * 0.2);

  let reason = "Steady coding flow";
  if (value >= 0.75) {
    reason = `High friction: ${s.revisions} revisions and ${Math.round(s.idleMs / 1000)}s idle`;
  } else if (value >= 0.4) {
    reason = `Moderate edits (${s.revisions} revisions, ${s.contextSwitches} switches)`;
  }
  return { value, reason, source: "heuristic" };
}

export async function scoreFriction(
  s: FrictionSignals,
  opts?: { device?: DeviceCapability; timeoutMs?: number },
): Promise<FrictionAssessment> {
  const fallback = heuristicFriction(s);
  if (opts?.device && !opts.device.hasNano) {
    return fallback;
  }

  const api = (globalThis as unknown as { LanguageModel?: LanguageModelAPILike }).LanguageModel;
  if (!api || typeof api.create !== "function") {
    return fallback;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts?.timeoutMs ?? 20_000);
  let session: LanguageModelSessionLike | null = null;

  try {
    if (typeof api.availability === "function") {
      const avail = await api.availability();
      if (avail !== "available") return fallback;
    }

    // Pass both temperature and topK together per Chrome Prompt API spec
    session = await api.create({
      initialPrompts: [{ role: "system", content: SYSTEM_PROMPT }],
      temperature: 0.2,
      topK: 3,
      signal: controller.signal,
    });

    const safeTail = scrubPII(s.tail).redacted.slice(-400);
    const userPrompt = JSON.stringify({
      revisions: s.revisions,
      idleSeconds: Math.round(s.idleMs / 1000),
      contextSwitches: s.contextSwitches,
      tail: safeTail,
    });

    const raw = await session.prompt(userPrompt, { signal: controller.signal });
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return fallback;

    const parsed = JSON.parse(jsonMatch[0]) as { value?: unknown; reason?: unknown };
    const num = typeof parsed.value === "number" ? parsed.value : Number(parsed.value);
    if (!Number.isFinite(num)) return fallback;

    const reason =
      typeof parsed.reason === "string" && parsed.reason.trim().length > 0
        ? scrubPII(parsed.reason.trim()).redacted.split(/\s+/).slice(0, 12).join(" ")
        : fallback.reason;

    return {
      value: clamp01(num),
      reason,
      source: "on-device",
    };
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
    try {
      session?.destroy?.();
    } catch {
      // ignore
    }
  }
}
