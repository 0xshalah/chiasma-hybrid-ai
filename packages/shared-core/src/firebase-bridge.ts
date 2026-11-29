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

export interface System2SynthesisResult {
  text: string;
  source: "firebase-ai-on-device" | "firebase-ai-cloud" | "local-fallback";
  mergedNodeCount: number;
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

    // Initialize App Check when running in browser window context
    if (typeof globalThis !== "undefined" && (this.config.appCheckDebugToken || this.config.recaptchaSiteKey)) {
      try {
        if (this.config.appCheckDebugToken && !this.config.appCheckDebugToken.startsWith("your-")) {
          (globalThis as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN =
            this.config.appCheckDebugToken;
        }
        if ("document" in globalThis && this.config.recaptchaSiteKey) {
          this.appCheck = initializeAppCheck(this.app, {
            provider: new ReCaptchaV3Provider(this.config.recaptchaSiteKey),
            isTokenAutoRefreshEnabled: true,
          });
        }
      } catch {
        // App Check may fail in non-DOM contexts (e.g. MV3 Service Worker)
      }
    }

    // Initialize Remote Config when IndexedDB/browser storage is available
    if ("indexedDB" in globalThis) {
      try {
        this.remoteConfig = getRemoteConfig(this.app);
        this.remoteConfig.settings.minimumFetchIntervalMillis = 60_000;
        this.remoteConfig.defaultConfig = {
          friction_escalation_threshold: DEFAULT_REMOTE_CONFIG.frictionEscalationThreshold,
          cloud_model: this.config.cloudModel ?? DEFAULT_REMOTE_CONFIG.cloudModel,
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
      cloudModel: this.config.cloudModel ?? DEFAULT_REMOTE_CONFIG.cloudModel,
    };
    if (!this.remoteConfig) return fallback;

    try {
      await fetchAndActivate(this.remoteConfig);
      const thresholdRaw = Number(getValue(this.remoteConfig, "friction_escalation_threshold").asNumber());
      const cloudModel = getValue(this.remoteConfig, "cloud_model").asString() || fallback.cloudModel;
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
   * Merges the scrubbed active packet with up to 5 recent Firestore ContextNodes.
   */
  async synthesizeWithSystem2(
    packet: ContextPacket,
    recentNodes: ContextNode[] = [],
    options?: { preferOnDevice?: boolean; cloudModel?: string },
  ): Promise<System2SynthesisResult> {
    const safePacket = sanitizePacketForNetwork(packet);
    const safeHistory = recentNodes.slice(0, 5).map((n) => ({
      surface: n.surface,
      createdAt: n.createdAt,
      packet: sanitizePacketForNetwork(n.packet),
    }));

    if (!this.app) {
      return {
        text:
          "Cloud synthesis unavailable (Firebase config not set). System 1 kept all context local and scrubbed.",
        source: "local-fallback",
        mergedNodeCount: safeHistory.length,
      };
    }

    const ai = getAI(this.app, { backend: new GoogleAIBackend() });
    const mode = options?.preferOnDevice
      ? InferenceMode.PREFER_ON_DEVICE
      : InferenceMode.ONLY_IN_CLOUD;
    const model = getGenerativeModel(ai, {
      mode,
      inCloudParams: { model: resolveCloudModel(options?.cloudModel ?? this.config.cloudModel) },
    });

    const prompt = [
      "You are CHIASMA System 2 (Cloud Gemini).",
      "All inputs are already PII-scrubbed. Provide a concise, actionable technical synthesis (<=4 bullets).",
      "Active ContextPacket:",
      JSON.stringify(safePacket, null, 2),
      safeHistory.length > 0
        ? `Recent cross-device ContextNodes (${safeHistory.length}):\n${JSON.stringify(safeHistory, null, 2)}`
        : "No prior cross-device nodes.",
    ].join("\n\n");

    const result = await model.generateContent(prompt);
    const text = result.response.text() || "No synthesis returned.";
    const inferenceSource =
      (result.response as unknown as { inferenceSource?: string }).inferenceSource === "ON_DEVICE"
        ? "firebase-ai-on-device"
        : "firebase-ai-cloud";

    return {
      text,
      source: inferenceSource,
      mergedNodeCount: safeHistory.length,
    };
  }
}
