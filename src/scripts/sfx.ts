// Interface sounds. Plays short pre-rendered WAV files from /sounds/ (SoundWeaver built-ins, MIT).
// Nothing is synthesised: the files are decoded once and replayed through Web Audio for low latency.
// Sound is on by default, off for prefers-reduced-motion; the header button toggles it and the choice is kept.
// Files load only after the first click or key press, so a visit that never interacts downloads nothing.

type SoundId =
  | 'hover-soft' | 'click-soft-tap' | 'checkbox-check' | 'checkbox-uncheck' | 'select-item' | 'tab-switch'
  | 'dropdown-open' | 'drawer-close' | 'success-subtle-ping' | 'error-soft-thud' | 'toggle-switch-on' | 'toggle-switch-off';

// Per-sound loudness from the SoundWeaver labels (recommendedVolume), times a quiet master.
const VOLUME: Record<SoundId, number> = {
  'hover-soft': 0.18, 'click-soft-tap': 0.35, 'checkbox-check': 0.35, 'checkbox-uncheck': 0.33,
  'select-item': 0.35, 'tab-switch': 0.32, 'dropdown-open': 0.33, 'drawer-close': 0.3,
  'success-subtle-ping': 0.38, 'error-soft-thud': 0.4, 'toggle-switch-on': 0.4, 'toggle-switch-off': 0.38,
};
const MASTER = 0.6;
const KEY = 'sound';

let ctx: AudioContext | null = null;
const buffers = new Map<SoundId, AudioBuffer>();
let loading: Promise<void> | null = null;

function enabled(): boolean {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'on') return true;
    if (v === 'off') return false;
  } catch {}
  return !matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function load(): Promise<void> {
  if (loading) return loading;
  const AC = window.AudioContext ?? (window as any).webkitAudioContext;
  if (!AC) return (loading = Promise.resolve());
  ctx = new AC();
  loading = Promise.all(
    (Object.keys(VOLUME) as SoundId[]).map(async (id) => {
      try {
        const res = await fetch(`/sounds/${id}.wav`);
        buffers.set(id, await ctx!.decodeAudioData(await res.arrayBuffer()));
      } catch {}
    }),
  ).then(() => {});
  return loading;
}

function play(id: SoundId, force = false) {
  if (!force && !enabled()) return;
  if (!ctx) return; // not unlocked by a gesture yet
  if (ctx.state === 'suspended') void ctx.resume();
  const buf = buffers.get(id);
  if (!buf) return;
  const src = ctx.createBufferSource();
  const gain = ctx.createGain();
  gain.gain.value = VOLUME[id] * MASTER;
  src.buffer = buf;
  src.connect(gain).connect(ctx.destination);
  src.start();
}

// First gesture unlocks audio (browsers block it before) and fetches the files.
const unlock = () => { void load().then(() => ctx?.resume()); };
addEventListener('pointerdown', unlock, { once: true, capture: true });
addEventListener('keydown', unlock, { once: true, capture: true });

const CLICKABLE = 'a[href], button, summary, label, select, [role="tab"], input[type="range"]';

// Hover: mouse only, once per element entered, throttled so sweeping the sidebar is not a drum roll.
let lastHoverEl: Element | null = null;
let lastHoverAt = 0;
document.addEventListener('pointerover', (e) => {
  if (e.pointerType !== 'mouse') return;
  const el = (e.target as Element).closest(CLICKABLE);
  if (!el || el === lastHoverEl) return;
  lastHoverEl = el;
  if ((el as HTMLElement).dataset.sfx === 'none' || el.matches(':disabled')) return;
  const now = performance.now();
  if (now - lastHoverAt < 70) return;
  lastHoverAt = now;
  play('hover-soft');
});
document.addEventListener('pointerout', (e) => {
  const to = (e.relatedTarget as Element | null)?.closest(CLICKABLE);
  if (to !== lastHoverEl) lastHoverEl = null;
});

// Clicks on links, buttons and disclosure toggles. Form controls are handled on change below.
document.addEventListener('click', (e) => {
  const el = (e.target as Element).closest<HTMLElement>('a[href], button, summary, [role="tab"]');
  if (!el || el.dataset.sfx === 'none' || el.matches(':disabled')) return;
  if (el.tagName === 'SUMMARY') {
    const d = el.parentElement as HTMLDetailsElement | null;
    play(d?.open ? 'drawer-close' : 'dropdown-open'); // click fires before the toggle
  } else if (el.getAttribute('role') === 'tab' || el.hasAttribute('aria-pressed')) {
    play('tab-switch');
  } else if (el.id === 'theme-toggle') {
    play('tab-switch');
  } else {
    play('click-soft-tap');
  }
});

document.addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement | HTMLSelectElement;
  if (el instanceof HTMLInputElement && el.type === 'checkbox') play(el.checked ? 'checkbox-check' : 'checkbox-uncheck');
  else if (el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'range')) play('select-item');
  else if (el instanceof HTMLSelectElement) play('select-item');
});

// Copy buttons across the tools all go through the clipboard: a ping when it worked, a thud when not.
if (navigator.clipboard?.writeText) {
  const write = navigator.clipboard.writeText.bind(navigator.clipboard);
  navigator.clipboard.writeText = (text: string) =>
    write(text).then(
      () => { play('success-subtle-ping'); },
      (err) => { play('error-soft-thud'); throw err; },
    );
}

// Header toggle.
const btn = document.getElementById('sound-toggle');
const label = document.getElementById('sound-label');
const paint = () => {
  const on = enabled();
  btn?.setAttribute('aria-pressed', String(on));
  if (label) label.textContent = on ? 'Sound on' : 'Sound off';
};
btn?.addEventListener('click', async () => {
  const next = !enabled();
  try { localStorage.setItem(KEY, next ? 'on' : 'off'); } catch {}
  try { (window as any).umami?.track?.('sound', { to: next ? 'on' : 'off' }); } catch {}
  paint();
  await load();
  play(next ? 'toggle-switch-on' : 'toggle-switch-off', true);
});
paint();
