// One MCP server → config for five clients. Formats checked 2026-12-05:
// Claude Code, Claude Desktop, VS Code: official docs. Cursor: official docs via search snippets (site redirected).
// Codex: Codex source code (codex-rs) and GitHub's install guide (official docs site not reachable).

export interface Server {
  name: string;
  kind: 'stdio' | 'http';
  command: string; args: string[]; env: { key: string; value: string }[];
  url: string; authHeader: string; authEnv: string; authScheme: 'bearer' | 'raw';
  secretsFromEnv: boolean; // keep env values out of the file, reference variables instead
}
export interface Output { id: string; client: string; files: { label: string; path: string; lang: 'json' | 'toml' | 'sh' | 'text'; body: string }[]; notes: string[]; verified: boolean }

const j = (v: unknown) => JSON.stringify(v, null, 2);
const tomlStr = (s: string) => JSON.stringify(s); // TOML basic strings share JSON escaping for these cases
const tomlKey = (k: string) => (/^[A-Za-z0-9_-]+$/.test(k) ? k : tomlStr(k));
const shq = (s: string) => (/^[A-Za-z0-9_./:@%+=,-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

export function nameIssues(name: string): string[] {
  const out: string[] = [];
  if (!name) out.push('Give the server a name.');
  else if (!/^[A-Za-z0-9_-]+$/.test(name)) out.push('Use only letters, numbers, - and _ (Claude Code rejects other characters).');
  if (['workspace', 'claude-in-chrome', 'computer-use'].includes(name)) out.push(`"${name}" is reserved in Claude Code.`);
  return out;
}

const authValue = (s: Server, ref: string) => (s.authScheme === 'bearer' ? `Bearer ${ref}` : ref);

export function build(s: Server): Output[] {
  const envObj = (ref: (k: string) => string) => Object.fromEntries(s.env.filter((e) => e.key).map((e) => [e.key, s.secretsFromEnv ? ref(e.key) : e.value]));
  const hasEnv = s.env.some((e) => e.key);
  const hasAuth = s.kind === 'http' && !!s.authEnv;
  const out: Output[] = [];

  // Claude Code
  {
    const entry: Record<string, unknown> = s.kind === 'stdio'
      ? { type: 'stdio', command: s.command, args: s.args, ...(hasEnv ? { env: envObj((k) => `\${${k}}`) } : {}) }
      : { type: 'http', url: s.url, ...(hasAuth ? { headers: { [s.authHeader]: authValue(s, `\${${s.authEnv}}`) } } : {}) };
    const cli = s.kind === 'stdio'
      // --env goes before --transport: a name right after an --env pair is read as another pair.
      // ${VAR} in single quotes is stored as is and expanded by Claude Code when the server starts.
      ? ['claude mcp add', ...s.env.filter((e) => e.key).map((e) => `--env ${shq(`${e.key}=${s.secretsFromEnv ? `\${${e.key}}` : e.value}`)}`), '--transport stdio', shq(s.name), '--', shq(s.command), ...s.args.map(shq)].join(' ')
      // Same order as the docs' example: name, url, then --header.
      : ['claude mcp add', '--transport http', shq(s.name), shq(s.url), ...(hasAuth ? [`--header ${shq(`${s.authHeader}: ${authValue(s, `\${${s.authEnv}}`)}`)}`] : [])].join(' ');
    out.push({ id: 'claude-code', client: 'Claude Code', verified: true, files: [
      { label: 'Terminal', path: 'adds it for this project only; add --scope user for all projects', lang: 'sh', body: cli },
      { label: '.mcp.json', path: '<project>/.mcp.json (shared with the team via git)', lang: 'json', body: j({ mcpServers: { [s.name]: entry } }) },
    ], notes: [
      '${VAR} and ${VAR:-default} are expanded from your shell environment in command, args, env, url and headers.',
      ...(s.kind === 'http' ? ['ANTHROPIC_API_KEY and a few other names read as empty inside a remote server\'s url and headers. Use a variable with your own name.'] : []),
    ] });
  }

  // Claude Desktop
  if (s.kind === 'stdio') {
    out.push({ id: 'claude-desktop', client: 'Claude Desktop', verified: true, files: [
      { label: 'claude_desktop_config.json', path: 'macOS: ~/Library/Application Support/Claude/  ·  Windows: %APPDATA%\\Claude\\  ·  Linux: ~/.config/Claude/', lang: 'json', body: j({ mcpServers: { [s.name]: { command: s.command, args: s.args, ...(hasEnv ? { env: Object.fromEntries(s.env.filter((e) => e.key).map((e) => [e.key, e.value])) } : {}) } } }) },
    ], notes: [
      'Open it from Settings → Developer → Edit Config, then fully quit and restart Claude.',
      'The file has no variable expansion, so env values are written as they are.',
      'Use absolute paths; on Windows write backslashes as \\\\ inside JSON.',
    ] });
  } else {
    out.push({ id: 'claude-desktop', client: 'Claude Desktop', verified: true, files: [
      { label: 'Steps', path: 'remote servers are not added through the config file', lang: 'text', body: `Settings → Connectors → Add custom connector\nName: ${s.name}\nURL: ${s.url}` },
    ], notes: ['Custom connectors connect from Anthropic\'s cloud, so the server must be reachable from the internet. Sign-in (OAuth) happens in that dialog; static headers cannot be set there.'] });
  }

  // Cursor
  {
    const entry: Record<string, unknown> = s.kind === 'stdio'
      ? { type: 'stdio', command: s.command, args: s.args, ...(hasEnv ? { env: envObj((k) => `\${env:${k}}`) } : {}) }
      : { url: s.url, ...(hasAuth ? { headers: { [s.authHeader]: authValue(s, `\${env:${s.authEnv}}`) } } : {}) };
    out.push({ id: 'cursor', client: 'Cursor', verified: false, files: [
      { label: 'mcp.json', path: 'project: .cursor/mcp.json  ·  everywhere: ~/.cursor/mcp.json', lang: 'json', body: j({ mcpServers: { [s.name]: entry } }) },
    ], notes: [
      '${env:NAME} reads an environment variable. Apps started from a desktop icon may not see variables set in your shell profile.',
      'Checked against search snippets of Cursor\'s docs; the docs page itself was not reachable. Verify before relying on it.',
    ] });
  }

  // VS Code
  {
    const secretIds = s.secretsFromEnv ? s.env.filter((e) => e.key).map((e) => e.key) : [];
    const inputs = [
      ...secretIds.map((k) => ({ type: 'promptString', id: k.toLowerCase().replace(/_/g, '-'), description: k, password: true })),
      ...(hasAuth ? [{ type: 'promptString', id: s.authEnv.toLowerCase().replace(/_/g, '-'), description: `${s.authHeader} for ${s.name}`, password: true }] : []),
    ];
    const entry: Record<string, unknown> = s.kind === 'stdio'
      ? { type: 'stdio', command: s.command, args: s.args, ...(hasEnv ? { env: envObj((k) => `\${input:${k.toLowerCase().replace(/_/g, '-')}}`) } : {}) }
      : { type: 'http', url: s.url, ...(hasAuth ? { headers: { [s.authHeader]: authValue(s, `\${input:${s.authEnv.toLowerCase().replace(/_/g, '-')}}`) } } : {}) };
    const doc = { ...(inputs.length ? { inputs } : {}), servers: { [s.name]: entry } };
    const add = { name: s.name, ...entry };
    out.push({ id: 'vscode', client: 'VS Code', verified: true, files: [
      { label: '.vscode/mcp.json', path: 'workspace file; for your user profile run "MCP: Open User Configuration"', lang: 'json', body: j(doc) },
      { label: 'Terminal', path: 'adds it to your user profile', lang: 'sh', body: `code --add-mcp ${shq(JSON.stringify(add))}` },
    ], notes: [
      'VS Code uses "servers", not "mcpServers", and every server needs "type".',
      ...(inputs.length ? ['Secrets are asked once when the server starts (password: true) and stored by VS Code, not written in the file.'] : []),
    ] });
  }

  // Codex
  {
    const lines = [`[mcp_servers.${tomlKey(s.name)}]`];
    if (s.kind === 'stdio') {
      lines.push(`command = ${tomlStr(s.command)}`, `args = [${s.args.map(tomlStr).join(', ')}]`);
      const env = s.env.filter((e) => e.key);
      if (env.length && s.secretsFromEnv) lines.push(`env_vars = [${env.map((e) => tomlStr(e.key)).join(', ')}]`);
      else if (env.length) lines.push(`env = { ${env.map((e) => `${tomlKey(e.key)} = ${tomlStr(e.value)}`).join(', ')} }`);
    } else {
      lines.push(`url = ${tomlStr(s.url)}`);
      if (hasAuth && s.authScheme === 'bearer' && s.authHeader.toLowerCase() === 'authorization') lines.push(`bearer_token_env_var = ${tomlStr(s.authEnv)}`);
      else if (hasAuth) lines.push(`env_http_headers = { ${tomlStr(s.authHeader)} = ${tomlStr(s.authEnv)} }`);
    }
    const cli = s.kind === 'stdio'
      ? ['codex mcp add', shq(s.name), ...(!s.secretsFromEnv ? s.env.filter((e) => e.key).map((e) => `--env ${shq(`${e.key}=${e.value}`)}`) : []), '--', shq(s.command), ...s.args.map(shq)].join(' ')
      : ['codex mcp add', shq(s.name), '--url', shq(s.url), ...(hasAuth && s.authScheme === 'bearer' && s.authHeader.toLowerCase() === 'authorization' ? ['--bearer-token-env-var', shq(s.authEnv)] : [])].join(' ');
    out.push({ id: 'codex', client: 'Codex', verified: false, files: [
      { label: 'config.toml', path: '~/.codex/config.toml (or .codex/config.toml in a trusted project)', lang: 'toml', body: lines.join('\n') },
      { label: 'Terminal', path: s.kind === 'http' && hasAuth && s.authScheme !== 'bearer' ? 'the CLI has no header flag; use the TOML above' : 'writes the same entry to config.toml', lang: 'sh', body: cli },
    ], notes: [
      'Codex never takes a token in the file: bearer_token_env_var and env_http_headers name the variable that holds it.',
      ...(s.secretsFromEnv && s.kind === 'stdio' ? ['env_vars forwards these variables from your shell instead of writing values.'] : []),
      'Checked against the Codex source code; the docs site was not reachable. Verify before relying on it.',
    ] });
  }
  return out;
}

// Reads a pasted config from any of the clients above and returns the first server.
export function parseImport(text: string): Partial<Server> | null {
  let o: any;
  try { o = JSON.parse(text); } catch { return null; }
  const pool = o?.mcpServers ?? o?.servers ?? (o?.command || o?.url ? { [o.name ?? 'server']: o } : null);
  if (!pool || typeof pool !== 'object') return null;
  const [name, v] = Object.entries(pool)[0] as [string, any];
  if (!v) return null;
  if (v.url) {
    const [hk, hv] = Object.entries(v.headers ?? {})[0] as [string, string] ?? [];
    const envName = typeof hv === 'string' ? (hv.match(/\$\{(?:env:|input:)?([A-Za-z0-9_-]+)/)?.[1] ?? '') : '';
    return { name, kind: 'http', url: v.url, authHeader: hk ?? 'Authorization', authEnv: envName.toUpperCase().replace(/-/g, '_'), authScheme: typeof hv === 'string' && /^Bearer /.test(hv) ? 'bearer' : 'raw' };
  }
  return { name, kind: 'stdio', command: String(v.command ?? ''), args: Array.isArray(v.args) ? v.args.map(String) : [], env: Object.entries(v.env ?? {}).map(([key, value]) => ({ key, value: String(value) })) };
}
