import { CHAMPION_NAMES, CHAMPIONS, type DraftResult } from './draft';

/**
 * Why the draft took each pick, in words: the map features that raise the champion's score most against the
 * average champion's (the model's linear terms, a squared or paired feature's credited to the features it is
 * built from), the champion's own strength on any map, and its synergy with a teammate.
 */

/** What each base feature says about the map, when high and when low (tools/mapgen metrics, draftlab extras). */
const SAYS: Record<string, [string, string]> = {
  area: ['a big map', 'a small map'],
  reach_frac: ['most of the map open to walk', 'much of the map walled or holed off'],
  spawn_dist: ['a long walk between the spawns', 'spawns close on foot'],
  detour: ['a winding road between the spawns', 'a straight road between the spawns'],
  choke_rel: ['wide fronts between the spawns', 'a narrow choke between the spawns'],
  openness: ['open ground', 'cramped ground'],
  bushes: ['bushes to hide in', 'few bushes'],
  holes: ['many holes', 'few holes'],
  altars: ['many altars', 'few altars'],
  altar_ratio: ['the nearest altar out in the middle', 'an altar on our side'],
  altar_centre: ['altars out toward the edges', 'altars in the middle'],
  gems_side: ['plenty of gems on our side', 'few gems on our side'],
  gold_side: ['plenty of gold on our side', 'little gold on our side'],
  big_share: ['gems held by monoliths and golems', 'few gems behind monoliths and golems'],
  cluster_share: ['gems in unguarded clusters', 'few gem clusters'],
  contested_share: ['camps as near them as us', 'camps safely on our side'],
  big_camp_share: ['camps packed in big groups', 'camps spread out'],
  dash_short: ['dashes cutting many routes short', 'few dash shortcuts'],
  camp_near: ['no camp near our spawn', 'a camp right by our spawn'],
  dash_gain: ['a dash cutting the way to them short', 'little gained by dashing'],
  narrow: ['many one-tile corridors', 'few one-tile corridors'],
  spawn_ring: ['a walled-in spawn', 'an open spawn'],
  max_group: ['a large camp group', 'only small camp groups'],
  camp_altar: ['altars far from the camps', 'camps beside an altar'],
  sight_gap: ['sight lines across walls and holes', 'sight lines that are short walks'],
  monoliths: ['monoliths to farm', 'no monoliths'],
  golems: ['golems to farm', 'no golems'],
  camps_side: ['many camps', 'few camps'],
  walls: ['many walls', 'few walls'],
  shared_groups: ['camps shared on the middle line', 'no shared camps'],
  one_altar: ['a single altar', 'more than one altar'],
};

/** Features that say the same thing of the map: a reason names one of each. */
const FAMILY: Record<string, string> = { altar_ratio: 'altar', altar_centre: 'altar', dash_short: 'dash', dash_gain: 'dash', spawn_dist: 'road', detour: 'road' };

/** A feature's z this close to 0 is a typical map: nothing to say about it. */
const TYPICAL = 0.35;

export interface Reason {
  champion: number;
  name: string;
  pick: number;
  /** One line: why this pick, on this map. */
  line: string;
}

export function reasons(r: DraftResult): Reason[] {
  return r.team.map((c, pick) => {
    const name = CHAMPION_NAMES[CHAMPIONS[c]];
    if (r.fallback) return { champion: c, name, pick, line: `${name}: the map's spawns are not joined, so the draft falls back on its fixed team.` };
    const NC = CHAMPIONS.length, zOf = (f: string) => zFor(r, f), credit = credits(r, c);
    const said = telling(r, credit, 1);
    const words = said.map(([f]) => SAYS[f][zOf(f) > 0 ? 0 : 1]);
    const strength = r.bias[c] - r.bias.reduce((s, b) => s + b, 0) / NC;
    const mate = r.team.filter(d => d !== c).sort((a, b) => r.syn[c][b] - r.syn[c][a])[0];
    const pairs = mate !== undefined && r.syn[c][mate] > 0 && r.syn[c][mate] >= (said[0]?.[1] ?? 0) / 2;
    const parts: string[] = [];
    if (strength > (said[0]?.[1] ?? 0)) parts.push('strong on most maps');
    if (words.length) parts.push(`${parts.length ? 'and here ' : ''}${words.join(' and ')}`);
    if (pairs) parts.push(`${parts.length ? 'and it ' : 'it '}pairs with ${CHAMPION_NAMES[CHAMPIONS[mate]]}`);
    if (!parts.length) parts.push('the best fit left for the team');
    return { champion: c, name, pick, line: `${name}: ${parts.join(', ')}.` };
  });
}

/** Each base feature's part in a champion's score against the average champion's. */
function credits(r: DraftResult, c: number): Map<string, number> {
  const NC = CHAMPIONS.length, credit = new Map<string, number>();
  const add = (f: string, v: number) => credit.set(f, (credit.get(f) ?? 0) + v);
  r.features.forEach((f, k) => {
    const v = r.terms[c][k] - r.terms.reduce((s, t) => s + t[k], 0) / NC;
    if (f.startsWith('sq_')) add(f.slice(3), v);
    else if (f.startsWith('pr_')) { const [a, b] = f.slice(3).split('__'); add(a, v / 2); add(b, v / 2); }
    else add(f, v);
  });
  return credit;
}

const zFor = (r: DraftResult, f: string) => r.z[r.features.indexOf(f)] ?? 0;

/** The two features that push a score hardest one way (`sign` 1 up, -1 down) on an untypical map, one per family. */
function telling(r: DraftResult, credit: Map<string, number>, sign: number): [string, number][] {
  const out: [string, number][] = [], families = new Set<string>();
  for (const [f, v] of [...credit].sort((a, b) => sign * (b[1] - a[1]))) {
    if (sign * v <= 0 || Math.abs(zFor(r, f)) < TYPICAL || !SAYS[f] || families.has(FAMILY[f] ?? f)) continue;
    families.add(FAMILY[f] ?? f);
    out.push([f, v]);
    if (out.length === 2) break;
  }
  return out;
}

/** Where the draft leaves Prism out (she is in nine teams in ten), what about the map turned it from her. */
export function withoutPrism(r: DraftResult): string | null {
  const prism = CHAMPIONS.indexOf('prism');
  if (r.fallback || r.team.includes(prism)) return null;
  const said = telling(r, credits(r, prism), -1);
  if (!said.length) return 'No Prism: the rest make the better team here.';
  return `No Prism: ${said.map(([f]) => SAYS[f][zFor(r, f) > 0 ? 0 : 1]).join(' and ')}.`;
}
