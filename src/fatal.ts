/**
 * The error screen (`ErrorScreen` in ui/screens.tsx, mounted by main.tsx in a root of its own), only for an error play can't
 * go on from. There are four:
 *
 * - Start-up failed (`Game.start` rejected): the world never loads.
 * - The frames stopped: a throw in any of Pixi's ticker listeners leaves it requesting no next frame, so the world
 *   freezes for good. After an uncaught error the game's frames (`watchFrames`) are watched against the browser's own
 *   (`checkFrames`): play has stopped only if the browser drew frames and the game drew none.
 * - React's tree came down: a throw in a render that no boundary catches unmounts all of App (main.tsx's
 *   `onUncaughtError`).
 * - The WebGL context was lost and the browser didn't give it back within 5 s of the page being shown (`Game.ts`'s
 *   `onContextLost`).
 *
 * Any other error (in an input handler, a timer, a promise nobody waits on) is only logged, by the browser: the world
 * still runs, and an error screen over it would be worse than whatever went wrong. Nor does an error event from
 * another origin's script (an extension's, or "Script error." from one we can't read) or Chrome's ResizeObserver loop
 * warning start a check.
 *
 * Once failed, input goes to the error screen alone. This module is imported first, so its listeners are the window's
 * first in the capture phase and stop each event before any other listener sees it: keys go to the screen's handler
 * (`fatalKeys`); presses, wheels and moves are stopped, and clicks too unless on the screen (its buttons take clicks).
 * Nothing is prevented, so the browser's own keys (reload, fullscreen) still work.
 */

let failed = false;
const listeners = new Set<(error: unknown) => void>();
let keys: ((e: KeyboardEvent) => void) | null = null;

/** The class of the error screen's root: a click inside it goes through. */
export const FATAL_ROOT = 'fatal-root';

/** Stops play and shows the error screen, once: later errors are only logged (by the browser or the caller). */
export function fatal(error: unknown) {
  if (failed) return;
  failed = true;
  for (const l of listeners) {
    try { l(error); } catch (e) { console.error(e); }
  }
}

export function hasFailed() { return failed; }

/** Calls `l` when play fails (at once if it already has); returns its removal. */
export function onFatal(l: (error: unknown) => void): () => void {
  listeners.add(l);
  if (failed) l(null);
  return () => { listeners.delete(l); };
}

/** The error screen's key handler, the only one that sees keys once play has failed; returns its removal. */
export function fatalKeys(handler: (e: KeyboardEvent) => void): () => void {
  keys = handler;
  return () => { if (keys === handler) keys = null; };
}

/** Milliseconds at least between an error and the verdict on it, however fast the browser draws. */
const FRAME_CHECK = 600;
/** The browser's own frames that must pass, since the latest error, with the game's count standing still. */
const BROWSER_FRAMES = 3;
/** Milliseconds between looks once `FRAME_CHECK` is up and the browser hasn't drawn enough frames yet. */
const RECHECK = 200;
let frames: (() => number | null) | null = null;

/**
 * `count` is the frames drawn so far, or null while there are none to expect (not started, or gone); the error check
 * reads it. Returns its removal.
 */
export function watchFrames(count: () => number | null): () => void {
  frames = count;
  return () => { if (frames === count) frames = null; };
}

/** The check under way: the game's count at the latest error, and the browser's frames since. */
let check: { from: number; browser: number; error: unknown; raf: number; timer: ReturnType<typeof setTimeout> } | null = null;

function endCheck() {
  if (!check) return;
  cancelAnimationFrame(check.raf);
  clearTimeout(check.timer);
  check = null;
}

/**
 * After an uncaught error: whether the game still draws. Its count is read as the error comes, and the browser's own
 * frames are counted from then. A live ticker has a frame requested at every frame the browser draws, and its count
 * goes up as each starts, however long the frame then takes; so if the browser drew `BROWSER_FRAMES` frames and the
 * count stood still, the ticker is dead. A browser drawing nothing (a hidden or throttled tab, a stalled GPU, a
 * paused debugger) proves nothing, so the check waits on, for as long as that lasts. Each later error measures afresh
 * from itself, so one that comes as the frames stop isn't hidden by an earlier one the world got past.
 */
function checkFrames(error: unknown) {
  if (failed) return;
  const from = frames?.() ?? null;
  // No frames to expect (still starting, or gone): a start that fails says so itself.
  if (from === null) { endCheck(); return; }
  if (check) {
    Object.assign(check, { from, browser: 0, error });
    return;
  }
  const c = check = { from, browser: 0, error, raf: 0, timer: setTimeout(() => {}, 0) };
  const tick = () => { c.browser++; c.raf = requestAnimationFrame(tick); };
  c.raf = requestAnimationFrame(tick);
  const verdict = () => {
    if (check !== c) return;
    const now = frames?.() ?? null;
    if (now === null || now !== c.from) { endCheck(); return; }
    if (c.browser < BROWSER_FRAMES) { c.timer = setTimeout(verdict, RECHECK); return; }
    endCheck();
    fatal(c.error);
  };
  clearTimeout(c.timer);
  c.timer = setTimeout(verdict, FRAME_CHECK);
}

const foreign = (url: string) => {
  try { return new URL(url, location.href).origin !== location.origin; } catch { return false; }
};

window.addEventListener('error', e => {
  // A resource that failed to load fires a plain Event, not an ErrorEvent, and doesn't bubble here.
  if (!(e instanceof ErrorEvent)) return;
  if (e.message?.includes('ResizeObserver loop')) return;
  if (e.error == null && /^Script error\.?$/.test(e.message)) return;
  if (e.filename && foreign(e.filename)) return;
  checkFrames(e.error ?? e.message);
});

window.addEventListener('keydown', e => {
  if (!failed) return;
  e.stopImmediatePropagation();
  keys?.(e);
}, true);
for (const type of ['keyup', 'pointerdown', 'pointerup', 'pointermove', 'mousedown', 'mouseup', 'contextmenu', 'wheel', 'click']) {
  window.addEventListener(type, e => {
    if (!failed) return;
    if (type === 'click' && e.target instanceof Element && e.target.closest(`.${FATAL_ROOT}`)) return;
    e.stopImmediatePropagation();
  }, true);
}
