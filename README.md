# buddykit

Small browser tools for people who build agents. Every tool runs in the visitor's tab: nothing they type or paste is sent anywhere.

Live: https://buddykit.dev · by [@dyorbuddy](https://x.com/dyorbuddy)

## Tools

| Tool | Path | What it does |
|---|---|---|
| Cost per task | `/ai/cost-per-task/` | Price of one request across 50+ models, per day and month |
| Cache planner | `/ai/cache-planner/` | What each provider caches, where breakpoints go, which lines break the cache |
| Strict schema check | `/ai/strict-schema/` | Will OpenAI, Anthropic and Gemini accept a JSON Schema in strict mode, plus a fixed version |
| MCP config | `/ai/mcp-config/` | One server → configs for Claude Code, Claude Desktop, Cursor, VS Code and Codex |
| Secret scrubber | `/ai/secret-scrubber/` | Keys, tokens, emails and IPs → stable labels, and back |
| Claude Code spend | `/ai/claude-code-spend/` | Local Claude Code logs → cost at API prices by day, project and model |

Provider rules in `src/lib/cache.ts`, `src/lib/schema.ts` and `src/lib/mcp.ts` were checked on 2026-12-05. OpenAI's site, Cursor's docs and Codex's docs were not reachable that day; those rules come from Azure's copy of the OpenAI guide, search excerpts and the Codex source, and the UI says so.

## Run locally

Needs Node 22.23 or newer (`.node-version` pins 24).

```sh
npm install
npm run dev      # http://localhost:4321
npm run build    # static site in dist/
```

## Prices

`src/data/prices.json` is a trimmed copy of the [models.dev](https://models.dev) catalog: first-party APIs only (Anthropic, OpenAI, Google, xAI, DeepSeek, Mistral), text models, no deprecated ones. Prices are USD per million tokens.

- `npm run prices` refreshes it by hand.
- `.github/workflows/prices.yml` runs the same script every day and commits only when a price changes. The git history of that file is the price change log, and each commit triggers a Cloudflare rebuild.

## Deploy

Cloudflare Workers with static assets (`wrangler.jsonc`), no server code.

One-time setup in the Cloudflare dashboard:

1. Workers & Pages → Create → Import a repository → connect GitHub (account `VladimirNalivaiko`) → pick `buddykit`.
2. Build command `npm run build`, deploy command `npx wrangler deploy`. Leave the root directory empty.
3. After the first deploy: the Worker → Settings → Domains & Routes → Add custom domain → `buddykit.dev`.
4. Optional: Web Analytics (no cookies) for the domain.

Every push to `main` deploys. Other branches get preview URLs.

## Free AI for builders (`/ai/free/`)

- Free models: from models.dev, refreshed by the daily price sync (`free` in `src/data/prices.json`; OpenRouter `:free`, NVIDIA chat models, Google $0 models).
- Free API tiers, credit programs and "no longer free": hand-checked against official pages in `src/data/free.ts`, last check 2026-12-06. **Recheck monthly**; free tiers and programs change often. Entries whose official page was unreachable are marked "Not verified".
- No referral links on this page.

## Analytics

[Umami Cloud](https://umami.is), cookieless, loaded only on buddykit.dev (`data-domains`), respects Do Not Track. It counts page views and a few named actions (`src/lib/track.ts`): `tool-used`, `preset`, `copy`, `shared-link-open`, `logs-loaded` (file-count bucket only), `client-tab`, `provider-tab`, `import-used`, `restore-used`, `theme`, `follow-click`, `source-click`. Events never carry text, files, schemas or amounts a visitor entered.

Cloudflare's zone analytics counts every request, bots included, so it is not a visitor count.

## Layout

- `src/data/catalog.ts`: sections → categories → tools. A new section (for example markets) adds an entry here and a folder under `src/pages/<section>/`.
- `src/styles/global.css`: colour tokens, each with a light and a dark value.
- `src/lib/cost.ts`: the cost formula shared by the home page example and the tool.
- `scripts/make-og.py`: renders the 1200×630 preview cards in `public/og/`.
