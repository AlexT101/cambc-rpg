// Lists every fight in our tournament games (each run of skirmishes, so they overlap) and why each was kept or dropped.
//   node scripts/arena/survey.mjs [--all]
import { ourGames, loadGame } from './lib.mjs';
import { blows, cluster, fights, judge, windowFor } from './fights.mjs';

const reasons = {}, kept = [];
let total = 0;
for (const row of ourGames()) {
  const g = loadGame(row), all = blows(g);
  for (const c of fights(cluster(all))) {
    total++;
    let res = judge(g, c, all);
    if (!res.reason) { const w = windowFor(g, res); if (!w.fit) res.reason = `box ${w.bw}x${w.bh}`; }
    const key = res.reason ? res.reason.split(' ')[0] : 'kept';
    reasons[key] = (reasons[key] ?? 0) + 1;
    if (!res.reason) kept.push(`${row.slug}-${row.stageId}-g${String(row.gameNo).padStart(2, '0')} r${res.start}-${res.end} ${res.tally.blue.bodies}v${res.tally.red.bodies} dead ${res.tally.blue.dead}/${res.tally.red.dead} -> ${res.winner}`);
    else if (process.argv.includes('--all')) console.log(`${row.slug} g${row.gameNo} r${res.start}-${res.end} ${res.reason}`);
  }
}
console.log(kept.join('\n'));
console.log(total, 'fights', reasons, 'blue', kept.filter(k => k.endsWith('blue')).length, 'red', kept.filter(k => k.endsWith('red')).length);
