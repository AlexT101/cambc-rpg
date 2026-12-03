import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ABILITY_ATLAS, COOLDOWN_STEPS, type AbilityState } from '../game/abilities';
import type { BossBar } from '../game/combat/boss';
import { ICON_SIZE } from './index';

/** The HUD over play: the ability bar with the purse over its end, a boss's bar, and a fight's banners. */

/**
 * One box per ability, styled as the interaction prompt; a grey cover recedes downward in steps over the cooldown.
 * What the champion carries sits over the bar's right end. `arrive` pops it all in as the champion menu's cards
 * pop, once, when it comes back from away or from a cutscene (the ward's flight).
 */
export const Abilities = memo(function Abilities({ abilities, gems, gold, arrive, onArrived }: {
  abilities: AbilityState[]; gems: number; gold: number; arrive: boolean; onArrived: () => void;
}) {
  const { src, cell, columns, rows } = ABILITY_ATLAS, k = ICON_SIZE / cell;
  const bar = useRef<HTMLDivElement>(null);
  const names = abilities.map(a => a.name).join();
  // A bar wider than the window (four boxes at a large UI scale) shrinks whole, purse and all, rather than clipping its names.
  useLayoutEffect(() => {
    const el = bar.current!;
    const fit = () => {
      el.style.zoom = '';
      const room = window.innerWidth * 0.96, width = el.getBoundingClientRect().width;
      if (width > room) el.style.zoom = String(room / width);
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [names]);
  return (
    <div className={arrive ? 'hotbar arrive' : 'hotbar'} ref={bar}>
      {(gems > 0 || gold > 0) && <Purse gems={gems} gold={gold} />}
      <div className="abilities" onAnimationEnd={e => { if (e.target === e.currentTarget) onArrived(); }}>
        {abilities.map(a => (
          <div key={a.id} className={a.step ? 'ability cooling' : 'ability'}>
            <kbd>{a.input}</kbd>
            <span className="ability-icon" style={{
              backgroundImage: `url("${src}")`, backgroundSize: `${columns * cell * k}px ${rows * cell * k}px`,
              backgroundPosition: `${-a.icon.column * ICON_SIZE}px ${-a.icon.row * ICON_SIZE}px`,
            }} />
            {a.name}
            {a.step > 0 && <span className="cooldown" style={{ height: `${(a.step / COOLDOWN_STEPS) * 100}%` }} />}
          </div>
        ))}
      </div>
    </div>
  );
});

/** The gem and gold clusters' sprites in the characters atlas (117x1032): 43x42 frames, rows 9 and 10. */
const PURSE_ICONS = { gems: 516, gold: 558 };

/** What the champion carries, boxed as the abilities are: each bumps as it grows, and shows once earned. */
const Purse = memo(function Purse({ gems, gold }: { gems: number; gold: number }) {
  const k = ICON_SIZE / 42;
  const item = (kind: keyof typeof PURSE_ICONS, n: number) => n > 0 && (
    <div key={`${kind}${n}`} className={`purse-item ${kind}`}>
      <span className="purse-icon" style={{
        backgroundSize: `${117 * k}px ${1032 * k}px`, backgroundPosition: `${-0.5 * k}px ${-PURSE_ICONS[kind] * k}px`,
      }} />
      {n}
    </div>
  );
  return <div className="purse">{item('gems', gems)}{item('gold', gold)}</div>;
});

/** The boss's bar across the top: its name, the lives it has left as diamonds, any Greed stacks as gold ones, a bag under it. */
export const BossBarView = memo(function BossBarView({ bar }: { bar: BossBar }) {
  const [trail, setTrail] = useState(bar.hp);
  useEffect(() => {
    // The damage trail drains after the health, as the visualiser's bars do.
    if (trail <= bar.hp) { setTrail(bar.hp); return; }
    const id = setTimeout(() => setTrail(t => Math.max(bar.hp, t - 0.02)), 30);
    return () => clearTimeout(id);
  }, [bar.hp, trail]);
  return (
    <div className="boss">
      <div className="boss-head">
        <span className="boss-lives">{Array.from({ length: bar.livesMax }, (_, i) => <i key={i} className={i < bar.lives ? 'on' : ''} />)}</span>
        <span className="boss-name">{bar.name}</span>
        <span className="boss-stacks">{Array.from({ length: bar.stacks }, (_, i) => <i key={i} />)}</span>
      </div>
      <div className="boss-bar">
        <span className="boss-trail" style={{ width: `${trail * 100}%` }} />
        <span className="boss-fill" style={{ width: `${bar.hp * 100}%` }} />
        {bar.shield > 0 && <span className="boss-shield" style={{ left: `${bar.hp * 100}%`, width: `${Math.min(1 - bar.hp, bar.shield) * 100}%` }} />}
      </div>
      {!!bar.bag && (
        <div className="boss-bag">
          {Array.from({ length: bar.bag }, (_, i) => <i key={i} />)}
        </div>
      )}
    </div>
  );
});

/** A moment in a fight, written large for a few seconds: a scoreline and what it meant. */
export function Banner({ title, subtitle, victory }: { title: string; subtitle?: string; victory?: boolean }) {
  return (
    <div className={victory ? 'banner victory' : 'banner'}>
      {victory && <div className="banner-rule" />}
      <div className="banner-title">{title}</div>
      {subtitle && <div className="banner-sub">{subtitle}</div>}
      {victory && <div className="banner-rule" />}
    </div>
  );
}

/** Seconds a banner stays up: a victory holds longer. */
export const BANNER_SECONDS = 3, VICTORY_SECONDS = 6;
