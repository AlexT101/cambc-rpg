/**
 * The Mirror Hall's levels (`mirror-rules.ts` reads them), each checked with `scripts/minigames/mirror-solve.ts`: rows of `#`
 * wall, `.` floor, `O` hole, `a`/`b` where Cassi/Issac start and `A`/`B` their pads. The room is as large as the
 * largest level; all are 14 by 10 now. Levels 2 to 5 were drawn for an idea each; holes ring levels 3 and 4, so their
 * outer walls are out of reach and only the pillars inside can stop a body.
 */
export const MIRROR_LEVELS: string[][] = [
  // Level 1, found by the solver's search: par 18, three wall-bumps at fewest, and walking either body straight to
  // its pad drops the other in a hole.
  [
    '##############',
    '#..A#........#',
    '#...##..O#.B.#',
    '#....O.O.....#',
    '#O..........##',
    '#...........##',
    '#........b..##',
    '#.a..........#',
    '#..........###',
    '##############',
  ],
  // Level 2, the crossing: a hall mirrored about the seam but for one pillar, split by a wall with one doorway. The
  // twins start as each other's reflections and each pad is on the other's side. While they mirror each other they
  // meet in the doorway and block it, and every wall stops both at once, so only the pillar can put them out of step.
  // Cassi starts a step down and to the left of it: from beside it, D holds her against it while Issac steps on, and a
  // second D drops Issac in a hole. Out of step, they pass the doorway in turn, and the corners bring them back in
  // step. Par 18, five wall-bumps at fewest; walking Cassi straight to her pad jams the doorway, and walking Issac
  // straight to his drops Cassi.
  [
    '##############',
    '#B....##....A#',
    '#.....##.....#',
    '#.....##.....#',
    '#..O..##..O..#',
    '#..O......O..#',
    '#..O..##..O..#',
    '#..#O.##.O...#',
    '#.a...##...b.#',
    '##############',
  ],
  // Level 3, the V: the twins start on each other's side, out of step by two columns, and each pad is in a top
  // corner on its own side. A V of walls and holes, mirrored, stands between them. They cross in the middle, each arm
  // of the V holding one twin while the other walks on. Par 16, four wall-bumps at fewest; every bump on the par line
  // stops a body outright, none is a slide. Walking either twin straight to its pad drops the other.
  [
    '##############',
    '#OOOOOOOOOOOO#',
    '#O.A......B.O#',
    '#O.#O....O#.O#',
    '#O..#....#..O#',
    '#O...OOOO...O#',
    '#O..........O#',
    '#O..b..a....O#',
    '#OOOOOOOOOOOO#',
    '##############',
  ],
  // Level 4, one step from home: each twin starts beside its pad, both pads to their right, and the twins two columns
  // out of step. D puts Cassi home and walks Issac away; A, toward Issac's pad, drops Cassi off the edge. Three
  // mirrored pairs of pillars, a bar of holes between the top pair, are all that can stop them. Par 19, eight
  // wall-bumps at fewest.
  [
    '##############',
    '#OOOOOOOOOOOO#',
    '#OaA.....bB.O#',
    '#O..........O#',
    '#O..#OOOO#..O#',
    '#O...#..#...O#',
    '#O..........O#',
    '#O...#..#...O#',
    '#OOOOOOOOOOOO#',
    '##############',
  ],
  // Level 5, the copy: a wall down the seam and the same winding corridor on each side, copied, not mirrored. The
  // twins take the same keys the mirror's way, so where one corridor runs right the other runs left: one twin waits at
  // a corridor's end while the other walks on, and a diagonal can move one along while the other climbs. Par 18.
  [
    '##############',
    '#A....##B....#',
    '#.#.####.#.###',
    '#.#...##.#...#',
    '#####.######.#',
    '#.....##.....#',
    '#####.######.#',
    '#.....##.....#',
    '###a######b###',
    '##############',
  ],
];
