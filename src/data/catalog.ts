// Site map: section → category → tool. Only "ai" exists today.
// A new section adds an entry here and a folder under src/pages/<section>/.

export type ToolStatus = 'live' | 'soon';
export interface Tool { slug: string; name: string; glyph: string; desc: string; tag: string; status: ToolStatus }
export interface Category { id: string; name: string; fill: 'cost' | 'schemas' | 'logs'; blurb: string; tools: Tool[] }
export interface Section { id: string; name: string; categories: Category[] }

export const sections: Section[] = [
  {
    id: 'ai',
    name: 'AI',
    categories: [
      {
        id: 'cost', name: 'Cost & tokens', fill: 'cost',
        blurb: 'What a task really costs, and how much caching saves.',
        tools: [
          { slug: 'cost-per-task', name: 'Cost per task', glyph: '$', status: 'live', tag: 'Live prices', desc: 'Input, output, reasoning and cached tokens in. Price per request, day and month across models out.' },
          { slug: 'cache-planner', name: 'Cache planner', glyph: '%', status: 'live', tag: '4 providers', desc: 'Paste a system prompt and tool list. See what gets cached and where the breakpoints go.' },
        ],
      },
      {
        id: 'schemas', name: 'Schemas & configs', fill: 'schemas',
        blurb: 'Stop guessing why the provider returns 400.',
        tools: [
          { slug: 'strict-schema', name: 'Strict schema check', glyph: '{}', status: 'live', tag: 'Auto-fix', desc: 'Will your JSON Schema pass strict mode? Errors per provider, and a fix where one exists.' },
          { slug: 'mcp-config', name: 'MCP config', glyph: '<>', status: 'live', tag: '5 clients', desc: 'One server form, configs for Claude Code, Claude Desktop, Cursor, VS Code and Codex.' },
        ],
      },
      {
        id: 'logs', name: 'Logs & privacy', fill: 'logs',
        blurb: 'Your files stay on your machine. Check the Network panel.',
        tools: [
          { slug: 'secret-scrubber', name: 'Secret scrubber', glyph: '**', status: 'live', tag: 'Works offline', desc: 'Paste a log or prompt. Keys, tokens, emails and IPs become labels you can share.' },
          { slug: 'claude-code-spend', name: 'Claude Code spend', glyph: 'Σ', status: 'live', tag: 'Local files', desc: 'Drop your local JSONL logs. Spend by day, project and model.' },
        ],
      },
    ],
  },
];

// Reference pages that are not tools.
export const resources = [
  { section: 'ai', slug: 'free', name: 'Free AI for builders', desc: 'Free API tiers, models you can call for $0 today, and credit programs. Checked against official pages, with dates.' },
];

export const allTools = sections.flatMap((s) => s.categories.flatMap((c) => c.tools.map((t) => ({ ...t, section: s.id, category: c }))));
export const liveCount = allTools.filter((t) => t.status === 'live').length;
export const toolHref = (section: string, slug: string) => `/${section}/${slug}/`;
