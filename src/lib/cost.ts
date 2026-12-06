// Cost of one request. Prices are USD per 1M tokens (models.dev convention).
export interface Tier { above: number; input: number; output: number; cacheRead: number | null }
export interface Model {
  provider: string; providerName: string; id: string; name: string; family: string; released: string;
  context: number | null; input: number; output: number; cacheRead: number | null; cacheWrite: number | null;
  reasoning: number | null; batch: number | null; tiers: Tier[];
  fast?: { input: number; output: number; cacheRead: number | null; cacheWrite: number | null } | null;
}
// writeNew: agent loops write each turn's new input to cache so the next turn can read it.
export interface Task { input: number; output: number; reasoning: number; cached: number; perDay: number; batch: boolean; writeNew?: boolean }
export interface Cost { perRequest: number; perDay: number; perMonth: number; notes: string[]; tooLong: boolean }

export const DAYS_PER_MONTH = 30;

// Families shown by default: the newest model of each.
export const DEFAULT_FAMILIES = ['claude-opus', 'claude-sonnet', 'claude-haiku', 'gpt-astra', 'gpt-sol', 'gpt-luna', 'gemini', 'gemini-flash', 'grok', 'deepseek-pro', 'mistral-large'];

export function defaultIds(models: Model[]): string[] {
  const seen = new Set<string>();
  const ids: string[] = [];
  const newest = [...models].sort((a, b) => b.released.localeCompare(a.released));
  for (const m of newest) {
    if (DEFAULT_FAMILIES.includes(m.family) && !seen.has(m.family)) { seen.add(m.family); ids.push(m.id); }
  }
  return ids;
}

export function cost(m: Model, t: Task): Cost {
  const notes: string[] = [];
  const promptTokens = t.input;
  // Long-context pricing: the highest tier whose threshold the prompt passes.
  const tier = [...m.tiers].reverse().find((x) => promptTokens > x.above);
  const pin = tier?.input ?? m.input;
  const pout = tier?.output ?? m.output;
  const pcache = tier ? (tier.cacheRead ?? m.cacheRead) : m.cacheRead;
  const preason = m.reasoning ?? pout;
  if (tier) notes.push(`long-context price above ${Math.round(tier.above / 1000)}k`);

  const share = Math.min(Math.max(t.cached, 0), 100) / 100;
  let cachedTokens = t.input * share;
  if (cachedTokens > 0 && pcache == null) { notes.push('no cache price, billed as input'); cachedTokens = 0; }
  const fresh = t.input - cachedTokens;
  // Cache writes: providers that charge for them (Anthropic 5-minute writes 1.25× input, newer OpenAI models)
  // list a cache_write price; the others write at the normal input price.
  const writes = t.writeNew && pcache != null;
  const pwrite = writes ? (m.cacheWrite ?? pin) : pin;
  if (writes && m.cacheWrite != null && m.cacheWrite > pin) notes.push(`cache writes at ${(m.cacheWrite / m.input).toFixed(2).replace(/\.?0+$/, '')}× input`);

  let usd = (fresh * pwrite + cachedTokens * (pcache ?? 0) + t.output * pout + t.reasoning * preason) / 1e6;
  if (t.batch) {
    if (m.batch) usd *= 1 - m.batch;
    else notes.push('no batch discount');
  }
  const tooLong = m.context != null && t.input + t.output + t.reasoning > m.context;
  if (tooLong) notes.push('over the context window');
  const perDay = usd * t.perDay;
  return { perRequest: usd, perDay, perMonth: perDay * DAYS_PER_MONTH, notes, tooLong };
}

export function money(v: number): string {
  if (v === 0) return '$0';
  if (v < 0.01) return '$' + v.toFixed(5).replace(/0+$/, '');
  if (v < 1) return '$' + v.toFixed(3);
  if (v < 1000) return '$' + v.toFixed(2);
  return '$' + Math.round(v).toLocaleString('en-US');
}
