import { DEV } from '../dev';

/**
 * Progress kept across visits: one JSON object in localStorage under `KEY`, so a refresh picks up where play left
 * off. What is kept is listed in the README (Progress); each owner reads its part once as it is built and writes it
 * back as it changes (`set`), and state that changes every step (the fog, where the player stands) is read off its
 * owner only as the object is written (`provide`).
 *
 * Writes are batched (`WRITE_AFTER`) and made at once as the page is hidden or left, which a refresh always does.
 * With storage blocked or full, play goes on and nothing is kept. Off under automation (`navigator.webdriver`), so
 * the scripts' runs don't carry state between page loads; `?save=1` turns it on there, `?save=0` off anywhere (dev).
 *
 * Bump `VERSION` when a change would make an old save wrong (the islands' layout moving, say): an older save is
 * dropped and play starts fresh.
 */

const KEY = 'pantheon-postmortem:save';
const VERSION = 1;
/** Milliseconds a change waits before it is written, so a burst of them is one write. */
const WRITE_AFTER = 400;

type Data = Record<string, unknown>;

const param = DEV ? new URLSearchParams(location.search).get('save') : null;
/** Whether progress is kept at all. A dev world other than the islands' own (`?seed=`) keeps none. */
const enabled = param === '1' || (param !== '0' && !navigator.webdriver && !(DEV && new URLSearchParams(location.search).has('seed')));

function read(): Data {
  if (!enabled) return {};
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return d && typeof d === 'object' && d.v === VERSION ? d : {};
  } catch { return {}; }
}

let data: Data = read();
let timer: ReturnType<typeof setTimeout> | null = null;
/** Set by `clear`: nothing more is written before the page reloads. */
let wiped = false;
const providers = new Map<string, () => unknown>();

function write() {
  if (timer) { clearTimeout(timer); timer = null; }
  if (!enabled || wiped) return;
  for (const [key, get] of providers) {
    const v = get();
    if (v === undefined) delete data[key];
    else data[key] = v;
  }
  try { localStorage.setItem(KEY, JSON.stringify({ ...data, v: VERSION })); } catch { /* storage blocked or full: nothing kept */ }
}

if (enabled) {
  window.addEventListener('pagehide', write);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') write(); });
  // Progress cleared in another tab stays cleared: this one writes nothing more either.
  window.addEventListener('storage', e => { if ((e.key === KEY || e.key === null) && e.storageArea === localStorage && e.newValue === null) wiped = true; });
}

export const progress = {
  enabled,
  /** Whether anything was kept from an earlier visit. */
  get any() { return Object.keys(data).some(k => k !== 'v'); },
  get<T>(key: string): T | undefined { return data[key] as T | undefined; },
  /** Keeps a value (JSON: no Maps, Sets or typed arrays), written shortly. */
  set(key: string, value: unknown) {
    if (!enabled) return;
    data[key] = value;
    if (!timer) timer = setTimeout(write, WRITE_AFTER);
  },
  /** A flag in a set kept under `key`. */
  has(key: string, item: string) { const s = data[key]; return Array.isArray(s) && s.includes(item); },
  add(key: string, item: string) { if (!this.has(key, item)) this.set(key, [...(Array.isArray(data[key]) ? data[key] : []), item]); },
  /** `get` is read as the save is written, for state that changes too often to `set`; returns its removal. */
  provide(key: string, get: () => unknown): () => void {
    providers.set(key, get);
    return () => { if (providers.get(key) === get) providers.delete(key); };
  },
  /** Forgets everything kept, for a fresh start once the page reloads. */
  clear() {
    wiped = true;
    data = {};
    try { localStorage.removeItem(KEY); } catch { /* storage blocked: nothing was kept */ }
  },
};

/** A room's own corner of the save, its keys prefixed by its name. */
export interface Saved {
  get<T>(key: string): T | undefined;
  set(key: string, value: unknown): void;
  /** A flag, false until `mark`ed. */
  flag(key: string): boolean;
  mark(key: string): void;
}

export function savedFor(scope: string): Saved {
  const k = (key: string) => `${scope}.${key}`;
  return {
    get: key => progress.get(k(key)),
    set: (key, value) => progress.set(k(key), value),
    flag: key => progress.get(k(key)) === true,
    mark: key => { if (progress.get(k(key)) !== true) progress.set(k(key), true); },
  };
}

/** A 0/1 array as base64, a bit a cell, and back (null if it doesn't fit `length`). */
export function packBits(a: Uint8Array): string {
  const bytes = new Uint8Array((a.length + 7) >> 3);
  for (let i = 0; i < a.length; i++) if (a[i]) bytes[i >> 3] |= 1 << (i & 7);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function unpackBits(s: unknown, length: number): Uint8Array | null {
  if (typeof s !== 'string') return null;
  try {
    const bin = atob(s);
    if (bin.length !== (length + 7) >> 3) return null;
    const a = new Uint8Array(length);
    for (let i = 0; i < length; i++) a[i] = (bin.charCodeAt(i >> 3) >> (i & 7)) & 1;
    return a;
  } catch { return null; }
}
