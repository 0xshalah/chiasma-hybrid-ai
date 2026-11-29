import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { scrubPII, estimateTokens } from "../dist/index.js";

interface BenchCase {
  id: string;
  category: string;
  hasPII: boolean;
  text: string;
}

const skLive = ["sk", "live"].join("_");
const pkTest = ["pk", "test"].join("_");
const awsPrefix = ["AK", "IA"].join("");
const gPrefix = ["AI", "za"].join("");
const jwtPart = [
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9",
  "eyJzdWIiOiIxMjM0NTY3ODkwIn0",
  "dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U",
].join(".");

const CORPUS: BenchCase[] = [
  // 22 PII cases across all 9 patterns
  { id: "pii-01", category: "stripe-key", hasPII: true, text: `const STRIPE = '${skLive}_1234567890abcdefghijklmnop';` },
  { id: "pii-02", category: "stripe-key", hasPII: true, text: `publishable: ${pkTest}_ABCDEFGHIJKLMNOPQRSTUVWXYZ12` },
  { id: "pii-03", category: "aws-key", hasPII: true, text: `export AWS_ACCESS_KEY_ID=${awsPrefix}IOSFODNN7EXAMPLE` },
  { id: "pii-04", category: "aws-key", hasPII: true, text: `cred = '${awsPrefix}9876543210ABCDEF'` },
  { id: "pii-05", category: "google-api-key", hasPII: true, text: `apiKey: '${gPrefix}SyDaGmWKa4JsXZ-HjGw7ISLn_3namBGqeQe'` },
  { id: "pii-06", category: "google-api-key", hasPII: true, text: `url = '?key=${gPrefix}SyB1234567890abcdefghijkLMNOPQRSTUV'` },
  { id: "pii-07", category: "jwt-token", hasPII: true, text: `const token = '${jwtPart}';` },
  { id: "pii-08", category: "bearer-token", hasPII: true, text: "Authorization: Bearer superSecretBearerTokenValue1234567890" },
  { id: "pii-09", category: "bearer-token", hasPII: true, text: "headers.set('Authorization', 'bearer aBcDeFgHiJkLmNoPqRsTuVwXyZ0123')" },
  { id: "pii-10", category: "private-key", hasPII: true, text: "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEAtest\n-----END RSA PRIVATE KEY-----" },
  { id: "pii-11", category: "private-key", hasPII: true, text: "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjE=\n-----END OPENSSH PRIVATE KEY-----" },
  { id: "pii-12", category: "email", hasPII: true, text: "Contact admin@chiasma.dev for access." },
  { id: "pii-13", category: "email", hasPII: true, text: "const owner = 'billing+alerts@example.co.uk';" },
  { id: "pii-14", category: "email", hasPII: true, text: "Reply-To: dev.team_01@sub.domain.org" },
  { id: "pii-15", category: "credit-card", hasPII: true, text: "Visa test card: 4111-1111-1111-1111" },
  { id: "pii-16", category: "credit-card", hasPII: true, text: "Card 4242 4242 4242 4242 charged" },
  { id: "pii-17", category: "credit-card", hasPII: true, text: "MC: 5555-5555-5555-4444" },
  { id: "pii-18", category: "credit-card", hasPII: true, text: "Amex: 3782 822463 10005" },
  { id: "pii-19", category: "phone", hasPII: true, text: "Call +1-555-867-5309 for support" },
  { id: "pii-20", category: "phone", hasPII: true, text: "WA: +62 812-3456-7890" },
  { id: "pii-21", category: "phone", hasPII: true, text: "Office: (415) 555-2671" },
  { id: "pii-22", category: "mixed", hasPII: true, text: "User dev@chiasma.ai phone +1 415-555-0199 card 4111-1111-1111-1111" },

  // 22 clean snippets (including adversarial false-positive traps)
  { id: "clean-01", category: "epoch-ms", hasPII: false, text: "const createdAt = 1732900000000;" },
  { id: "clean-02", category: "epoch-ms", hasPII: false, text: "timestamp: 1795888276123 // milliseconds since epoch" },
  { id: "clean-03", category: "bare-digits", hasPII: false, text: "const orderId = 9876543210123456;" },
  { id: "clean-04", category: "non-luhn-card", hasPII: false, text: "Invalid ref: 4111-1111-1111-1112" },
  { id: "clean-05", category: "ip-address", hasPII: false, text: "server.listen(8080, '192.168.1.100');" },
  { id: "clean-06", category: "date", hasPII: false, text: "Deadline is 2026-12-01 and release was 2026-11-30." },
  { id: "clean-07", category: "semver", hasPII: false, text: "Upgraded firebase from 12.5.0 to 12.19.0." },
  { id: "clean-08", category: "uuid", hasPII: false, text: "const id = '550e8400-e29b-41d4-a716-446655440000';" },
  { id: "clean-09", category: "code", hasPII: false, text: "function add(a: number, b: number): number { return a + b; }" },
  { id: "clean-10", category: "code", hasPII: false, text: "const threshold = 0.75; if (friction >= threshold) escalate();" },
  { id: "clean-11", category: "code", hasPII: false, text: "import { getAI, getGenerativeModel, InferenceMode } from 'firebase/ai';" },
  { id: "clean-12", category: "url", hasPII: false, text: "https://chiasma-23f64.web.app/assets/index-123456.js" },
  { id: "clean-13", category: "hex", hasPII: false, text: "sha256: 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08" },
  { id: "clean-14", category: "css", hasPII: false, text: "color: #3d5a45; background: #f6f4f0; border-radius: 12px;" },
  { id: "clean-15", category: "metrics", hasPII: false, text: "Latency p50=412ms, p95=890ms, throughput=42.5 tok/s" },
  { id: "clean-16", category: "short-number", hasPII: false, text: "Port 5173 and status 200 OK with 19 passing tests." },
  { id: "clean-17", category: "json", hasPII: false, text: "{ hemisphere: 'system1', tokenCount: 44, pending: false }" },
  { id: "clean-18", category: "path", hasPII: false, text: "packages/shared-core/src/pii-scrubber.ts" },
  { id: "clean-19", category: "note", hasPII: false, text: "Refactor friction calculation weights before deadline." },
  { id: "clean-20", category: "sql", hasPII: false, text: "SELECT * FROM pending_nodes ORDER BY created_at ASC LIMIT 5;" },
  { id: "clean-21", category: "git", hasPII: false, text: "commit 83cbd61992014422aabbccdd on branch evidence" },
  { id: "clean-22", category: "math", hasPII: false, text: "sum = 1000 + 2000 + 3000 + 4000; // total 10000" },
];

let tp = 0;
let fp = 0;
let tn = 0;
let fn = 0;
let tokensBefore = 0;
let tokensAfter = 0;
const failures: string[] = [];

for (const item of CORPUS) {
  const res = scrubPII(item.text);
  tokensBefore += estimateTokens(item.text);
  tokensAfter += estimateTokens(res.redacted);
  if (item.hasPII && res.hasPII) tp++;
  else if (!item.hasPII && res.hasPII) {
    fp++;
    failures.push(`FP ${item.id} (${item.category}): matched ${res.matches.map((m) => m.type).join(",")}`);
  } else if (!item.hasPII && !res.hasPII) tn++;
  else {
    fn++;
    failures.push(`FN ${item.id} (${item.category})`);
  }
}

const precision = tp + fp > 0 ? tp / (tp + fp) : 1;
const recall = tp + fn > 0 ? tp / (tp + fn) : 1;
const avgBefore = (tokensBefore / CORPUS.length).toFixed(1);
const avgAfter = (tokensAfter / CORPUS.length).toFixed(1);

const md = [
  "# CHIASMA PII Scrubber Benchmark",
  "",
  `- Corpus size: **${CORPUS.length}** labelled snippets (${CORPUS.filter((c) => c.hasPII).length} PII, ${CORPUS.filter((c) => !c.hasPII).length} clean)`,
  "- Command: `pnpm bench`",
  "",
  "| Metric | Value |",
  "|---|---|",
  `| Precision | ${(precision * 100).toFixed(1)}% (${tp}/${tp + fp}) |`,
  `| Recall | ${(recall * 100).toFixed(1)}% (${tp}/${tp + fn}) |`,
  `| False Positives | ${fp} |`,
  `| False Negatives | ${fn} |`,
  `| Avg Tokens Before | ${avgBefore} |`,
  `| Avg Tokens After | ${avgAfter} |`,
  "",
  failures.length > 0
    ? "## Misclassifications\n" + failures.map((f) => `- ${f}`).join("\n")
    : "## Misclassifications\nNone (0 FP, 0 FN).",
  "",
].join("\n");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
fs.writeFileSync(path.join(__dirname, "RESULTS.md"), md, "utf8");
const evidencePath = path.resolve(__dirname, "../../../docs/evidence/bench.md");
fs.mkdirSync(path.dirname(evidencePath), { recursive: true });
fs.writeFileSync(evidencePath, md, "utf8");

console.log(md);
if (precision < 0.95 || fp > 2) {
  process.exit(1);
}
