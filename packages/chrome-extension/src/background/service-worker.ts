/**
 * Service worker (background script) - the brain of the Chrome extension.
 *
 * Flow:
 *   TEXT_CHANGED -> scrubPII -> distillContextOnDevice (Chrome LanguageModel / heuristic)
 *   -> updateFriction (persisted in chrome.storage.local) -> Remote Config threshold -> route
 *   -> Firestore sync (when configured) -> broadcast to side panel
 *
 *   ESCALATE_REQUEST / Alt+Shift+C -> fetch last 5 Firestore nodes -> Firebase AI Logic System 2
 */

import {
  scrubPII,
  distillContextOnDevice,
  detectNanoCapability,
  updateFriction,
  decayFriction,
  route,
  DEFAULT_REMOTE_CONFIG,
  ChiasmaFirebaseBridge,
  sanitizePacketForNetwork,
} from "@chiasma/shared-core";

import type {
  ScrubResult,
  ContextPacket,
  FrictionScore,
  RoutingDecision,
  RemoteConfigValues,
} from "@chiasma/shared-core";

import {
  STORAGE_KEY,
  DEFAULT_STATE,
  type ExtensionState,
  type ExtensionStage,
} from "../shared/messages";

const DECAY_ALARM_NAME = "chiasma-friction-decay";
const DEFAULT_USER_ID = "chiasma-default-user";

function safeDefine(getter: () => string, fallback = ""): string {
  try {
    return getter() || fallback;
  } catch {
    return fallback;
  }
}

const firebaseBridge = new ChiasmaFirebaseBridge({
  apiKey: safeDefine(() => __FIREBASE_API_KEY__),
  projectId: safeDefine(() => __FIREBASE_PROJECT_ID__),
  authDomain: safeDefine(() => __FIREBASE_AUTH_DOMAIN__),
  storageBucket: safeDefine(() => __FIREBASE_STORAGE_BUCKET__),
  messagingSenderId: safeDefine(() => __FIREBASE_MESSAGING_SENDER_ID__),
  appId: safeDefine(() => __FIREBASE_APP_ID__),
  appCheckDebugToken: safeDefine(() => __APP_CHECK_DEBUG_TOKEN__),
  recaptchaSiteKey: safeDefine(() => __RECAPTCHA_SITE_KEY__),
  cloudModel: safeDefine(() => __GEMINI_CLOUD_MODEL__, DEFAULT_REMOTE_CONFIG.cloudModel),
});

async function getRemoteConfig(): Promise<RemoteConfigValues> {
  const envThreshold = Number(safeDefine(() => __FRICTION_THRESHOLD__, "0.75"));
  const fetched = await firebaseBridge.fetchRemoteConfig();
  if (!firebaseBridge.isReady && Number.isFinite(envThreshold) && envThreshold > 0 && envThreshold <= 1) {
    return { ...fetched, frictionEscalationThreshold: envThreshold };
  }
  return fetched;
}

async function getState(): Promise<ExtensionState> {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  return (result[STORAGE_KEY] as ExtensionState) ?? DEFAULT_STATE;
}

async function patchState(patch: Partial<ExtensionState>): Promise<ExtensionState> {
  const current = await getState();
  const next = { ...current, ...patch };
  await chrome.storage.local.set({ [STORAGE_KEY]: next });
  return next;
}

function broadcast(msg: Record<string, unknown>): void {
  chrome.runtime.sendMessage(msg).catch(() => {
    // Side panel may not be open - ignore
  });
}

async function getCurrentFriction(): Promise<FrictionScore> {
  const state = await getState();
  return (
    state.friction ?? {
      value: 0,
      trigger: "manual",
      timestamp: new Date().toISOString(),
    }
  );
}

async function handleTextChanged(text: string, source: string): Promise<void> {
  // 1. Scrub PII locally BEFORE anything else
  const scrubResult: ScrubResult = scrubPII(text);
  await patchState({ scrubResult, stage: "scrubbing" });
  broadcast({ type: "SCRUB_RESULT", result: scrubResult });
  broadcast({ type: "STAGE_UPDATE", stage: "scrubbing" as ExtensionStage });

  // 2. Distill context on-device (Chrome LanguageModel when available, else deterministic)
  const { packet } = await distillContextOnDevice(
    scrubResult.redacted,
    source,
    "chrome-extension",
  );
  await patchState({ contextPacket: packet, stage: "distilling" });
  broadcast({ type: "CONTEXT_PACKET", packet });
  broadcast({ type: "STAGE_UPDATE", stage: "distilling" as ExtensionStage });

  // 3. Update persisted friction score
  const prevFriction = await getCurrentFriction();
  const nextFriction = updateFriction(prevFriction, "text-revision");
  await patchState({ friction: nextFriction, stage: "routing" });
  broadcast({ type: "FRICTION_UPDATE", friction: nextFriction });
  broadcast({ type: "STAGE_UPDATE", stage: "routing" as ExtensionStage });

  // 4. Detect real Nano capability + fetch Remote Config threshold -> Corpus Callosum route
  const [device, remoteConfig] = await Promise.all([
    detectNanoCapability(),
    getRemoteConfig(),
  ]);
  const routing: RoutingDecision = route({
    friction: nextFriction,
    device,
    config: remoteConfig,
    manualTrigger: false,
  });

  const nextStage: ExtensionStage = routing.hemisphere === "system2" ? "cloud" : "done";
  await patchState({ routing, stage: nextStage });
  broadcast({ type: "ROUTING_DECISION", routing });
  broadcast({ type: "STAGE_UPDATE", stage: nextStage });

  // 5. Sync scrubbed node + friction to Firestore if configured (non-blocking)
  if (firebaseBridge.isReady) {
    const nodeId = `ext-${Date.now()}`;
    firebaseBridge
      .saveContextNode({
        id: nodeId,
        userId: DEFAULT_USER_ID,
        packet,
        hemisphere: routing.hemisphere,
        surface: "chrome-extension",
        pending: false,
        createdAt: new Date().toISOString(),
        syncedAt: null,
      })
      .catch(() => {});
    firebaseBridge.saveFrictionScore(DEFAULT_USER_ID, nextFriction).catch(() => {});
  }
}

async function handleEscalateRequest(manualTrigger = true): Promise<void> {
  const state = await getState();

  if (!state.contextPacket) {
    broadcast({ type: "SYNTHESIS_ERROR", error: "No context packet to escalate" });
    return;
  }

  // Always enforce NFR-05 PII sanitization before any network call
  const safePacket: ContextPacket = sanitizePacketForNetwork(state.contextPacket);

  if (manualTrigger) {
    const [device, remoteConfig, friction] = await Promise.all([
      detectNanoCapability(),
      getRemoteConfig(),
      getCurrentFriction(),
    ]);
    const manualRouting = route({ friction, device, config: remoteConfig, manualTrigger: true });
    await patchState({ routing: manualRouting, stage: "cloud" });
    broadcast({ type: "ROUTING_DECISION", routing: manualRouting });
    broadcast({ type: "STAGE_UPDATE", stage: "cloud" as ExtensionStage });
  }

  await patchState({ synthesisLoading: true, synthesisError: null });

  try {
    // Path A: Full Firebase AI Logic + Firestore 5-node cross-device merge
    if (firebaseBridge.isReady) {
      const [remoteConfig, recentNodes] = await Promise.all([
        getRemoteConfig(),
        firebaseBridge.getRecentContextNodes(DEFAULT_USER_ID, 5),
      ]);
      const result = await firebaseBridge.synthesizeWithSystem2(safePacket, recentNodes, {
        preferOnDevice: true,
        cloudModel: remoteConfig.cloudModel,
      });
      const meta = {
        inferenceSource: result.inferenceSource,
        model: result.model,
        latencyMs: result.latencyMs,
        whyCloud: result.whyCloud,
        payloadSha256: result.payloadSha256,
      };
      await patchState({
        synthesis: result.text,
        synthesisMeta: meta,
        synthesisLoading: false,
        stage: "done",
      });
      broadcast({ type: "SYNTHESIS_RESULT", synthesis: result.text, meta });
      broadcast({ type: "STAGE_UPDATE", stage: "done" as ExtensionStage });
      return;
    }

    // Path B: Direct Gemini Developer REST API if only API key is provided
    const apiKey = safeDefine(() => __FIREBASE_API_KEY__);
    const modelName = safeDefine(() => __GEMINI_CLOUD_MODEL__, DEFAULT_REMOTE_CONFIG.cloudModel);
    if (apiKey && !apiKey.startsWith("your-")) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`;
      const prompt = `You are CHIASMA System 2. Analyze this PII-scrubbed context packet and provide a concise synthesis:\n\n${JSON.stringify(safePacket, null, 2)}`;
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { maxOutputTokens: 500, temperature: 0.7 },
        }),
      });
      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Cloud returned ${response.status}: ${errText}`);
      }
      const data = await response.json();
      const synthesis =
        data?.candidates?.[0]?.content?.parts?.[0]?.text ??
        "No synthesis returned from cloud model.";
      await patchState({ synthesis, synthesisLoading: false, stage: "done" });
      broadcast({ type: "SYNTHESIS_RESULT", synthesis });
      broadcast({ type: "STAGE_UPDATE", stage: "done" as ExtensionStage });
      return;
    }

    // Path C: Offline / unconfigured local fallback
    const placeholder =
      "Cloud reasoning unavailable (no Firebase/Gemini API key configured). System 1 kept all context local and scrubbed.";
    await patchState({ synthesis: placeholder, synthesisLoading: false, stage: "done" });
    broadcast({ type: "SYNTHESIS_RESULT", synthesis: placeholder });
    broadcast({ type: "STAGE_UPDATE", stage: "done" as ExtensionStage });
  } catch (err) {
    const error = err instanceof Error ? err.message : "Unknown cloud error";
    await patchState({ synthesisLoading: false, synthesisError: error });
    broadcast({ type: "SYNTHESIS_ERROR", error });
  }
}

async function runFrictionDecay(): Promise<void> {
  const current = await getCurrentFriction();
  if (current.value > 0) {
    const decayed = decayFriction(current);
    await patchState({ friction: decayed });
    broadcast({ type: "FRICTION_UPDATE", friction: decayed });
  }
}

// MV3-safe periodic decay via chrome.alarms
if (chrome.alarms) {
  chrome.alarms.create(DECAY_ALARM_NAME, { periodInMinutes: 0.5 });
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === DECAY_ALARM_NAME) {
      runFrictionDecay().catch(() => {});
    }
  });
}

chrome.runtime.onMessage.addListener(
  (msg: { type: string; text?: string; source?: string }, _sender, _sendResponse) => {
    if (msg.type === "TEXT_CHANGED" && msg.text !== undefined) {
      handleTextChanged(msg.text, msg.source ?? "unknown").catch((err) => {
        console.error("[CHIASMA SW] TEXT_CHANGED handler failed:", err);
      });
    } else if (msg.type === "ESCALATE_REQUEST") {
      handleEscalateRequest(true).catch((err) => {
        console.error("[CHIASMA SW] ESCALATE_REQUEST handler failed:", err);
      });
    }
    return false;
  },
);

if (chrome.commands?.onCommand) {
  chrome.commands.onCommand.addListener((command) => {
    if (command === "escalate-to-system2") {
      handleEscalateRequest(true).catch((err) => {
        console.error("[CHIASMA SW] Manual shortcut escalation failed:", err);
      });
    }
  });
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel
    ?.setPanelBehavior({ openPanelOnActionClick: true })
    .catch(() => {});
});

declare const __FIREBASE_API_KEY__: string;
declare const __FIREBASE_PROJECT_ID__: string;
declare const __FIREBASE_AUTH_DOMAIN__: string;
declare const __FIREBASE_STORAGE_BUCKET__: string;
declare const __FIREBASE_MESSAGING_SENDER_ID__: string;
declare const __FIREBASE_APP_ID__: string;
declare const __APP_CHECK_DEBUG_TOKEN__: string;
declare const __RECAPTCHA_SITE_KEY__: string;
declare const __GEMINI_CLOUD_MODEL__: string;
declare const __FRICTION_THRESHOLD__: string;
