// Finds secrets and personal data in text and swaps them for stable labels.
// Same value → same label, so a scrubbed log still reads correctly ("[EMAIL_1] retried as [EMAIL_1]").

export interface Detector { id: string; label: string; group: string; re: RegExp; value?: number; check?: (s: string) => boolean; defaultOn: boolean }
export interface Finding { start: number; end: number; detector: Detector; value: string; tag: string }
export interface Result { text: string; findings: Finding[]; map: Map<string, string> }

const luhn = (s: string) => {
  const d = s.replace(/\D/g, '');
  if (d.length < 13 || d.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return sum % 10 === 0;
};
const ipv4ok = (s: string) => s.split('.').every((p) => Number(p) <= 255 && !(p.length > 1 && p.startsWith('0')));

// Order matters: earlier detectors win when matches overlap.
export const detectors: Detector[] = [
  { id: 'pem', label: 'PRIVATE_KEY', group: 'Keys and tokens', re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]+?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, defaultOn: true },
  { id: 'anthropic', label: 'ANTHROPIC_KEY', group: 'Keys and tokens', re: /\bsk-ant-[a-z]+\d{2}-[A-Za-z0-9_-]{20,}/g, defaultOn: true },
  { id: 'openai', label: 'OPENAI_KEY', group: 'Keys and tokens', re: /\bsk-(?:proj|svcacct|admin|None)-[A-Za-z0-9_-]{20,}|\bsk-[A-Za-z0-9]{32,}\b/g, defaultOn: true },
  { id: 'xai', label: 'XAI_KEY', group: 'Keys and tokens', re: /\bxai-[A-Za-z0-9]{40,}/g, defaultOn: true },
  { id: 'google', label: 'GOOGLE_KEY', group: 'Keys and tokens', re: /\bAIza[0-9A-Za-z_-]{35}\b/g, defaultOn: true },
  { id: 'github', label: 'GITHUB_TOKEN', group: 'Keys and tokens', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{22,}/g, defaultOn: true },
  { id: 'aws-id', label: 'AWS_KEY_ID', group: 'Keys and tokens', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, defaultOn: true },
  { id: 'aws-secret', label: 'AWS_SECRET', group: 'Keys and tokens', re: /aws_secret_access_key["']?\s*[:=]\s*["']?([A-Za-z0-9/+=]{40})/gi, value: 1, defaultOn: true },
  { id: 'stripe', label: 'STRIPE_KEY', group: 'Keys and tokens', re: /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}/g, defaultOn: true },
  { id: 'slack', label: 'SLACK_TOKEN', group: 'Keys and tokens', re: /\bxox[abposr]-[A-Za-z0-9-]{10,}/g, defaultOn: true },
  { id: 'hf', label: 'HF_TOKEN', group: 'Keys and tokens', re: /\bhf_[A-Za-z0-9]{30,}\b/g, defaultOn: true },
  { id: 'groq', label: 'GROQ_KEY', group: 'Keys and tokens', re: /\bgsk_[A-Za-z0-9]{40,}\b/g, defaultOn: true },
  { id: 'jwt', label: 'JWT', group: 'Keys and tokens', re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, defaultOn: true },
  { id: 'bearer', label: 'BEARER_TOKEN', group: 'Keys and tokens', re: /\b(?:Authorization|authorization)["']?\s*[:=]\s*["']?Bearer\s+([A-Za-z0-9._~+/-]{16,}=*)/g, value: 1, defaultOn: true },
  { id: 'url-pass', label: 'URL_PASSWORD', group: 'Keys and tokens', re: /\b[a-z][a-z0-9+.-]*:\/\/[^:\s/@]+:([^@\s/]{3,})@/gi, value: 1, defaultOn: true },
  { id: 'assign', label: 'SECRET', group: 'Keys and tokens', re: /\b(?:api[_-]?key|secret|access[_-]?token|auth[_-]?token|password|passwd|pwd)["']?\s*[:=]\s*["']?([^\s"',;}{]{8,})/gi, value: 1, defaultOn: true },
  { id: 'email', label: 'EMAIL', group: 'Personal data', re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, defaultOn: true },
  { id: 'card', label: 'CARD', group: 'Personal data', re: /\b(?:\d[ -]?){12,18}\d\b/g, check: luhn, defaultOn: true },
  { id: 'phone', label: 'PHONE', group: 'Personal data', re: /(?<![\w+])\+\d{1,3}[ -]?(?:\(?\d{2,4}\)?[ -]?){2,4}\d{2,4}\b/g, defaultOn: false },
  { id: 'user-path', label: 'USER', group: 'Personal data', re: /(?:[A-Za-z]:\\Users\\|\/Users\/|\/home\/)([^\\/\s"']+)/g, value: 1, defaultOn: true },
  { id: 'ipv4', label: 'IP', group: 'Network', re: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, check: ipv4ok, defaultOn: true },
  { id: 'ipv6', label: 'IPV6', group: 'Network', re: /\b(?:[0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}\b/g, defaultOn: true },
];

export function scrub(input: string, enabled: Set<string>): Result {
  type Raw = Finding & { priority: number };
  const found: Raw[] = [];
  detectors.forEach((d, priority) => {
    if (!enabled.has(d.id)) return;
    d.re.lastIndex = 0;
    for (const m of input.matchAll(d.re)) {
      const g = d.value ?? 0;
      const value = m[g];
      if (!value) continue;
      if (d.check && !d.check(value)) continue;
      const offset = g ? m[0].indexOf(value) : 0;
      const start = (m.index ?? 0) + offset;
      found.push({ start, end: start + value.length, detector: d, value, tag: '', priority });
    }
  });
  // Resolve overlaps: earlier start first, then detector priority, then longer match.
  found.sort((a, b) => a.start - b.start || a.priority - b.priority || b.end - a.end);
  const kept: Finding[] = [];
  let cursor = -1;
  for (const f of found) { if (f.start >= cursor) { kept.push(f); cursor = f.end; } }

  const map = new Map<string, string>();
  const counters = new Map<string, number>();
  let out = '';
  let last = 0;
  for (const f of kept) {
    let tag = map.get(f.value);
    if (!tag) {
      const n = (counters.get(f.detector.label) ?? 0) + 1;
      counters.set(f.detector.label, n);
      tag = `[${f.detector.label}_${n}]`;
      map.set(f.value, tag);
    }
    f.tag = tag;
    out += input.slice(last, f.start) + tag;
    last = f.end;
  }
  out += input.slice(last);
  return { text: out, findings: kept, map };
}

// Puts the originals back into text that came back from a model.
export function restore(text: string, map: Map<string, string>): { text: string; count: number } {
  let count = 0;
  const byTag = new Map([...map].map(([v, t]) => [t, v]));
  const res = text.replace(/\[[A-Z0-9_]+_\d+\]/g, (t) => { const v = byTag.get(t); if (v === undefined) return t; count++; return v; });
  return { text: res, count };
}

export function mask(v: string): string {
  const flat = v.replace(/\s+/g, ' ');
  if (flat.length <= 8) return flat[0] + '•'.repeat(Math.max(flat.length - 1, 1));
  return flat.slice(0, 4) + '•'.repeat(6) + flat.slice(-2);
}
