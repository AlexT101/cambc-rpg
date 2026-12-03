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
  // LEVEL 3 START
  // Level 3: the wait. A pedestal between an island and a ledge is the only cluster in reach of either, so its
  // regrowth must be waited out. Past it the next pedestal again serves two shores: wait for it again, or take two
  // stones with pedestals of their own, quicker but where most aims fall.
  {
    map: [
      '                                          ',
      ' C.....                                   ',
      ' ......                                   ',
      'XSS.... .....    .....  K  .....          ',
      ' SS.... .....K.. ..... .   ..... ........ ',
      ' ...... ..... .. .....    K..... ....GGG. ',
      ' ...... .....    .....   . ..... ....GGG. ',
      '                 .....     ..... ....GGG. ',
      '                 .....K... ..... ........ ',
      '                 ..... ... ....C          ',
      '                       ... .....          ',
      '                                          ',
    ],
    entry: { x: 2, y: 4 },
    medals: [16, 22, 40],
  },
  // LEVEL 3 END
  // LEVEL 4 START
  // Level 4: the slots. A chain of single stones over the void, a short wall beside each, so a dash leaves a stone
  // only through the slot its wall leaves. A pedestal stands in most slots: breaking it opens the slot and readies
  // the dash. One slot is open, the stone before it having a pedestal beside it. A straight aim can bend through a
  // slot onto a hole.
  {
    map: [
      '                                         ',
      ' C.....                                  ',
      ' ...... .....       K# #                 ',
      'XSS.... .....       . .#..... .......... ',
      ' SS.... .....  #   K # K..... ......GGG. ',
      ' ...... .....K.#  .#    ..... ......GGG. ',
      ' ...... .....  K K #    ..... ......GGG. ',
      '        .....   .#      ..... .......... ',
      '        .....    #      ....C .......... ',
      '                                         ',
      '                                         ',
    ],
    entry: { x: 2, y: 4 },
    medals: [13, 19, 32],
  },
  // LEVEL 4 END
  // LEVEL 5 START
  // Level 5: the gauntlet. A fork: a high road, a slalom of stones with a pedestal on each lane's middle tile,
  // against a low road of islands with a wait at a shared pedestal, the quicker of the two at a slower pace. Then a
  // longer chain of fenced stones to the goal, the last ones without walls.
  {
    map: [
      '                                             ',
      '                  .....                      ',
      '        .   .   . .....                      ',
      ' C.....  K K K K K.....       K#             ',
      ' ......   .   .   .....       .#    ........ ',
      'XSS....           .....# #   K      ........ ',
      ' SS....           .....K.#  .#  .   ....GGG. ',
      ' ...... ....    .......# K K #   K K....GGG. ',
      ' ...... ....K.. .......   .#      . ....GGG. ',
      '        .... .. .......    #        ........ ',
      '        ....    .......             ........ ',
      '                                             ',
    ],
    entry: { x: 2, y: 6 },
    medals: [16, 26, 40],
  },
  // LEVEL 5 END
];
