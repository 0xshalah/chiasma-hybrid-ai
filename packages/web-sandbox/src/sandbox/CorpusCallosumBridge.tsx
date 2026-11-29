/**
 * Column 3 - Corpus Callosum Bridge.
 * Displays routing decision, friction gauge, verified inferenceSource badge,
 * and wire payload inspector (exact JSON + SHA-256 + 0 forbidden fields).
 */

import { useState } from "react";
import { useSandbox } from "./sandbox-context.tsx";
import { useAnimatedCounter } from "./hooks.ts";

function formatLatency(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`;
}

export function CorpusCallosumBridge() {
  const { state, runHybridSynthesis } = useSandbox();
  const [showWire, setShowWire] = useState(false);
  const isSystem2 = state.routing?.hemisphere === "system2";
  const fillColor = isSystem2 ? "var(--c-system2)" : "var(--c-system1)";

  const { display: frictionDisplay, ref: frictionRef } = useAnimatedCounter({
    to: state.friction.value,
    from: 0,
    duration: 0.8,
    decimals: 2,
  });

  const tokenCount = state.contextPacket?.tokenCount ?? 0;
  const { display: tokenDisplay, ref: tokenRef } = useAnimatedCounter({
    to: tokenCount,
    from: 0,
    duration: 0.6,
    decimals: 0,
    suffix: " tok",
  });

  const synth = state.synthesisResult;
  const isOnDevice = synth?.inferenceSource === "ON_DEVICE";
  const isCloud = synth?.inferenceSource === "IN_CLOUD";
  const badgeText = !synth
    ? null
    : isOnDevice
      ? `ON-DEVICE Â· ${formatLatency(synth.latencyMs)}`
      : isCloud
        ? `CLOUD Â· ${formatLatency(synth.latencyMs)}`
        : "UNVERIFIED";

  return (
    <div
      style={{
        background: "var(--c-surface-raised)",
        borderRadius: "var(--r-lg)",
        padding: "var(--sp-xl)",
        boxShadow: "var(--shadow-raised)",
        display: "flex",
        flexDirection: "column",
        gap: "var(--sp-sm)",
        height: "100%",
        minHeight: "380px",
      }}
    >
      <div className="frame-chrome">Corpus Callosum Bridge</div>

      {/* Routing decision banner */}
      <div
        className={isSystem2 ? "card card-system2" : "card card-system1"}
        style={{ padding: "var(--sp-md)", textAlign: "center" }}
      >
        <div style={{ fontSize: "var(--fs-ui-sm)", fontWeight: 600, marginBottom: "var(--sp-xs)", opacity: 0.8 }}>
          Routing Decision
        </div>
        <div style={{ fontFamily: "var(--font-serif)", fontSize: "var(--fs-display-md)", lineHeight: 1.2 }}>
          {isSystem2 ? "Cloud" : "Local"}
        </div>
        <div style={{ fontSize: "var(--fs-ui-sm)", marginTop: "var(--sp-xs)", opacity: 0.7 }}>
          {state.routing ? formatReason(state.routing.reason) : "Awaiting input"}
        </div>
      </div>

      {/* Friction gauge */}
      <div
        style={{
          background: "var(--c-surface)",
          borderRadius: "var(--r-sm)",
          padding: "var(--sp-md)",
          boxShadow: "var(--shadow-card)",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: "var(--sp-sm)" }}>
          <span style={{ fontSize: "var(--fs-ui-sm)", fontWeight: 600, color: "var(--c-ink-muted)" }}>
            Friction Score
          </span>
          <span
            ref={frictionRef as React.Ref<HTMLSpanElement>}
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: "var(--fs-metric-lg)",
              fontWeight: 500,
              color: fillColor,
              fontVariantNumeric: "tabular-nums",
              transition: "color 0.4s ease",
            }}
          >
            {frictionDisplay}
          </span>
        </div>
        <div className="friction-bar-track">
          <div
            className="friction-bar-fill"
            style={{ transform: `scaleX(${state.friction.value})`, background: fillColor }}
          />
        </div>
        <div style={{ position: "relative", height: "var(--sp-sm)", marginTop: "2px" }}>
          <div style={{
            position: "absolute",
            left: `${state.threshold * 100}%`,
            transform: "translateX(-50%)",
            fontSize: "var(--fs-micro)",
            fontFamily: "var(--font-mono)",
            color: "var(--c-ink-muted)",
            fontVariantNumeric: "tabular-nums",
            whiteSpace: "nowrap",
          }}>
            â†‘ {state.threshold.toFixed(2)}
          </div>
        </div>
        {state.frictionReason && (
          <div style={{
            marginTop: "6px",
            fontSize: "11px",
            color: "var(--c-ink-secondary)",
            display: "flex",
            justifyContent: "space-between",
            gap: "6px",
          }}>
            <span>{state.frictionReason}</span>
            <span style={{ fontFamily: "var(--font-mono)", fontSize: "10px", color: "var(--c-ink-muted)" }}>
              [{state.frictionSource}]
            </span>
          </div>
        )}
      </div>

      {/* Verified Inference Proof */}
      <div
        style={{
          background: "var(--c-surface)",
          borderRadius: "var(--r-sm)",
          padding: "var(--sp-md)",
          boxShadow: "var(--shadow-card)",
          display: "flex",
          flexDirection: "column",
          gap: "var(--sp-xs)",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <span style={{ fontSize: "var(--fs-ui-sm)", fontWeight: 600, color: "var(--c-ink-muted)" }}>
            Inference Proof
          </span>
          {badgeText && (
            <span
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: "10px",
                fontWeight: 600,
                padding: "2px 8px",
                borderRadius: "var(--r-pill)",
                background: isOnDevice
                  ? "var(--c-system1-soft)"
                  : isCloud
                    ? "var(--c-system2-soft)"
                    : "var(--c-surface-raised)",
                color: isOnDevice
                  ? "var(--c-system1)"
                  : isCloud
                    ? "var(--c-system2)"
                    : "var(--c-ink-muted)",
              }}
            >
              {badgeText}
            </span>
          )}
        </div>

        <button
          type="button"
          className="btn btn-primary"
          onClick={() => { void runHybridSynthesis(true); }}
          disabled={state.synthesisLoading}
          style={{ width: "100%", fontSize: "var(--fs-ui-sm)", padding: "8px 12px" }}
        >
          {state.synthesisLoading ? "Running hybrid inference..." : "Run Hybrid Synthesis"}
        </button>

        {state.synthesisError && (
          <div role="alert" style={{ fontSize: "11px", color: "var(--c-system2)", fontFamily: "var(--font-mono)" }}>
            {state.synthesisError}
          </div>
        )}

        {synth && (
          <div style={{ fontSize: "12px", color: "var(--c-ink)", lineHeight: 1.45 }}>
            <div>{synth.text}</div>
            {synth.whyCloud && (
              <div style={{ fontSize: "10px", color: "var(--c-ink-muted)", marginTop: "4px", fontFamily: "var(--font-mono)" }}>
                Why cloud? {synth.whyCloud}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Token counter + Wire Inspector toggle */}
      {tokenCount > 0 && (
        <div style={{
          background: "var(--c-surface)",
          borderRadius: "var(--r-sm)",
          padding: "var(--sp-sm) var(--sp-md)",
          boxShadow: "var(--shadow-card)",
          display: "flex",
          flexDirection: "column",
          gap: "6px",
        }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ fontSize: "var(--fs-ui-sm)", color: "var(--c-ink-secondary)" }}>Context packet</span>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span
                ref={tokenRef as React.Ref<HTMLSpanElement>}
                style={{
                  fontFamily: "var(--font-mono)",
                  fontSize: "var(--fs-ui-sm)",
                  fontWeight: 600,
                  color: "var(--c-system1)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {tokenDisplay}
              </span>
              <button
                type="button"
                onClick={() => setShowWire((v) => !v)}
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
                {showWire ? "Hide wire" : "Inspect wire"}
              </button>
            </div>
          </div>

          {showWire && state.wireAudit && (
            <div style={{ borderTop: "1px solid var(--c-hairline)", paddingTop: "6px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "10px", fontFamily: "var(--font-mono)", marginBottom: "4px" }}>
                <span style={{ color: state.wireAudit.forbiddenFieldCount === 0 ? "var(--c-system1)" : "var(--c-system2)", fontWeight: 600 }}>
                  {state.wireAudit.forbiddenFieldCount} forbidden fields
                </span>
                <span style={{ color: "var(--c-ink-muted)" }} title={state.wireAudit.payloadSha256}>
                  sha256: {state.wireAudit.payloadSha256.slice(0, 12)}...
                </span>
              </div>
              <pre style={{
                margin: 0,
                maxHeight: "140px",
                overflow: "auto",
                fontSize: "10px",
                lineHeight: 1.35,
                fontFamily: "var(--font-mono)",
                background: "var(--c-surface-raised)",
                padding: "6px",
                borderRadius: "var(--r-xs)",
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
              }}>
                {state.wireAudit.payloadJson}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* Bridge status rows */}
      <div
        style={{
          background: "var(--c-surface)",
          borderRadius: "var(--r-sm)",
          padding: "var(--sp-md)",
          boxShadow: "var(--shadow-card)",
          flex: 1,
        }}
      >
        <BridgeRow label="Remote Config" value={`threshold=${state.threshold}`} />
        <BridgeRow label="App Check" value={state.firebaseConnected ? "enforced" : "unconfigured"} valueColor={state.firebaseConnected ? "var(--c-system1)" : "var(--c-ink-muted)"} />
        <BridgeRow label="On-Device Nano" value={state.hasNano ? "available" : "unavailable"} valueColor={state.hasNano ? "var(--c-system1)" : "var(--c-system2)"} />
        <BridgeRow label="Cloud Model" value={state.cloudModel} isMono />
        <BridgeRow label="Firestore" value={state.isOffline ? "offline -> queue" : "online -> sync"} valueColor={state.isOffline ? "var(--c-system2)" : "var(--c-system1)"} last />
      </div>
    </div>
  );
}

function BridgeRow({ label, value, valueColor, isMono, last }: {
  label: string; value: string; valueColor?: string; isMono?: boolean; last?: boolean;
}) {
  return (
    <div style={{
      display: "flex",
      justifyContent: "space-between",
      alignItems: "center",
      padding: "var(--sp-sm) 0",
      borderBottom: last ? "none" : "1px solid var(--c-hairline)",
      fontSize: "var(--fs-ui-sm)",
    }}>
      <span style={{ color: "var(--c-ink-secondary)" }}>{label}</span>
      <span style={{
        color: valueColor || "var(--c-ink)",
        fontFamily: isMono ? "var(--font-mono)" : "inherit",
        fontSize: isMono ? "var(--fs-code)" : "inherit",
        fontVariantNumeric: isMono ? "tabular-nums" : "normal",
      }}>
        {value}
      </span>
    </div>
  );
}

function formatReason(reason: string): string {
  const map: Record<string, string> = {
    "below-threshold": "Friction below threshold",
    "above-threshold": "Friction exceeded threshold",
    "manual-trigger": "Manual trigger (Alt+Shift+C)",
    "nano-unavailable": "Fallback - no Nano",
    "fallback": "Cloud fallback",
  };
  return map[reason] ?? reason;
}
