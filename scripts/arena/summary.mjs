// One-sentence summaries of a moment for the result screen, which already names the winner, stage, opponent and map:
// the sides' sizes, who fell on each side, and at most one thing more (a big bag taken, a winner left nearly dead).
// Overrides in summaries.json (by moment id) replace them.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OVERRIDES = (() => {
  const p = path.join(path.dirname(fileURLToPath(import.meta.url)), 'summaries.json');
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : {};
})();

const BIG_BAG = 100;
const list = xs => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const cap = s => s[0].toUpperCase() + s.slice(1);
const WORDS = ['none', 'one', 'two', 'three', 'four', 'five', 'six'];

/** A side's picks by name, Cassi and Issac as one. */
function picks(fs_) {
  const names = [];
  for (const f of fs_) {
    if (f.type === 'Issac' && fs_.some(g => g.type === 'Cassi')) continue;
    names.push(f.type === 'Cassi' || f.type === 'Issac' ? 'Cassi & Issac' : f.type);
  }
  return names;
}

export function summarise(m, ft) {
  if (OVERRIDES[m.id]) return OVERRIDES[m.id];
  const w = ft.winner, l = ft.loser, own = s => (s === 'blue' ? 'our' : 'their');
  const side = { blue: picks(ft.f.blue), red: picks(ft.f.red) };
  // Who fell: by pick, a pair falling with either body.
  const fallen = s => picks(ft.f[s].filter(f => ft.lostIds.has(f.id) || ft.f[s].some(g => ft.lostIds.has(g.id) && (g.type === 'Cassi' || g.type === 'Issac') && (f.type === 'Cassi' || f.type === 'Issac'))));
  const lost = { blue: fallen('blue'), red: fallen('red') };

  // A lone winner is the sentence's subject by name ("Our Prism, alone against three, took all three"), so no champion
  // is ever "it"; otherwise the sides are counted and "we" or "they" took the fallen.
  const count = s => (side[s].length === 1 ? side[s][0] : WORDS[side[s].length]);
  const lone = side[w].length === 1, pair = lone && side[w][0].includes('&');
  const all = lost[l].length === side[l].length && side[l].length > 1;
  const taken = all ? (side[l].length === 2 ? 'both' : `all ${WORDS[side[l].length]}`) : `${own(l)} ${list(lost[l])}`;
  let result;
  if (lone) result = `${cap(own(w))} ${side[w][0]}, alone against ${count(l)}, took ${taken}`;
  else {
    const setup = side.blue.length === 1 ? `Our ${side.blue[0]} alone against ${count('red')}`
      : side.red.length === 1 ? `Their ${side.red[0]} alone against ${count('blue')}`
      : `${cap(WORDS[side.blue.length])} against ${WORDS[side.red.length]}`;
    result = `${setup}: ${w === 'blue' ? 'we' : 'they'} took ${taken}`;
  }
  // One thing more: a big bag taken, else a winner left standing on almost nothing.
  const bag = Math.max(0, ...ft.deaths.filter(d => d.by !== undefined && ft.sideOf(d.v) === l).map(d => ft.killGems.get(d.v) ?? d.gems));
  const lastFrame = m.rounds[m.rounds.length - 1].end, standing = ft.f[w].filter(f => lastFrame[f.id].alive);
  const worst = standing.length === 1 ? Math.round(100 * lastFrame[standing[0].id].hp / standing[0].maxHp) : 100;
  const several = lost[l].length > 1 || lost[l][0].includes('&');
  if (bag >= BIG_BAG) result += `, ${several ? 'one carrying' : 'carrying'} ${bag} gems`;
  // The winner's losses, if any.
  if (lost[w].length) result += pair ? ', losing one of the pair' : `, but lost ${own(w)} ${list(lost[w])}`;
  else if (!lone && lost[l].length >= 3) result += bag >= BIG_BAG ? ', without a loss' : ' without a loss';
  if (bag < BIG_BAG && worst < 15) {
    result += lone ? ` and was left on ${Math.max(1, worst)}% health` : `, with the last of ${w === 'blue' ? 'ours' : 'theirs'} left on ${Math.max(1, worst)}% health`;
  }
  return `${result}.`;
}
