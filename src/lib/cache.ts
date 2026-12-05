// Prompt caching rules per provider, checked 2026-12-05.
// Anthropic, Google, DeepSeek: official docs. OpenAI: Azure OpenAI's mirror of the OpenAI guide
// (the OpenAI site was not reachable when checked), so OpenAI rules are marked as such in the UI.
// Prices always come from prices.json; this file only holds rules that prices cannot express.
import type { Model } from './cost';

export type Mode = 'shared' | 'agent';
export interface Plan {
  mode: Mode;
  prefix: number;    // tools + system prompt, the same on every request
  history: number;   // agent mode: conversation already sent before this turn (average)
  fresh: number;     // new tokens in this request
  output: number;
  perHour: number;   // requests per hour that share the prefix
}
export interface Verdict {
  provider: string; model: Model; status: 'cached' | 'short' | 'cold' | 'nodata';
  minTokens: number | null; ttlNote: string; advice: string[]; source: string; verified: boolean;
  noCache: number; withCache: number;
}

export const SOURCES = {
  anthropic: 'https://platform.claude.com/docs/en/build-with-claude/prompt-caching',
  openai: 'https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/prompt-caching',
  google: 'https://aistudio.google.com/docs/caching',
  deepseek: 'https://api-docs.deepseek.com/guides/kv_cache',
};

// Minimum cacheable prompt on the Claude API, by model id prefix.
const ANTHROPIC_MIN: [RegExp, number][] = [
  [/^claude-(fable|mythos)-5|^claude-opus-5-5|^claude-opus-5$|^claude-sonnet-5-5|^claude-haiku-5-5/, 512],
  [/^claude-opus-4-8|^claude-sonnet-5$|^claude-sonnet-4-6|^claude-opus-4-1|^claude-opus-4$|^claude-sonnet-4$/, 1024],
  [/^claude-opus-4-7/, 2048],
  [/^claude-opus-4-6|^claude-opus-4-5|^claude-haiku-4-5/, 4096],
];
const anthropicMin = (id: string) => ANTHROPIC_MIN.find(([re]) => re.test(id))?.[1] ?? null;
const geminiMin = (id: string) => (/gemini-2\.5/.test(id) ? 2048 : 4096);
// GPT-5.6 and later bill cache writes and keep caches 30 min by default; older models: free writes, ~5–10 min in memory.
const openaiNew = (m: Model) => m.cacheWrite != null;

const per = (t: number, price: number) => (t * price) / 1e6;

export function plan(m: Model, p: Plan): Verdict {
  const cacheable = p.prefix + (p.mode === 'agent' ? p.history : 0);
  const prompt = cacheable + p.fresh;
  const noCache = per(prompt, m.input) + per(p.output, m.output);
  const interval = p.perHour > 0 ? 60 / p.perHour : Infinity; // minutes between requests
  const base = { provider: m.provider, model: m, noCache, advice: [] as string[], source: (SOURCES as any)[m.provider] ?? '', verified: m.provider !== 'openai' };
  const read = m.cacheRead;
  if (read == null) return { ...base, status: 'nodata', minTokens: null, ttlNote: 'No cache price for this model.', withCache: noCache };

  if (m.provider === 'anthropic') {
    const min = anthropicMin(m.id);
    const w5 = m.cacheWrite ?? m.input * 1.25;
    const w1h = m.input * 2;
    if (min != null && cacheable < min) return { ...base, status: 'short', minTokens: min, ttlNote: '', withCache: noCache, advice: [`The stable part is ${cacheable.toLocaleString('en-US')} tokens; this model caches from ${min.toLocaleString('en-US')}. Shorter prompts are sent uncached, no error.`] };
    const ttl = interval <= 5 ? '5m' : interval <= 60 ? '1h' : 'none';
    const wp = ttl === '1h' ? w1h : w5;
    // Agent loop: this turn's new input and the previous output are written so the next request can read them.
    const newPart = p.mode === 'agent' ? per(p.fresh + p.output, wp) : per(p.fresh, m.input);
    const warm = per(cacheable, read) + newPart + per(p.output, m.output);
    const cold = per(cacheable, wp) + (p.mode === 'agent' ? per(p.fresh, wp) : per(p.fresh, m.input)) + per(p.output, m.output);
    const advice = [
      'Breakpoint 1: on the last tool definition (tools are cached first).',
      'Breakpoint 2: on the last system block. Keep dates, user names and IDs out of it.',
    ];
    if (p.mode === 'agent') advice.push('Breakpoint 3: on the last message, moving it forward each turn. Past 20 blocks without a write, add another breakpoint earlier.');
    if (ttl === '1h') advice.push(`Requests come every ${interval.toFixed(0)} min, longer than the 5-minute default. Use "ttl": "1h" (writes cost 2× input instead of 1.25×).`);
    if (ttl === 'none') return { ...base, status: 'cold', minTokens: min, ttlNote: 'Gap between requests is longer than the 1-hour maximum.', withCache: cold, advice: ['At this rate every request rewrites the cache, which costs more than not caching. Drop the breakpoints, or batch the requests closer together.'] };
    return { ...base, status: 'cached', minTokens: min, ttlNote: ttl === '5m' ? '5-minute cache, refreshed free on each hit.' : '1-hour cache.', withCache: Math.min(warm, noCache), advice };
  }

  if (m.provider === 'openai') {
    const min = 1024;
    const isNew = openaiNew(m);
    const ttlMin = isNew ? 30 : 5;
    if (prompt < min) return { ...base, status: 'short', minTokens: min, ttlNote: '', withCache: noCache, advice: [`Caching starts at ${min} tokens; this prompt is about ${prompt.toLocaleString('en-US')}.`] };
    if (interval > (isNew ? 12 * 60 : 24 * 60)) return { ...base, status: 'cold', minTokens: min, ttlNote: '', withCache: noCache, advice: ['Requests are further apart than the longest retention option, so the cache will be gone each time.'] };
    const write = isNew && p.mode === 'agent' ? per(p.fresh + p.output, m.cacheWrite! - m.input) : 0;
    const warm = per(cacheable, read) + per(p.fresh, m.input) + write + per(p.output, m.output);
    const advice = ['Caching is automatic. Put tools, then the system prompt, then the conversation; keep the first 1,024 tokens identical across requests.'];
    if (isNew) advice.push(p.mode === 'shared' ? 'GPT-5.6 and later bill cache writes. Set prompt_cache_options.mode to "explicit" with a breakpoint after the shared prefix, so each new question is not written to cache.' : 'GPT-5.6 and later bill cache writes; the default breakpoint on the latest message fits an agent loop.');
    else advice.push('Send prompt_cache_key per user or task so similar requests land on the same cache. Above about 15 requests a minute per key, spread across keys.');
    if (interval > ttlMin) advice.push(isNew ? `Requests come every ${interval.toFixed(0)} min. Set prompt_cache_options.ttl to "12h" (default 30 min).` : `Requests come every ${interval.toFixed(0)} min. Set prompt_cache_retention to "24h" if the model supports it; in-memory caches clear after 5–10 idle minutes.`);
    return { ...base, status: 'cached', minTokens: min, ttlNote: isNew ? 'Default 30 min, up to 12 h.' : 'In memory 5–10 min, or 24 h where supported.', withCache: Math.min(warm, noCache), advice };
  }

  if (m.provider === 'google') {
    const min = geminiMin(m.id);
    if (prompt < min) return { ...base, status: 'short', minTokens: min, ttlNote: '', withCache: noCache, advice: [`Implicit caching starts at ${min.toLocaleString('en-US')} tokens on the Gemini API; this prompt is about ${prompt.toLocaleString('en-US')}.`] };
    const warm = per(cacheable, read) + per(p.fresh, m.input) + per(p.output, m.output);
    const advice = ['Implicit caching is on by default, with no write fee. Keep the shared part at the start of the request.', 'Hits are best effort, not guaranteed. Check usageMetadata.cachedContentTokenCount in responses.'];
    if (/gemini-4/.test(m.id)) advice.push('Gemini 4 supports implicit caching only; explicit caches are not available.');
    return { ...base, status: 'cached', minTokens: min, ttlNote: 'Best effort, up to 24 h.', withCache: Math.min(warm, noCache), advice };
  }

  if (m.provider === 'deepseek') {
    const warm = per(cacheable, read) + per(p.fresh, m.input) + per(p.output, m.output);
    return { ...base, status: 'cached', minTokens: null, ttlNote: 'Disk cache, kept hours to days, best effort.', withCache: Math.min(warm, noCache), advice: ['Caching is automatic. A hit needs an exact match of a stored prefix, so keep the shared part identical and first.', 'Check prompt_cache_hit_tokens in the response.'] };
  }

  return { ...base, status: 'nodata', minTokens: null, ttlNote: 'Caching rules for this provider are not covered yet.', withCache: noCache };
}

// Things near the top of a prompt that change between requests and break prefix caching.
const VOLATILE: [RegExp, string][] = [
  [/\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2})?/, 'a date or time'],
  [/\b(?:today is|current (?:date|time)|now is)\b/i, 'the current date'],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i, 'a UUID'],
  [/\{\{[^}]+\}\}|\$\{[^}]+\}|\{[a-z_]+\}/i, 'a template variable'],
  [/\b(?:user(?:name)?|customer|session|request)[ _-]?id\b\s*[:=]/i, 'a per-user ID'],
];
export function lint(text: string): { line: number; what: string; text: string }[] {
  const out: { line: number; what: string; text: string }[] = [];
  text.split('\n').forEach((l, i) => {
    for (const [re, what] of VOLATILE) if (re.test(l)) { out.push({ line: i + 1, what, text: l.trim().slice(0, 120) }); break; }
  });
  return out;
}

// No tokenizer for Claude or Gemini runs in a browser, so all counts are estimates: ~4 characters per token for English
// prose, ~3 for JSON and code.
export const estimate = (text: string, json = false) => Math.ceil(text.length / (json ? 3 : 4));
