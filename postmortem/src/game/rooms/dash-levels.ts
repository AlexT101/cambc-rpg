/**
 * The Dash Gauntlet's courses, one per level: pure data, shared by the room (`dash.ts`) and its checker
 * (`scripts/minigames/dash-design.mjs`), which solves each and checks that no reachable state is stuck.
 *
 * `.` floor, ` ` hole, `#` wall, `C` a cluster on floor, `K` a cluster on a pedestal over a hole (its tile stays a hole,
 * so it never joins the floors either side), `S` the start pad, `G` the goal pad, `X` the exit tile (floor; stepping on
 * it asks to leave). Every row is as wide as the first.
 */
/** Seconds a broken cluster takes to grow back. */
export const DASH_REGROW = 3;

export interface DashLevel {
  map: string[];
  /** Where Vendetta starts: a tile of the start pad. */
  entry: { x: number; y: number };
  /** Medal times in seconds, gold, silver, bronze: gold a little over the solver's fastest keyed route, bronze generous. */
  medals: [number, number, number];
}

export const DASH_LEVELS: DashLevel[] = [
  // Level 1: the rhythm. A wall to dash round, a risky line of stepping stones (each dash a diagonal or straight hop,
  // a hole wherever the aim slips) against a longer safe walk, and two landing pads of which only one lines up the
  // next dash.
  {
    map: [
      '                                                  ',
      ' ....C...              K   K C.....               ',
      ' ........ ...#..C...   .   . ...... ..            ',
      'XSS...... ...#......         ...... ..            ',
      ' SS...... .C.#...... .   .   ...... ..            ',
      ' ........     ...... K   K   ...... K             ',
      ' ........                           ..            ',
      '             ...             ...    .. ..#...     ',
      '             ....#....       ..C       ..#... GGG ',
      '             ....#.#.. .....           ..#... GGG ',
      '             ....#.#.. .....           ...... GGG ',
      '             ......#.C C....           .....C     ',
      '                                                  ',
    ],
    entry: { x: 2, y: 4 },
    medals: [16, 24, 40],
  },
  // LEVEL 2 START
  {
    map: [
      '                                            ',
      ' C..... .....                  K            ',
      ' ...... .....    ..#.         .     ..#.... ',
      'XSS.... .....    ..#.        K K K  ..#.GGG ',
      ' SS.... ......C....#. ....  .   .   ..#.GGG ',
      ' ...... .....    .... .... K K   K K....GGG ',
      ' ...... .....    .... .....       . ....... ',
      '        .....         .... K       K....... ',
      '                      ....                  ',
      '                                            ',
    ],
    entry: { x: 2, y: 4 },
    medals: [13, 19, 32],
  },
  // LEVEL 2 END
];
