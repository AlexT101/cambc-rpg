import placeholder from './placeholder.json';
import type { Moment } from './types';

/**
 * The fights the pit replays: `moments.json` (extracted from our tournament replays) once it exists, else the
 * hand-made placeholders. The glob tolerates the file's absence.
 */
const found = import.meta.glob<{ default: unknown }>('./moments.json', { eager: true });
const real = Object.values(found)[0]?.default;
const list = (v: unknown): Moment[] => {
  const all = Array.isArray(v) ? v : (v as { moments?: unknown })?.moments;
  return Array.isArray(all) ? (all.filter(isMoment) as Moment[]) : [];
};

/** Enough of a moment to play: anything else missing is filled in where it's read. */
function isMoment(m: unknown): boolean {
  const o = m as Partial<Moment> | null;
  return !!o && typeof o.id === 'string' && Array.isArray(o.fighters) && o.fighters.length > 0 && Array.isArray(o.rounds) && o.rounds.length > 0 && !!o.window;
}

export const MOMENTS: Moment[] = (() => { const r = list(real); return r.length ? r : list(placeholder); })();

/**
 * Fights in a shuffled order, each once before any repeats; a new round never starts on the one just seen. `first`
 * names one to deal before the rest (`?fight=ID`, for testing).
 */
export class Deck {
  private order: number[] = [];
  private last = -1;
  constructor(private first?: string | null) {}
  next(): Moment {
    if (!this.order.length) {
      this.order = MOMENTS.map((_, i) => i);
      for (let i = this.order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [this.order[i], this.order[j]] = [this.order[j], this.order[i]]; }
      if (this.order.length > 1 && this.order[this.order.length - 1] === this.last) this.order.unshift(this.order.pop()!);
    }
    const pick = this.first ? this.order.indexOf(MOMENTS.findIndex(m => m.id === this.first)) : -1;
    this.first = null;
    this.last = pick >= 0 ? this.order.splice(pick, 1)[0] : this.order.pop()!;
    return MOMENTS[this.last];
  }
}
