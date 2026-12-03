import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArenaPanelView } from './ui/arena-ui';
import { TitleCard, markTitleSeen, titleSeen } from './ui/fx-ui';
import { Dialogue, LabCard } from './ui/dialogue';
import { Abilities, Banner, BANNER_SECONDS, BossBarView, VICTORY_SECONDS } from './ui/hud';
import { ChampionMenu, Credits, TeleportMenu } from './ui/menus';
import { PauseMenu } from './ui/pause';
import { AwayScreen, DeathScreen, RevealCard } from './ui/screens';
import type { AbilityState } from './game/abilities';
import { Game, type Death } from './game/Game';
import { fxNamed, parseFx } from './game/fx';
import type { Change } from './game/lab/changes';
import type { Entity } from './game/world';
import type { BossBar, Reveal } from './game/combat/boss';
import type { ArenaPanel } from './game/arena/types';
import { TOUCH_ONLY } from './ui';
import { keyName, keyOf } from './keys';
import { sound } from './audio/sound';

/**
 * The page's root: makes the Game, holds what its callbacks report, and lays the DOM UI (`ui/`) over its canvas, each
 * panel pausing the world while it is up. C, T and Escape open their menus here, where nothing else holds the screen.
 */
export default function App() {
  const host = useRef<HTMLDivElement>(null);
  const game = useRef<Game | null>(null);
  const [status, setStatus] = useState<string | null>('Starting…');
  const [prompt, setPrompt] = useState<Entity | null>(null);
  const [talking, setTalking] = useState<Entity | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [abilities, setAbilities] = useState<AbilityState[]>([]);
  const [abilityBar, setAbilityBar] = useState(false);
  /** The ability bar has just come back (from away, or after a cutscene) and pops in: kept until its animation has played, even across the HUD stepping aside. */
  const [arrive, setArrive] = useState(false);
  const [death, setDeath] = useState<Death | null>(null);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [gems, setGems] = useState(0);
  const [gold, setGold] = useState(0);
  const [bossBar, setBossBar] = useState<BossBar | null>(null);
  const [engaged, setEngaged] = useState(false);
  const [minigame, setMinigame] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [tested, setTested] = useState<Change | null>(null);
  const [credits, setCredits] = useState(false);
  const [menu, setMenu] = useState(false);
  const [cutscene, setCutscene] = useState(false);
  const [panel, setPanel] = useState<ArenaPanel | null>(null);
  const [banner, setBanner] = useState<{ title: string; subtitle?: string; victory?: boolean; n: number } | null>(null);
  useEffect(() => {
    if (!banner) return;
    const id = setTimeout(() => setBanner(b => (b?.n === banner.n ? null : b)), (banner.victory ? VICTORY_SECONDS : BANNER_SECONDS) * 1000);
    return () => clearTimeout(id);
  }, [banner]);
  const fx = useMemo(() => parseFx(), []);
  /**
   * The title card, up until its iris has opened: once per browser, and not under automation (the scripts' fresh
   * profiles would all stop at it), unless `?fx=` names it.
   */
  const [title, setTitle] = useState(() => fx.has('title') && !TOUCH_ONLY && (fxNamed('title') || (!navigator.webdriver && !titleSeen())));

  useEffect(() => {
    if (fx.has('frames')) document.body.classList.add('fx-frames');
  }, [fx]);
  /** The card opened: play goes on behind it from then, as its iris opens, whatever the status does meanwhile. */
  const titleOpened = useRef(false);
  // The world waits behind the card, until it opens. Not again as a status clears while it opens (a lost WebGL
  // context given back): nothing would lift that pause.
  useEffect(() => { if (title && !status && !titleOpened.current) game.current?.setPaused(true, 'title'); }, [title, status]);

  useEffect(() => {
    const g = new Game(host.current!, {
      onStatus: setStatus,
      onPrompt: setPrompt,
      onInteract: e => {
        if (e.credits) { g.setPaused(true, 'credits'); setCredits(true); sound.play('menu-open'); }
        else { g.setPaused(true, 'dialogue'); setTalking(e); }
      },
      onAbilities: setAbilities,
      onAbilityBar: on => { setAbilityBar(on); setArrive(on); },
      onDeath: setDeath,
      onReveal: setReveal,
      onBoss: setBossBar,
      onGems: setGems,
      onGold: setGold,
      onEngaged: setEngaged,
      onHint: setHint,
      onMinigame: setMinigame,
      onPresent: c => { g.setPaused(true, 'lab'); setTested(c); },
      onPanel: setPanel,
      onCutscene: on => { setCutscene(on); if (!on) setArrive(true); },
      onBanner: (title, subtitle, victory) => setBanner(b => ({ title, subtitle, victory, n: (b?.n ?? 0) + 1 })),
    }, { showcase: TOUCH_ONLY });
    game.current = g;
    return () => g.destroy();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (TOUCH_ONLY || keyOf(e) !== 'c' || e.ctrlKey || e.metaKey || e.altKey) return;
      // Kept from the game's own key handler even when it can't open the menu.
      e.stopPropagation();
      // Nor during the ward's cutscene or a change of level, as the teleport menu waits.
      if (e.repeat || menu || talking || tested || credits || choosing || placing || reveal || status || title || death || cutscene || game.current?.changingLevel || game.current?.canChooseChampion === false) return;
      game.current?.setPaused(true, 'champions');
      setChoosing(true);
      sound.play('menu-open');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [menu, talking, tested, credits, choosing, placing, reveal, status, title, death, cutscene]);

  // T opens the teleport menu, wherever the player is, unless something else holds the screen or it is mid-change.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (TOUCH_ONLY || keyOf(e) !== 't' || e.ctrlKey || e.metaKey || e.altKey) return;
      e.stopPropagation();
      const g = game.current;
      if (e.repeat || !g || menu || talking || tested || credits || choosing || placing || reveal || status || title || death || !g.canTeleport) return;
      // In a minigame, T asks to leave it, back to the arcade.
      if (g.inMinigame) { g.leaveMinigame(); return; }
      g.setPaused(true, 'teleport');
      setPlacing(true);
      sound.play('menu-open');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [menu, talking, tested, credits, choosing, placing, reveal, status, title, death]);

  // Escape opens the menu where nothing else takes it: not over another panel or mid-change, and not at a room's
  // table or in a minigame, where it steps back or asks to leave. Otherwise it goes on to the game untouched.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (TOUCH_ONLY || keyOf(e) !== 'escape' || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const g = game.current;
      if (!g || menu || talking || tested || credits || choosing || placing || reveal || status || title || death || cutscene || engaged || g.inMinigame || !g.canTeleport) return;
      e.stopPropagation();
      g.setPaused(true, 'menu');
      setMenu(true);
      sound.play('menu-open');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [menu, talking, tested, credits, choosing, placing, reveal, status, title, death, cutscene, engaged]);

  const close = () => {
    setTalking(null);
    game.current?.setPaused(false, 'dialogue');
    if (talking) game.current?.talked(talking);
  };
  const closeCredits = useCallback(() => { setCredits(false); game.current?.setPaused(false, 'credits'); sound.play('menu-close'); }, []);
  const closeTested = useCallback(() => { setTested(null); game.current?.setPaused(false, 'lab'); game.current?.dismissed(); }, []);
  const closePause = useCallback(() => { setMenu(false); game.current?.setPaused(false, 'menu'); sound.play('menu-close'); }, []);
  // The menu's Champions and Teleport buttons: the menu gives way to C's or T's menu, the world paused throughout.
  // Champions does nothing where C couldn't open its menu.
  const openFromPause = useCallback((to: 'champions' | 'teleport') => {
    const g = game.current;
    if (!g || (to === 'champions' && !g.canChooseChampion)) return;
    g.setPaused(true, to);
    setMenu(false);
    g.setPaused(false, 'menu');
    if (to === 'champions') setChoosing(true);
    else setPlacing(true);
    sound.play('menu-open');
  }, []);
  const closeMenu = () => { setChoosing(false); game.current?.setPaused(false, 'champions'); sound.play('menu-close'); };
  const pick = (name: string) => { game.current?.setCharacter(name); closeMenu(); };
  const closePlaces = useCallback(() => { setPlacing(false); game.current?.setPaused(false, 'teleport'); sound.play('menu-close'); }, []);
  // The menu goes at once and the beam starts that frame.
  const place = useCallback((id: string) => { closePlaces(); game.current?.teleport(id); }, [closePlaces]);
  const retry = useCallback(() => { setDeath(null); game.current?.respawn(); }, []);
  const revealed = useCallback(() => { setReveal(null); game.current?.endReveal(); }, []);
  const act = useCallback((a: string) => game.current?.roomAct(a), []);
  const arrived = useCallback(() => setArrive(false), []);
  const hud = !TOUCH_ONLY && !status && !menu && !talking && !tested && !credits && !choosing && !placing && !title && !death && !reveal && !cutscene;

  return (
    <>
      <div ref={host} className="stage" />
      <div className="vignette" />
      {TOUCH_ONLY && <AwayScreen />}
      {status && !title && !TOUCH_ONLY && <div className="loading"><span>{status}</span></div>}
      {prompt && hud && !engaged && <div className="prompt"><kbd>{keyName('e')}</kbd> {prompt.label}</div>}
      {hint && hud && engaged && <div className="prompt low">{hint}</div>}
      {hud && !engaged && abilityBar && (
        // The purse is the islands' gems and gold; an arcade game has its own count (the Deep Mine's) or none, so it hides.
        <Abilities abilities={abilities} gems={minigame ? 0 : gems} gold={minigame ? 0 : gold} arrive={arrive} onArrived={arrived} />
      )}
      {hud && bossBar && <BossBarView bar={bossBar} />}
      {hud && engaged && panel && <ArenaPanelView panel={panel} act={act} />}
      {hud && engaged && game.current?.leaveLabel && (
        <button className="room-leave" onClick={() => game.current?.leaveRoom()}>{game.current.leaveLabel}</button>
      )}
      {hud && engaged && game.current?.againLabel && (
        <button className="room-leave left" onClick={() => game.current?.roomAgain()}>{game.current.againLabel}</button>
      )}
      {/* An arcade minigame's ways out and back to its start, where the map table's are. A click doesn't focus them,
          so Space (the Tactics Table's End Turn) can't press one again. */}
      {hud && minigame && <button className="room-leave" onMouseDown={e => e.preventDefault()} onClick={() => game.current?.leaveMinigame()}>Exit Minigame</button>}
      {hud && minigame && (
        <div className="room-corner">
          <button className="room-leave" onMouseDown={e => e.preventDefault()} onClick={() => game.current?.showMinigameRules()}>Rules</button>
          <button className="room-leave" onMouseDown={e => e.preventDefault()} onClick={() => game.current?.restartMinigameNow()}>Restart</button>
        </div>
      )}
      {hud && banner && <Banner key={banner.n} title={banner.title} subtitle={banner.subtitle} victory={banner.victory} />}
      {reveal && <RevealCard reveal={reveal} onDone={revealed} />}
      {talking && <Dialogue entity={talking} onClose={close} />}
      {credits && <Credits onClose={closeCredits} />}
      {tested && <LabCard key={tested.title} change={tested} onClose={closeTested} />}
      {choosing && <ChampionMenu current={game.current?.character ?? 'Prism'} onPick={pick} onClose={closeMenu} />}
      {placing && <TeleportMenu onPick={place} onClose={closePlaces} />}
      {menu && <PauseMenu onClose={closePause} onOpen={openFromPause} />}
      {death && <DeathScreen death={death} onRetry={retry} />}
      {title && <TitleCard status={status} onOpen={() => { titleOpened.current = true; markTitleSeen(); game.current?.setPaused(false, 'title'); }} onDone={() => setTitle(false)} />}
    </>
  );
}
