/**
 * Error copy for AI/App Check failures.
 *
 * The Firebase AI SDK throws long messages that embed endpoints and request
 * details. Those are useful in a terminal, harmful in a judging demo: they
 * leak infrastructure noise and read like a crash. This maps the known shapes
 * to one sentence a judge can act on, and never invents a success state.
 */

export type AiErrorKind =
  | "app-check"
  | "unauthorised"
  | "forbidden"
  | "quota"
  | "offline"
  | "unknown";

export interface AiErrorInfo {
  kind: AiErrorKind;
  message: string;
}

export function explainAiError(err: unknown): AiErrorInfo {
  const raw = (err instanceof Error ? err.message : String(err ?? "")).trim();
  const m = raw.toLowerCase();

  if (/app check token is invalid|appcheck|app-check/.test(m)) {
    return {
      kind: "app-check",
      message:
        "Cloud synthesis is blocked: this build has no verified App Check token. Local scrubbing and distillation still work.",
    };
  }
  if (/\b429\b|quota|rate.?limit/.test(m)) {
    return { kind: "quota", message: "Cloud quota reached. System 1 still works offline; retry in a minute." };
  }
  if (/\b403\b|permission_denied|not authorised|not authorized/.test(m)) {
    return { kind: "forbidden", message: "Cloud request refused (403). This client is not authorised for the project." };
  }
  if (/\b401\b|unauthenticated/.test(m)) {
    return { kind: "unauthorised", message: "Cloud request rejected (401). The App Check token for this build is not valid." };
  }
  if (/network|offline|failed to fetch|err_internet|timeout|timed out/.test(m)) {
    return { kind: "offline", message: "Could not reach the cloud. Local scrubbing and distillation are unaffected." };
  }
  const firstLine = raw.split("\n")[0].replace(/https?:\/\/\S+/g, "[endpoint]").slice(0, 160);
  return { kind: "unknown", message: firstLine || "Cloud synthesis failed." };
}

export function humanizeAiError(err: unknown): string {
  return explainAiError(err).message;
}
