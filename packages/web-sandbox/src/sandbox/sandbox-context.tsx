/**
 * Sandbox shared state - connects all 4 columns.
 *
 * Uses @chiasma/shared-core for PII scrubbing, context distillation, routing,
 * real Chrome LanguageModel detection, and Firebase Hybrid Bridge when configured.
 */

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  type ReactNode,
} from "react";
import {
  scrubPII,
  buildContextPacket,
  route,
  updateFriction,
  detectNanoCapability,
  ChiasmaFirebaseBridge,
  DEFAULT_REMOTE_CONFIG,
  type ScrubResult,
  type ContextPacket,
  type FrictionScore,
  type RoutingDecision,
  type ContextNode,
} from "@chiasma/shared-core";

interface SandboxState {
  editorText: string;
  scrubResult: ScrubResult;
  contextPacket: ContextPacket | null;
  friction: FrictionScore;
  routing: RoutingDecision | null;
  threshold: number;
  cloudModel: string;
  hasNano: boolean;
  firebaseConnected: boolean;
  cloudSynthesis: string | null;
  isOffline: boolean;
  pendingQueue: ContextNode[];
  syncedNodes: ContextNode[];
  manualTrigger: boolean;
}

const initialState: SandboxState = {
  editorText: "// Start typing or click a preset below...",
  scrubResult: { redacted: "", matches: [], hasPII: false },
  contextPacket: null,
  friction: { value: 0, trigger: "manual", timestamp: new Date().toISOString() },
  routing: null,
  threshold: DEFAULT_REMOTE_CONFIG.frictionEscalationThreshold,
  cloudModel: DEFAULT_REMOTE_CONFIG.cloudModel,
  hasNano: true,
  firebaseConnected: false,
  cloudSynthesis: null,
  isOffline: false,
  pendingQueue: [],
  syncedNodes: [],
  manualTrigger: false,
};

type Action =
  | { type: "SET_EDITOR_TEXT"; text: string }
  | { type: "INJECT_SECRET" }
  | { type: "SIMULATE_CODING" }
  | { type: "RESET_FRICTION" }
  | { type: "TOGGLE_OFFLINE" }
  | { type: "CAPTURE_VOICE" }
  | { type: "SCAN_WHITEBOARD" }
  | { type: "SYNC_QUEUE" }
  | { type: "MANUAL_TRIGGER" }
  | { type: "CLEAR_MANUAL_TRIGGER" }
  | { type: "HYDRATE_RUNTIME"; hasNano: boolean; threshold: number; cloudModel: string; firebaseConnected: boolean; syncedNodes?: ContextNode[] }
  | { type: "SET_CLOUD_SYNTHESIS"; text: string | null };

const SECRET_TEXT = `// User profile config
const config = {
  email: "admin@chiasma.dev",
  phone: "+1-555-867-5309",
  card: "4111-1111-1111-1111",
  backup: "billing@chiasma.dev",
};`;

const CODING_TEXT = `function calculateFrictionScore(revisions, idleTime, contextSwitches) {
  const revisionWeight = 0.4;
  const idleWeight = 0.35;
  const switchWeight = 0.25;
  return Math.min(1,
    revisions * revisionWeight +
    idleTime * idleWeight +
    contextSwitches * switchWeight
  );
}

// TODO: figure out why the score keeps hitting 0.82
// I've revised this 7 times now and I'm stuck...`;

function buildConfig(state: SandboxState) {
  return {
    frictionEscalationThreshold: state.threshold,
    cloudModel: state.cloudModel,
    appCheckEnforced: true,
  };
}

function reducer(state: SandboxState, action: Action): SandboxState {
  switch (action.type) {
    case "HYDRATE_RUNTIME":
      return {
        ...state,
        hasNano: action.hasNano,
        threshold: action.threshold,
        cloudModel: action.cloudModel,
        firebaseConnected: action.firebaseConnected,
        syncedNodes: action.syncedNodes && action.syncedNodes.length > 0 ? action.syncedNodes : state.syncedNodes,
      };

    case "SET_CLOUD_SYNTHESIS":
      return { ...state, cloudSynthesis: action.text };

    case "SET_EDITOR_TEXT": {
      const text = action.text;
      const scrubResult = scrubPII(text);
      const contextPacket = buildContextPacket(scrubResult.redacted, "editor.ts", "web-sandbox");
      const friction = updateFriction(state.friction, "text-revision");
      const routing = route({
        friction,
        device: { hasNano: state.hasNano },
        config: buildConfig(state),
        manualTrigger: state.manualTrigger,
      });
      return { ...state, editorText: text, scrubResult, contextPacket, friction, routing };
    }

    case "INJECT_SECRET": {
      const scrubResult = scrubPII(SECRET_TEXT);
      const contextPacket = buildContextPacket(scrubResult.redacted, "config.ts", "web-sandbox");
      const friction = updateFriction(state.friction, "text-revision");
      const routing = route({
        friction,
        device: { hasNano: state.hasNano },
        config: buildConfig(state),
        manualTrigger: state.manualTrigger,
      });
      return { ...state, editorText: SECRET_TEXT, scrubResult, contextPacket, friction, routing };
    }

    case "SIMULATE_CODING": {
      const scrubResult = scrubPII(CODING_TEXT);
      const contextPacket = buildContextPacket(scrubResult.redacted, "friction.ts", "web-sandbox");
      const friction: FrictionScore = {
        value: 0.82,
        trigger: "idle-pause",
        timestamp: new Date().toISOString(),
      };
      const routing = route({
        friction,
        device: { hasNano: state.hasNano },
        config: buildConfig(state),
        manualTrigger: state.manualTrigger,
      });
      return { ...state, editorText: CODING_TEXT, scrubResult, contextPacket, friction, routing };
    }

    case "RESET_FRICTION": {
      const friction: FrictionScore = {
        value: 0,
        trigger: "manual",
        timestamp: new Date().toISOString(),
      };
      const routing = route({
        friction,
        device: { hasNano: state.hasNano },
        config: buildConfig(state),
        manualTrigger: false,
      });
      return {
        ...state,
        editorText: "// Start typing or click a preset below...",
        scrubResult: { redacted: "", matches: [], hasPII: false },
        contextPacket: null,
        cloudSynthesis: null,
        friction,
        routing,
        manualTrigger: false,
      };
    }

    case "TOGGLE_OFFLINE":
      return { ...state, isOffline: !state.isOffline };

    case "CAPTURE_VOICE": {
      const packet = buildContextPacket(
        "Voice memo: Need to refactor the friction calculation module. The weight distribution feels off.",
        "voice-memo-001",
        "android-app",
      );
      const node: ContextNode = {
        id: crypto.randomUUID(),
        userId: "chiasma-default-user",
        packet,
        hemisphere: "system1",
        surface: "android-app",
        pending: state.isOffline,
        createdAt: new Date().toISOString(),
        syncedAt: state.isOffline ? null : new Date().toISOString(),
      };
      if (state.isOffline) {
        return { ...state, pendingQueue: [...state.pendingQueue, node] };
      }
      return { ...state, syncedNodes: [...state.syncedNodes, node] };
    }

    case "SCAN_WHITEBOARD": {
      const packet = buildContextPacket(
        "Whiteboard scan: Architecture diagram showing System 1 -> Corpus Callosum -> System 2 routing flow with Firestore sync.",
        "whiteboard-001",
        "android-app",
      );
      const node: ContextNode = {
        id: crypto.randomUUID(),
        userId: "chiasma-default-user",
        packet,
        hemisphere: "system1",
        surface: "android-app",
        pending: state.isOffline,
        createdAt: new Date().toISOString(),
        syncedAt: state.isOffline ? null : new Date().toISOString(),
      };
      if (state.isOffline) {
        return { ...state, pendingQueue: [...state.pendingQueue, node] };
      }
      return { ...state, syncedNodes: [...state.syncedNodes, node] };
    }

    case "SYNC_QUEUE": {
      const synced = state.pendingQueue.map((n) => ({
        ...n,
        pending: false,
        syncedAt: new Date().toISOString(),
      }));
      return {
        ...state,
        pendingQueue: [],
        syncedNodes: [...state.syncedNodes, ...synced],
      };
    }

    case "MANUAL_TRIGGER": {
      const routing = route({
        friction: state.friction,
        device: { hasNano: state.hasNano },
        config: buildConfig(state),
        manualTrigger: true,
      });
      return { ...state, manualTrigger: true, routing };
    }

    case "CLEAR_MANUAL_TRIGGER": {
      const routing = route({
        friction: state.friction,
        device: { hasNano: state.hasNano },
        config: buildConfig(state),
        manualTrigger: false,
      });
      return { ...state, manualTrigger: false, routing };
    }

    default:
      return state;
  }
}

interface SandboxContextValue {
  state: SandboxState;
  dispatch: React.Dispatch<Action>;
}

const SandboxContext = createContext<SandboxContextValue | null>(null);

export function SandboxProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);

  const firebaseBridge = useMemo(() => {
    const env = import.meta.env as Record<string, string | undefined>;
    return new ChiasmaFirebaseBridge({
      apiKey: env.VITE_FIREBASE_API_KEY,
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: env.VITE_FIREBASE_PROJECT_ID,
      storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
      messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
      appId: env.VITE_FIREBASE_APP_ID,
      appCheckDebugToken: env.VITE_APP_CHECK_DEBUG_TOKEN,
      recaptchaSiteKey: env.VITE_RECAPTCHA_SITE_KEY,
      cloudModel: env.VITE_GEMINI_CLOUD_MODEL,
    });
  }, []);

  // Hydrate real Chrome LanguageModel availability + Firebase Remote Config & Firestore
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [nanoCap, remoteConfig, recentNodes] = await Promise.all([
        detectNanoCapability(),
        firebaseBridge.fetchRemoteConfig(),
        firebaseBridge.isReady ? firebaseBridge.getRecentContextNodes("chiasma-default-user", 5) : Promise.resolve([]),
      ]);
      if (cancelled) return;
      dispatch({
        type: "HYDRATE_RUNTIME",
        // Keep sandbox demo interactive even on browsers without Chrome Prompt API flags
        hasNano: firebaseBridge.isReady ? nanoCap.hasNano : true,
        threshold: remoteConfig.frictionEscalationThreshold,
        cloudModel: remoteConfig.cloudModel,
        firebaseConnected: firebaseBridge.isReady,
        syncedNodes: recentNodes,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [firebaseBridge]);

  // Persist newly synced nodes to Firestore when Firebase is configured
  useEffect(() => {
    if (!firebaseBridge.isReady || state.isOffline || state.syncedNodes.length === 0) return;
    const latest = state.syncedNodes[state.syncedNodes.length - 1];
    firebaseBridge.saveContextNode(latest).catch(() => {});
  }, [firebaseBridge, state.isOffline, state.syncedNodes]);

  // Trigger real Firebase AI Logic System 2 synthesis when escalated & configured
  useEffect(() => {
    if (!firebaseBridge.isReady || state.routing?.hemisphere !== "system2" || !state.contextPacket) {
      return;
    }
    let cancelled = false;
    firebaseBridge
      .synthesizeWithSystem2(state.contextPacket, state.syncedNodes, {
        preferOnDevice: false,
        cloudModel: state.cloudModel,
      })
      .then((res) => {
        if (!cancelled) dispatch({ type: "SET_CLOUD_SYNTHESIS", text: res.text });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [firebaseBridge, state.routing?.hemisphere, state.contextPacket, state.syncedNodes, state.cloudModel]);

  return (
    <SandboxContext.Provider value={{ state, dispatch }}>
      {children}
    </SandboxContext.Provider>
  );
}

export function useSandbox() {
  const ctx = useContext(SandboxContext);
  if (!ctx) throw new Error("useSandbox must be used within SandboxProvider");
  return ctx;
}
