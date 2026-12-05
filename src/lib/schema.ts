// Strict-mode JSON Schema checks, rules checked 2026-12-05.
// Anthropic and Gemini: official docs. OpenAI: search excerpts of the official guide + Azure OpenAI's page
// (the OpenAI site was not reachable), so OpenAI results are labelled as checked indirectly.

export type Provider = 'openai' | 'anthropic' | 'gemini';
export interface Issue { provider: Provider; severity: 'error' | 'warning'; path: string; rule: string; message: string; fix?: string }
export interface Report { issues: Issue[]; fixed: Record<'openai' | 'anthropic', unknown>; stats: { properties: number; depth: number; enumValues: number; optional: number; unions: number } }

type S = Record<string, any>;
const isObj = (v: unknown): v is S => !!v && typeof v === 'object' && !Array.isArray(v);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

const OAI_FORMATS = ['date-time', 'time', 'date', 'duration', 'email', 'hostname', 'ipv4', 'ipv6', 'uuid'];
const ANT_FORMATS = [...OAI_FORMATS, 'uri'];
const GEM_FORMATS = ['date-time', 'date', 'time'];
const OAI_BAD = ['allOf', 'not', 'oneOf', 'dependentRequired', 'dependentSchemas', 'if', 'then', 'else', 'patternProperties', 'unevaluatedProperties', 'propertyNames', 'minProperties', 'maxProperties', 'minLength', 'maxLength', 'unevaluatedItems', 'contains', 'minContains', 'maxContains', 'uniqueItems'];
const ANT_BAD_CONSTRAINT = ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'minLength', 'maxLength', 'maxItems', 'uniqueItems', 'contains', 'minContains', 'maxContains', 'minProperties', 'maxProperties'];
const GEM_STRIPPED = ['minLength', 'maxLength', 'minProperties', 'maxProperties', 'uniqueItems', 'contains', 'minContains', 'maxContains'];
const GEM_KNOWN = ['type', 'title', 'description', 'properties', 'required', 'additionalProperties', 'enum', 'format', 'minimum', 'maximum', 'items', 'prefixItems', 'minItems', 'maxItems', 'anyOf', '$ref', '$defs', 'definitions', 'nullable', 'propertyOrdering', 'default', 'const', '$schema', '$id'];
const COMPOSE = ['anyOf', 'oneOf', 'allOf'];

function isObjectSchema(s: S) { return s.type === 'object' || (Array.isArray(s.type) && s.type.includes('object')) || isObj(s.properties); }

// Walks every subschema with a JSON-pointer-like path.
function walk(s: unknown, path: string, depth: number, fn: (s: S, path: string, depth: number) => void) {
  if (!isObj(s)) return;
  fn(s, path, depth);
  if (isObj(s.properties)) for (const [k, v] of Object.entries(s.properties)) walk(v, `${path}/properties/${k}`, depth + 1, fn);
  if (isObj(s.items)) walk(s.items, `${path}/items`, depth + 1, fn);
  if (Array.isArray(s.prefixItems)) s.prefixItems.forEach((v: unknown, i: number) => walk(v, `${path}/prefixItems/${i}`, depth + 1, fn));
  if (isObj(s.additionalProperties)) walk(s.additionalProperties, `${path}/additionalProperties`, depth + 1, fn);
  for (const k of COMPOSE) if (Array.isArray(s[k])) s[k].forEach((v: unknown, i: number) => walk(v, `${path}/${k}/${i}`, depth, fn));
  for (const k of ['$defs', 'definitions']) if (isObj(s[k])) for (const [n, v] of Object.entries(s[k])) walk(v, `${path}/${k}/${n}`, depth, fn);
}

function recursive(root: S): boolean {
  let found = false;
  walk(root, '#', 0, (s) => { if (s.$ref === '#') found = true; });
  if (found) return true;
  const defs: S = { ...(root.$defs ?? {}), ...(root.definitions ?? {}) };
  const refsOf = (s: unknown) => { const out = new Set<string>(); walk(s, '', 0, (x) => { const m = typeof x.$ref === 'string' && x.$ref.match(/^#\/(?:\$defs|definitions)\/(.+)$/); if (m) out.add(m[1]); }); return out; };
  const graph = new Map(Object.entries(defs).map(([n, v]) => [n, refsOf(v)]));
  const seen = new Set<string>(); const stack = new Set<string>();
  const dfs = (n: string): boolean => { if (stack.has(n)) return true; if (seen.has(n)) return false; seen.add(n); stack.add(n); for (const m of graph.get(n) ?? []) if (dfs(m)) return true; stack.delete(n); return false; };
  return [...graph.keys()].some(dfs);
}

const describe = (s: S, note: string) => { s.description = s.description ? `${s.description} (${note})` : note; };
function nullable(s: S): S {
  const branches = s.anyOf ?? s.oneOf;
  if (Array.isArray(branches) && branches.some((b: S) => b?.type === 'null')) return s;
  if (s.type === 'null') return s;
  if (typeof s.type === 'string' && !s.$ref && !s.anyOf) return { ...s, type: [s.type, 'null'] };
  if (Array.isArray(s.type)) return s.type.includes('null') ? s : { ...s, type: [...s.type, 'null'] };
  return { anyOf: [s, { type: 'null' }] };
}

export function check(input: unknown): Report {
  const issues: Issue[] = [];
  const add = (provider: Provider, severity: Issue['severity'], path: string, rule: string, message: string, fix?: string) => issues.push({ provider, severity, path, rule, message, fix });
  const root = isObj(input) ? input : {};
  const stats = { properties: 0, depth: 0, enumValues: 0, optional: 0, unions: 0 };

  walk(root, '#', 0, (s, path, depth) => {
    stats.depth = Math.max(stats.depth, depth);
    if (isObj(s.properties)) {
      const keys = Object.keys(s.properties);
      stats.properties += keys.length;
      const req = new Set(Array.isArray(s.required) ? s.required : []);
      stats.optional += keys.filter((k) => !req.has(k)).length;
      if (keys.includes('')) add('gemini', 'error', path, 'empty key', 'A property named "" is rejected ("key cannot be empty").');
      const missing = keys.filter((k) => !req.has(k));
      if (missing.length) {
        add('openai', 'error', path, 'all fields required', `Every property must be in "required". Missing: ${missing.join(', ')}.`, 'Add them to required and make them nullable.');
        add('gemini', 'warning', path, 'optional fields', `Not required, so the model may leave out: ${missing.join(', ')}.`);
      }
      if (keys.length === 0) add('anthropic', 'warning', path, 'empty object', 'An object with no properties can only come back as {}.');
    }
    if (Array.isArray(s.enum)) stats.enumValues += s.enum.length;
    if (s.anyOf || (Array.isArray(s.type) && s.type.length > 1)) stats.unions++;

    if (isObjectSchema(s) && s.additionalProperties !== false) {
      const loose = s.additionalProperties === true || isObj(s.additionalProperties);
      for (const p of ['openai', 'anthropic'] as const) add(p, 'error', path, 'additionalProperties', loose ? 'Open maps (additionalProperties true or a schema) are not allowed.' : 'Objects must set "additionalProperties": false.', loose ? 'No clean fix: use an array of {key, value} objects instead of a map.' : 'Set it to false.');
    }
    // OpenAI keyword subset
    for (const k of OAI_BAD) if (k in s) add('openai', 'error', path, `"${k}" not supported`, `"${k}" is outside the strict-mode subset.`, k === 'oneOf' ? 'Rename to anyOf.' : ['allOf', 'not', 'if', 'then', 'else', 'dependentSchemas', 'dependentRequired'].includes(k) ? undefined : 'Remove it and state the rule in the description.');
    if (typeof s.format === 'string' && !OAI_FORMATS.includes(s.format)) add('openai', 'error', path, 'format', `Format "${s.format}" is not in the supported list.`, 'Remove it, or use a pattern.');
    // Anthropic
    if ('oneOf' in s) add('anthropic', 'error', path, 'oneOf', '"oneOf" is not supported.', 'Rename to anyOf (the docs recommend this).');
    if ('not' in s) add('anthropic', 'error', path, 'not', '"not" is not supported.');
    if (s.anyOf && Object.keys(s).some((k) => !['anyOf', 'title', 'description', '$defs', 'definitions', '$schema', '$id'].includes(k))) add('anthropic', 'error', path, 'anyOf with siblings', 'anyOf cannot sit next to type, properties or similar keywords.', 'Move those keywords into each anyOf branch.');
    for (const k of ANT_BAD_CONSTRAINT) if (k in s) add('anthropic', 'error', path, `"${k}" not supported`, `"${k}" is not supported in strict mode.`, 'Remove it and state the rule in the description (what the SDKs do).');
    if (typeof s.minItems === 'number' && s.minItems > 1) add('anthropic', 'error', path, 'minItems', 'minItems can only be 0 or 1.', 'Remove it and state the rule in the description.');
    if (typeof s.format === 'string' && !ANT_FORMATS.includes(s.format)) add('anthropic', 'error', path, 'format', `Format "${s.format}" is not supported.`, 'Remove it.');
    if (typeof s.pattern === 'string' && /\\[1-9bB]|\(\?[=!<]/.test(s.pattern)) add('anthropic', 'error', path, 'pattern', 'Backreferences, lookaround and \\b are not supported in patterns.');
    if (typeof s.$ref === 'string' && /^https?:/.test(s.$ref)) add('anthropic', 'error', path, 'external $ref', 'Only local $ref (#/$defs/...) works.', 'Inline the referenced schema.');
    for (const v of [...(Array.isArray(s.enum) ? s.enum : []), ...('const' in s ? [s.const] : [])]) if (v !== null && typeof v === 'object') { add('anthropic', 'error', path, 'enum values', 'enum and const values must be strings, numbers, booleans or null.'); break; }
    // Gemini
    for (const k of GEM_STRIPPED) if (k in s) add('gemini', 'warning', path, `"${k}" ignored`, `"${k}" is stripped and not enforced.`, 'Validate it in your code.');
    for (const k of Object.keys(s)) if (!GEM_KNOWN.includes(k) && !GEM_STRIPPED.includes(k) && !['exclusiveMinimum', 'exclusiveMaximum'].includes(k)) add('gemini', 'warning', path, `"${k}" ignored`, `"${k}" is not supported and is ignored.`);
    if (typeof s.format === 'string' && !GEM_FORMATS.includes(s.format)) add('gemini', 'warning', path, 'format', `Format "${s.format}" is ignored (supported: date-time, date, time).`);
  });

  if (root.type !== 'object' || root.anyOf) add('openai', 'error', '#', 'root must be an object', 'The root must be type "object", not anyOf.', 'Wrap it in an object with one required property "value".');
  if (recursive(root)) add('anthropic', 'error', '#', 'recursion', 'Recursive schemas are not supported.');
  if (stats.properties > 5000) add('openai', 'error', '#', 'limit', `${stats.properties} properties; the limit is 5,000.`);
  if (stats.depth > 10) add('openai', 'error', '#', 'limit', `Nesting depth ${stats.depth}; the limit is 10.`);
  if (stats.enumValues > 1000) add('openai', 'error', '#', 'limit', `${stats.enumValues} enum values; the limit is 1,000.`);
  if (stats.optional > 24) add('anthropic', 'error', '#', 'limit', `${stats.optional} optional properties; the limit is 24 per request.`, 'Make more fields required.');
  if (stats.unions > 16) add('anthropic', 'error', '#', 'limit', `${stats.unions} union-typed fields; the limit is 16 per request.`);

  return { issues, fixed: { openai: fix(root, 'openai'), anthropic: fix(root, 'anthropic') }, stats };
}

// Applies the documented fixes. Problems without a documented fix are left as they are.
function fix(input: S, p: 'openai' | 'anthropic'): unknown {
  let root = clone(input);
  if (p === 'openai' && (root.type !== 'object' || root.anyOf)) {
    const { $defs, definitions, ...rest } = root;
    root = { type: 'object', properties: { value: rest }, required: ['value'], additionalProperties: false, ...($defs ? { $defs } : {}), ...(definitions ? { definitions } : {}) };
  }
  const visit = (s: S) => {
    if ('oneOf' in s) { s.anyOf = s.oneOf; delete s.oneOf; }
    if (isObjectSchema(s) && s.additionalProperties === undefined) s.additionalProperties = false;
    const drop = p === 'openai' ? OAI_BAD.filter((k) => !['allOf', 'not', 'oneOf', 'if', 'then', 'else', 'dependentSchemas', 'dependentRequired'].includes(k)) : ANT_BAD_CONSTRAINT;
    for (const k of drop) if (k in s) { describe(s, `${k}: ${JSON.stringify(s[k])}`); delete s[k]; }
    if (p === 'anthropic' && typeof s.minItems === 'number' && s.minItems > 1) { describe(s, `minItems: ${s.minItems}`); delete s.minItems; }
    const formats = p === 'openai' ? OAI_FORMATS : ANT_FORMATS;
    if (typeof s.format === 'string' && !formats.includes(s.format)) { describe(s, `format: ${s.format}`); delete s.format; }
    if (p === 'openai' && isObj(s.properties)) {
      const req = new Set(Array.isArray(s.required) ? s.required : []);
      for (const k of Object.keys(s.properties)) if (!req.has(k)) { s.properties[k] = nullable(s.properties[k]); req.add(k); }
      s.required = [...req];
    }
  };
  walk(root, '#', 0, (s) => visit(s));
  return root;
}
