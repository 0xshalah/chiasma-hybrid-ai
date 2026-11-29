/**
 * SynthesisCard - hybrid synthesis result + verified inferenceSource badge + escalate button.
 */

import type { SynthesisMeta } from "../../shared/messages";

function formatLatency(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`;
}

export function SynthesisCard({
  synthesis,
  meta,
  loading,
  error,
  onEscalate,
  routing,
}: {
  synthesis: string | null;
  meta?: SynthesisMeta | null;
  loading: boolean;
  error: string | null;
  onEscalate: () => void;
  routing: { hemisphere: string } | null;
}) {
  const canEscalate = routing?.hemisphere === "system2";
  const isOnDevice = meta?.inferenceSource === "ON_DEVICE";
  const isCloud = meta?.inferenceSource === "IN_CLOUD";

  const badgeLabel = !meta
    ? null
    : isOnDevice
      ? `ON-DEVICE Â· ${formatLatency(meta.latencyMs)}`
      : isCloud
        ? `CLOUD Â· ${formatLatency(meta.latencyMs)}`
        : "UNVERIFIED";

  const badgeStyle = isOnDevice
    ? {
        background: "var(--c-system1-soft)",
        color: "var(--c-system1-ink)",
        border: "1px solid rgba(61, 90, 69, 0.35)",
      }
    : isCloud
      ? {
          background: "var(--c-system2-soft)",
          color: "var(--c-system2-ink)",
          border: "1px solid rgba(217, 93, 57, 0.35)",
        }
      : {
          background: "rgba(148, 163, 184, 0.12)",
          color: "var(--c-ink-muted)",
          border: "1px solid rgba(148, 163, 184, 0.25)",
        };

  return (
    <div className="card">
      <div className="card-label">
        Hybrid synthesis
        {badgeLabel ? (
          <span
            style={{
              fontSize: "9px",
              padding: "2px 6px",
              borderRadius: "var(--r-pill)",
              fontWeight: 600,
              fontFamily: "var(--font-mono)",
              ...badgeStyle,
            }}
          >
            {badgeLabel}
          </span>
        ) : canEscalate ? (
          <span
            style={{
              fontSize: "9px",
              background: "var(--c-system2-soft)",
              color: "var(--c-system2-ink)",
              padding: "2px 6px",
              borderRadius: "var(--r-pill)",
              border: "1px solid rgba(249, 115, 22, 0.25)",
              fontWeight: 600,
            }}
          >
            threshold exceeded
          </span>
        ) : null}
      </div>

      {loading && (
        <div className="synthesis-loading">
          <span className="spinner" aria-hidden="true" /> Querying hybrid model...
        </div>
      )}

      {error && !loading && (
        <div className="synthesis-error" role="alert">{error}</div>
      )}

      {synthesis && !loading && !error && (
        <>
          <div className="synthesis-text">{synthesis}</div>
          {meta?.whyCloud && (
            <div
              style={{
                fontSize: "10px",
                color: "var(--c-ink-muted)",
                marginTop: "6px",
                fontFamily: "var(--font-mono)",
              }}
            >
              Why cloud? {meta.whyCloud}
            </div>
          )}
        </>
      )}

      {!synthesis && !loading && !error && (
        <div className="card-empty" style={{ marginBottom: "10px" }}>
          {canEscalate
            ? "Friction exceeded threshold. Escalate to cloud for deeper synthesis."
            : "Friction below threshold. System 1 keeps context local."}
        </div>
      )}

      <button
        className="escalate-btn"
        onClick={onEscalate}
        disabled={loading}
        aria-label="Escalate to cloud reasoning"
      >
        {loading ? "Querying..." : "Escalate to Cloud"}
      </button>

      <p
        style={{
          fontSize: "9px",
          color: "var(--c-ink-muted)",
          textAlign: "center",
          marginTop: "6px",
        }}
      >
        Only the sanitized under-300-token packet is sent.
      </p>
    </div>
  );
}
