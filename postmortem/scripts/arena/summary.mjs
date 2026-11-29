// Plain-sentence summaries of a moment, from what its events show: who met whom, the bags and health they brought,
// the stun that landed, who killed whom, the damage each side dealt and who got away.
// Overrides in summaries.json (by moment id) replace them.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OVERRIDES = (() => {
  const p = path.join(path.dirname(fileURLToPath(import.meta.url)), 'summaries.json');
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : {};
})();

const BIG_BAG = 50;
const list = xs => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const cap = s => s[0].toUpperCase() + s.slice(1);
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];
const CAMP = { Wolf: 'a wolf', Elk: 'an elk', Golem: 'the golem', Monolith: 'the monolith' };
const gemsSaid = n => (n >= 10 ? `, taking ${n} gems` : '');

export function summarise(m, ft) {
  if (OVERRIDES[m.id]) return OVERRIDES[m.id];
  const byId = new Map(m.fighters.map(f => [f.id, f]));
  const own = s => (s === 'blue' ? 'our' : 'their');
  const who = id => `${own(byId.get(id).side)} ${byId.get(id).type}`;
  const opp = m.opponent, w = ft.winner, l = ft.loser;
  const blue = ft.f.blue, red = ft.f.red;
  const bagOf = f => `${f.gems} gems${f.type === 'Prism' ? ` (+${Math.round(f.gems * 1.5)} Focus)` : ''}`;
  const prismAlone = blue.length === 1 && blue[0].type === 'Prism' && red.length >= 2;

  // Setup: who met whom, outnumbered or not, the bags and the health they brought.
  let s1;
  if (prismAlone) s1 = `Our Prism${blue[0].gems >= BIG_BAG ? `, carrying ${bagOf(blue[0])},` : ''} took on ${opp}'s ${list(red.map(f => f.type))} alone`;
  else {
    s1 = `Our ${list(blue.map(f => f.type))} met ${opp}'s ${list(red.map(f => f.type))}`;
    if (ft.f[w].length < ft.f[l].length) s1 += `, ${WORDS[blue.length] ?? blue.length} against ${WORDS[red.length] ?? red.length}`;
  }
  const extras = [];
  for (const f of m.fighters) if (f.gems >= BIG_BAG && !(prismAlone && f.side === 'blue')) extras.push(`${who(f.id)} carrying ${bagOf(f)}`);
  for (const f of m.fighters) if (f.hp < 0.5 * f.maxHp) extras.push(`${who(f.id)} already down to ${Math.round(100 * f.hp / f.maxHp)}% health`);
  if (extras.length) s1 += `, ${list(extras)}`;
  s1 += '.';

  // Result: the first stun on a fighter who then died, the kills by killer, the damage each side dealt, who got away.
  const parts = [];
  const stunEv = ft.evs.find(e => e.stun?.some(id => ft.lostIds.has(id) && byId.get(id).side !== byId.get(e.a).side));
  const stunV = stunEv ? stunEv.stun.find(id => ft.lostIds.has(id)) : null;
  const kills = new Map();   // killer phrase -> victims
  const skip = new Set();
  for (const d of ft.deaths) {
    if (skip.has(d.v)) continue;
    const v = byId.get(d.v);
    let victim = v.type;
    const partner = v.type === 'Cassi' ? d.v + 1 : v.type === 'Issac' ? d.v - 1 : null;
    const pd = partner !== null && ft.deaths.find(x => x.v === partner);
    if (pd) { victim = 'Cassi and Issac'; skip.add(partner); }
    else if (partner !== null && !byId.has(partner)) victim += ` (and with it ${own(v.side)} ${v.type === 'Cassi' ? 'Issac' : 'Cassi'}, elsewhere)`;
    const key = d.by !== undefined ? who(d.by) : CAMP[m.camps.find(c => c.id === d.camp)?.type] ?? 'a camp';
    if (!kills.has(key)) kills.set(key, { victims: [], ids: [], side: v.side, gems: 0, byChamp: d.by !== undefined, by: d.by, oneShot: true });
    const k = kills.get(key);
    k.victims.push(victim); k.ids.push(d.v);
    if (d.by !== undefined) k.gems += ft.killGems.get(d.v) ?? d.gems;
    if (!ft.oneShot.has(d.v)) k.oneShot = false;
  }
  let stunSaid = !stunEv;
  for (const [killer, k] of kills) {
    const o = own(k.side);
    const each = k.byChamp && k.oneShot ? (k.victims.length > 1 ? ' with one blow each' : ' in one blow') : '';
    if (!stunSaid && k.by === stunEv.a && k.ids.includes(stunV)) {
      // The stunner killed the one it stunned: one clause, that victim first.
      const j = k.ids.indexOf(stunV), first = k.victims[j], rest = k.victims.filter((_, x) => x !== j);
      parts.push(`${killer} stunned and killed ${o} ${first}${rest.length ? `, then ${o} ${list(rest)}` : ''}${gemsSaid(k.gems)}`);
      stunSaid = true;
      continue;
    }
    parts.push(`${killer} ${k.byChamp ? 'killed' : 'finished'} ${o} ${list(k.victims)}${each}${gemsSaid(k.gems)}`);
  }
  if (!stunSaid) parts.unshift(`${who(stunEv.a)} stunned ${who(stunV)}`);
  // A stun the winners took and lived through.
  const shrug = ft.evs.find(e => byId.has(e.a) && byId.get(e.a).side === l && e.stun?.some(id => byId.get(id).side === w && !ft.lostIds.has(id)));
  if (shrug) parts.push(`${who(shrug.stun.find(id => byId.get(id).side === w && !ft.lostIds.has(id)))} lived through a stun from ${who(shrug.a)}`);
  const dealt = { blue: 0, red: 0 };
  for (const e of ft.evs) if (byId.has(e.a)) for (const [id, d] of e.dmg ?? []) if (byId.get(id).side !== byId.get(e.a).side) dealt[byId.get(e.a).side] += d;
  const lead = dealt.blue >= dealt.red ? 'blue' : 'red', other = lead === 'blue' ? 'red' : 'blue';
  parts.push(`the damage ran ${Math.round(dealt[lead])} to ${Math.round(dealt[other])} in ${own(lead)} favour`);
  const lastFrame = m.rounds[m.rounds.length - 1].end;
  const escaped = ft.f[l].filter(f => lastFrame[f.id].alive), survivors = ft.f[w].filter(f => lastFrame[f.id].alive);
  if (escaped.length) {
    // Who opened the gap after the last death: the losers walking off, or the winners?
    const lastDeath = Math.max(...ft.deaths.map(d => d.r)), at = m.rounds.find(r => r.round === lastDeath).end;
    const gap = (ls, ws) => Math.min(...escaped.flatMap(e => survivors.map(x => Math.max(Math.abs(ls[e.id].x - ws[x.id].x), Math.abs(ls[e.id].y - ws[x.id].y)))));
    const theyLeft = gap(lastFrame, at), winnersLeft = gap(at, lastFrame);
    if (theyLeft >= winnersLeft) parts.push(`${own(l)} ${list(escaped.map(f => f.type))} got away`);
    else parts.push(`${own(w)} ${list(survivors.map(f => f.type))} pulled back`);
  }
  if (survivors.length === 1 && lastFrame[survivors[0].id].hp < 0.2 * survivors[0].maxHp)
    parts.push(`${who(survivors[0].id)} was left on ${Math.max(1, Math.round(100 * lastFrame[survivors[0].id].hp / survivors[0].maxHp))}% health`);
  return `${s1} ${cap(parts.join('; '))}.`;
}
