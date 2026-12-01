import type { Portal } from '../world';
import { ARCADE } from '../rooms/arcade-layout';
import { GAMES, gameInfo } from './games';
import { overlay, type OverlaySpec } from './hud';
import type { ArcadeApi } from './types';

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
}

/**
 * The arcade's side of every minigame (`minigame/types.ts`): which game is on and whether it is still in play, its
 * overlays (game over, "Exit minigame?", a cabinet's card, the scoreboard), and each game's best levels completed this
 * session. Game tells it when a game is entered, restarted and left.
 */
export class Arcade {
  /** The game being played (its room's name), from coming in to leaving. */
  current: string | null = null;
  private state: 'playing' | 'won' | 'failed' = 'playing';
  private shown: { close(): void } | null = null;
  private best = new Map<string, number>();

  constructor(private host: ArcadeHost) {}

  /** An overlay holds the screen. */
  get holding() { return !!this.shown; }

  entered(id: string) { this.current = id; this.state = 'playing'; this.close(); }
  restarted() { this.state = 'playing'; this.close(); }
  exited() { this.current = null; this.close(); }

  /** Escape, an exit tile or T: asks first while a run is in play, else leaves at once. */
  leave() {
    if (!this.current || this.shown) return;
    if (this.state !== 'playing') { this.host.exit(this.returnSpot()); return; }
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
    win: levels => {
      if (!this.current) return;
      this.state = 'won';
      this.record(levels);
    },
    progress: levels => { if (this.current) this.record(levels); },
    restart: () => { if (this.current && !this.shown) this.host.restart(); },
    leave: () => this.leave(),
    cabinet: id => {
      const info = gameInfo(id);
      if (!info || this.shown) return;
      this.show({
        title: info.title, lines: info.intro,
        buttons: [{ label: 'Play', run: () => this.host.play(id) }, { label: 'Back', run: () => {} }],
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
    scores: () => GAMES.map(info => ({ info, levels: this.best.get(info.id) ?? 0 })),
  };

  private record(levels: number) {
    const id = this.current!;
    this.best.set(id, Math.max(this.best.get(id) ?? 0, levels));
  }

  /** An overlay, play held under it; each button (and Escape) closes it, then acts. */
  private show(spec: OverlaySpec) {
    this.close();
    const release = (run: () => void) => () => { this.shown = null; this.host.pause(false); run(); };
    this.host.pause(true);
    this.shown = overlay({
      ...spec,
      buttons: spec.buttons.map(b => ({ label: b.label, run: release(b.run) })),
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
