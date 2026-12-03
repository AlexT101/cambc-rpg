/**
 * The finals' sixteen teams, best first, for the hall of banners. Derived by hand from `replays/finals/`:
 *
 * - **Placing**, from `tournament.json`'s bracket (double elimination, 16 teams, a reset grand final; it publishes
 *   no standings of its own, only each team's seed and ladder rank). A team's placing is set by the match that
 *   knocked it out: the reset grand final's loser is 2nd; the lower final's (`l6-0`) 3rd; the lower semifinal's
 *   (`l5-0`) 4th; the two lower round 4 losers (`l4-*`) share 5th–6th, round 3's (`l3-*`) 7th–8th, round 2's
 *   (`l2-*`) 9th–12th and round 1's (`l1-*`) 13th–16th. Within a shared placing, all knocked out in the same
 *   round, teams go by seed.
 * - **Charge**, from the drafts in each match directory's `group.json` (all 651 finals games, both sides): the
 *   champion the team drafted most, leaving out Cassi & Issac, drafted in 1,122 of the 1,302 finals drafts and the
 *   most drafted pick of 9 of the 16 teams, so it would tell them apart least. A tie goes to the champion drafted
 *   less across the finals (Varg over Vendetta for Astra La Vista, 42 each; Ryth over Marcella for VeryGood, 42
 *   each). Ours is Prism, in all 168 of our drafts.
 * - **Against us**, our eight series, from the bracket's wins (each series played all 21 games). Mite: 10–11 in the
 *   upper semifinal (`w3-1`), then 12–9 in the grand final and 14–7 in the reset.
 *
 * - **Rating**, from `tournament.json`'s `snapshots`: each team's `seedingRating`, rounded, its ladder rating after the
 *   day of seeding games (seeding ended 2026-11-14 23:59 UTC), which set the seeds. Not its `liveRating` at the
 *   ladder's freeze the day before, nor today's ladder, which has played on since and differs by up to about 30.
 *
 * We appear in the data as "prism best fih", our end-of-season ladder name.
 */

export type Charge = 'prism' | 'heart_of_ruin' | 'vesper_vale' | 'vendetta' | 'varg' | 'ryth' | 'willow';

export interface FinalsTeam {
  name: string;
  /** Final placing: first and last place it shares (equal when it is alone). */
  place: [number, number];
  seed: number;
  /** Its ladder rating after the seeding games, which set its seed. */
  rating: number;
  /** The bracket match that knocked it out (none for the champion). */
  out: string | null;
  charge: Charge;
  /** Our series against it, in order: the round, then our games and theirs. */
  vsUs: { round: string; us: number; them: number }[];
  /** Ours. */
  us?: boolean;
}

export const TEAMS: FinalsTeam[] = [
  {
    name: 'Pantheon', rating: 2967, place: [1, 1], seed: 2, out: null, charge: 'prism', us: true, vsUs: [],
  },
  {
    name: 'Mite', rating: 2863, place: [2, 2], seed: 3, out: 'reset', charge: 'heart_of_ruin',
    vsUs: [{ round: 'upper semifinal', us: 10, them: 11 }, { round: 'grand final', us: 12, them: 9 }, { round: 'grand final reset', us: 14, them: 7 }],
  },
  {
    name: 'Intercontinental Fish', rating: 3034, place: [3, 3], seed: 1, out: 'l6-0', charge: 'heart_of_ruin',
    vsUs: [{ round: 'lower final', us: 11, them: 10 }],
  },
  {
    name: 'Claudus Maximus', rating: 2679, place: [4, 4], seed: 7, out: 'l5-0', charge: 'vendetta',
    vsUs: [{ round: 'upper quarterfinal', us: 17, them: 4 }, { round: 'lower semifinal', us: 18, them: 3 }],
  },
  { name: 'BattleCats', rating: 2742, place: [5, 6], seed: 4, out: 'l4-0', charge: 'heart_of_ruin', vsUs: [] },
  {
    name: 'test4', rating: 2640, place: [5, 6], seed: 8, out: 'l4-1', charge: 'willow',
    vsUs: [{ round: 'lower quarterfinal', us: 18, them: 3 }],
  },
  { name: 'Trzy Kwaterki', rating: 2721, place: [7, 8], seed: 5, out: 'l3-1', charge: 'heart_of_ruin', vsUs: [] },
  { name: 'NEETCoders', rating: 2715, place: [7, 8], seed: 6, out: 'l3-0', charge: 'vesper_vale', vsUs: [] },
  { name: 'Sponge(Albert and Bob)', rating: 2573, place: [9, 12], seed: 9, out: 'l2-0', charge: 'heart_of_ruin', vsUs: [] },
  { name: 'Nyx', rating: 2537, place: [9, 12], seed: 10, out: 'l2-2', charge: 'vesper_vale', vsUs: [] },
  { name: 'bentheboss', rating: 2537, place: [9, 12], seed: 11, out: 'l2-3', charge: 'vesper_vale', vsUs: [] },
  { name: 'Team Kungarna', rating: 2525, place: [9, 12], seed: 12, out: 'l2-1', charge: 'heart_of_ruin', vsUs: [] },
  { name: 'Rogue Lock Pickers', rating: 2458, place: [13, 16], seed: 13, out: 'l1-1', charge: 'vesper_vale', vsUs: [] },
  { name: 'Astra La Vista (QS2isLaw)', rating: 2437, place: [13, 16], seed: 14, out: 'l1-3', charge: 'varg', vsUs: [] },
  {
    name: 'VeryGood', rating: 2370, place: [13, 16], seed: 15, out: 'l1-2', charge: 'ryth',
    vsUs: [{ round: 'upper bracket round 1', us: 20, them: 1 }],
  },
  { name: 'smurphy', rating: 2306, place: [13, 16], seed: 16, out: 'l1-0', charge: 'vesper_vale', vsUs: [] },
];

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

/** "2nd", or "9th–12th" for a shared placing. */
export const placing = (t: FinalsTeam) => (t.place[0] === t.place[1] ? ordinal(t.place[0]) : `${ordinal(t.place[0])}–${ordinal(t.place[1])}`);

/** The team's seed for the finals and the ladder rating that set it. */
const ladderLine = (t: FinalsTeam) => `Seeded ${ordinal(t.seed)} for the finals, with a ladder rating of ${t.rating.toLocaleString('en-GB')}.`;

/** The plaque under a team's banner, read with E. */
export function plaque(t: FinalsTeam): string[] {
  if (t.us) {
    const won = TEAMS.flatMap(o => o.vsUs).filter(s => s.us > s.them).length, all = TEAMS.flatMap(o => o.vsUs).length;
    return [
      'Champions of Cambridge Battlecode Autumn 2026: 1st of the 16 teams in the finals, and of 831 in all.',
      `${all} series in the finals: ${won} won, ${all - won} lost.`,
      ladderLine(t),
    ];
  }
  const lines = [`${placing(t)} of 16 in the finals.`, ladderLine(t)];
  if (!t.vsUs.length) return lines;
  const said = t.vsUs.map(s => `${s.us > s.them ? 'we won' : 'they won'} ${Math.max(s.us, s.them)}–${Math.min(s.us, s.them)} in the ${s.round}`).join('; then ');
  lines.push(`Against us: ${said}.`);
  return lines;
}
