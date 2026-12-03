/**
 * The sound audition panel, dev only (`?sfx=lab`): every event `sound.ts` plays, a dropdown of its candidates (or
 * off), and a button to hear the pick. A pick takes effect in play at once and is kept across reloads in this
 * browser; "Copy Picks" copies them all as JSON, to settle `PICKS` in sound.ts and drop the rest from scripts/sound/sfx.mjs.
 * "Solo" silences the game, so a candidate is heard alone. Settled events (`SETTLED` in sound.ts) aren't listed, and
 * with none left to audition the panel isn't shown at all: take an event out of `SETTLED` to audition it again.
 */
import { sound } from '../../src/audio/sound';

export function mountLab() {
  const events = sound.catalogue();
  if (!events.length) { console.info('SFX lab: every event is settled (SETTLED in sound.ts), so there is nothing to audition.'); return; }
  const panel = document.createElement('div');
  panel.style.cssText = [
    'position:fixed', 'left:8px', 'top:50%', 'transform:translateY(-50%)', 'z-index:9999', 'max-height:90vh', 'overflow:auto',
    'background:rgba(13,14,18,0.92)', 'color:#e8dcc0', 'font:12px/1.4 system-ui,sans-serif', 'padding:8px 10px',
    'border:1px solid #6b5a3a', 'border-radius:4px', 'cursor:auto',
  ].join(';');
  // A dropdown's keys stay in it, so its arrows don't walk the player; any other key goes to the game.
  panel.addEventListener('keydown', e => { if (e.target instanceof HTMLSelectElement) e.stopPropagation(); });

  const head = document.createElement('div');
  head.style.cssText = 'display:flex;gap:6px;align-items:center;margin-bottom:6px';
  const title = document.createElement('b');
  title.textContent = 'SFX lab';
  title.style.flex = '1';
  const fold = button('–');
  const copy = button('Copy Picks');
  copy.onclick = () => {
    void navigator.clipboard.writeText(JSON.stringify(sound.picked(), null, 2));
    copy.textContent = 'Copied';
    setTimeout(() => (copy.textContent = 'Copy Picks'), 1200);
  };
  // Solo: the game goes quiet so a candidate can be heard on its own (for this visit only).
  const solo = button('Solo');
  solo.title = 'Silence the game; hear only what the lab plays';
  solo.onclick = () => {
    sound.setSolo(!sound.isSolo());
    solo.textContent = sound.isSolo() ? 'Solo ✓' : 'Solo';
    solo.style.background = sound.isSolo() ? '#c9a14a' : '';
  };
  head.append(title, solo, copy, fold);

  const body = document.createElement('div');
  body.style.cssText = 'display:grid;grid-template-columns:auto auto auto;gap:3px 6px;align-items:center';
  for (const { event, candidates, pick } of events) {
    const label = document.createElement('span');
    label.textContent = event;
    const select = document.createElement('select');
    for (const c of [...candidates, 'off']) select.add(new Option(c, c, false, c === pick));
    select.onchange = () => {
      sound.choose(event, select.value);
      void sound.preview(event);
      select.blur();
    };
    const play = button('▶');
    play.onclick = () => void sound.preview(event);
    body.append(label, select, play);
  }
  fold.onclick = () => {
    body.style.display = body.style.display === 'none' ? 'grid' : 'none';
    fold.textContent = body.style.display === 'none' ? '+' : '–';
  };

  panel.append(head, body);
  document.body.appendChild(panel);
}

/** A button that never takes focus, so a click leaves the keys with the game (and Space can't press it again). */
function button(text: string) {
  const b = document.createElement('button');
  b.textContent = text;
  b.tabIndex = -1;
  b.style.cssText = 'font:inherit;padding:1px 6px;cursor:pointer';
  b.addEventListener('pointerdown', e => e.preventDefault());
  return b;
}
