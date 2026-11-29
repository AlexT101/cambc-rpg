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

  const setup = side.blue.length === 1 ? `Our ${side.blue[0]} alone against ${side.red.length === 1 ? side.red[0] : WORDS[side.red.length]}`
    : side.red.length === 1 ? `Their ${side.red[0]} alone against ${WORDS[side.blue.length]}`
    : `${cap(WORDS[side.blue.length])} against ${WORDS[side.red.length]}`;
  const lone = side[w].length === 1, pair = lone && side[w][0].includes('&');
  const subject = lone && !pair ? 'it' : w === 'blue' ? 'we' : 'they';
  const all = lost[l].length === side[l].length && side[l].length > 1;
  const taken = all ? (side[l].length === 2 ? 'both' : `all ${WORDS[side[l].length]}`) : `${own(l)} ${list(lost[l])}`;
  let result = `${subject} took ${taken}`;
  if (lost[w].length) result += ` for ${own(w)} ${list(lost[w])}`;
  else if (!lone && lost[l].length >= 3) result += ' without a loss';
  // One thing more: a big bag taken, else a winner left standing on almost nothing.
  const bag = Math.max(0, ...ft.deaths.filter(d => d.by !== undefined && ft.sideOf(d.v) === l).map(d => ft.killGems.get(d.v) ?? d.gems));
  const lastFrame = m.rounds[m.rounds.length - 1].end, standing = ft.f[w].filter(f => lastFrame[f.id].alive);
  const worst = standing.length === 1 ? Math.round(100 * lastFrame[standing[0].id].hp / standing[0].maxHp) : 100;
  if (bag >= BIG_BAG) result += `, and ${bag} gems with ${lost[l].length > 1 || lost[l][0].includes('&') ? 'them' : 'it'}`;
  else if (worst < 15) result += `, ${lone ? 'left' : `the last of ${w === 'blue' ? 'ours' : 'theirs'} left`} on ${Math.max(1, worst)}% health`;
  return `${setup}: ${result}.`;
}
