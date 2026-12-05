# buddykit

Small browser tools for people who build agents. Every tool runs in the visitor's tab: nothing they type or paste is sent anywhere.

Live: https://buddykit.dev · by [@dyorbuddy](https://x.com/dyorbuddy)

## Tools

| Tool | Status | Path |
|---|---|---|
| Cost per task | live | `/ai/cost-per-task/` |
| Cache planner, Strict schema check, MCP config, Secret scrubber, Claude Code spend | soon | — |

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

## Layout

- `src/data/catalog.ts`: sections → categories → tools. A new section (for example markets) adds an entry here and a folder under `src/pages/<section>/`.
- `src/styles/global.css`: colour tokens, each with a light and a dark value.
- `src/lib/cost.ts`: the cost formula shared by the home page example and the tool.
- `scripts/make-og.py`: renders the 1200×630 preview cards in `public/og/`.
