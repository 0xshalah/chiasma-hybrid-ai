/**
 * Column 2 - Chrome Side Panel (360px).
 * Shows Device capability probe, live PII Scrubber feed, Distilled Context Card,
 * and System 2 Synthesis drawer.
 */

import { useEffect, useState } from "react";
import {
  probeCapability,
  triggerModelDownload,
  type CapabilityReport,
} from "@chiasma/shared-core";
import { useSandbox } from "./sandbox-context.tsx";
import { StagePill, deriveStage } from "./StagePill.tsx";

export function SidePanel() {
  const { state } = useSandbox();
  const [capability, setCapability] = useState<CapabilityReport | null>(null);
  const [probing, setProbing] = useState(false);
  const [downloadPct, setDownloadPct] = useState<number | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    probeCapability({ runBenchmark: false })
      .then((report) => {
        if (!cancelled) setCapability(report);
      })
      .catch((err) => {
        if (!cancelled) setProbeError(err instanceof Error ? err.message : "Capability probe failed");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleBenchmark = async () => {
    setProbing(true);
    setProbeError(null);
    try {
      const report = await probeCapability({ runBenchmark: true });
      setCapability(report);
    } catch (err) {
      setProbeError(err instanceof Error ? err.message : "Benchmark failed");
    } finally {
      setProbing(false);
    }
  };

  const handleDownload = async () => {
    setProbing(true);
    setProbeError(null);
    setDownloadPct(0);
    try {
      const report = await triggerModelDownload((pct) => setDownloadPct(pct));
      setCapability(report);
    } catch (err) {
      setProbeError(err instanceof Error ? err.message : "Model download failed");
    } finally {
      setProbing(false);
      setDownloadPct(null);
    }
  };

  const isSystem2 = state.routing?.hemisphere === "system2";
  const stage = deriveStage(
    state.scrubResult.hasPII,
    !!state.contextPacket,
    state.routing,
    isSystem2,
  );

  const dotColor =
    capability?.availability === "available"
      ? "var(--c-system1)"
      : capability?.availability === "downloadable" || capability?.availability === "downloading"
        ? "#c27803"
        : "var(--c-system2)";

  return (
    <div
      style={{
        background: "var(--c-canvas)",
        border: "2px solid var(--c-ink)",
        borderRadius: "var(--r-lg)",
        padding: "var(--panel-pad)",
        display: "flex",
        flexDirection: "column",
        gap: "var(--panel-gap)",
        minHeight: "420px",
      }}
    >
      <div className="frame-chrome">Chrome Side Panel Â· 360px</div>

      {/* Compact Device Capability row (P3) */}
      <div
        style={{
          background: "var(--c-surface)",
          border: "1px solid var(--c-hairline)",
          borderRadius: "var(--r-sm)",
          padding: "8px 10px",
          display: "flex",
          flexDirection: "column",
          gap: "4px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "11px", fontWeight: 600 }}>
            <span
              aria-hidden="true"
              style={{
                width: "8px",
                height: "8px",
                borderRadius: "50%",
                background: dotColor,
                display: "inline-block",
              }}
            />
            <span>Device capability:</span>
            <span style={{ fontFamily: "var(--font-mono)", color: dotColor }}>
              {capability?.availability ?? "checking..."}
            </span>
          </div>
          <div style={{ display: "flex", gap: "4px" }}>
            {capability?.availability === "downloadable" && (
              <button
                type="button"
                onClick={() => { void handleDownload(); }}
                disabled={probing}
                style={{
                  fontSize: "10px",
                  fontFamily: "var(--font-mono)",
                  padding: "2px 6px",
                  borderRadius: "var(--r-xs)",
                  border: "1px solid var(--c-system1)",
                  background: "var(--c-system1-soft)",
                  color: "var(--c-system1)",
                  cursor: "pointer",
                }}
              >
                {downloadPct !== null ? `Downloading ${downloadPct}%` : "Download model"}
              </button>
            )}
            <button
              type="button"
              onClick={() => { void handleBenchmark(); }}
              disabled={probing}
              style={{
                fontSize: "10px",
                fontFamily: "var(--font-mono)",
                padding: "2px 6px",
                borderRadius: "var(--r-xs)",
                border: "1px solid var(--c-hairline)",
                background: "var(--c-surface-raised)",
                color: "var(--c-ink)",
                cursor: "pointer",
              }}
            >
              {probing ? "Probing..." : capability?.availability === "available" ? "Benchmark" : "Probe"}
            </button>
          </div>
        </div>

        {capability?.measured && (
          <div style={{ fontSize: "10px", fontFamily: "var(--font-mono)", color: "var(--c-system1)" }}>
            p50: {capability.measured.p50Ms} ms Â· p95: {capability.measured.p95Ms} ms Â· {capability.measured.tokensPerSec} tok/s
          </div>
        )}

        {capability?.availability === "unavailable" && (
          <div style={{ fontSize: "10px", color: "var(--c-ink-muted)", lineHeight: 1.35 }}>
            {capability.reason} Enable{" "}
            <code style={{ fontFamily: "var(--font-mono)", fontSize: "9px" }}>
              chrome://flags/#prompt-api-for-gemini-nano-multimodal-input
            </code>{" "}
            on Chrome 139+ desktop.
          </div>
        )}

        {probeError && (
          <div role="alert" style={{ fontSize: "10px", color: "var(--c-system2)", fontFamily: "var(--font-mono)" }}>
            {probeError}
          </div>
        )}
      </div>

      {/* Status header */}
      <div style={{ display: "flex", alignItems: "center", gap: "var(--sp-sm)" }}>
        <StagePill stage={stage} />
        {state.scrubResult.hasPII && (
          <span className="redacted-badge">PII DETECTED</span>
        )}
      </div>

      {/* PII Scrubber Feed */}
      <div>
        <div
          style={{
            fontSize: "var(--fs-ui-sm)",
            fontWeight: 600,
            color: "var(--c-ink-muted)",
            marginBottom: "var(--sp-xs)",
          }}
        >
          PII Scrubber Feed
        </div>
        <div
          className="code-block"
          style={{ minHeight: "80px", maxHeight: "120px", overflow: "auto" }}
        >
          {renderRedactedText(state.scrubResult.redacted)}
        </div>
        {state.scrubResult.matches.length > 0 && (
          <div
            style={{
              marginTop: "var(--sp-xs)",
              fontSize: "var(--fs-micro)",
              fontFamily: "var(--font-mono)",
              color: "var(--c-system2)",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {state.scrubResult.matches.length} redaction{state.scrubResult.matches.length !== 1 ? "s" : ""}:{" "}
            {state.scrubResult.matches.map((m) => m.type).join(", ")}
          </div>
        )}
      </div>

      {/* Distilled Context Card */}
      {state.contextPacket && (
        <div className="card card-system1" style={{ padding: "var(--sp-md)" }}>
          <div
            style={{
              fontSize: "var(--fs-ui-sm)",
              fontWeight: 600,
              color: "var(--c-system1)",
              marginBottom: "var(--sp-xs)",
            }}
          >
            Distilled Context Packet
          </div>
          <p style={{ fontSize: "var(--fs-body)", lineHeight: "var(--lh-body)", marginBottom: "var(--sp-sm)" }}>
            {state.contextPacket.summary}
          </p>
          {state.contextPacket.entities.length > 0 && (
            <div style={{ display: "flex", gap: "var(--sp-xxs)", flexWrap: "wrap" }}>
              {state.contextPacket.entities.slice(0, 6).map((e, i) => (
                <span
                  key={i}
                  style={{
                    fontSize: "var(--fs-micro)",
                    fontFamily: "var(--font-mono)",
                    background: "var(--c-surface)",
                    border: "1px solid var(--c-hairline)",
                    borderRadius: "var(--r-xs)",
                    padding: "1px 4px",
                    color: "var(--c-system1-ink)",
                  }}
                >
                  {e}
                </span>
              ))}
            </div>
          )}
          <div
            style={{
              marginTop: "var(--sp-sm)",
              fontSize: "var(--fs-micro)",
              fontFamily: "var(--font-mono)",
              color: "var(--c-ink-muted)",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {state.contextPacket.tokenCount} / 300 tokens Â· {state.contextPacket.source}
          </div>
        </div>
      )}

      {/* System 2 Synthesis (only when escalated) */}
      {isSystem2 && (
        <div className="card card-system2" style={{ padding: "var(--sp-md)" }}>
          <div
            style={{
              fontSize: "var(--fs-ui-sm)",
              fontWeight: 600,
              color: "var(--c-system2)",
              marginBottom: "var(--sp-xs)",
            }}
          >
            System 2 Synthesis
          </div>
          <p style={{ fontSize: "var(--fs-body)", lineHeight: "var(--lh-body)" }}>
            {state.routing?.reason === "manual-trigger"
              ? "Manual cloud escalation triggered. Analyzing context packet with last 5 nodes from Firestore..."
              : state.routing?.reason === "above-threshold"
                ? "Friction exceeded threshold. Cloud reasoning engaged for deeper synthesis."
                : "On-device Nano unavailable - falling back to cloud reasoning."}
          </p>
          <p style={{
            fontSize: "var(--fs-micro)",
            fontFamily: "var(--font-mono)",
            color: "var(--c-system1-ink)",
            marginTop: "var(--sp-sm)",
            background: "var(--c-system1-soft)",
            borderRadius: "var(--r-xs)",
            padding: "4px 8px",
          }}>
            PII scrubbed before sending - only the sanitized under-300-token packet was transmitted.
          </p>
        </div>
      )}
    </div>
  );
}

function renderRedactedText(text: string) {
  if (!text) return <span style={{ color: "var(--c-ink-muted)" }}>Awaiting input...</span>;
  const parts = text.split(/(\[REDACTED_PII\])/g);
  return parts.map((part, i) => {
    if (part === "[REDACTED_PII]") {
      return <span key={i} className="redacted-badge">{part}</span>;
    }
    return <span key={i}>{part}</span>;
  });
}
