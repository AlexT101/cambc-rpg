// Screenshots for the root README: node scripts/shots/readme/readme-shots.mjs [scene-name-filter...]
// Writes .shots/readme/<scene>-<n>.png at 1440x900, default zoom.
// With dev running (port 5173). Unprefixed scenes are the first pass, b-, c- and d- the later ones; run a pass with its prefix.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const OUT = '.shots/readme';
mkdirSync(OUT, { recursive: true });
const filter = process.argv.slice(2);
const PORT = process.env.PORT ?? 5173;

const HELPERS = () => {
  const CAMPS = ['wolf', 'elk', 'golem-sprite', 'monolith'];
  window.__scr = u => { const c = game.camera, s = c.scale.x; return { x: c.position.x + u.x * s, y: c.position.y + (u.y - 20) * s }; };
  window.__foes = () => game.level.units.filter(u => !u.dead && (u.foe || CAMPS.includes(u.entity?.sprite)));
  window.__nearest = () => {
    const p = game.player; let best = null, bd = Infinity;
    for (const u of window.__foes()) { const d = Math.hypot(u.x - p.x, u.y - p.y); if (d < bd) { bd = d; best = u; } }
    return best ? { ...window.__scr(best), d: bd / 50 } : null;
  };
  window.__godOn = () => { clearInterval(window.__god); window.__god = setInterval(() => { const h = game.player?.health; if (h && h.hp < 0.45) h.hp = 0.45 + Math.random() * 0.2; }, 100); };
};

function scene(name, query, run) { return { name, query, run }; }

const S = [
  // ---- The title card and the start ----
  scene('title', '?fx=all,title', async h => { await h.wait(500); await h.shot(); await h.wait(1500); await h.shot(); }),
  scene('spawn', '?at=90,115', async h => { await h.shot(); await h.walk('w', 900, true); await h.walk('a', 500, true); await h.shot(); }),
  scene('tavi', '?at=88,106', async h => { await h.press('e'); await h.wait(900); await h.shot(); await h.press('e'); await h.wait(700); await h.shot(); }),

  // ---- Camps, as several champions ----
  scene('wolves-prism', '?at=98,86', async h => { await h.god(); await h.fight(5000, { every: 650 }); }),
  scene('wolves-stellar', '?at=98,86', async h => { await h.champ('Stellar'); await h.god(); await h.fight(4500, { every: 600 }); }),
  scene('wolves-ryth', '?at=98,86', async h => { await h.champ('Ryth'); await h.god(); await h.fight(4500, { every: 600 }); }),
  scene('wolves-cassi', '?at=98,86', async h => { await h.champ('Cassi'); await h.god(); await h.fight(4500, { every: 600 }); }),
  scene('wolves-varg', '?at=99,86', async h => { await h.champ('Varg'); await h.god(); await h.fight(4000, { every: 600 }); }),
  scene('monolith', '?at=178,66', async h => { await h.god(); await h.walk('w', 400); await h.fight(7000, { every: 700 }); }),

  // ---- Bosses ----
  scene('mite', '?room=coliseum', async h => {
    await h.god();
    for (let i = 0; i < 6; i++) { await h.walk('w', 350); await h.shot(); if (await h.ev('!!document.querySelector(".reveal, .draft, [class*=reveal]")')) break; }
    await h.burst(5, 500);
    await h.wait(4000);
    await h.fight(9000, { every: 700 });
  }),
  scene('mite-night', '?room=coliseum', async h => {
    await h.ev("game.revealed.add('coliseum')");
    await h.god();
    await h.walk('w', 1200);
    await h.fight(1500, { every: 0 });
    // knock out the first life to bring on the night and Ryth
    await h.ev('(() => { const b = __foes().find(u => u.foe); if (b) game.hitFoe(b, 1e5, false); return !!b; })()');
    await h.burst(4, 800);
    await h.wait(2500);
    await h.fight(9000, { every: 700 });
  }),
  scene('fish', '?at=26,66', async h => {
    await h.god();
    await h.walk('a', 700); await h.burst(6, 600);
    await h.wait(3000);
    await h.fight(9000, { every: 700, wander: true });
  }),
  scene('cave', '?room=cave', async h => {
    await h.god();
    for (let i = 0; i < 6; i++) { await h.walk('w', 350); await h.shot(); }
    await h.burst(5, 600);
    await h.wait(3500);
    await h.fight(10000, { every: 700, wander: true });
  }),

  // ---- Rooms ----
  scene('museum', '?room=museum', async h => { await h.walk('w', 900); await h.shot(); await h.walk('w', 900); await h.shot(); await h.walk('a', 600); await h.shot(); }),
  scene('warroom', '?room=warroom', async h => { await h.walk('w', 900); await h.shot(); for (let i = 0; i < 4; i++) { await h.press('e'); await h.wait(900); await h.shot(); } }),
  scene('lab', '?room=lab', async h => { await h.walk('w', 900); await h.shot(); await h.press('e'); await h.burst(6, 700); await h.press('e'); await h.burst(4, 900); }),
  scene('workshop', '?room=workshop', async h => { await h.walk('w', 150); await h.press('e'); await h.burst(6, 900); }),
  scene('garage', '?room=mechanic', async h => { await h.walk('w', 900); await h.shot(); await h.walk('d', 700); await h.shot(); }),
  scene('arcade', '?room=arcade', async h => { await h.wait(600); await h.shot(); await h.walk('w', 700); await h.shot(); await h.walk('d', 1500); await h.shot(); }),
  scene('hall', '?room=hall', async h => { await h.walk('w', 900); await h.shot(); await h.walk('w', 1500); await h.shot(); }),
  scene('arena', '?room=arena', async h => {
    await h.walk('w', 900); await h.shot();
    await h.ev('game.level.room.use(game.level.world.entities[0])');
    await h.ev('game.level.room.use(game.level.world.entities[0])');
    await h.wait(800); await h.shot();
    await h.ev("game.roomAct('blue')");
    await h.burst(8, 900);
  }),
  scene('coliseum-trophy', '?room=coliseum', async h => { await h.ev('game.level.room.night(true, true)'); await h.ev('game.level.room.trophy()'); await h.walk('w', 1200); await h.burst(3, 1200); }),

  // ---- Islands ----
  scene('arcadehouse', '?at=101,70', async h => { await h.walk('w', 300); await h.wait(800); await h.shot(); }),
  scene('coliseum-out', '?at=117,53', async h => { await h.walk('s', 1400, true); await h.shot(); }),
  scene('brainvat', '?at=117,49', async h => { await h.shot(); await h.walk('w', 300); await h.press('e'); await h.wait(800); await h.shot(); }),
  scene('altar', '?at=79,73', async h => { await h.walk('w', 500); await h.shot(); }),
  scene('grove', '?at=70,56', async h => { await h.walk('w', 700, true); await h.shot(); }),
  scene('glacier', '?at=109,19', async h => { await h.walk('a', 700, true); await h.shot(); await h.walk('s', 600); await h.shot(); }),
  scene('core', '?at=116,20', async h => { await h.walk('d', 400); await h.shot(); }),
  scene('workshop-out', '?at=100,20', async h => { await h.walk('w', 400); await h.shot(); }),
  scene('pond', '?at=30,62', async h => { await h.wait(2500); await h.shot(); await h.walk('a', 500); await h.wait(2500); await h.shot(); }),
  scene('crescent', '?at=24,42', async h => { await h.walk('s', 700, true); await h.shot(); }),
  scene('cats', '?at=178,53', async h => { await h.walk('w', 300); await h.shot(); await h.press('e'); await h.wait(600); await h.shot(); }),
  scene('shoals', '?at=184,116', async h => { await h.walk('w', 500); await h.shot(); await h.walk('d', 900, true); await h.shot(); }),
  scene('dashislet', '?at=104,91', async h => { await h.champ('Ren'); await h.walk('s', 300); await h.press('q'); await h.burst(3, 250); }),

  // ---- Menus and the beam ----
  scene('champions', '?at=90,112', async h => { await h.press('c'); await h.wait(900); await h.shot(); }),
  scene('teleport', '?at=90,112', async h => { await h.press('t'); await h.wait(900); await h.shot(); await h.press('ArrowDown'); await h.press('ArrowDown'); await h.press('Enter'); await h.burst(8, 220); }),
  scene('pause', '?at=90,112', async h => { await h.press('Escape'); await h.wait(900); await h.shot(); }),

  // ---- Minigames ----
  scene('hedge', '?room=hedge&intro=0', async h => { await h.wait(600); await h.shot(); await h.walk('d', 700); await h.shot(); await h.walk('w', 600); await h.burst(3, 400); }),
  scene('mine', '?room=mine&intro=0', async h => { await h.god(); await h.walk('d', 1300); await h.press('e'); await h.wait(1800); await h.shot(); await h.fight(4000, { every: 650 }); }),
  scene('dash', '?room=dash&intro=0', async h => { await h.wait(800); await h.shot(); await h.walk('d', 600); await h.press('q'); await h.burst(3, 250); }),
  scene('mirror', '?room=mirror&intro=0', async h => { await h.wait(800); await h.shot(); await h.walk('w', 600); await h.shot(); }),
  scene('tactics', '?room=tactics&intro=0', async h => { await h.wait(1200); await h.shot(); }),

  // ======== Second pass ========
  // Camp fights across the islands, shot as spells land
  scene('b-snow-wolves-stellar', '?at=63,15', async h => { await h.champ('Stellar'); await h.god(); await h.fight(6000, { every: 900, cast: 120 }); }),
  scene('b-snow-golem-prism', '?at=78,21', async h => { await h.god(); await h.fight(7000, { every: 900, cast: 150 }); }),
  scene('b-autumn-golem-ryth', '?at=24,79', async h => { await h.champ('Ryth'); await h.god(); await h.fight(7000, { every: 900, cast: 250 }); }),
  scene('b-autumn-wolves-cassi', '?at=28,56', async h => { await h.champ('Cassi & Issac'); await h.god(); await h.fight(6000, { every: 900, cast: 150 }); }),
  scene('b-mesa-golem-varg', '?at=190,66', async h => { await h.champ('Varg'); await h.god(); await h.fight(6000, { every: 900, cast: 150, approach: 1.2 }); }),
  scene('b-mesa-wolves-willow', '?at=160,74', async h => { await h.champ('Willow'); await h.god(); await h.fight(6000, { every: 900, cast: 150, approach: 1.2 }); }),
  scene('b-slate-golem-marcella', '?at=193,114', async h => { await h.champ('Marcella'); await h.god(); await h.fight(6000, { every: 900, cast: 150, approach: 1.2 }); }),
  scene('b-causeway-golem-heart', '?at=114,52', async h => { await h.champ('Heart of Ruin'); await h.god(); await h.fight(6000, { every: 900, cast: 150, approach: 1.2 }); }),
  scene('b-monolith-prism', '?at=178,66', async h => { await h.god(); await h.walk('w', 300); await h.fight(9000, { every: 800, cast: 150 }); }),
  scene('b-elk-vesper', '?at=104,78', async h => { await h.champ('Vesper Vale'); await h.god(); await h.fight(6000, { every: 900, cast: 150 }); }),

  // Bosses through to the win
  scene('b-mite-win', '?room=coliseum', async h => {
    await h.ev("game.revealed.add('coliseum')"); await h.god();
    await h.walk('w', 1200);
    await h.fight(6000, { every: 800, cast: 150 });
    await h.ev('(() => { const b = __foes().find(u => u.foe); if (b) game.hitFoe(b, 1e5, false); })()');
    await h.wait(3500);
    await h.fight(8000, { every: 800, cast: 150 });
    // the second knockout: Mite down for good, the trophy
    await h.ev('(() => { for (const b of __foes().filter(u => u.foe)) game.hitFoe(b, 1e5, false); })()');
    await h.burst(10, 700);
  }),
  scene('b-fish', '?at=26,66', async h => {
    await h.god();
    await h.walk('a', 700); await h.wait(5500);
    await h.fight(12000, { every: 800, cast: 150, approach: 2.5 });
    await h.ev('(() => { for (const b of __foes().filter(u => u.foe)) game.hitFoe(b, 1e5, false); })()');
    await h.wait(400);
    await h.ev('(() => { for (const b of __foes().filter(u => u.foe)) game.hitFoe(b, 1e5, false); })()');
    await h.burst(8, 800);
  }),
  scene('b-cave', '?room=cave', async h => {
    await h.ev("game.revealed.add('cave')"); await h.god();
    await h.walk('w', 1500);
    await h.fight(14000, { every: 800, cast: 150, approach: 2.5 });
    await h.ev('(() => { for (const b of __foes().filter(u => u.foe)) game.hitFoe(b, 1e5, false); })()');
    await h.wait(400);
    await h.ev('(() => { for (const b of __foes().filter(u => u.foe)) game.hitFoe(b, 1e5, false); })()');
    await h.burst(8, 800);
  }),
  scene('b-cave-ren', '?room=cave', async h => {
    await h.ev("game.revealed.add('cave')"); await h.champ('Ren'); await h.god();
    await h.walk('w', 1500);
    await h.fight(12000, { every: 800, cast: 150, approach: 1.2 });
  }),

  // Rooms, more
  scene('b-arena', '?room=arena', async h => {
    await h.walk('w', 900);
    await h.ev('game.level.room.use(game.level.world.entities[0])');
    await h.ev('game.level.room.use(game.level.world.entities[0])');
    await h.wait(800);
    await h.ev("game.roomAct('red')");
    await h.wait(4500);
    await h.burst(14, 600);
  }),
  scene('b-museum-plaque', '?room=museum', async h => { await h.walk('w', 1800); await h.walk('d', 400); await h.walk('w', 300); await h.press('e'); await h.wait(900); await h.shot(); await h.walk('a', 1200); await h.walk('w', 300); await h.press('e'); await h.wait(900); await h.shot(); }),
  scene('b-museum-dais', '?room=museum', async h => { await h.walk('w', 4000); await h.shot(); await h.walk('w', 1500); await h.shot(); }),
  scene('b-warroom-table', '?room=warroom', async h => {
    await h.walk('w', 900);
    for (let i = 0; i < 8; i++) { await h.press('e'); await h.wait(500); }
    await h.wait(800); await h.shot();
    await h.ev('0'); await h.press('e'); await h.wait(1200); await h.shot();
  }),
  scene('b-garage', '?room=mechanic', async h => { await h.walk('w', 500); await h.shot(); await h.walk('a', 900); await h.shot(); await h.walk('w', 300); await h.press('e'); await h.wait(900); await h.shot(); }),
  scene('b-workshop-done', '?room=workshop', async h => { await h.walk('w', 150); await h.press('e'); await h.wait(9000); await h.burst(3, 2500); }),
  scene('b-hall-dais', '?room=hall', async h => { await h.walk('w', 5000); await h.shot(); await h.walk('w', 2000); await h.shot(); }),
  scene('b-lab-night', '?room=lab', async h => { await h.walk('w', 900); await h.press('e'); await h.wait(300); await h.burst(8, 300); }),

  // Vistas without fog, and the ward's flight
  scene('b-vista-heartland', '?at=101,72&fog=0', async h => { await h.walk('w', 700, true); await h.shot(); }),
  scene('b-vista-coliseum', '?at=117,58&fog=0', async h => { await h.walk('s', 1200, true); await h.shot(); }),
  scene('b-vista-glacier', '?at=96,22&fog=0', async h => { await h.walk('d', 900, true); await h.shot(); await h.walk('d', 1500, true); }),
  scene('b-vista-crevasse', '?at=74,10&fog=0', async h => { await h.walk('s', 900, true); await h.shot(); }),
  scene('b-vista-crescent', '?at=26,64&fog=0', async h => { await h.walk('w', 900, true); await h.shot(); }),
  scene('b-vista-mesa', '?at=176,60&fog=0', async h => { await h.walk('d', 900, true); await h.shot(); }),
  scene('b-vista-shoals', '?at=170,104&fog=0', async h => { await h.walk('d', 1200, true); await h.shot(); }),
  scene('b-vista-lab', '?at=24,42&fog=0', async h => { await h.walk('w', 500, true); await h.shot(); }),
  scene('b-vista-warroom', '?at=124,90&fog=0', async h => { await h.walk('w', 600, true); await h.shot(); }),
  scene('b-vista-museum', '?at=80,91&fog=0', async h => { await h.walk('w', 600, true); await h.shot(); }),
  scene('b-ward', '?at=90,103', async h => { await h.press('e'); await h.burst(10, 400); }),
  // ======== Third pass: abilities up close, fog off, easter eggs ========
  scene('c-ab-prism', '?at=98,86&fog=0', async h => { await h.god(); await h.zoom(); await h.poke(900); await h.cast('rclick'); await h.poke(1200); await h.cast('q'); await h.poke(5500); await h.cast('rclick'); await h.cast('q'); }),
  scene('c-ab-stellar', '?at=63,15&fog=0', async h => { await h.champ('Stellar'); await h.god(); await h.zoom(); await h.poke(900); await h.cast('rclick'); await h.poke(1200); await h.cast('q'); await h.poke(5500); await h.cast('rclick'); await h.cast('q'); }),
  scene('c-ab-ryth', '?at=160,74&fog=0', async h => { await h.champ('Ryth'); await h.god(); await h.zoom(); await h.poke(900); await h.cast('rclick', [100, 250, 400, 600, 800, 1000, 1300]); await h.poke(6000); await h.cast('rclick', [100, 250, 400, 600, 800, 1000, 1300]); }),
  scene('c-ab-cassi', '?at=28,56&fog=0', async h => { await h.champ('Cassi & Issac'); await h.god(); await h.zoom(); await h.poke(900); await h.cast('rclick'); await h.poke(800); await h.cast('q'); await h.poke(800); await h.cast('e'); await h.poke(5000); await h.cast('rclick'); await h.cast('q'); }),
  scene('c-ab-tavi', '?at=104,78&fog=0', async h => { await h.champ('Tavi'); await h.god(); await h.zoom(); await h.poke(900); await h.cast('rclick'); await h.poke(6500); await h.cast('rclick'); }),
  scene('c-ab-marcella', '?at=99,86&fog=0', async h => { await h.champ('Marcella'); await h.god(); await h.zoom(); await h.poke(600); await h.cast('rclick'); await h.poke(800); await h.cast('q'); await h.cast('click'); await h.poke(5500); await h.cast('rclick'); }),
  scene('c-ab-varg', '?at=99,86&fog=0', async h => { await h.champ('Varg'); await h.god(); await h.zoom(); await h.poke(600); await h.cast('q'); await h.cast('click'); await h.poke(600); await h.cast('rclick'); await h.cast('click'); await h.poke(5000); await h.cast('q'); }),
  scene('c-ab-heart', '?at=190,66&fog=0', async h => { await h.champ('Heart of Ruin'); await h.god(); await h.zoom(); await h.poke(800); await h.cast('rclick'); await h.poke(800); await h.cast('q'); await h.poke(5500); await h.cast('rclick'); }),
  scene('c-ab-willow', '?at=99,86&fog=0', async h => { await h.champ('Willow'); await h.god(); await h.zoom(); await h.poke(1500); await h.ev('game.hurtPlayer(0.5)'); await h.cast('rclick'); await h.poke(800); await h.cast('click'); }),
  scene('c-ab-ren', '?at=99,86&fog=0', async h => { await h.champ('Ren'); await h.god(); await h.zoom(); await h.poke(800); await h.cast('rclick'); await h.poke(600); await h.page.mouse.move(720, 750); await h.page.keyboard.press('q'); await h.burst(5, 70); }),
  scene('c-ab-vesper', '?at=104,78&fog=0', async h => { await h.champ('Vesper Vale'); await h.god(); await h.zoom(); await h.poke(1500); await h.cast('click'); await h.cast('rclick'); await h.cast('click'); await h.page.mouse.move(400, 450); await h.page.keyboard.press('q'); await h.burst(5, 70); }),
  scene('c-ab-golem', '?at=78,21&fog=0', async h => { await h.god(); await h.zoom(); await h.poke(300); await h.burst(24, 250); }),
  scene('c-ab-monolith', '?at=178,66&fog=0', async h => { await h.god(); await h.zoom(3); await h.walk('w', 300); await h.poke(300); await h.burst(30, 250); }),

  // Fog of war, at the default zoom
  scene('c-fog-spawn', '?at=90,112', async h => { await h.walk('w', 1400, true); await h.walk('w', 1400, true); await h.walk('d', 1200, true); }),
  scene('c-fog-crescent', '?at=24,88', async h => { await h.walk('w', 1200, true); await h.walk('w', 1200, true); }),
  scene('c-fog-glacier', '?at=96,20', async h => { await h.walk('d', 1200, true); await h.walk('d', 1600, true); }),
  scene('c-fog-mesa', '?at=178,56', async h => { await h.walk('d', 1200, true); await h.walk('s', 1200, true); }),

  // The README's outdoor shots again, fog off
  scene('c-fish', '?at=26,66&fog=0', async h => { await h.god(); await h.walk('a', 700); await h.wait(5500); await h.fight(14000, { every: 700, cast: 150, approach: 2.5 }); }),
  scene('c-snow-golem', '?at=78,21&fog=0', async h => { await h.god(); await h.fight(7000, { every: 800, cast: 150 }); }),
  scene('c-snow-wolves', '?at=63,15&fog=0', async h => { await h.champ('Stellar'); await h.god(); await h.fight(7000, { every: 800, cast: 150 }); }),
  scene('c-pond-fight', '?at=28,56&fog=0', async h => { await h.champ('Cassi & Issac'); await h.god(); await h.fight(7000, { every: 800, cast: 150 }); }),
  scene('c-monolith', '?at=178,66&fog=0', async h => { await h.god(); await h.walk('w', 300); await h.fight(9000, { every: 400, cast: 150 }); }),
  scene('c-cats', '?at=178,53&fog=0', async h => { await h.walk('w', 300); await h.shot(); await h.press('e'); await h.wait(600); await h.shot(); }),
  scene('c-teleport', '?at=90,112&fog=0', async h => { await h.press('t'); await h.wait(700); await h.press('ArrowDown'); await h.press('ArrowDown'); await h.press('Enter'); await h.burst(10, 120); }),

  // Easter eggs
  scene('c-pond', '?at=30,62&fog=0', async h => { await h.wait(1500); await h.burst(6, 900); await h.walk('a', 450); await h.burst(6, 900); }),
  scene('c-pond-west', '?at=23,59&fog=0', async h => { await h.wait(1500); await h.burst(6, 900); }),
  scene('c-core', '?at=118,21&fog=0', async h => { await h.shot(); await h.walk('w', 250); await h.shot(); await h.press('e'); await h.wait(1200); await h.shot(); }),
  scene('c-core-2', '?at=116,20&fog=0', async h => { await h.walk('d', 400); await h.shot(); await h.press('e'); await h.wait(1200); await h.shot(); }),

  // Minigames, in motion
  scene('c-dash', '?room=dash&intro=0', async h => {
    await h.wait(800);
    for (let i = 0; i < 4; i++) {
      const p = await h.ev('__scr(game.player)');
      await h.page.mouse.move(p.x + 300, p.y); await h.page.keyboard.press('q'); await h.burst(4, 80);
      await h.walk('d', 400, true);
      await h.wait(2500);
    }
  }),
  scene('c-mirror', '?room=mirror&intro=0', async h => { await h.wait(800); for (const k of ['d', 'd', 'w', 'w', 'd', 's', 'a', 'w', 'd', 'd']) { await h.walk(k, 180); await h.wait(250); await h.shot(); } }),

  // The lab mid-run, no card; the workshop's finished maps
  scene('c-lab', '?room=lab', async h => { await h.walk('w', 900); await h.press('e'); await h.burst(14, 160); }),
  ...['paradigms', 'ladder', 'designed'].map(fam => scene(`c-workshop-${fam}`, '?room=workshop', async h => {
    await h.walk('w', 150);
    if (fam === 'paradigms') await h.walk('a', 600); else if (fam === 'designed') await h.walk('d', 600);
    for (let i = 0; i < 4; i++) { await h.press('e'); await h.wait(15000); await h.shot(); }
  })),
  scene('d-dash', '?room=dash&intro=0', async h => {
    await h.wait(800);
    await h.ev(`window.__foes = () => game.level.units.filter(u => !u.dead && /cluster/.test(u.entity?.sprite || ''))`);
    for (let i = 0; i < 5; i++) {
      await h.fight(1600, { every: 0, approach: 1.1 });
      await h.shot();
      const p = await h.ev('__scr(game.player)');
      await h.page.mouse.move(p.x + 260, p.y + 10);
      await h.page.keyboard.press('q');
      await h.burst(5, 60);
      await h.wait(400);
    }
  }),
  scene('d-champions', '?at=90,112&fog=0', async h => { await h.press('c'); await h.wait(900); await h.shot(); }),
  scene('b-dash-ren', '?at=104,92', async h => { await h.champ('Ren'); await h.wait(300); await h.ev('0'); await h.page.mouse.move(720, 650); await h.press('q'); await h.burst(4, 120); }),
];

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
for (const sc of S) {
  if (filter.length && !filter.some(f => sc.name.startsWith(f))) continue;
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', e => console.log(`[${sc.name}] pageerror`, e.message));
  let n = 0;
  const h = {
    page,
    wait: ms => page.waitForTimeout(ms),
    shot: async () => { const f = `${OUT}/${sc.name}-${String(n++).padStart(2, '0')}.png`; await page.screenshot({ path: f }); },
    burst: async (k, ms) => { for (let i = 0; i < k; i++) { await h.shot(); await page.waitForTimeout(ms); } },
    ev: js => page.evaluate(js).catch(e => { console.log(`[${sc.name}] eval failed:`, js, e.message.split('\n')[0]); }),
    press: k => page.keyboard.press(k),
    // hold keys; with mid, shoot halfway through while moving
    walk: async (keys, ms, mid = false) => {
      const ks = keys.split('+'); for (const k of ks) await page.keyboard.down(k);
      if (mid) { await page.waitForTimeout(ms / 2); await h.shot(); await page.waitForTimeout(ms / 2); } else await page.waitForTimeout(ms);
      for (const k of ks) await page.keyboard.up(k);
      await page.waitForTimeout(250);
    },
    zoom: async (n = 4) => { for (let i = 0; i < n; i++) await page.keyboard.press('+'); await page.waitForTimeout(900); },
    // aim at the nearest foe and cast (click / rclick / a key), then shoot the effect as it plays
    cast: async (how, times = [60, 180, 320, 500, 750]) => {
      const f = await page.evaluate('__nearest()').catch(() => null);
      if (!f) return;
      await page.mouse.move(f.x, f.y);
      if (how === 'click') await page.mouse.click(f.x, f.y);
      else if (how === 'rclick') await page.mouse.click(f.x, f.y, { button: 'right' });
      else await page.keyboard.press(how);
      let t = 0;
      for (const at of times) { await page.waitForTimeout(at - t); t = at; await h.shot(); }
    },
    // wake the camp and trade basic attacks for a while
    poke: async (ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const f = await page.evaluate('__nearest()').catch(() => null); if (f) await page.mouse.click(f.x, f.y); await page.waitForTimeout(250); } },
    champ: name => h.ev(`game.setCharacter('${name}', true)`),
    god: () => h.ev('__godOn()'),
    // attack the nearest foe: clicks, right-clicks and Q, a shot every `every` ms
    fight: async (ms, { every = 700, wander = false, cast = 0, approach } = {}) => {
      const t0 = Date.now(); let last = 0, i = 0, stuck = 0;
      const dirs = ['a', 'd', 'w', 's'];
      while (Date.now() - t0 < ms) {
        const f = await page.evaluate('__nearest()').catch(() => null);
        if (f) {
          await page.mouse.move(f.x, f.y);
          const r = i % 5;
          if (r === 1) await page.mouse.click(f.x, f.y, { button: 'right' });
          else if (r === 3) await page.keyboard.press('q');
          else await page.mouse.click(f.x, f.y);
          // a spell's effect is brief: catch it as it lands
          if (cast && (r === 1 || r === 3)) { await page.waitForTimeout(cast); await h.shot(); await page.waitForTimeout(200); await h.shot(); last = Date.now(); }
          if (f.d > (approach ?? 3.2)) {
            const p = await page.evaluate('__scr(game.player)');
            const dx = f.x - p.x, dy = f.y - p.y, ks = [];
            if (Math.abs(dx) > 30) ks.push(dx > 0 ? 'd' : 'a');
            if (Math.abs(dy) > 30) ks.push(dy > 0 ? 's' : 'w');
            if (stuck > 2) ks.splice(0, ks.length, ['a', 'd', 'w', 's'][(i >> 2) % 4]);
            for (const k of ks) await page.keyboard.down(k);
            await page.waitForTimeout(260);
            for (const k of ks) await page.keyboard.up(k);
            const q = await page.evaluate('__scr(game.player)');
            stuck = Math.hypot(q.x - p.x, q.y - p.y) < 5 ? stuck + 1 : 0;
          }
          else if (wander && i % 7 === 6) { const k = dirs[(i / 7 | 0) % 4]; await page.keyboard.down(k); await page.waitForTimeout(220); await page.keyboard.up(k); }
        }
        i++;
        await page.waitForTimeout(140);
        if (every && Date.now() - last > every) { last = Date.now(); await h.shot(); }
      }
    },
  };
  try {
    await page.goto(`http://localhost:${PORT}/${sc.query}`);
    await page.waitForFunction(() => window.game && !document.querySelector('.loading'), null, { timeout: 90000 });
    await page.evaluate(HELPERS);
    await page.waitForTimeout(1800);
    await sc.run(h);
    console.log(sc.name, n, 'shots');
  } catch (e) { console.log(`[${sc.name}] failed:`, e.message.split('\n')[0]); }
  await page.close();
}
await browser.close();
