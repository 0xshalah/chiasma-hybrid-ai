export type {
  Hemisphere,
  Surface,
  FrictionScore,
  ContextPacket,
  ContextNode,
  DeviceCapability,
  RemoteConfigValues,
  PIIMatch,
  PIIPatternType,
  ScrubResult,
  RoutingDecision,
} from "./types.js";

export { scrubPII, containsPII, REDACTION_PLACEHOLDER } from "./pii-scrubber.js";

export {
  route,
  updateFriction,
  decayFriction,
  hemisphereLabel,
  DEFAULT_REMOTE_CONFIG,
  SUPPORTED_CLOUD_MODELS,
  resolveCloudModel,
  type SupportedCloudModel,
} from "./corpus-callosum.js";

export {
  buildContextPacket,
  estimateTokens,
  truncateToTokens,
  extractEntities,
  serializePacket,
  deserializePacket,
  MAX_PACKET_TOKENS,
} from "./context-packet.js";

export {
  detectNanoCapability,
  distillContextOnDevice,
} from "./nano-client.js";

export {
  ChiasmaFirebaseBridge,
  isFirebaseConfigured,
  sanitizePacketForNetwork,
  type ChiasmaFirebaseConfig,
  type System2SynthesisResult,
} from "./firebase-bridge.js";
