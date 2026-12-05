// Pulls the models.dev catalog and writes a small price file for the site.
// Run: npm run prices. The daily GitHub Action runs it and commits only when prices change,
// so the git history of src/data/prices.json is the price change log.
import { readFile, writeFile } from 'node:fs/promises';

const SOURCE = 'https://models.dev/api.json';
const OUT = new URL('../src/data/prices.json', import.meta.url);

// First-party APIs only. Resellers repeat the same models at other prices.
const PROVIDERS = ['anthropic', 'openai', 'google', 'xai', 'deepseek', 'mistral'];
// Mistral's API also hosts other labs' models; keep Mistral's own.
const OWN_FAMILY = { mistral: /^(mistral|ministral|magistral|codestral|devstral|pixtral)/ };
// Aliases and special builds that would duplicate or confuse the list.
const SKIP_ID = /(latest|preview|exp|healthcare|deep-research|multi-agent|vision)/;
// Batch APIs with a flat 50% discount. Others get no batch price.
const BATCH = { anthropic: 0.5, openai: 0.5, google: 0.5 };

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function pickTiers(cost) {
  const tiers = Array.isArray(cost.tiers) ? cost.tiers : [];
  return tiers
    .filter((t) => t?.tier?.type === 'context' && num(t.tier.size) && num(t.input) && num(t.output))
    .map((t) => ({ above: t.tier.size, input: t.input, output: t.output, cacheRead: num(t.cache_read) }))
    .sort((a, b) => a.above - b.above);
}

// Some models have a faster, pricier mode (e.g. Claude Code fast mode).
function pickFast(m) {
  const f = m.experimental?.modes?.fast?.cost;
  if (!f || !num(f.input) || !num(f.output)) return null;
  return { input: f.input, output: f.output, cacheRead: num(f.cache_read), cacheWrite: num(f.cache_write) };
}

function reduce(api) {
  const models = [];
  for (const pid of PROVIDERS) {
    const p = api[pid];
    if (!p?.models) continue;
    for (const m of Object.values(p.models)) {
      const c = m.cost ?? {};
      if (!num(c.input) || !num(c.output)) continue;
      if (m.type && !['chat', 'text'].includes(m.type)) continue;
      if (!m.modalities?.output?.includes('text')) continue;
      if (m.status === 'deprecated') continue;
      if (SKIP_ID.test(m.id)) continue;
      if (OWN_FAMILY[pid] && !OWN_FAMILY[pid].test(m.family ?? m.id)) continue;
      models.push({
        provider: pid,
        providerName: p.name,
        id: m.id,
        name: m.name,
        family: m.family ?? m.id,
        released: m.release_date ?? '',
        context: num(m.limit?.context),
        input: c.input,
        output: c.output,
        cacheRead: num(c.cache_read),
        cacheWrite: num(c.cache_write),
        reasoning: num(c.reasoning),
        batch: BATCH[pid] ?? null,
        tiers: pickTiers(c),
        fast: pickFast(m),
      });
    }
  }
  // Newest first inside each provider; providers in the order above.
  models.sort((a, b) => PROVIDERS.indexOf(a.provider) - PROVIDERS.indexOf(b.provider) || b.released.localeCompare(a.released) || a.id.localeCompare(b.id));
  return models;
}

const res = await fetch(SOURCE, { headers: { 'user-agent': 'buddykit-price-sync' } });
if (!res.ok) throw new Error(`models.dev answered ${res.status}`);
const models = reduce(await res.json());
if (models.length < 20) throw new Error(`only ${models.length} models parsed, refusing to overwrite`);

let previous = null;
try { previous = JSON.parse(await readFile(OUT, 'utf8')); } catch {}
const same = previous && JSON.stringify(previous.models) === JSON.stringify(models);
if (same) {
  console.log(`no price changes (${models.length} models)`);
} else {
  const today = new Date();
  const changedAt = `${today.getUTCFullYear()}-${String(today.getUTCMonth() + 1).padStart(2, '0')}-${String(today.getUTCDate()).padStart(2, '0')}`;
  await writeFile(OUT, JSON.stringify({ source: SOURCE, changedAt, models }, null, 1) + '\n');
  console.log(`wrote ${models.length} models, changedAt ${changedAt}`);
}
