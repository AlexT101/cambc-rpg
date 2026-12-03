// docs/SOUNDS.md's tables of events, from sfx.mjs's catalogue and sound.ts's PICKS, written between SOUNDS.md's
// `<!-- events -->` and `<!-- /events -->` markers. Run from the repo root: node scripts/sound/sounds-md.mjs
// An event in sfx.mjs but in no group below is reported, so a new event gets its row.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const SOUNDS = JSON.parse(spawnSync(process.execPath, ['scripts/sound/sfx.mjs', '--json'], { encoding: 'utf8', maxBuffer: 1 << 26 }).stdout);
const ts = readFileSync('src/audio/sound.ts', 'utf8');
const picksSrc = ts.slice(ts.indexOf('const PICKS'), ts.indexOf('};', ts.indexOf('const PICKS')));
const PICKS = Object.fromEntries([...picksSrc.matchAll(/'?([\w-]+)'?: '([\w-]+)'/g)].map(m => [m[1], m[2]]));

const licence = f => f.startsWith('kenney') ? 'CC0 (Kenney)'
  : f.startsWith('oga/') ? 'CC0 (OpenGameArt)'
  : f.startsWith('freesound/') ? 'CC0 (Freesound)'
  : f.startsWith('pixabay/') ? 'Pixabay licence'
  : f.startsWith('music/') ? 'CC0'
  : f.startsWith('sonniss-') ? `Sonniss GDC ${f.slice(8, 12)}` : '?';
const MUSIC = {
  bluebonnet: 'Kistol, "Bluebonnet in B Major" (OpenGameArt)', catmint: 'Kistol, "Catmint in C Major" (OpenGameArt)',
  'first-snow-1': 'Tsorthan Grove, "First Snow" (OpenGameArt)', 'un-desert': 'Komiku, "Un désert" (OpenGameArt)',
  'daydream-0': 'Tsorthan Grove, "Daydream" (no rain) (OpenGameArt)', 'first-light-particles': 'Yoiyami, "First Light Particles" (OpenGameArt)',
};
/** A candidate's sources, Kenney's numbered variations counted as one, and their licences. */
const describe = takes => {
  const files = [...new Set(takes.flatMap(t => t.layers ?? [t]).map(t => t.file))];
  const counts = new Map();
  for (const f of files) {
    const parts = f.split('/');
    const name = f.startsWith('music/') ? MUSIC[parts[2]] ?? parts.at(-1)
      : f.startsWith('kenney') ? `Kenney ${parts[1]}: ${parts.at(-1).replace('.ogg', '').replace(/_?\d+$/, '')}`
      : f.startsWith('oga/') ? `OpenGameArt ${parts[1]}: ${parts.at(-1)}`
      : f.startsWith('freesound/') ? `Freesound ${parts[1].split('__')[0]}: ${parts[1]}`
      : f.startsWith('pixabay/') ? `Pixabay: ${parts[1]}`
      : `${parts[1] === 'ambience' ? parts[2] : parts[1]}: ${parts.at(-1)}`;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const src = [...counts].map(([k, c]) => (c > 1 ? `${k} ×${c}` : k)).join('; ').replace(/\|/g, '/');
  return { src, lic: [...new Set(files.map(licence))].join(', '), layered: takes.some(t => t.layers) };
};

// Where each event plays, and a note on anything about its pick beyond the file: a level or pitch set by ear, a
// sound shared with another event, a cut of its own.
const GROUPS = [
  ['Prism', {
    'prism-bolt': ['Prism\'s basic attack landing'],
    'prism-barrage-cast': ['Barrage (Q) thrown'],
    'prism-barrage-hit': ['Barrage landing', 'the loudest crash in the game; ducks the rest'],
    'prism-beam': ['Prism\'s beam (E) cast', 'off: the hit carries it'],
    'prism-beam-hit': ['the beam\'s landing'],
  }],
  ['Every champion\'s kit (player and bosses alike)', {
    'hit-blade': ['a blade\'s melee blow landing: Marcella, Vendetta'],
    'hit-punch': ['a fist\'s blow: Ren, Ryth'],
    'hit-claw': ['a claw or bite: Varg, Heart of Ruin, Issac'],
    'hit-magic': ['a magic shot landing: Stellar\'s stars, Willow\'s wisps, Cassi\'s blast'],
    'hit-arrow': ['an arrow or feather landing: Tavi, Vesper Vale'],
    'bow-shot': ['Tavi\'s shots loosed'],
    'vesper-feather': ['Vesper Vale\'s feathers thrown'],
    'stellar-stars': ['Stellar\'s basic attack'],
    'willow-wisps': ['Willow\'s wisps'],
    'cassi-blast': ['Cassi\'s purple blast (and Issac\'s)'],
    'cassi-blue-blast': ['Cassi\'s blue blast cast'],
    'cassi-blue-hit': ['the blue blast landing'],
    'cassi-stun-wave': ['Cassi\'s stun wave'],
    'sleep-arrow-hit': ['Tavi\'s sleep arrow landing'],
    'stellar-shower': ['Stellar\'s shower cast'],
    'stellar-shower-hit': ['the shower landing', 'ducks the rest'],
    'stellar-beam': ['Stellar\'s beam'],
    'sky-beams': ['Ryth\'s sky beams landing', 'ducks the rest'],
    slash: ['a slash ability (Marcella, Ren)'],
    'attack-reset': ['an attack-reset ability (Varg, Ryth, Tavi, Willow, Vesper, Vendetta, Issac)'],
    dash: ['any dash (Heart of Ruin, Vesper, Vendetta; bosses\' too)'],
    'ruin-slam': ['Heart of Ruin\'s slam', 'ducks the rest'],
    heal: ['a heal (Willow)', 'the harp cut at 0.7 s, then dying away at a steady 45 dB a second (`curve: \'exp\'`)'],
    'shield-up': ['a shield raised (Varg, Heart of Ruin)', 'a little louder than the spells (`MIX` 0.34)'],
    'shield-pop': ['the shield running out'],
    stun: ['a stun\'s stars appearing over anyone'],
    'cluster-gem': ['a gem cluster struck'],
    'cluster-gold': ['a gold cluster struck'],
    hurt: ['a blow on the player or the partner', 'hit-punch\'s punch, two semitones lower (`MIX` `rate` 0.88) and quieter, to tell the two apart'],
    'body-fall': ['a boss fighter\'s body falling'],
  }],
  ['Monsters', {
    'monster-wake': ['a camp waking', 'pitched per monster (`MONSTER_PITCH`)'],
    'monster-attack': ['a monster\'s blow'],
    'monster-death': ['a monster dying'],
    'monster-slam': ['the golem\'s and monolith\'s slam', 'ducks the rest'],
  }],
  ['Ambience beds (outdoors by island theme; inside by room)', {
    'amb-meadow': ['the heartland\'s islands (and any theme not below); the Hedge Garden'],
    'amb-autumn': ['the autumn islands'],
    'amb-snow': ['the snow islands'],
    'amb-barren': ['the mesa (barren) islands; the Dash Gauntlet'],
    'amb-slate': ['the slate islands'],
    'amb-coliseum': ['the coliseum, the Combat Arena'],
    'amb-museum': ['the museum'],
    'amb-cave': ['the cave, the Deep Mine'],
    'amb-fire': ['the war room, workshop, Tactics Table'],
    'amb-hum': ['the lab, the arcade', 'low-passed at 1.5 kHz'],
    'amb-hall': ['the hall'],
    'amb-night': ['the garage (night outside)', 'low-passed at 4 kHz, the lowest bed'],
    'amb-ether': ['the Mirror Hall'],
  }],
  ['Music (streamed; none in the coliseum, arena, garage or a boss fight)', {
    'music-meadow': ['the heartland\'s islands, the Hedge Garden'],
    'music-autumn': ['the autumn islands'],
    'music-snow': ['the snow and slate islands'],
    'music-mesa': ['the mesa islands, the Dash Gauntlet'],
    'music-cave': ['the Deep Mine (the cave itself is a boss fight)'],
    'music-rooms': ['every other room with a bed'],
  }],
  ['The player\'s moments', {
    'champ-swap': ['a champion picked from C\'s menu, as the old body beams out and the new one in'],
    'teleport-out': ['beaming out (T\'s menu)'],
    'teleport-in': ['beaming in', 'off: the beam out carries it'],
    death: ['the player\'s death (not in a minigame)'],
    respawn: ['respawning (Retry)', 'champ-swap\'s sound, at its level'],
    'loot-gem': ['each gem bit reaching the player'],
    'loot-gold': ['each gold bit reaching the player'],
    'tribute-give': ['gems given to the altar'],
    'tribute-burst': ['the altar\'s crystal bursting'],
    'ward-launch': ['the ward sent off to its post'],
  }],
  ['Dialogue', {
    'talk-open-champ': ['a dialogue opened with a character (Tavi, Willow, Stellar, Ryth, Vendetta: `SPEAKERS` in ui/dialogue.tsx)'],
    'talk-open': ['a dialogue opened with anything else (a sign, plaque, statue, the trophy)'],
    talk: ['each later page of a dialogue', 'off: only the opening sounds'],
  }],
  ['The bosses\' extras', {
    reveal: ['a boss\'s reveal card', 'a little louder than the other stings (`MIX` 0.5)'],
    victory: ['a boss beaten (its Victory banner)'],
    'gold-appear': ['Mite\'s gold cluster appearing'],
    'gold-taken': ['Mite taking its gold'],
    'recall-start': ['Mite\'s recall (3.75 s), cut short if it\'s hit', 'a riser cut to peak as the recall ends; a little quieter (`MIX` 0.22)'],
    'recall-end': ['Mite arriving home', 'teleport-out\'s sound, at its level'],
    'mine-pick': ['BattleCats\' Prism mining a vein, a blow every 0.75 s'],
    'rock-fall': ['each rock falling in the cave'],
    'cave-rumble': ['the cave\'s roof shaking (a slam, Heart of Ruin falling)'],
  }],
  ['Minigames', {
    'game-win': ['a minigame level won'],
    'game-lose': ['a minigame lost'],
  }],
  ['The rooms\' machines', {
    'lab-run': ['the lab\'s machine started on a change (its run, about 1.5 s)'],
    'lab-pass': ['a change that won'],
    'lab-fail': ['a change that didn\'t (its puff of smoke)'],
    'engine-run': ['the garage\'s engine turned over after it\'s read', 'cut to the run\'s 3.2 s'],
  }],
  ['Footsteps, doors, menus', {
    'step-grass': ['each hop\'s landing on grass'],
    'step-leaves': ['on the autumn islands'],
    'step-snow': ['on snow'],
    'step-stone': ['on stone'],
    'step-floor': ['indoors'],
    'step-bush': ['a step into or out of a bush outdoors, over the footstep (the player\'s, as its blades shiver)', 'quiet (`MIX` 0.04); softer leaving, louder in a dash'],
    door: ['a door used'],
    'menu-open': ['the Escape menu, C\'s champions and T\'s teleports opened; a page of the menu (Controls, Credits, Clear Progress); the credits read at the tome'],
    'menu-close': ['each of those closed, or a page gone back from'],
  }],
];

const out = [];
const seen = new Set();
for (const [title, events] of GROUPS) {
  out.push('', `### ${title}`, '', '| Event | Where it plays | Pick | Pick\'s source | Licence | Notes | Others |', '|---|---|---|---|---|---|---|');
  for (const [event, [where, note = '']] of Object.entries(events)) {
    seen.add(event);
    const cands = SOUNDS[event];
    if (!cands) { console.error('no such event:', event); continue; }
    const pick = PICKS[event] ?? 'off', top = cands[pick] ? describe(cands[pick]) : null;
    const others = Object.keys(cands).filter(c => c !== pick).length;
    out.push(`| \`${event}\` | ${where} | ${pick}${top?.layered ? ' (layered)' : ''} | ${top?.src ?? '—'} | ${top?.lic ?? '—'} | ${note} | ${others} |`);
  }
}
for (const e of Object.keys(SOUNDS)) if (!seen.has(e)) console.error('not in a table:', e);

const md = readFileSync('docs/SOUNDS.md', 'utf8'), a = md.indexOf('<!-- events -->'), b = md.indexOf('<!-- /events -->');
if (a < 0 || b < a) throw new Error('SOUNDS.md needs its <!-- events --> and <!-- /events --> markers');
writeFileSync('docs/SOUNDS.md', `${md.slice(0, a + '<!-- events -->'.length)}\n${out.join('\n')}\n\n${md.slice(b)}`);
console.error(`wrote ${seen.size} events`);
