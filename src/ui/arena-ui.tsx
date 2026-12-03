import { useEffect, useState } from 'react';
import { ABILITY_ATLAS, ROW } from '../game/abilities';
import { championSprite } from '../game/arena/bout';
import type { ArenaPanel, Fighter, Moment, PanelArt, Side, Tally } from '../game/arena/types';
import { UI_SCALE } from './index';
import { keyOf } from '../keys';
import { sheetUrl } from '../visualiser';

/**
 * The fight pit's panels over the game: the fight card (each side's fighters beside the pit, a bet under each), the
 * side backed while the fight plays, and the result. Boxed as the dialogue and the teleport menu are.
 */

/** The emblems' families, in the game's order: their row in the items atlas is the family mod 7, their first column 0 or 6. */
const FAMILIES = ['Monster', 'Power', 'Durability', 'Treasure', 'Jungle', 'Home', 'Bruiser', 'Tribute', 'Capture', 'Prospector', 'Hunter', 'Skirmish', 'Greed', 'Collectors'];
const STATS = ['Strength', 'Health', 'Focus'];
const ITEMS = { src: sheetUrl('items-atlas'), w: 192, h: 128, cell: 16 };
/** Rounds a spell takes to come back: its cover drains over them. */
const COOLDOWN = 8;
const OURS = 'Pantheon', THEIRS = 'Rivals';

const px = (n: number) => `${n * UI_SCALE}px`;
const whole = (n: number) => Math.round(n).toLocaleString('en-GB');

/** A champion's sprite as its portrait, at whole pixels, standing on the box's floor. */
function Sprite({ art, id, size }: { art: PanelArt; id: number; size: number }) {
  const box = art.boxes[id];
  if (!box) return <span className="pit-sprite" style={{ width: px(size), height: px(size) }} />;
  const [x, y, w, h] = box, k = Math.max(1, Math.floor((size * UI_SCALE) / Math.max(w, h)));
  return (
    <span className="pit-sprite" style={{ width: px(size), height: px(size) }}>
      <span style={{
        width: w * k, height: h * k, backgroundImage: `url("${art.sheet}")`, backgroundSize: `${art.size[0] * k}px ${art.size[1] * k}px`,
        backgroundPosition: `${-x * k}px ${-y * k}px`,
      }} />
    </span>
  );
}

/** An emblem's badge: its family's, in its stat's colour where the extract names one, else in plain silver. */
function Emblem({ name }: { name: string }) {
  const [family, stat] = name.split(' '), f = FAMILIES.indexOf(family), s = STATS.indexOf(stat ?? '');
  if (f < 0) return null;
  const k = Math.max(1, Math.round(UI_SCALE)) * 1.25, col = (f < 7 ? 0 : 6) + Math.max(0, s), row = f % 7;
  return (
    <span className={`pit-emblem${s < 0 ? ' plain' : ''}`} title={name} style={{
      width: ITEMS.cell * k, height: ITEMS.cell * k, backgroundImage: `url("${ITEMS.src}")`, backgroundSize: `${ITEMS.w * k}px ${ITEMS.h * k}px`,
      backgroundPosition: `${-col * ITEMS.cell * k}px ${-row * ITEMS.cell * k}px`,
    }} />
  );
}

/** A spell's icon, covered from the top for as long as it has left to come back. */
function Spell({ sprite, slot, cooldown }: { sprite: string; slot: number; cooldown: number }) {
  const { src, cell, columns, rows } = ABILITY_ATLAS, k = Math.max(1, Math.round(UI_SCALE * 1.25)), row = ROW[sprite] ?? 0;
  return (
    <span className={`pit-spell${cooldown > 0 ? ' cooling' : ''}`} style={{
      width: cell * k, height: cell * k, backgroundImage: `url("${src}")`, backgroundSize: `${columns * cell * k}px ${rows * cell * k}px`,
      backgroundPosition: `${-(slot + 1) * cell * k}px ${-row * cell * k}px`,
    }}>
      {cooldown > 0 && <span className="pit-cover" style={{ height: `${(Math.min(COOLDOWN, cooldown) / COOLDOWN) * 100}%` }} />}
    </span>
  );
}

/** One fighter on the card: portrait, name, health, stats, gems carried, emblems, spells. */
function FighterRow({ f, art }: { f: Fighter; art: PanelArt }) {
  const sprite = championSprite(f.type), hp = Math.max(0, Math.min(1, f.hp / f.maxHp));
  return (
    <div className="pit-fighter">
      <Sprite art={art} id={f.id} size={44} />
      <div className="pit-info">
        <div className="pit-name">{f.type}</div>
        <div className="pit-hp"><span className="pit-hp-bar"><span style={{ width: `${hp * 100}%` }} /></span>{whole(f.hp)}<span className="dim">/{whole(f.maxHp)}</span></div>
        <div className="pit-stats">
          <span><span className="dim">STR</span> {whole(f.strength)}</span>
          <span><span className="dim">FOC</span> {whole(f.focus)}</span>
          {f.gems > 0 && <span className="pit-gems"><span className="pit-gem" />{whole(f.gems)}</span>}
        </div>
        {f.emblems.length > 0 && <div className="pit-emblems">{f.emblems.map((e, i) => <Emblem key={i} name={e} />)}</div>}
      </div>
      <div className="pit-spells">
        <Spell sprite={sprite} slot={0} cooldown={f.cooldowns?.[0] ?? 0} />
        <Spell sprite={sprite} slot={1} cooldown={f.cooldowns?.[1] ?? 0} />
      </div>
    </div>
  );
}

function Side({ m, side, art, focused, onBet, onFocus }: { m: Moment; side: Side; art: PanelArt; focused: boolean; onBet(): void; onFocus(): void }) {
  const fighters = m.fighters.filter(f => f.side === side);
  return (
    <div className={`pit-side ${side}`}>
      <div className="pit-card">
        <div className="pit-team">{side === 'blue' ? OURS : THEIRS}</div>
        {fighters.map(f => <FighterRow key={f.id} f={f} art={art} />)}
      </div>
      <button className={`pit-bet ${side}${focused ? ' focused' : ''}`} onMouseEnter={onFocus} onClick={onBet}>
        Bet {side === 'blue' ? OURS : THEIRS}
      </button>
    </div>
  );
}

/** Keys while a panel is up: every one stops here but those the game keeps (walking away, the menus). */
function useKeys(on: (k: string, e: KeyboardEvent) => boolean, deps: unknown[]) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = keyOf(e);
      if (on(k, e)) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

function Card({ panel, act }: { panel: Extract<ArenaPanel, { kind: 'card' }>; act(a: string): void }) {
  const [focus, setFocus] = useState<Side>('blue');
  useKeys((k, e) => {
    if (['arrowleft', 'a', 'arrowright', 'd'].includes(k)) { setFocus(f => (f === 'blue' ? 'red' : 'blue')); return true; }
    if (['e', ' ', 'enter'].includes(k)) { if (!e.repeat) act(focus); return true; }
    if (k === 'escape') { act('leave'); return true; }
    // Walking away, or the game's menus.
    return !['w', 's', 'arrowup', 'arrowdown', 't', 'c'].includes(k);
  }, [focus, act]);
  return (
    <div className="pit-cardview">
      {(['blue', 'red'] as const).map(s => (
        <Side key={`${panel.moment.id}${s}`} m={panel.moment} side={s} art={panel.art} focused={focus === s} onFocus={() => setFocus(s)} onBet={() => act(s)} />
      ))}
    </div>
  );
}

function TallyLine({ tally }: { tally: Tally }) {
  return <span className="pit-tally">Bets won <b>{tally.won}</b> of {tally.placed}</span>;
}

/** While the fight plays: the side backed, small, at the top. */
function Watching({ panel }: { panel: Extract<ArenaPanel, { kind: 'fight' }> }) {
  // E would step back from the rail mid-fight: only Escape does.
  useKeys(k => ['e', ' ', 'enter'].includes(k), []);
  return (
    <div className="pit-watch">
      <span className={`pit-chip ${panel.bet}`} />
      <span>On {panel.bet === 'blue' ? OURS : THEIRS}</span>
    </div>
  );
}

function Result({ panel, act }: { panel: Extract<ArenaPanel, { kind: 'reveal' }>; act(a: string): void }) {
  const m = panel.moment, winner = m.winner === 'blue' ? OURS : m.opponent || THEIRS;
  useKeys((k, e) => {
    if (['e', ' ', 'enter'].includes(k)) { if (!e.repeat) act('next'); return true; }
    if (k === 'escape') { act('leave'); return true; }
    return !['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 't', 'c'].includes(k);
  }, [act]);
  return (
    <div className="pit-result-wrap">
      <div className={`pit-result ${panel.won ? 'won' : 'lost'}`}>
        <div className="pit-verdict">{panel.won ? 'Bet Won' : 'Bet Lost'}</div>
        <div className={`pit-winner ${m.winner}`}><span className={`pit-chip ${m.winner}`} />{winner} win</div>
        <p className="pit-summary">{m.summary}</p>
        <div className="pit-meta">{[m.stage, `${OURS} vs ${m.opponent}`, m.map].filter(Boolean).join(' · ')}</div>
        <div className="pit-foot">
          <TallyLine tally={panel.tally} />
          <button className="pit-next focused" onClick={() => act('next')}>Next Fight</button>
        </div>
      </div>
    </div>
  );
}

export function ArenaPanelView({ panel, act }: { panel: ArenaPanel; act(a: string): void }) {
  if (panel.kind === 'card') return <Card key={panel.moment.id} panel={panel} act={act} />;
  if (panel.kind === 'fight') return <Watching panel={panel} />;
  return <Result key={panel.moment.id} panel={panel} act={act} />;
}

