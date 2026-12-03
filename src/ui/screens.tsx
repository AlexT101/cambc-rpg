import { type CSSProperties, useCallback, useEffect, useState } from 'react';
import type { Death } from '../game/Game';
import type { Reveal } from '../game/combat/boss';
import { FATAL_ROOT, fatalKeys } from '../fatal';
import { keyOf } from '../keys';
import { STEPS } from './menus';
import { ChoicePanel, ClearPanel, clearAndReload } from './pause';

/**
 * The screens that take over from play: the error screen, a boss's reveal, the death screen, and in place of the game,
 * the touch-only and no-WebGL panels.
 */

/** The error screen's buttons, side by side: Restart first, and focused. */
const FAILED = ['Restart', 'Clear Progress'] as const;

/**
 * The error screen (`fatal.ts`), over whatever play stopped on, behind the menu's backdrop: a panel as the menu's Clear
 * Progress page, saying something went wrong. Restart loads the page afresh, which carries on from what was kept;
 * Clear Progress asks first, as the menu's does (Cancel comes back here), then empties the save and loads afresh.
 * A/D, the arrows or Tab move between the buttons, E, Space or Enter presses one; on the question, Escape or a click
 * outside comes back. Its keys come through `fatalKeys`, as no other handler sees any once play has failed.
 */
export function ErrorScreen() {
  const [view, setView] = useState<'error' | 'clear'>('error');
  const [focus, setFocus] = useState(0);
  const back = useCallback(() => { setFocus(1); setView('error'); }, []);
  const choose = useCallback((i: number) => {
    if (view === 'clear') { if (i === 0) back(); else clearAndReload(); }
    else if (i === 0) location.reload();
    else { setFocus(0); setView('clear'); }
  }, [view, back]);

  useEffect(() => fatalKeys(e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = keyOf(e), across = STEPS[k]?.[0];
    if (across || k === 'tab') {
      e.preventDefault();
      setFocus(i => (i + (across || 1) + 2) % 2);
      return;
    }
    if (e.repeat) return;
    if (['e', ' ', 'enter'].includes(k)) { e.preventDefault(); choose(focus); }
    else if (k === 'escape' && view === 'clear') { e.preventDefault(); back(); }
  }), [view, focus, choose, back]);

  return (
    <div className={`pause-menu fatal ${FATAL_ROOT}`} onClick={view === 'clear' ? back : undefined}>
      {view === 'error'
        ? <ChoicePanel head="An Error Occurred" text="Something went wrong. Restart to carry on where you left off, or clear your progress if this keeps happening."
            choices={FAILED} focus={focus} onFocus={setFocus} onChoose={choose} wide />
        : <ClearPanel focus={focus} onFocus={setFocus} onChoose={choose} />}
    </div>
  );
}

/** Seconds the reveal holds before the fight, and before a key can skip it. */
const REVEAL_SECONDS = 2.9, REVEAL_SKIP = 0.9;

/** A boss's reveal, draft-style: its picks' splash art, a slanted panel each, sweeping in on a band across the dark, and its name. */
export function RevealCard({ reveal, onDone }: { reveal: Reveal; onDone: () => void }) {
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    const start = performance.now();
    let done = false;
    const finish = () => { if (done) return; done = true; setLeaving(true); setTimeout(onDone, 380); };
    const id = setTimeout(finish, REVEAL_SECONDS * 1000);
    const skip = (e: Event) => {
      e.stopPropagation();
      e.preventDefault();
      // Not a key's auto-repeat: the walking key that brought the player to the boss is usually still held.
      if ((e as KeyboardEvent).repeat) return;
      if (performance.now() - start > REVEAL_SKIP * 1000) finish();
    };
    window.addEventListener('keydown', skip, true);
    window.addEventListener('pointerdown', skip, true);
    return () => { clearTimeout(id); window.removeEventListener('keydown', skip, true); window.removeEventListener('pointerdown', skip, true); };
  }, [onDone]);
  const n = reveal.art.length;
  return (
    <div className={`reveal${leaving ? ' leaving' : ''}`}>
      <div className="reveal-band">
        {reveal.art.map(({ splash, crop: { x, y, zoom } }, i) => {
          // Neighbouring panels share a slanted edge, a gap apart; the outer edges stay square.
          const edge = (at: number) => `calc(${at * 100}% - var(--slant) / 2 + var(--gap) / 2)`;
          const panel = {
            left: i ? edge(i / n) : 0, right: i < n - 1 ? edge(1 - (i + 1) / n) : 0, '--i': i,
            clipPath: `polygon(${i ? 'var(--slant)' : '0'} 0, 100% 0, ${i < n - 1 ? 'calc(100% - var(--slant))' : '100%'} 100%, 0 100%)`,
          } as CSSProperties;
          // In the panel's own units, clamped so the art always covers it, with room for its drift.
          const art = {
            '--w': `max(${zoom} * 100cqw, 104cqw, 100cqh * 16 / 9)`,
            left: `clamp(100cqw - var(--w) * 0.99, 50cqw - ${x} * var(--w), var(--w) * -0.025)`,
            top: `clamp(100cqh - var(--w) * 9 / 16, 50cqh - ${y} * var(--w) * 9 / 16, 0px)`,
          } as CSSProperties;
          return <div key={splash} className="reveal-panel" style={panel}><img src={splash} alt="" style={art} /></div>;
        })}
      </div>
      <div className="reveal-name">
        <span className="reveal-sub">{reveal.subtitle}</span>
        <span className="reveal-title">{reveal.name}</span>
      </div>
    </div>
  );
}

/** Seconds before the death screen's words appear and it takes a key: after both spotlights are on (death.ts). */
const DEATH_READY = 1.3;

/** The words under the death screen's spotlights; any key or click after they appear tries again. */
export function DeathScreen({ death, onRetry }: { death: Death; onRetry: () => void }) {
  useEffect(() => {
    const start = performance.now();
    const retry = (e: Event) => {
      // Every key stops here, so the one that retries doesn't also walk or cast.
      e.stopPropagation();
      e.preventDefault();
      if ((e as KeyboardEvent).repeat || performance.now() - start < DEATH_READY * 1000) return;
      onRetry();
    };
    window.addEventListener('keydown', retry, true);
    window.addEventListener('pointerdown', retry, true);
    return () => {
      window.removeEventListener('keydown', retry, true);
      window.removeEventListener('pointerdown', retry, true);
    };
  }, [onRetry]);

  const article = death.proper ? '' : /^[aeiou]/.test(death.monster) ? 'an ' : 'a ';
  return (
    <div className="death" style={{ ['--delay' as string]: `${DEATH_READY}s` }}>
      <p className="death-line">
        <b>{death.champion}</b> {death.plural ? 'were' : 'was'} <em>{death.verb}</em> by {article}<b>{death.monster}</b>.
      </p>
      <div className="death-retry">Try Again</div>
    </div>
  );
}

/** On a touch-only device, over the panning backdrop: the game is for a computer. */
export function AwayScreen() {
  const [copied, setCopied] = useState(false);
  const share = async () => {
    const url = location.origin + location.pathname;
    try {
      if (navigator.share) await navigator.share({ title: document.title, url });
      else { await navigator.clipboard.writeText(url); setCopied(true); }
    } catch { /* dismissed */ }
  };
  return (
    <div className="away">
      <div className="away-panel">
        <div className="tp-head">Pantheon</div>
        <h1 className="away-title">Play on a Computer</h1>
        <p className="away-text">Our postmortem is an RPG built for keyboard and mouse. Visit on a computer to play our game.</p>
        <button className="tp-item away-share" onClick={share}>{copied ? 'Link Copied' : 'Share Link'}</button>
      </div>
    </div>
  );
}

/** Without WebGL, in place of the game (`NO_WEBGL`): the touch screen's panel over the void. */
export function NoWebGL() {
  return (
    <div className="away">
      <div className="away-panel">
        <div className="tp-head">Pantheon</div>
        <h1 className="away-title">WebGL Is Off</h1>
        <p className="away-text">Our postmortem is an RPG drawn with WebGL, which this browser has turned off or can't run. Turn on hardware acceleration in the browser's settings, or visit in another browser.</p>
      </div>
    </div>
  );
}
