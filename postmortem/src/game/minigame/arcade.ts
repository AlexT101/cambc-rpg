import type { Portal } from '../world';
import { ARCADE } from '../rooms/arcade-layout';
import { GAMES, gameInfo } from './games';
import { overlay, type OverlaySpec } from './hud';
import type { ArcadeApi } from './types';

/** Seconds between a win and its overlay. */
const WIN_BEAT = 1.2;

/** What the arcade needs of the game (Game.ts). */
export interface ArcadeHost {
  /** Holds play (and the game's clock) while an overlay is up. */
  pause(on: boolean): void;
  /** The current game's level again (Game.restartMinigame). */
  restart(): void;
  /** Out of the current game to a tile of the arcade, through the iris. */
  exit(to: Portal): void;
  /** Into a game's room, through the iris. */
  play(id: string): void;
  /** Whether leaving the current game now would lose anything (`Minigame.atStake`). */
  atStake(): boolean;
}

/**
 * The arcade's side of every minigame (`minigame/types.ts`): which game is on and whether it is still in play, its
 * overlays (game over, a win, "Exit minigame?", a cabinet's card, the scoreboard), the level being played, and each
 * game's levels completed this session. Game tells it when a game is entered, restarted and left.
 *
 * Levels: a game's level n is unlocked once level n - 1 is won this session. The card offers each level (locked ones
 * dimmed), a win offers the next, and the scoreboard counts the levels won. A game without levels (the Deep Mine)
 * reports its own count through `progress`.
 */
export class Arcade {
  /** The game being played (its room's name), from coming in to leaving. */
  current: string | null = null;
  private state: 'playing' | 'won' | 'failed' = 'playing';
  private shown: { close(): void } | null = null;
  /** The level being played, and the one a card's button or Next Level asked for (taken on entering). */
  private level = 0;
  private asked = 0;
  /** Each game's levels won this session, and the best `progress` of a game without levels. */
  private won = new Map<string, Set<number>>();
  private best = new Map<string, number>();
  /** Bumped on every enter, restart and exit, so a win overlay due later is dropped if play has moved on. */
  private epoch = 0;

  constructor(private host: ArcadeHost) {}

  /** An overlay holds the screen. */
  get holding() { return !!this.shown; }

  entered(id: string) { this.current = id; this.level = this.asked; this.asked = 0; this.state = 'playing'; this.epoch++; this.close(); }
  restarted() { this.state = 'playing'; this.epoch++; this.close(); }
  exited() { this.current = null; this.epoch++; this.close(); }

  private levelsOf(id: string) { return Math.max(1, gameInfo(id)?.levels ?? 1); }
  private unlocked(id: string, n: number) { return n === 0 || !!this.won.get(id)?.has(n - 1); }

  /** Escape, an exit tile or T: asks first while a run is in play, else leaves at once. */
  leave() {
    if (!this.current || this.shown) return;
    if (this.state !== 'playing' || !this.host.atStake()) { this.host.exit(this.returnSpot()); return; }
    this.show({
      title: 'Exit minigame?',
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
      const exit = () => this.host.exit(this.returnSpot());
      this.show({
        title: text, fail: true, lines: detail ? [detail] : [],
        buttons: [{ label: 'Restart', run: () => this.host.restart() }, { label: 'Exit', run: exit }],
        cancel: exit,
      });
    },
    level: () => this.level,
    win: (lines = []) => {
      if (!this.current || this.state !== 'playing') return;
      const id = this.current, n = this.level, epoch = this.epoch;
      this.state = 'won';
      const set = this.won.get(id) ?? new Set<number>();
      set.add(n);
      this.won.set(id, set);
      // A beat for the win to land before the overlay holds the screen.
      setTimeout(() => {
        if (this.epoch !== epoch || this.current !== id || this.shown) return;
        const exit = () => this.host.exit(this.returnSpot());
        const next = n + 1 < this.levelsOf(id);
        const many = this.levelsOf(id) > 1;
        this.show({
          title: many ? `Level ${n + 1} Complete` : 'You Win',
          lines,
          buttons: [
            ...(next ? [{ label: 'Next Level', run: () => { this.level = n + 1; this.host.restart(); } }] : []),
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
    },
    restart: () => { if (this.current && !this.shown) this.host.restart(); },
    leave: () => this.leave(),
    cabinet: id => {
      const info = gameInfo(id);
      if (!info || this.shown) return;
      const play = (n: number) => () => { this.asked = n; this.host.play(id); };
      const count = this.levelsOf(id);
      const levels = Array.from({ length: count }, (_, n) => n);
      // The furthest level unlocked is focused: the one to play next.
      const furthest = levels.filter(n => this.unlocked(id, n)).pop() ?? 0;
      this.show({
        title: info.title, lines: info.intro,
        buttons: count > 1
          ? [...levels.map(n => ({ label: `Level ${n + 1}`, run: play(n), disabled: !this.unlocked(id, n) })), { label: 'Back', run: () => {} }]
          : [{ label: 'Play', run: play(0) }, { label: 'Back', run: () => {} }],
        focus: count > 1 ? furthest : 0,
        cancel: () => {},
      });
    },
    scoreboard: () => {
      if (this.shown) return;
      this.show({
        title: 'High Scores',
        lines: ['Levels completed this session.'],
        rows: this.api.scores().map(({ info, levels }) => [info.title, `${levels} ${info.unit ?? 'levels'}`]),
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
