/**
 * On-device Gemini Nano capability probe and micro-benchmark.
 *
 * Rules:
 * - Passes identical options to LanguageModel.availability() and LanguageModel.create().
 * - Never auto-downloads on page load; exposes triggerModelDownload() for explicit user clicks.
 * - Caps benchmark runs at 20s via AbortSignal.
 */

export type CapabilityAvailability =
  | "unavailable"
  | "downloadable"
  | "downloading"
  | "available"
  | "unknown";

export interface ModelParamsReport {
  defaultTopK: number;
  maxTopK: number;
  defaultTemperature: number;
  maxTemperature: number;
}

export interface MeasuredBenchmark {
  runs: number;
  p50Ms: number;
  p95Ms: number;
  tokensPerSec: number;
}

export interface CapabilityReport {
  apiPresent: boolean;
  availability: CapabilityAvailability;
  reason?: string;
  modelParams?: ModelParamsReport;
  measured?: MeasuredBenchmark;
  checkedAt: string;
}

interface LanguageModelSessionLike {
  prompt(input: string, options?: { signal?: AbortSignal }): Promise<string>;
  destroy?: () => void;
}

interface LanguageModelAPILike {
  availability(options?: Record<string, unknown>): Promise<CapabilityAvailability>;
  create(options?: Record<string, unknown>): Promise<LanguageModelSessionLike>;
  params?: () => Promise<ModelParamsReport>;
}

export const PROBE_MODEL_OPTIONS: Record<string, unknown> = {
  expectedInputs: [{ type: "text" }],
  expectedOutputs: [{ type: "text" }],
};

const BENCH_PROMPT =
  "Summarize this TypeScript privacy rule in one concise sentence: redact Stripe keys, AWS keys, JWTs, emails, and credit cards locally before any network request leaves the device.";

function getAPI(): LanguageModelAPILike | null {
  const g = globalThis as unknown as { LanguageModel?: LanguageModelAPILike };
  if (g.LanguageModel && typeof g.LanguageModel.availability === "function") {
    return g.LanguageModel;
  }
  return null;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]);
}

function mapReason(availability: CapabilityAvailability): string | undefined {
  switch (availability) {
    case "available":
      return undefined;
    case "downloadable":
      return "Model weights not downloaded yet. Click Download model to start.";
    case "downloading":
      return "On-device model download is in progress.";
    case "unavailable":
      return "Device or browser did not meet Chrome Prompt API hardware/flag requirements.";
    default:
      return "Unable to determine on-device model availability.";
  }
}

export async function probeCapability(opts?: {
  runBenchmark?: boolean;
  timeoutMs?: number;
}): Promise<CapabilityReport> {
  const checkedAt = new Date().toISOString();
  const api = getAPI();

  if (!api) {
    return {
      apiPresent: false,
      availability: "unavailable",
      reason: "Chrome Prompt API (LanguageModel) is not exposed in this browser context.",
      checkedAt,
    };
  }

  let availability: CapabilityAvailability = "unknown";
  try {
    availability = await api.availability(PROBE_MODEL_OPTIONS);
  } catch {
    return {
      apiPresent: true,
      availability: "unknown",
      reason: "LanguageModel.availability() threw an error.",
      checkedAt,
    };
  }

  let modelParams: ModelParamsReport | undefined;
  if (typeof api.params === "function") {
    try {
      modelParams = await api.params();
    } catch {
      // params() is optional across Chrome channels
    }
  }

  let measured: MeasuredBenchmark | undefined;
  if (opts?.runBenchmark && availability === "available") {
    const timeoutMs = opts.timeoutMs ?? 20_000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let session: LanguageModelSessionLike | null = null;

    try {
      session = await api.create({ ...PROBE_MODEL_OPTIONS, signal: controller.signal });
      const warmTimes: number[] = [];
      let totalTokens = 0;
      let totalSec = 0;

      // 3 runs total; discard run 0 (cold start)
      for (let i = 0; i < 3; i++) {
        if (controller.signal.aborted) break;
        const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
        const out = await session.prompt(BENCH_PROMPT, { signal: controller.signal });
        const elapsed = Math.max(1, (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0);
        if (i > 0) {
          warmTimes.push(elapsed);
          totalTokens += Math.max(1, Math.ceil(out.length / 4));
          totalSec += elapsed / 1000;
        }
      }

      if (warmTimes.length > 0) {
        const sorted = [...warmTimes].sort((a, b) => a - b);
        measured = {
          runs: warmTimes.length,
          p50Ms: percentile(sorted, 50),
          p95Ms: percentile(sorted, 95),
          tokensPerSec: totalSec > 0 ? Math.round((totalTokens / totalSec) * 10) / 10 : 0,
        };
      }
    } catch {
      // Keep measured undefined if aborted or failed
    } finally {
      clearTimeout(timer);
      try {
        session?.destroy?.();
      } catch {
        // ignore cleanup
      }
    }
  }

  return {
    apiPresent: true,
    availability,
    reason: mapReason(availability),
    modelParams,
    measured,
    checkedAt,
  };
}

/**
 * Explicit user-activation download trigger when availability === "downloadable".
 */
export async function triggerModelDownload(
  onProgress?: (pct: number) => void,
): Promise<CapabilityReport> {
  const api = getAPI();
  if (!api) return probeCapability();

  let session: LanguageModelSessionLike | null = null;
  try {
    session = await api.create({
      ...PROBE_MODEL_OPTIONS,
      monitor(m: EventTarget) {
        m.addEventListener("downloadprogress", (e: Event) => {
          const loaded = (e as unknown as { loaded?: number }).loaded;
          if (typeof loaded === "number" && onProgress) {
            onProgress(Math.round(loaded * 100));
          }
        });
      },
    });
  } catch {
    // Fall through to report current status
  } finally {
    try {
      session?.destroy?.();
    } catch {
      // ignore
    }
  }
  return probeCapability();
}
