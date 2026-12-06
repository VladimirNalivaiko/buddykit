// Anonymous action counts via Umami (cookieless). Only event names and small labels are sent:
// never text, files, schemas, numbers or anything a visitor typed or pasted.
type Data = Record<string, string | number | boolean>;

export function track(name: string, data?: Data) {
  try { (window as any).umami?.track?.(name, data); } catch {}
}

const sent = new Set<string>();
// Counts something at most once per page view, e.g. "used the tool".
export function once(name: string, data?: Data) {
  const key = name + JSON.stringify(data ?? {});
  if (sent.has(key)) return;
  sent.add(key);
  track(name, data);
}

// Counts the first real interaction with a tool on this page view.
export function trackUse(tool: string, root: HTMLElement | Document = document) {
  const fire = () => once('tool-used', { tool });
  root.addEventListener('input', fire, { once: true });
  root.addEventListener('change', fire, { once: true });
}
