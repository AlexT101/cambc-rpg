/**
 * Runs inside the game's page (dev server), driven by `scripts/text/text.mjs`: gathers every piece of text the game can
 * show, from the live game (`window.game`, private fields included) and the modules it is built from, and renders
 * the React UI's panels once each to read their words off the DOM. Returns plain data; `text.mjs` writes the markdown.
 */
import { abilitiesFor } from '../../src/game/abilities';
import { MOMENTS } from '../../src/game/arena/data';
import type { ArenaPanel } from '../../src/game/arena/types';
import { CHAMPIONS } from '../../src/game/champions';
import { B } from '../../src/game/foliage';
import { MONSTER_NAMES, VERBS } from '../../src/game/Game';
import { CHANGES, succeeded } from '../../src/game/lab/changes';
import { MEMENTO as CAVE_MEMENTO } from '../../src/game/rooms/cave';
import { ROOM as COLISEUM, TROPHY_LINES } from '../../src/game/rooms/coliseum';
import { ROOMS } from '../../src/game/rooms/index';
import { CAT_PLAQUE, FISH_PLAQUE } from '../../src/game/rooms/mementos';
import { LINES as SIGNPOST, OTHER_LINES as SIGNPOST_OTHER } from '../../src/game/rooms/signpost';
import { Drafter } from '../../src/game/table/draft';
import { loadMap, type StoredMap } from '../../src/game/table/map';
import PRESET_DATA from '../../src/game/table/presets.json';
import { reasons, SAYS, withoutPrism } from '../../src/game/table/why';
import draftWasm from '../../src/game/table/draft.wasm?url';
import { TELEPORTS } from '../../src/game/teleport';
import { abandonLines, acceptLines, stageLines, type Attempt, type Frame, type Spec } from '../../src/game/workshop/commission';
import type { Entity, World } from '../../src/game/world';

/** An entity as the document needs it. `readFrom`: tiles a player stands on to read it, where its prompt depends on that. */
export interface Ent {
  sprite: string; label?: string; lines?: string[]; x: number; y: number; w: number; h: number;
  door?: string; credits?: boolean; marker?: boolean; ward?: boolean;
  island?: string; readFrom?: [number, number][];
  /** Shown only after something happens (a boss beaten). */
  after?: string;
}

export interface RoomText { id: string; width: number; height: number; entities: Ent[] }

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const frame = () => new Promise(r => requestAnimationFrame(() => r(null)));
const text = (el: Element | null | undefined) => (el as HTMLElement | null)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const all = (sel: string, root: ParentNode = document) => [...root.querySelectorAll(sel)].map(text);
/** Waits for a selector to show (React renders on its own schedule). */
async function shown(sel: string, ms = 3000) {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    const el = document.querySelector(sel);
    // As in `gone`: its key handlers register after the next paint, so a key sent sooner goes past it.
    if (el) { await frame(); await wait(120); return el; }
    await wait(20);
  }
  throw new Error(`never showed: ${sel}`);
}
async function gone(sel: string, ms = 3000) {
  const end = performance.now() + ms;
  while (performance.now() < end && document.querySelector(sel)) await wait(20);
  // React re-registers its key handlers after the next paint.
  await wait(120);
}
const key = (k: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

function ent(e: Entity, world?: World): Ent {
  return {
    sprite: e.sprite, label: e.label, lines: e.lines ? [...e.lines] : undefined, x: e.x, y: e.y, w: e.w ?? 1, h: e.h ?? 1,
    door: e.door, credits: e.credits, marker: e.marker, ward: !!e.ward,
    island: world?.islands.length ? world.islandAt(e.x + 0.5, e.y + 0.5).name : undefined,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyGame = any;

/** A room's entities. Where some have lines but no label (the garage's, labelled by the tile the player reads from), walks every floor tile to find them. */
function roomText(game: AnyGame, id: string): RoomText {
  const level = game.room(id), world: World = level.world;
  const ents = world.entities.map(e => ent(e));
  const unnamed = world.entities.filter(e => e.lines && !e.label);
  if (unnamed.length && level.room) {
    const seen = new Map<Entity, { label: string; tiles: [number, number][] }>();
    const view = { x0: 0, y0: 0, x1: world.width * B, y1: world.height * B };
    for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++) {
      if (!world.walkable(x, y)) continue;
      try { level.room.update({ dt: 0, time: game.time, view, player: { x: (x + 0.5) * B, y: (y + 0.5) * B } }); } catch { continue; }
      for (const e of unnamed) if (e.label) {
        const s = seen.get(e) ?? { label: e.label, tiles: [] };
        s.tiles.push([x, y]);
        seen.set(e, s);
      }
    }
    unnamed.forEach(e => {
      const s = seen.get(e), out = ents[world.entities.indexOf(e)];
      if (s) { out.label = s.label; out.readFrom = s.tiles; }
      e.label = undefined;
    });
  }
  return { id, width: world.width, height: world.height, entities: ents };
}

/** The draft the war room's dais gives for each map on the rack, as the room words it. */
async function drafts() {
  const presets = PRESET_DATA as (StoredMap & { name: string; theme: string; source: string })[];
  const drafter = await Drafter.load(fetch(draftWasm).then(r => r.arrayBuffer()));
  return presets.map(p => {
    const map = loadMap(p), d = drafter.run(map);
    if (!d) return { name: p.name, source: p.source, width: map.width, height: map.height, picks: map.picks, symmetry: map.symmetry, lines: [], hints: [] };
    const why = reasons(d), no = withoutPrism(d);
    return {
      name: p.name, source: p.source, width: map.width, height: map.height, picks: map.picks, symmetry: map.symmetry,
      lines: [...why.map(r => `${r.pick + 1}. ${r.line}`), ...(no ? [no] : [])],
      hints: why.map(r => r.line),
    };
  });
}

/** The workshop sign's lines for each of the painter's stages, with the spec's own words left as {placeholders}. */
function signStages(stages: string[]) {
  const out: { stage: string; lines: [string, string][] }[] = [];
  const syms = ['rotational', 'horizontal', 'vertical'] as const;
  for (const stage of stages) {
    const seen = new Map<string, [string, string]>();
    for (const symmetry of syms) for (const post of [undefined, 'lanes', 'keeps', 'river']) for (const full of [true, false]) for (const altars of [0, 1, 2]) {
      const spec = {
        width: '{W}', height: '{H}', symmetry, picks: '{picks}', post_spawn: post,
        ...(full ? { shape: '{shape}', terrain: '{terrain}', holes: '{holes}', bushes: '{bushes}', design: '{design}' } : { terrain: 'open', holes: 'none', bushes: 'none' }),
      } as unknown as Spec;
      const f = { stage, t: new Uint8Array(altars).fill(4), camps: { length: '{n}' }, spawns: full ? [[0, 0, '{w}', '{h}']] : null } as unknown as Frame;
      try { const l = stageLines(stage, spec, f); if (l) seen.set(l.join('|'), l); } catch { /* not a stage this sign words */ }
    }
    out.push({ stage, lines: [...seen.values()] });
  }
  const done = { spec: { width: '{W}', height: '{H}', picks: '{picks}' }, done: { picks: '{picks}' } } as unknown as Attempt;
  return { stages: out, accept: acceptLines(done), abandon: abandonLines(40) };
}

/** Each React panel read once: credits, menus (the Escape menu's Controls page too), lab cards, the fight pit's panels, the death screen. */
async function ui(game: AnyGame) {
  const cb = game.callbacks;
  // The credits, as E at the tome opens them.
  cb.onInteract({ id: -1, sprite: 'tome', x: 0, y: 0, label: 'Credits', credits: true });
  const panel = await shown('.credits-panel');
  const credits = {
    head: text(panel.querySelector('.tp-head')), paragraphs: all('.credits-text', panel),
    links: [...panel.querySelectorAll('a')].map(a => ({ text: text(a), href: a.getAttribute('href') ?? '' })),
  };
  key('Escape');
  await gone('.credits');

  // The champion menu (C) and the teleport menu (T).
  key('c');
  await shown('.champ-menu');
  const champMenu = { title: text(document.querySelector('.champ-title')), names: all('.champ-name') };
  key('Escape');
  await gone('.champ-menu');
  key('t');
  await shown('.tp-menu');
  const tpMenu = [...document.querySelectorAll('.tp-section')].map(s => ({ head: text(s.querySelector('.tp-head')), items: all('.tp-item', s) }));
  key('Escape');
  await gone('.tp-menu');

  // The menu (Escape): its heading and buttons, then its Controls page.
  key('Escape');
  const menu = await shown('.pause-menu');
  const pauseMenu = {
    name: text(menu.querySelector('.tc-name')), tag: text(menu.querySelector('.tc-tag')), items: all('.tp-item', menu),
    controls: { head: '', rows: [] as { keys: string[]; does: string }[], back: '' },
  };
  (menu.querySelectorAll('.tp-item')[1] as HTMLElement).click();
  const page = await shown('.pause-panel');
  pauseMenu.controls.head = text(page.querySelector('.tp-head'));
  pauseMenu.controls.rows = [...page.querySelectorAll('.pause-key')].map(k => ({ keys: all('kbd', k), does: text(k.nextElementSibling) }));
  pauseMenu.controls.back = text(page.querySelector('.pause-back'));
  key('Escape');
  await gone('.pause-panel');
  key('Escape');
  await gone('.pause-menu');

  // Every lab card, as the machine presents it.
  const lab = [];
  for (const c of CHANGES) {
    cb.onPresent(c);
    const card = await shown('.lab-card');
    lab.push({
      pass: succeeded(c), head: text(card.querySelector('.tp-head')), title: text(card.querySelector('.lab-title')),
      rate: text(card.querySelector('.lab-num')), vs: text(card.querySelector('.lab-vs')), text: text(card.querySelector('.lab-text')),
      stamp: text(card.querySelector('.lab-stamp')), scale: all('.lab-scale span', card),
    });
    key('Escape');
    await gone('.lab-card');
  }

  // The fight pit's panels: a card, the fight under way, and each fight's result.
  const art = { sheet: '', size: [1, 1], boxes: {} };
  cb.onEngaged(true);
  cb.onPanel({ kind: 'card', moment: MOMENTS[0], art } as unknown as ArenaPanel);
  const cardView = await shown('.pit-cardview');
  const pitCard = {
    teams: all('.pit-team', cardView), bets: all('.pit-bet', cardView),
    statLabels: [...new Set([...cardView.querySelectorAll('.pit-stats .dim')].map(text))],
  };
  cb.onPanel({ kind: 'fight', moment: MOMENTS[0], bet: 'blue', art } as unknown as ArenaPanel);
  const pitWatch = { blue: text(await shown('.pit-watch')), red: '' };
  cb.onPanel({ kind: 'fight', moment: MOMENTS[0], bet: 'red', art } as unknown as ArenaPanel);
  await frame(); await wait(30);
  pitWatch.red = text(document.querySelector('.pit-watch'));
  const results = [];
  for (const [i, m] of MOMENTS.entries()) {
    for (const won of [true, false]) {
      if (i > 0 && !won) continue;
      cb.onPanel({ kind: 'reveal', moment: m, won, tally: { won: 3, placed: 5 }, art } as unknown as ArenaPanel);
      await frame(); await wait(30);
      const r = await shown('.pit-result');
      results.push({
        id: m.id, won, verdict: text(r.querySelector('.pit-verdict')), winner: text(r.querySelector('.pit-winner')),
        summary: text(r.querySelector('.pit-summary')), meta: text(r.querySelector('.pit-meta')),
        tally: text(r.querySelector('.pit-tally')), next: text(r.querySelector('.pit-next')),
      });
    }
  }
  cb.onPanel(null);
  cb.onEngaged(false);
  await frame();

  // The death screen, once; any key after its words appear tries again (back at the spawn).
  cb.onDeath({ champion: 'Prism', plural: false, verb: VERBS[0], monster: MONSTER_NAMES.wolf });
  await shown('.death');
  const death = { line: text(document.querySelector('.death-line')), retry: text(document.querySelector('.death-retry')) };
  await wait(1500);
  key('Enter');
  await gone('.death');
  return { credits, champMenu, tpMenu, pauseMenu, lab, pitCard, pitWatch, results, death };
}

export async function collect(game: AnyGame, opts: { stages: string[] }) {
  const outdoor: World = game.outdoor.world;
  const entities = outdoor.entities.filter(e => e.label || e.lines || e.sprite === 'signpost').map(e => ent(e, outdoor));

  // What appears outdoors only later: Intercontinental Fish's monument, raised where their crew stood.
  const lair = game.lair ?? game.fishLair?.();
  if (lair) entities.push({ ...ent({ id: -1, sprite: 'fish-memento', x: lair.home.x, y: lair.home.y, ...FISH_PLAQUE }, outdoor), after: 'Intercontinental Fish are beaten' });

  const rooms = Object.keys(ROOMS).map(id => roomText(game, id));
  const coliseum = rooms.find(r => r.id === 'coliseum'), cave = rooms.find(r => r.id === 'cave');
  coliseum?.entities.push({ sprite: 'trophy', label: "Champions' Trophy", lines: [...TROPHY_LINES], x: Math.floor(COLISEUM.cx), y: Math.floor(COLISEUM.cy), w: 1, h: 1, after: 'Mite is beaten (it drops into the middle of the floor)' });
  cave?.entities.push({ sprite: 'cat-memento', ...CAT_PLAQUE, lines: [...CAT_PLAQUE.lines], x: CAVE_MEMENTO.x, y: CAVE_MEMENTO.y, w: 1, h: 1, after: 'BattleCats are beaten' });

  const bossOf = (level: AnyGame) => level?.boss ? { name: level.boss.name, reveal: { name: level.boss.reveal.name, subtitle: level.boss.reveal.subtitle } } : null;
  const bosses = {
    fish: { ...bossOf(game.outdoor), home: lair?.home ?? null, island: lair ? outdoor.islandAt(lair.home.x + 0.5, lair.home.y + 0.5).name : null },
    mite: bossOf(game.room('coliseum')),
    battlecats: bossOf(game.room('cave')),
  };

  return {
    seed: Number(new URLSearchParams(location.search).get('seed') ?? 7),
    outdoor: {
      width: outdoor.width, height: outdoor.height, start: outdoor.start, entities,
      islands: outdoor.islands.map(i => ({ name: i.name, x0: i.x0, y0: i.y0, width: i.width, height: i.height })),
    },
    rooms,
    bosses,
    signpost: [...SIGNPOST],
    signpostOther: [...SIGNPOST_OTHER],
    death: { verbs: [...VERBS], monsters: Object.values(MONSTER_NAMES) },
    champions: CHAMPIONS.map(c => ({ name: c.name, abilities: abilitiesFor(c.sprite).map(a => ({ input: a.input, name: a.name })) })),
    teleports: TELEPORTS,
    drafts: await drafts(),
    says: SAYS,
    sign: signStages(opts.stages),
    moments: MOMENTS.map(m => ({ id: m.id, opponent: m.opponent, stage: m.stage, map: m.map, winner: m.winner, summary: m.summary, tags: m.tags })),
    ui: await ui(game),
  };
}
