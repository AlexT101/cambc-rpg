/**
 * A fight from one of our tournament games, as the fight pit replays it (`moments.json`, extracted from the replays
 * by `scripts/arena/`). Coordinates are the map's: tiles, origin bottom-left, y up. Fields not named here are
 * ignored, so the extractor can add to the file without breaking playback.
 */
export type Side = 'blue' | 'red';
export type Tile = [number, number];

export interface Moment {
  id: string;
  source: { match: string; game: string; rounds: [number, number] };
  /** The rival's public team name, e.g. "Mite". */
  opponent: string;
  /** e.g. "Grand final", or "". */
  stage: string;
  /** e.g. "06bonsai". */
  map: string;
  /** The map's theme, as `table/presets.json` names themes. */
  theme: string;
  /** Map tiles shown, origin bottom-left; w <= 16, h <= 12 (`STAGE`). */
  window: { x0: number; y0: number; w: number; h: number };
  /** Within the window. */
  walls: Tile[]; holes: Tile[]; bushes: Tile[]; altars: Tile[];
  spawns: { side: Side; tiles: Tile[] }[];
  camps: { id: number; type: string; x: number; y: number; hp: number; maxHp: number; alive: boolean }[];
  fighters: Fighter[];
  rounds: RoundFrame[];
  winner: Side;
  /** e.g. "1v3", "2v2", "prism-bag", "upset", "grand-final". */
  tags: string[];
  /** Shown at the reveal. */
  summary: string;
}

export interface Fighter {
  id: number; side: Side;
  /** The start tile, where the extractor gives it. */
  x?: number; y?: number;
  /** "Prism", "Vesper Vale", "Heart of Ruin", "Cassi", "Issac", ... */
  type: string;
  hp: number; maxHp: number; strength: number; focus: number; gems: number;
  emblems: string[]; shards: number;
  /** Rounds until each ability slot is ready; 0 = ready. */
  cooldowns: [number, number];
}

export interface UnitState { x: number; y: number; hp: number; shield: number; gems: number; alive: boolean; stunned: boolean }

export interface RoundFrame {
  round: number;
  /** Every fighter at the round's end, keyed by fighter id. */
  end: Record<string, UnitState>;
  /** In engine order. */
  events: Ev[];
}

/**
 * Damage dealt, [fighter id, amount]; `cdmg` is damage to camps, [camp id, amount], apart because camp ids overlap the
 * fighters'. `refl` is damage `reflBy` (Ren) reflects back onto the attacker.
 */
interface Hits { dmg: [number, number][]; cdmg?: [number, number][]; refl?: number | [number, number][]; reflBy?: number }
export type Ev =
  | { k: 'move'; a: number; f: Tile; to: Tile }
  | ({ k: 'attack'; a: number; f: Tile; to: Tile; tgt?: number; camp?: number; stun?: number[] } & Hits)
  | ({
    k: 'cast'; a: number; slot: 0 | 1; ab: string; f: Tile; to: Tile; tgt?: number; camp?: number; moved?: Tile;
    heal?: [number, number][]; shield?: [number, number][]; stun?: number[];
  } & Hits)
  | { k: 'camp_attack'; camp: number; tgt: number; dmg: number; xdmg?: [number, number][] }
  | { k: 'death'; v: number; by?: number; camp?: number; gems: number }
  | { k: 'camp_death'; camp: number; by?: number }
  | { k: 'recall_start' | 'recall_end' | 'tribute_start' | 'tribute_end' | 'teleport_start' | 'teleport_end'; a: number; at?: Tile; f?: Tile }
  | { k: 'recall_cancel' | 'tribute_cancel'; a: number; cause?: string };

/** The bets won, of those placed and settled, kept across visits. */
export interface Tally { won: number; placed: number }

/** Where each fighter's sprite is in the characters atlas, for its portrait: the sheet, its size, and each one's drawn box. */
export interface PanelArt { sheet: string; size: [number, number]; boxes: Record<number, [x: number, y: number, w: number, h: number]> }

/** What the fight pit shows over the game, at the bookie's book. */
export type ArenaPanel =
  /** The fight card, before the bet: both sides' fighters as the fight starts. */
  | { kind: 'card'; moment: Moment; tally: Tally; art: PanelArt }
  /** The fight playing out, on the side backed. */
  | { kind: 'fight'; moment: Moment; bet: Side; tally: Tally; art: PanelArt }
  /** The result: the bet won or lost, the side that won and why. */
  | { kind: 'reveal'; moment: Moment; bet: Side; won: boolean; tally: Tally; art: PanelArt };
