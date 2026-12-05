// Reads Claude Code session logs (~/.claude/projects/**/*.jsonl) and prices every API response.
// One response is written as several lines (one per content block), so lines are de-duplicated
// by message id + request id before counting. Subagent logs live in <session>/subagents/.
import type { Model } from './cost';

export interface Usage {
  key: string; ts: string; day: string; model: string; project: string; session: string; sidechain: boolean; fast: boolean;
  input: number; output: number; cacheRead: number; write5m: number; write1h: number;
}
export interface Priced extends Usage { usd: number; cacheSaved: number; priced: boolean }

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export function parseLines(text: string, into: Map<string, Usage>): number {
  let lines = 0;
  for (const line of text.split('\n')) {
    if (!line.includes('"usage"')) continue;
    let o: any;
    try { o = JSON.parse(line); } catch { continue; }
    const m = o?.message;
    const u = m?.usage;
    if (o?.type !== 'assistant' || !u || !m?.model || m.model === '<synthetic>') continue;
    lines++;
    const key = `${m.id ?? ''}:${o.requestId ?? o.uuid ?? ''}`;
    const cc = u.cache_creation ?? {};
    const split = n(cc.ephemeral_5m_input_tokens) + n(cc.ephemeral_1h_input_tokens);
    const total = n(u.cache_creation_input_tokens);
    const ts = String(o.timestamp ?? '');
    into.set(key, {
      key, ts, day: localDay(ts), model: String(m.model), project: String(o.cwd ?? 'unknown'), session: String(o.sessionId ?? ''),
      sidechain: !!o.isSidechain, fast: u.speed === 'fast',
      input: n(u.input_tokens), output: n(u.output_tokens), cacheRead: n(u.cache_read_input_tokens),
      // Older logs only have the total; Claude Code writes 5-minute cache by default there.
      write5m: split ? n(cc.ephemeral_5m_input_tokens) : total,
      write1h: split ? n(cc.ephemeral_1h_input_tokens) : 0,
    });
  }
  return lines;
}

function localDay(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return 'unknown';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// claude-haiku-4-5-20251001 → claude-haiku-4-5; falls back to the newest model of the same family.
export function findModel(id: string, models: Model[]): Model | undefined {
  const exact = models.find((m) => m.id === id);
  if (exact) return exact;
  const base = id.replace(/-\d{8}$/, '').replace(/\[.*\]$/, '');
  return models.find((m) => m.id === base) ?? models.find((m) => base.startsWith(m.id));
}

export function price(u: Usage, models: Model[]): Priced {
  const m = findModel(u.model, models);
  if (!m) return { ...u, usd: 0, cacheSaved: 0, priced: false };
  const base = u.fast && m.fast ? m.fast : m;
  const prompt = u.input + u.cacheRead + u.write5m + u.write1h;
  const tier = u.fast ? undefined : [...m.tiers].reverse().find((t) => prompt > t.above);
  const pin = tier?.input ?? base.input;
  const pout = tier?.output ?? base.output;
  const pread = (tier?.cacheRead ?? base.cacheRead) ?? pin * 0.1;
  // Anthropic: 5-minute cache writes cost 1.25× input, 1-hour writes 2× input.
  const p5 = base.cacheWrite ?? pin * 1.25;
  const p1h = pin * 2;
  const usd = (u.input * pin + u.output * pout + u.cacheRead * pread + u.write5m * p5 + u.write1h * p1h) / 1e6;
  const cacheSaved = (u.cacheRead * (pin - pread)) / 1e6;
  return { ...u, usd, cacheSaved, priced: true };
}

export interface Row { name: string; usd: number; requests: number; tokens: number }
export function group(rows: Priced[], by: (r: Priced) => string): Row[] {
  const g = new Map<string, Row>();
  for (const r of rows) {
    const k = by(r);
    const cur = g.get(k) ?? { name: k, usd: 0, requests: 0, tokens: 0 };
    cur.usd += r.usd; cur.requests += 1; cur.tokens += r.input + r.output + r.cacheRead + r.write5m + r.write1h;
    g.set(k, cur);
  }
  return [...g.values()].sort((a, b) => b.usd - a.usd);
}

export function shortPath(p: string): string {
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts.slice(-2).join('/') || p;
}

export function tokens(v: number): string {
  if (v >= 1e9) return (v / 1e9).toFixed(1) + 'B';
  if (v >= 1e6) return (v / 1e6).toFixed(1) + 'M';
  if (v >= 1e3) return (v / 1e3).toFixed(0) + 'k';
  return String(v);
}
