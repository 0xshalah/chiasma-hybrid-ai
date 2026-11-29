/**
 * Unified Firebase Bridge for CHIASMA (Web Sandbox & Chrome Extension).
 *
 * Integrates:
 * - Firebase AI Logic (firebase/ai) with hybrid InferenceMode (PREFER_ON_DEVICE / ONLY_IN_CLOUD)
 * - Firestore cross-device ContextNode sync (with mandatory scrubPII + containsPII gate)
 * - Firebase Remote Config (friction_escalation_threshold, cloud_model)
 * - Firebase App Check (debug token or ReCaptchaV3Provider)
 */

import { getApps, initializeApp, type FirebaseApp, type FirebaseOptions } from "firebase/app";
import {
  initializeAppCheck,
  ReCaptchaV3Provider,
  type AppCheck,
} from "firebase/app-check";
import {
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
  InferenceMode,
} from "firebase/ai";
import {
  collection,
  doc,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  setDoc,
  type Firestore,
} from "firebase/firestore";
import {
  fetchAndActivate,
  getRemoteConfig,
  getValue,
  type RemoteConfig,
} from "firebase/remote-config";

import { DEFAULT_REMOTE_CONFIG, resolveCloudModel } from "./corpus-callosum.js";
import { containsPII, scrubPII } from "./pii-scrubber.js";
import type {
  ContextNode,
  ContextPacket,
  FrictionScore,
  RemoteConfigValues,
} from "./types.js";

export interface ChiasmaFirebaseConfig {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  appCheckDebugToken?: string;
  recaptchaSiteKey?: string;
  cloudModel?: string;
}

export type ReportedInferenceSource = "ON_DEVICE" | "IN_CLOUD" | "UNVERIFIED";

export interface WirePayloadAudit {
  payloadJson: string;
  payloadSha256: string;
  forbiddenFieldCount: number;
}

export interface System2SynthesisResult {
  text: string;
  inferenceSource: ReportedInferenceSource;
  source: "firebase-ai-on-device" | "firebase-ai-cloud" | "local-fallback";
  model: string;
  latencyMs: number;
  mode: string;
  whyCloud?: string;
  mergedNodeCount: number;
  payloadJson: string;
  payloadSha256: string;
  forbiddenFieldCount: number;
}

export function isFirebaseConfigured(cfg: ChiasmaFirebaseConfig): boolean {
  return Boolean(
    cfg.apiKey &&
      cfg.projectId &&
      cfg.appId &&
      !cfg.apiKey.startsWith("your-") &&
      !cfg.projectId.startsWith("your-"),
  );
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  // Deterministic fallback hash only if WebCrypto subtle is unavailable
  let h = 2166136261;
  for (let i = 0; i < data.length; i++) {
    h ^= data[i];
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/**
 * Enforce NFR-05: scrub packet summary and entities before any network call.
 * Throws if PII is still detected after scrubbing.
 */
export function sanitizePacketForNetwork(packet: ContextPacket): ContextPacket {
  const scrubbedSummary = scrubPII(packet.summary).redacted;
  const scrubbedEntities = packet.entities.map((e) => scrubPII(e).redacted);
  const scrubbedSource = scrubPII(packet.source).redacted;

  if (
    containsPII(scrubbedSummary) ||
    scrubbedEntities.some((e) => containsPII(e)) ||
    containsPII(scrubbedSource)
  ) {
    throw new Error("PII detected after scrubbing - network transmission blocked");
  }

  return {
    ...packet,
    summary: scrubbedSummary,
    entities: scrubbedEntities,
    source: scrubbedSource,
  };
}

export async function buildWirePayload(
  packet: ContextPacket,
  recentNodes: ContextNode[] = [],
): Promise<{ safePacket: ContextPacket; safeHistory: Array<{ surface: string; createdAt: string; packet: ContextPacket }>; audit: WirePayloadAudit }> {
  const safePacket = sanitizePacketForNetwork(packet);
  const safeHistory = recentNodes.slice(0, 5).map((n) => ({
    surface: n.surface,
    createdAt: n.createdAt,
    packet: sanitizePacketForNetwork(n.packet),
  }));
  const wireObj = { activePacket: safePacket, recentNodes: safeHistory };
  const payloadJson = JSON.stringify(wireObj, null, 2);
  const payloadSha256 = await sha256Hex(payloadJson);
  const forbiddenFieldCount = scrubPII(payloadJson).matches.length;
  return {
    safePacket,
    safeHistory,
    audit: { payloadJson, payloadSha256, forbiddenFieldCount },
  };
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Inference timed out after ${timeoutMs}ms`)), timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export class ChiasmaFirebaseBridge {
  private app: FirebaseApp | null = null;
  private db: Firestore | null = null;
  private remoteConfig: RemoteConfig | null = null;
  private appCheck: AppCheck | null = null;
  private readonly config: ChiasmaFirebaseConfig;

  constructor(config: ChiasmaFirebaseConfig) {
    this.config = config;
    if (isFirebaseConfigured(config)) {
      this.init();
    }
  }

  get isReady(): boolean {
    return this.app !== null;
  }

  get hasAppCheck(): boolean {
    return this.appCheck !== null;
  }

  private init(): void {
    const options: FirebaseOptions = {
      apiKey: this.config.apiKey,
      authDomain: this.config.authDomain,
      projectId: this.config.projectId,
      storageBucket: this.config.storageBucket,
      messagingSenderId: this.config.messagingSenderId,
      appId: this.config.appId,
    };

    const existing = getApps().find((a) => a.name === "chiasma");
    this.app = existing ?? initializeApp(options, "chiasma");
    this.db = getFirestore(this.app);

    const debugToken =
      this.config.appCheckDebugToken && !this.config.appCheckDebugToken.startsWith("your-")
        ? this.config.appCheckDebugToken
        : undefined;

    if (typeof globalThis !== "undefined" && "document" in globalThis && (debugToken || this.config.recaptchaSiteKey)) {
      try {
        // The debug token must be on the global before App Check initialises.
        if (debugToken) {
          (globalThis as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN =
            debugToken;
        }
        this.appCheck = initializeAppCheck(this.app, {
          provider: new ReCaptchaV3Provider(this.config.recaptchaSiteKey ?? "chiasma-debug-provider"),
          isTokenAutoRefreshEnabled: true,
          ...(debugToken ? { debugToken } : {}),
        });
      } catch {
        // App Check may fail in non-DOM contexts (e.g. MV3 Service Worker)
        this.appCheck = null;
      }
    }

    if ("indexedDB" in globalThis) {
      try {
        this.remoteConfig = getRemoteConfig(this.app);
        this.remoteConfig.settings.minimumFetchIntervalMillis = 60_000;
        this.remoteConfig.defaultConfig = {
          friction_escalation_threshold: DEFAULT_REMOTE_CONFIG.frictionEscalationThreshold,
          cloud_model: resolveCloudModel(this.config.cloudModel),
          app_check_enforced: true,
        };
      } catch {
        this.remoteConfig = null;
      }
    }
  }

  async fetchRemoteConfig(): Promise<RemoteConfigValues> {
    const fallback: RemoteConfigValues = {
      ...DEFAULT_REMOTE_CONFIG,
      cloudModel: resolveCloudModel(this.config.cloudModel),
    };
    if (!this.remoteConfig) return fallback;

    try {
      await fetchAndActivate(this.remoteConfig);
      const thresholdRaw = Number(getValue(this.remoteConfig, "friction_escalation_threshold").asNumber());
      const rawCloudModel = getValue(this.remoteConfig, "cloud_model").asString();
      const cloudModel = resolveCloudModel(rawCloudModel || fallback.cloudModel);
      const appCheckEnforced = getValue(this.remoteConfig, "app_check_enforced").asBoolean();
      return {
        frictionEscalationThreshold:
          Number.isFinite(thresholdRaw) && thresholdRaw > 0 && thresholdRaw <= 1
            ? thresholdRaw
            : fallback.frictionEscalationThreshold,
        cloudModel,
        appCheckEnforced: appCheckEnforced ?? true,
      };
    } catch {
      return fallback;
    }
  }

  async saveContextNode(node: ContextNode): Promise<boolean> {
    const safePacket = sanitizePacketForNetwork(node.packet);
    if (!this.db) return false;

    const safeNode: ContextNode = {
      ...node,
      packet: safePacket,
      pending: false,
      syncedAt: new Date().toISOString(),
    };
    await setDoc(doc(this.db, `users/${safeNode.userId}/contextNodes`, safeNode.id), safeNode);
    return true;
  }

  async saveFrictionScore(userId: string, friction: FrictionScore): Promise<boolean> {
    if (!this.db) return false;
    await setDoc(doc(this.db, `users/${userId}/sharedContext`, "frictionScore"), friction);
    return true;
  }

  async getRecentContextNodes(userId: string, maxNodes = 5): Promise<ContextNode[]> {
    if (!this.db) return [];
    try {
      const q = query(
        collection(this.db, `users/${userId}/contextNodes`),
        orderBy("createdAt", "desc"),
        limit(maxNodes),
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as ContextNode);
    } catch {
      return [];
    }
  }

  /**
   * Run System 2 synthesis via Firebase AI Logic (firebase/ai).
   * Must be invoked from a user interaction path so Chrome hybrid inferenceMode is allowed.
   * Returns verified inferenceSource (ON_DEVICE | IN_CLOUD | UNVERIFIED) + measured wall latency.
   */
  async synthesizeWithSystem2(
    packet: ContextPacket,
    recentNodes: ContextNode[] = [],
    options?: { preferOnDevice?: boolean; cloudModel?: string; timeoutMs?: number },
  ): Promise<System2SynthesisResult> {
    const { safePacket, safeHistory, audit } = await buildWirePayload(packet, recentNodes);
    const resolvedModel = resolveCloudModel(options?.cloudModel ?? this.config.cloudModel);
    const mode = options?.preferOnDevice
      ? InferenceMode.PREFER_ON_DEVICE
      : InferenceMode.ONLY_IN_CLOUD;
    const modeLabel = options?.preferOnDevice ? "PREFER_ON_DEVICE" : "ONLY_IN_CLOUD";
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();

    if (!this.app) {
      const latencyMs = Math.max(0, Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0));
      return {
        text:
          "Cloud synthesis unavailable (Firebase config not set). System 1 kept all context local and scrubbed.",
        inferenceSource: "UNVERIFIED",
        source: "local-fallback",
        model: resolvedModel,
        latencyMs,
        mode: modeLabel,
        whyCloud: "Firebase config not set; no cloud call made",
        mergedNodeCount: safeHistory.length,
        payloadJson: audit.payloadJson,
        payloadSha256: audit.payloadSha256,
        forbiddenFieldCount: audit.forbiddenFieldCount,
      };
    }

    const ai = getAI(this.app, { backend: new GoogleAIBackend() });
    const model = getGenerativeModel(ai, {
      mode,
      inCloudParams: { model: resolvedModel },
    });

    const prompt = [
      "You are CHIASMA System 2 (Hybrid Gemini).",
      "All inputs are already PII-scrubbed. Provide a concise, actionable technical synthesis (<=4 bullets).",
      "Active ContextPacket:",
      JSON.stringify(safePacket, null, 2),
      safeHistory.length > 0
        ? `Recent cross-device ContextNodes (${safeHistory.length}):\n${JSON.stringify(safeHistory, null, 2)}`
        : "No prior cross-device nodes.",
    ].join("\n\n");

    const result = await withTimeout(model.generateContent(prompt), options?.timeoutMs ?? 20_000);
    const latencyMs = Math.max(0, Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0));
    const text = result.response.text() || "No synthesis returned.";
    const rawSource = (result.response as unknown as { inferenceSource?: string }).inferenceSource;
    // The SDK reports "on_device" / "in_cloud" (older builds used upper case).
    const normalizedSource = typeof rawSource === "string" ? rawSource.trim().toUpperCase().replace(/-/g, "_") : "";
    const inferenceSource: ReportedInferenceSource =
      normalizedSource === "ON_DEVICE" || normalizedSource === "IN_CLOUD" ? normalizedSource : "UNVERIFIED";

    const source =
      inferenceSource === "ON_DEVICE"
        ? "firebase-ai-on-device"
        : inferenceSource === "IN_CLOUD"
          ? "firebase-ai-cloud"
          : "local-fallback";

    let whyCloud: string | undefined;
    if (inferenceSource === "IN_CLOUD") {
      whyCloud = options?.preferOnDevice
        ? "on-device model unavailable on this device"
        : "friction escalated directly to cloud (ONLY_IN_CLOUD)";
    }

    return {
      text,
      inferenceSource,
      source,
      model: resolvedModel,
      latencyMs,
      mode: modeLabel,
      whyCloud,
      mergedNodeCount: safeHistory.length,
      payloadJson: audit.payloadJson,
      payloadSha256: audit.payloadSha256,
      forbiddenFieldCount: audit.forbiddenFieldCount,
    };
  }
}
