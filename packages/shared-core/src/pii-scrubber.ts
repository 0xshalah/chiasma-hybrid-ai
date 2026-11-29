/**
 * PII Scrubber - local, on-device sensitive data detection and redaction.
 * Runs entirely in-memory before any text touches the network layer.
 *
 * Hardened validators:
 * - credit-card: issuer prefix (Visa 4, MC 51-55, Amex 34/37, Discover 6011/65)
 *   + Luhn checksum + separator/group validation (rejects epoch-ms & bare IDs).
 * - phone: 10-15 digits requiring leading '+' or explicit separators (never bare digit runs).
 */

import type { PIIMatch, PIIPatternType, ScrubResult } from "./types.js";

interface PatternDef {
  type: PIIPatternType;
  source: string;
  flags: string;
  validate?: (matched: string) => boolean;
}

export function passesLuhn(digits: string): boolean {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (n < 0 || n > 9) return false;
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

function isValidCreditCard(matched: string): boolean {
  const digits = matched.replace(/[ -]/g, "");
  if (digits.length < 13 || digits.length > 19) return false;
  // Issuer prefix check: Visa (4), Mastercard (51-55), Amex (34|37), Discover (6011|65)
  if (!/^(?:4\d{12}(?:\d{3})?(?:\d{3})?|5[1-5]\d{14}|3[47]\d{13}|6(?:011|5\d{2})\d{12})$/.test(digits)) {
    return false;
  }
  // If separators are used, reject irregular single-digit splits
  if (/[ -]/.test(matched)) {
    const groups = matched.split(/[ -]/);
    if (groups.some((g) => g.length < 3 || g.length > 6)) return false;
  }
  return passesLuhn(digits);
}

function isValidPhone(matched: string): boolean {
  const trimmed = matched.trim();
  const hasPlus = trimmed.startsWith("+");
  const hasSep = /[ .\-()]/.test(trimmed);
  // Never match bare digit runs (timestamps, IDs, hashes)
  if (!hasPlus && !hasSep) return false;
  // Reject date-like YYYY-MM-DD or semantic versions like 1.2.3.4
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
  if (/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 15;
}

const PATTERN_DEFS: PatternDef[] = [
  { type: "stripe-key", source: String.raw`\b(?:sk|pk)_(?:live|test)_[A-Za-z0-9]{24,}\b`, flags: "g" },
  { type: "aws-key", source: String.raw`\bAKIA[0-9A-Z]{16}\b`, flags: "g" },
  { type: "google-api-key", source: String.raw`\bAIza[0-9A-Za-z\-_]{35}\b`, flags: "g" },
  { type: "jwt-token", source: String.raw`\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b`, flags: "g" },
  { type: "bearer-token", source: String.raw`\bBearer\s+[A-Za-z0-9._\-+\/=]{20,}\b`, flags: "gi" },
  { type: "private-key", source: String.raw`-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----`, flags: "g" },
  { type: "email", source: String.raw`\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b`, flags: "g" },
  {
    type: "credit-card",
    source: String.raw`\b(?:4\d{3}|5[1-5]\d{2}|3[47]\d{2}|6(?:011|5\d{2}))(?:[ -]?\d){9,15}\b`,
    flags: "g",
    validate: isValidCreditCard,
  },
  {
    type: "phone",
    source: String.raw`(?<![\d-])(?:\+\d{1,3}[ .-]?)?(?:\(\d{2,4}\)|\d{2,4})[ .-]?\d{3,4}[ .-]?\d{3,5}(?![\d-])`,
    flags: "g",
    validate: isValidPhone,
  },
];

export const REDACTION_PLACEHOLDER = "[REDACTED_PII]";

export function scrubPII(text: string): ScrubResult {
  const rawMatches: PIIMatch[] = [];

  for (const { type, source, flags, validate } of PATTERN_DEFS) {
    const regex = new RegExp(source, flags);
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      if (validate && !validate(match[0])) {
        if (match.index === regex.lastIndex) regex.lastIndex++;
        continue;
      }
      rawMatches.push({
        type,
        matched: match[0],
        start: match.index,
        end: match.index + match[0].length,
      });
      if (match.index === regex.lastIndex) regex.lastIndex++;
    }
  }

  rawMatches.sort((a, b) => a.start - b.start || b.end - a.end);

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
  return scrubPII(text).hasPII;
}
