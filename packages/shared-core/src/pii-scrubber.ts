/**
 * PII Scrubber - local, on-device sensitive data detection and redaction.
 * Runs entirely in-memory before any text touches the network layer.
 */

import type { PIIMatch, PIIPatternType, ScrubResult } from "./types.js";

const PATTERN_DEFS: Array<{ type: PIIPatternType; source: string; flags: string }> = [
  { type: "stripe-key", source: String.raw`\b(?:sk|pk)_(?:live|test)_[A-Za-z0-9]{24,}\b`, flags: "g" },
  { type: "aws-key", source: String.raw`\bAKIA[0-9A-Z]{16}\b`, flags: "g" },
  { type: "google-api-key", source: String.raw`\bAIza[0-9A-Za-z\-_]{35}\b`, flags: "g" },
  { type: "jwt-token", source: String.raw`\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b`, flags: "g" },
  { type: "bearer-token", source: String.raw`\bBearer\s+[A-Za-z0-9._\-+\/=]{20,}\b`, flags: "gi" },
  { type: "private-key", source: String.raw`-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----`, flags: "g" },
  { type: "email", source: String.raw`\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b`, flags: "g" },
  { type: "credit-card", source: String.raw`\b\d(?:[ -]?\d){12,18}\b`, flags: "g" },
  { type: "phone", source: String.raw`\+?\d{1,3}?[ .-]?\(?\d{1,4}\)?[ .-]?\d{3,5}[ .-]?\d{3,5}\b`, flags: "g" },
];

export const REDACTION_PLACEHOLDER = "[REDACTED_PII]";

export function scrubPII(text: string): ScrubResult {
  const rawMatches: PIIMatch[] = [];

  for (const { type, source, flags } of PATTERN_DEFS) {
    const regex = new RegExp(source, flags);
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      rawMatches.push({
        type,
        matched: match[0],
        start: match.index,
        end: match.index + match[0].length,
      });
      if (match.index === regex.lastIndex) regex.lastIndex++;
    }
  }

  // Sort by start ascending, then longest match first so more specific patterns win overlaps
  rawMatches.sort((a, b) => a.start - b.start || b.end - a.end);

  // Merge/dedupe overlapping spans so slicing never corrupts text offsets
  const matches: PIIMatch[] = [];
  for (const m of rawMatches) {
    const prev = matches[matches.length - 1];
    if (prev && m.start < prev.end) {
      if (m.end > prev.end) {
        prev.end = m.end;
        prev.matched = text.slice(prev.start, prev.end);
      }
      continue;
    }
    matches.push({ ...m });
  }

  let redacted = text;
  for (let i = matches.length - 1; i >= 0; i--) {
    const m = matches[i];
    redacted = redacted.slice(0, m.start) + REDACTION_PLACEHOLDER + redacted.slice(m.end);
  }

  return { redacted, matches, hasPII: matches.length > 0 };
}

export function containsPII(text: string): boolean {
  for (const { source, flags } of PATTERN_DEFS) {
    const regex = new RegExp(source, flags);
    if (regex.test(text)) return true;
  }
  return false;
}
