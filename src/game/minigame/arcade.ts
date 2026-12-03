import type { Portal } from '../world';
import { ARCADE } from '../rooms/arcade-layout';
import { GAMES, gameInfo } from './games';
import { overlay, type OverlaySpec } from '../../ui/minigame-hud';
import type { ArcadeApi } from './types';
import { progress } from '../save';
import { sound } from '../../audio/sound';

/** Seconds between a win and its overlay. */
const WIN_BEAT = 1.2;

/** What the arcade needs of the game (Game.ts). */
export interface ArcadeHost {
  /** Holds play (and the game's clock) while an overlay is up. */
  pause(on: boolean): void;
  /** The current game's level again (Game.restartMinigame); `fresh` for a level not seen yet (Next Level), which opens on its whole map. */
  restart(fresh?: boolean): void;
  /** Out of the current game to a tile of the arcade, through the iris. */
  exit(to: Portal): void;
  /** Into a game's room, through the iris. */
  play(id: string): void;
  /** Whether leaving the current game now would lose anything (`Minigame.atStake`). */
  atStake(): boolean;
  /** The rules are read: the view, held on the level's whole map since coming in, eases in to play (Game.survey). */
  survey(): void;
}

/**
 * The arcade's side of every minigame (`minigame/types.ts`): which game is on and whether it is still in play, its
 * overlays (a cabinet's card, the game's rules, game over, a win, "Exit Minigame?", the scoreboard), the level being
 * played, and each game's levels completed (kept across visits, `save.ts`). Game tells it when a game is entered, restarted and left,
 * and ticks it so the rules wait for the iris to open.
 *
 * A cabinet's card is only the game's name, a sentence on what it is, a level dropdown beside Play, and an X to close it. The rules
 * come after, over the game's map: coming in, the view holds on the whole map under them, and closing them eases it in
 * to play.
 *
 * Levels: a game's level n is unlocked once level n - 1 is won. The card's dropdown offers each level
 * (locked ones dimmed, won ones marked) and starts on the first not yet won, or the last once all are; a win offers the
 * next, and the scoreboard counts the levels won. A game without levels (the Deep Mine) reports its own count through
 * `progress`.
 */
export class Arcade {
  /** The game being played (its room's name), from coming in to leaving. */
  current: string | null = null;
  private state: 'playing' | 'won' | 'failed' = 'playing';
  private shown: { close(): void } | null = null;
  /** The level being played, and the one a card's button or Next Level asked for (taken on entering). */
  private level = 0;
  private asked = 0;
  /** Each game's levels won, and the best `progress` of a game without levels, kept across visits. */
  private won = new Map<string, Set<number>>(
    Object.entries(progress.get<Record<string, unknown>>('arcade.won') ?? {}).flatMap(([id, levels]) =>
      Array.isArray(levels) ? [[id, new Set(levels.filter(n => Number.isInteger(n) && n >= 0))] as const] : []),
  );
  private best = new Map<string, number>(
    Object.entries(progress.get<Record<string, unknown>>('arcade.best') ?? {}).flatMap(([id, n]) => (typeof n === 'number' && n > 0 ? [[id, n] as const] : [])),
  );
  /** Bumped on every enter, restart and exit, so a win overlay due later is dropped if play has moved on. */
  private epoch = 0;
  /** The game was just entered: its rules show once the iris has opened (`tick`). */
  private rulesDue = false;

  constructor(private host: ArcadeHost) {}

  /** An overlay holds the screen. */
  get holding() { return !!this.shown; }
  /** The current game is still in play: not won (its overlay due) or failed. */
  get playing() { return this.state === 'playing'; }

  /** Into a game; its rules show unless `rules` is off (`?intro=0`). */
  entered(id: string, rules = true) { this.current = id; this.level = this.asked; this.asked = 0; this.state = 'playing'; this.epoch++; this.rulesDue = rules; this.close(); }
  restarted() { this.state = 'playing'; this.epoch++; this.close(); }
  exited() { this.current = null; this.epoch++; this.rulesDue = false; this.close(); }

  /** Each frame while nothing is in the way (no iris, no death): the rules, once, after coming in. */
  tick() {
    if (!this.rulesDue || !this.current || this.shown) return;
    this.rulesDue = false;
    this.rules();
  }

  /**
   * The current game's rules, with Start: on coming in (`tick`), and again from the Rules button mid-game, where Start
   * only goes back to play (there is no survey to end then).
   */
  rules() {
    // Not once the game is won or failed: its overlay is up or due.
    if (!this.current || this.shown || this.state !== 'playing') return;
    const info = gameInfo(this.current);
    if (!info) { this.host.survey(); return; }
    const start = () => this.host.survey();
    this.show({
      kicker: this.levelsOf(info.id) > 1 ? `Level ${this.level + 1}` : undefined,
      title: info.title, lines: info.rules, rules: true,
      buttons: [{ label: 'Start', run: start }],
      cancel: start,
    });
  }

  /** The kicker over a result: the game, and its level if it has several. */
  private kicker(id: string) {
    const info = gameInfo(id);
    return info ? `${info.title}${this.levelsOf(id) > 1 ? ` · Level ${this.level + 1}` : ''}` : undefined;
  }

  private levelsOf(id: string) { return Math.max(1, gameInfo(id)?.levels ?? 1); }
  private unlocked(id: string, n: number) { return n === 0 || !!this.won.get(id)?.has(n - 1); }

  /** Escape, an exit tile or T: asks first while a run is in play, else leaves at once. */
  leave() {
    if (!this.current || this.shown) return;
    if (this.state !== 'playing' || !this.host.atStake()) { this.host.exit(this.returnSpot()); return; }
    this.show({
      kicker: this.kicker(this.current),
      title: 'Exit Minigame?',
      lines: ['This run will be lost.'],
      buttons: [{ label: 'Exit', run: () => this.host.exit(this.returnSpot()) }, { label: 'Keep Playing', run: () => {} }],
      cancel: () => {},
    });
  }

  /** In front of the current game's cabinet, facing it; the arcade's entry for a game with none. */
  returnSpot(): Portal {
    const c = this.current ? ARCADE.cabinets[this.current] : undefined;
    return c ? { level: 'arcade', x: c.x, y: c.y + 1, facing: 1 } : { level: 'arcade', ...ARCADE.entry, facing: 1 };
  }

  readonly api: ArcadeApi = {
    fail: (text, detail) => {
      if (!this.current || this.state === 'failed') return;
      this.state = 'failed';
      sound.play('game-lose');
      const exit = () => this.host.exit(this.returnSpot());
      this.show({
        kicker: this.kicker(this.current), title: text, fail: true, lines: detail ? [detail] : [],
        buttons: [{ label: 'Restart', run: () => this.host.restart() }, { label: 'Exit', run: exit }],
        cancel: exit,
      });
    },
    level: () => this.level,
    win: (lines = []) => {
      if (!this.current || this.state !== 'playing') return;
      const id = this.current, n = this.level, epoch = this.epoch;
      this.state = 'won';
      sound.play('game-win');
      const set = this.won.get(id) ?? new Set<number>();
      set.add(n);
      this.won.set(id, set);
      progress.set('arcade.won', Object.fromEntries([...this.won].map(([g, levels]) => [g, [...levels]])));
      // A beat for the win to land before the overlay holds the screen.
      setTimeout(() => {
        if (this.epoch !== epoch || this.current !== id || this.shown) return;
        const exit = () => this.host.exit(this.returnSpot());
        const next = n + 1 < this.levelsOf(id);
        const many = this.levelsOf(id) > 1;
        this.show({
          kicker: gameInfo(id)?.title, title: many ? `Level ${n + 1} Complete` : 'You Win',
          lines,
          buttons: [
            ...(next ? [{ label: 'Next Level', run: () => { this.level = n + 1; this.host.restart(true); } }] : []),
            { label: 'Replay', run: () => this.host.restart() },
            { label: 'Exit', run: exit },
          ],
          cancel: exit,
        });
      }, WIN_BEAT * 1000);
    },
    progress: levels => {
      if (!this.current) return;
      this.best.set(this.current, Math.max(this.best.get(this.current) ?? 0, levels));
      progress.set('arcade.best', Object.fromEntries(this.best));
    },
    restart: () => { if (this.current && !this.shown) this.host.restart(); },
    leave: () => this.leave(),
    cabinet: id => {
      const info = gameInfo(id);
      if (!info || this.shown) return;
      const count = this.levelsOf(id), won = this.won.get(id);
      // The first level not yet won, or the last once all are.
      const first = Array.from({ length: count }, (_, n) => n).find(n => !won?.has(n)) ?? count - 1;
      const choice = count > 1 ? {
        options: Array.from({ length: count }, (_, n) => ({ label: `Level ${n + 1}`, disabled: !this.unlocked(id, n), done: !!won?.has(n) })),
        value: first,
      } : undefined;
      this.show({
        title: info.title, lines: [info.blurb], choice,
        buttons: [{ label: 'Play', run: () => { this.asked = choice?.value ?? 0; this.host.play(id); } }],
        cancel: () => {}, closeable: true,
      });
    },
    scoreboard: () => {
      if (this.shown) return;
      this.show({
        title: 'High Scores',
        lines: ['Levels completed so far.'],
        // One level, one floor: the unit in the singular.
        rows: this.api.scores().map(({ info, levels }) => [info.title, `${levels} ${levels === 1 ? (info.unit ?? 'levels').replace(/s$/, '') : info.unit ?? 'levels'}`]),
        buttons: [{ label: 'Close', run: () => {} }],
        cancel: () => {},
      });
    },
    scores: () => GAMES.map(info => ({ info, levels: Math.max(this.won.get(info.id)?.size ?? 0, this.best.get(info.id) ?? 0) })),
  };

  /** An overlay, play held under it; each button (and Escape) closes it, then acts. */
  private show(spec: OverlaySpec) {
    this.close();
    const release = (run: () => void) => () => { this.shown = null; this.host.pause(false); run(); };
    this.host.pause(true);
    this.shown = overlay({
      ...spec,
      buttons: spec.buttons.map(b => ({ ...b, run: release(b.run) })),
      cancel: spec.cancel && release(spec.cancel),
    });
  }

  private close() {
    if (!this.shown) return;
    this.shown.close();
    this.shown = null;
    this.host.pause(false);
  }
}
