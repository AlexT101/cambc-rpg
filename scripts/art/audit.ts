import type { Atlases } from '../../src/game/atlas';
import { channelPixels } from '../../src/game/combat/visuals';
import { asymmetry, doubles, orphans, pieces, Raster } from '../../src/game/pixelart';
import { BLUE, BRONZE, MARBLE, NATURAL, paintAmphitheatre, rings, TERRA } from '../../src/game/rooms/amphitheatre';
import { BUILDING, BUILDING_STYLE, ROOM, ROOM_STYLE } from '../../src/game/rooms/coliseum';
import {
  bench, cloche, column, cushion, desk, FACADE, frame, hourglassFrames, manual, P as GALLERY_P, weaponTrophy, paintFacade, paintGallery, planter, plinth, rope,
  stanchion, W as GALLERY_W,
} from '../../src/game/rooms/gallery';
import { cavePlan, paintCave, paintMouth, rubble, stalagmite } from '../../src/game/rooms/cavern';
import { catStatue, fishStatue } from '../../src/game/rooms/mementos';
import { banner, brazier, canopy, flameFrames, pennantFrames, statue, tablet, torch } from '../../src/game/rooms/props';
import { OTHER_LINES, signpost } from '../../src/game/rooms/signpost';
import { tome } from '../../src/game/rooms/tome';
import { brainFrames, gearFrames as vatGearFrames, paintVat } from '../../src/game/rooms/brainvat';
import { barrel as pitBarrel, CONCRETE, crate as pitCrate, etchedArrow, hatchArt, lantern, paintPit, slateBoard, spotHousing } from '../../src/game/rooms/pit';
import { paintChamber, P as WAR_P, W as WAR_W } from '../../src/game/rooms/chamber';
import { guideLabel, KEEP, paintKeep, pieceArt, plate, scrollEnd, sign, tag } from '../../src/game/rooms/warroom';
import {
  barrel, books, bottle, carboy, conicalFlask, consoleLamp, crate, cylinder, dialNeedles, fireGrate, GEM, gearFrames, gasCylinder, governorFrames,
  GREEN, hangingLamp, IRON, lampBulb, LEVER, leverFrames, machine, MACHINE, needleFrames, orbLit, retort, roundFlask, specimenJar, teslaCoil, testTubes, AMBER, VIOLET,
} from '../../src/game/rooms/apparatus';
import { GOLD } from '../../src/game/rooms/amphitheatre';
import { CW as LAB_W, paintLab } from '../../src/game/rooms/laboratory';
import { paintHouse } from '../../src/game/rooms/labhouse';
import { icon } from '../../src/game/table/icons';
import { TEAMS } from '../../src/game/hall/teams';
import { bannerCloth, bannerRod, crossRod, SILVER, standardCloth } from '../../src/game/rooms/banners';
import { plinth as hallPlinth, standingBrazier, torchere } from '../../src/game/rooms/hall';
import { AX as HALL_AX, paintHall } from '../../src/game/rooms/hallart';
import { markerArt } from '../../src/game/marker';
import {
  canvasBack, chartSheet, easelBack, easelClamp, easelLedge, giltFrame, hearthFire, lectern, paintStudio, plaque as studioPlaque,
  rosette,
} from '../../src/game/rooms/studio';
import { paintStudioHouse } from '../../src/game/rooms/studiohouse';
import {
  armchair, brushJar, candle, canvasFront, cat, curtains, fern, hungPlant, logBasket, monstera, plantStand, readingLamp, sideTable,
  snakePlant, spiderPlant, succulent, taboret, worktable,
} from '../../src/game/rooms/studio-props';
import { bound, COATS } from '../../src/game/strays-art';
import { Board } from '../../src/game/workshop/board';
import { paintGarage } from '../../src/game/rooms/garage';
import { heads as garageHeads } from '../../src/game/rooms/garage-heads';
import { paintGarageHouse } from '../../src/game/rooms/garagehouse';
import { paintHall as paintArcadeHall } from '../../src/game/rooms/arcade-art';
import * as A from '../../src/game/rooms/arcade-props';
import { UPRIGHTS } from '../../src/game/rooms/arcade-layout';
import { paintArcadeHouse } from '../../src/game/rooms/arcadehouse';
import { CORE, paintCore } from '../../src/game/rooms/core';
import * as G from '../../src/game/rooms/garage-props';
import { generateWorld } from '../../src/game/world';
import { paintPond, pondPieces } from '../../src/game/rooms/pond-art';

/**
 * The art we paint in code, rendered and checked against the rules in `pixelart.ts`: `scripts/art/art.mjs` runs it in
 * the dev server, writes each piece out and prints the checks. Every count should be 0 but `orphans`, which counts
 * single pixels: a few are details (a star's tip, a crack's end), many mean noise.
 */
export interface Piece { name: string; image: ImageData; checks: Record<string, number>; spots?: [number, number][] }

const image = (c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
const natural = new Set(NATURAL());
const made = (_x: number, _y: number, c: number) => !natural.has(c);

export function auditArt(atlases: Atlases): Piece[] {
  const out: Piece[] = [];
  const room = paintAmphitheatre(ROOM, ROOM_STYLE), roomFlat = paintAmphitheatre(ROOM, ROOM_STYLE, true);
  const P = ROOM.P, AX = ROOM.cx * P, AY = ROOM.cy * P, R0 = rings(ROOM).R0;
  // The floor clear of the near podium wall in front of it, whose mirror image is clear too.
  const floor = (x: number, y: number) => Math.hypot((x + 0.5 - AX) / P, (y + 0.5 - AY) / (P * ROOM.k)) < R0 - 1.6;
  const base = image(room.base), flat = image(roomFlat.base), spots = orphans(base, (x, y) => made(x, y, colourOf(base, x, y)));
  out.push({
    name: 'room', image: base, spots, checks: {
      orphans: spots.length,
      'floor orphans': orphans(base, floor).length,
      // The floor's pattern turned half round its middle; its plan mirrored east to west.
      'floor asymmetry': asymmetry(flat, AX, { axisY: AY, region: floor }),
      'plan asymmetry': asymmetry(flat, AX, { shape: true, region: made }),
      'line doubles': doubles(flat, MARBLE[5]),
    },
  });
  const bridge = image(room.bridge);
  out.push({ name: 'arch', image: bridge, checks: { orphans: orphans(bridge).length, asymmetry: asymmetry(image(roomFlat.bridge), AX, { shape: true }) } });
  const building = paintAmphitheatre(BUILDING, BUILDING_STYLE), bFlat = image(paintAmphitheatre(BUILDING, BUILDING_STYLE, true).base), b = image(building.base);
  const bSpots = orphans(b, (x, y) => made(x, y, colourOf(b, x, y)));
  out.push({ name: 'building', image: b, spots: bSpots, checks: { orphans: bSpots.length, 'plan asymmetry': asymmetry(bFlat, BUILDING.cx * BUILDING.P, { shape: true, region: made }) } });

  /** A prop symmetric in form about its middle. */
  const prop = (name: string, r: Raster, symmetric = true) => {
    const img = r.image(), spots = orphans(img);
    out.push({ name, image: img, spots, checks: { orphans: spots.length, ...(symmetric ? { asymmetry: asymmetry(img, r.w / 2, { shape: true }) } : {}) } });
  };
  prop('brazier', brazier());
  prop('torch', torch(9, false));
  prop('sconce', torch(8, true), false);
  prop('banner', banner(BLUE));
  prop('tablet', tablet('PANTHEON'));
  prop('signpost', signpost(), false);
  prop('signpost-esc', signpost(OTHER_LINES), false);
  prop('canopy', canopy(127, 20, 58));
  const frames = (name: string, rs: Raster[]) => {
    const imgs = rs.map(r => r.image());
    out.push({ name, image: imgs[0], spots: orphans(imgs[0]), checks: { orphans: imgs.reduce((n, img) => n + orphans(img).length, 0) } });
  };
  frames('flame', flameFrames(8, 1));
  frames('torch flame', flameFrames(8, 90, 7, 10));
  frames('pennant', pennantFrames(10, TERRA));
  frames('tome', [0, 1, 2].flatMap(lift => [-1, 0, 1].map(sway => tome(lift, sway))));
  prop('brain vat', paintVat(true).body);
  frames('machine brain', brainFrames().frames);
  frames('brain gear', vatGearFrames());
  for (const hero of ['prism', 'varg']) prop(`statue ${hero}`, statue(atlases.sprite('characters', hero, 0), 0.7).raster, false);

  // The museum: its rooms' plan mirrored about the nave, its front about the door, and its furniture.
  const museum = image(paintGallery().base), museumFlat = image(paintGallery(true).base), mSpots = orphans(museum, (x, y) => made(x, y, colourOf(museum, x, y)));
  out.push({ name: 'museum', image: museum, spots: mSpots, checks: { orphans: mSpots.length, 'plan asymmetry': asymmetry(museumFlat, (GALLERY_W / 2) * GALLERY_P, { shape: true, region: made }) } });
  const front = paintFacade().body.image(), fSpots = orphans(front);
  out.push({ name: 'museum front', image: front, spots: fSpots, checks: { orphans: fSpots.length, asymmetry: asymmetry(paintFacade(true).body.image(), FACADE.w / 2, { shape: true }) } });
  prop('plinth', plinth(23, 11, 16).raster);
  prop('low plinth', plinth(27, 13, 8).raster);
  prop('cloche', cloche());
  prop('cushion', cushion());
  frames('hourglass', hourglassFrames());
  prop('manual', manual(), false);
  prop('weapon trophy', weaponTrophy(), false);
  prop('transceiver', G.transceiver().r, false);
  prop('desk', desk());
  prop('bench', bench());
  prop('planter', planter(1));
  prop('stanchion', stanchion());
  prop('rope', rope(41, 3));
  prop('column', column(40));
  prop('frame', frame(20, 20));
  prop('museum tablet', tablet('MUSEUM'));

  // The war room: its hall mirrored about the table's middle (all but the rack and the stand), its keep outside about
  // the door, and the pieces painted for its table.
  const war = image(paintChamber().base), warFlat = image(paintChamber(true).base), wSpots = orphans(war);
  const middle = (x: number) => x >= 125 && x < WAR_W * WAR_P - 125;
  out.push({ name: 'war room', image: war, spots: wSpots, checks: { orphans: wSpots.length, 'plan asymmetry': asymmetry(warFlat, (WAR_W * WAR_P) / 2, { shape: true, region: x => middle(x) }) } });
  const keep = paintKeep().body.image(), kSpots = orphans(keep);
  out.push({ name: 'war room keep', image: keep, spots: kSpots, checks: { orphans: kSpots.length, asymmetry: asymmetry(paintKeep(true).body.image(), KEEP.w / 2, { shape: true }) } });
  prop('sign', sign(), false);
  prop('guide label', guideLabel('SELECT A MAP'), false);
  prop('scroll end', scrollEnd(), false);
  prop('map tag', tag(0x5e6f25));
  for (const piece of ['wall', 'hole', 'bush', 'spawn', 'erase', 'clear']) prop(`table ${piece}`, pieceArt(piece), false);
  prop('plate', plate(21, true));
  // The map's miniatures, every cell size and variant in a row on the table's baize (so the outline shows).
  for (const kind of ['gem_cluster', 'gold_cluster', 'monolith', 'golem', 'wolf', 'elk', 'altar']) {
    const icons = [5, 6, 7, 8, 9, 10].flatMap(c => [0, 1, 2, 3].map(v => icon(kind, c, v)));
    const sheet = new Raster(icons.length * 16, 18);
    icons.forEach((ic, i) => {
      for (let y = 0; y < 18; y++) for (let x = 0; x < 16; x++) sheet.set(i * 16 + x, y, 0x24352b);
      for (let y = 0; y < ic.h; y++) for (let x = 0; x < ic.w; x++) { const c = ic.px[y * ic.w + x]; if (c >= 0) sheet.set(i * 16 + 8 - ic.ax + x, 16 - ic.ay + y, c); }
    });
    frames(`mini ${kind.replace('_', ' ')}`, [sheet]);
  }

  // The cave: its painted floor and walls, and the rock standing on them.
  const caveArt = paintCave(cavePlan()), cave = image(caveArt.base), cSpots = orphans(cave);
  const caveFloor = (x: number, y: number) => { const g = caveArt.groundY[y * cave.width + x]; return g >= 0 && !caveArt.height[g * cave.width + x]; };
  out.push({ name: 'cave', image: cave, spots: cSpots, checks: { orphans: cSpots.length, 'floor orphans': orphans(cave, caveFloor).length } });
  prop('stalagmite', stalagmite(25, 40, 52), false);
  prop('small stalagmite', stalagmite(13, 18, 300), false);
  prop('rubble', rubble(90), false);
  prop('cave mouth', paintMouth().body, false);

  // The lab: its cellar's plan mirrored about the machine (bar the table and stand, west only), its house outside, the
  // machine and its moving parts, and the glassware and stock round it.
  const lab = image(paintLab().base), labFlat = image(paintLab(true).base), lSpots = orphans(lab);
  const labMiddle = (x: number, y: number) => (x >= 125 && x < LAB_W - 125) || y < 125;
  out.push({ name: 'lab', image: lab, spots: lSpots, checks: { orphans: lSpots.length, 'plan asymmetry': asymmetry(labFlat, LAB_W / 2, { shape: true, region: labMiddle }) } });
  const house = paintHouse().body.image(), hSpots = orphans(house);
  out.push({ name: 'lab house', image: house, spots: hSpots, checks: { orphans: hSpots.length } });
  prop('machine', machine().body, false);
  const [bigGear, smallGear] = MACHINE.gears, big = gearFrames(bigGear, 12, BRONZE), small = gearFrames(smallGear, 12, GOLD);
  frames('big gear', big);
  frames('small gear', small);
  {
    // The pair as the machine carries them, frame by frame through the big gear's period: `overlaps` counts pixels
    // both cover (their teeth clashing), which meshed teeth never do.
    const x0 = Math.min(...MACHINE.gears.map(g => g.x - (g.d - 1) / 2)), y0 = Math.min(...MACHINE.gears.map(g => g.y - (g.d - 1) / 2));
    const w = Math.max(...MACHINE.gears.map(g => g.x + (g.d + 1) / 2)) - x0, h = Math.max(...MACHINE.gears.map(g => g.y + (g.d + 1) / 2)) - y0;
    const cols = 6, sheet = new Raster(cols * (w + 2), Math.ceil(big.length / cols) * (h + 2));
    let overlaps = 0;
    big.forEach((_, k) => {
      const ox = (k % cols) * (w + 2), oy = Math.floor(k / cols) * (h + 2), cover = new Uint8Array(w * h);
      for (const [g, r] of [[bigGear, big[k % big.length]], [smallGear, small[k % small.length]]] as const) {
        const gx = g.x - (g.d - 1) / 2 - x0, gy = g.y - (g.d - 1) / 2 - y0;
        for (let y = 0; y < g.d; y++) for (let x = 0; x < g.d; x++) {
          const col = r.get(x, y);
          if (col < 0) continue;
          if (cover[(gy + y) * w + gx + x]++) overlaps++;
          sheet.set(ox + gx + x, oy + gy + y, col);
        }
      }
    });
    out.push({ name: 'gear mesh', image: sheet.image(), checks: { overlaps } });
  }
  frames('needle', needleFrames(61));
  {
    // Every frame side by side; each frame's arm a gapless line lit along its top and its knob whole.
    const rs = leverFrames(), imgs = rs.map(r => r.image()), sheet = new Raster(rs.length * (LEVER.w + 1), LEVER.h);
    rs.forEach((r, k) => { for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) if (r.get(x, y) >= 0) sheet.set(k * (LEVER.w + 1) + x, y, r.get(x, y)); });
    const knob = (img: ImageData) => { let n = 0; for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) if (TERRA.includes(colourOf(img, x, y))) n++; return n; };
    const sum = (f: (img: ImageData) => number) => imgs.reduce((n, img) => n + f(img), 0);
    const img = sheet.image(), spots = orphans(img);
    out.push({ name: 'lever', image: img, spots, checks: {
      orphans: spots.length,
      'line doubles': sum(i => doubles(i, IRON[1]) + doubles(i, IRON[4])),
      'line gaps': sum(i => pieces(i, IRON[1]) - 1 + pieces(i, IRON[4]) - 1),
      'knobs cut': imgs.filter(i => knob(i) !== knob(imgs[0])).length,
    } });
  }
  frames('governor', governorFrames().flat());
  frames('dial needle', dialNeedles(31));
  prop('fire grate', fireGrate());
  prop('orb', orbLit(), false);
  for (const c of ['amber', 'green', 'red'] as const) prop(`console lamp ${c}`, consoleLamp(c));
  for (const c of ['pass', 'fail', 'off'] as const) prop(`bulb ${c}`, lampBulb(c));
  prop('tesla coil', teslaCoil());
  prop('hanging lamp', hangingLamp().r);
  prop('crate', crate(1), false);
  prop('barrel', barrel(), false);
  prop('carboy', carboy(GREEN).r, false);
  prop('gas cylinder', gasCylinder(VIOLET), false);
  prop('round flask', roundFlask(GEM, 0.6).r, false);
  prop('conical flask', conicalFlask(AMBER, 0.5).r, false);
  prop('cylinder', cylinder(GREEN, 0.7).r, false);
  prop('specimen jar', specimenJar(GREEN, 7).r, false);
  prop('bottle', bottle(GREEN, 1), false);
  prop('test tubes', testTubes([GEM, GREEN, AMBER, VIOLET]).r, false);
  prop('retort', retort(GREEN).r, false);
  prop('books', books(), false);
  // The hall of banners: its plan mirrored about the nave; every team's banner, symmetric in form (light, divisions
  // and some charges have a handedness); its rods and furniture.
  const hall = image(paintHall().base), hallSpots = orphans(hall);
  out.push({ name: 'hall', image: hall, spots: hallSpots, checks: { orphans: hallSpots.length, 'plan asymmetry': asymmetry(image(paintHall(true).base), HALL_AX, { shape: true }) } });
  for (const t of TEAMS) prop(`banner ${t.name}`, bannerCloth(t));
  // The standard's form is symmetric; its lion, as the logo, is not.
  prop('standard', standardCloth());
  prop('banner rod', bannerRod(TEAMS[1], 40, false), false);
  prop('cross rod', crossRod(81));
  prop('silver rod', crossRod(60, SILVER));
  prop('hall plinth', hallPlinth(40, BRONZE));
  prop('standing brazier', standingBrazier(26));
  prop('torchere', torchere(24));
  prop('marker', markerArt('down'));
  prop('marker up', markerArt('up'));

  // The mementos.
  prop('fish statue', fishStatue().carving.raster());
  // The cat's form is symmetric; its tail, curled round one side, is not.
  prop('cat statue', catStatue(false).carving.raster());
  prop('cat statue tail', catStatue().carving.raster(), false);

  // The fight pit: its painted floor and walls, the fences standing on them, its props, and the hatch outside.
  const pitArt = paintPit(), pit = image(pitArt.base), pSpots = orphans(pit);
  out.push({ name: 'fight pit', image: pit, spots: pSpots, checks: { orphans: pSpots.length } });
  pitArt.uprights.slice(0, 1).concat(pitArt.uprights.slice(-1)).forEach((u, n) => prop(n ? 'pit barrier' : 'pit fence', u.raster, false));
  prop('pit crate', pitCrate(46, 9, 15, 3), false);
  prop('pit barrel', pitBarrel(15, 20), false);
  prop('pit lantern', lantern(4));
  prop('spot housing', spotHousing(16, 0).raster);
  prop('spot housing tipped', spotHousing(26, 1).raster, false);
  prop('slate', slateBoard(40, 26, 9), false);
  prop('cellar hatch', hatchArt().body, false);
  {
    // The groove is one piece, symmetric about its shaft (turned a quarter, so the mirror check runs across it); its lit
    // lip, on the north side only, lines one pixel wide.
    const arrow = etchedArrow(), img = arrow.image(), turned = new Raster(arrow.h, arrow.w), spots = orphans(img);
    for (let y = 0; y < arrow.h; y++) for (let x = 0; x < arrow.w; x++) if (arrow.get(x, y) === CONCRETE[1]) turned.set(y, x, CONCRETE[1]);
    out.push({
      name: 'pit floor arrow', image: img, spots,
      checks: {
        orphans: spots.length, asymmetry: asymmetry(turned.image(), turned.w / 2, { shape: true }),
        'line doubles': doubles(img, CONCRETE[5]), gaps: pieces(img, CONCRETE[1]) - 1,
      },
    });
  }

  // The workshop: its studio (no box, so no mirror check), its house outside, the easel and the furniture, the
  // plants, the fire, the sign.
  const studio = image(paintStudio().base), sSpots = orphans(studio);
  out.push({ name: 'workshop', image: studio, spots: sSpots, checks: { orphans: sSpots.length } });
  const studioHouse = paintStudioHouse().body.image(), shSpots = orphans(studioHouse);
  out.push({ name: 'workshop house', image: studioHouse, spots: shSpots, checks: { orphans: shSpots.length } });
  prop('easel', easelBack());
  prop('easel ledge', easelLedge(65), false);
  prop('easel clamp', easelClamp(), false);
  for (const b of ['ladder', 'paradigms', 'designed'] as const) prop(`lectern ${b}`, lectern(b), false);
  prop('worktable', worktable().r, false);
  prop('brush jar', brushJar(1), false);
  prop('taboret', taboret().r, false);
  prop('plant stand', plantStand(24).r, false);
  prop('monstera', monstera(3, 0.6), false);
  prop('fern', fern(2), false);
  prop('snake plant', snakePlant(8), false);
  prop('spider plant', spiderPlant(1), false);
  ([0, 1, 2] as const).forEach(k => prop(`succulent ${k}`, succulent(k), false));
  for (const k of ['spider', 'fern', 'pothos'] as const) prop(`hanging ${k}`, hungPlant(k, 4, 30).r, false);
  prop('canvas back', canvasBack(44, 52));
  prop('canvas front', canvasFront(30, 24, 2), false);
  prop('reading lamp', readingLamp().r);
  prop('candle', candle(11).r, false);
  prop('log basket', logBasket().r, false);
  hearthFire(8).slice(0, 2).forEach((r, n) => prop(`hearth fire ${n}`, r, false));
  prop('armchair', armchair().r, false);
  prop('side table', sideTable().r, false);
  prop('sleeping cat', cat(0, 0), false);
  for (const [n, c] of Object.entries(COATS)) for (const pose of ['gather', 'stretch'] as const) prop(`${n} stray ${pose}`, bound(pose, c), false);
  prop('curtains', curtains(0), false);
  prop('rosette', rosette(), false);
  prop('studio plaque', studioPlaque());
  prop('gilt frame', giltFrame(30, 30));
  prop('chart', chartSheet([1.34, 0.27, 0.91, 0.15, 0.47, -0.1, 0.37, -0.04], 12, true), false);

  // The garage: the room (no box, so no mirror check), its house outside, the furniture and what stands on it, the
  // engine, the heads on the bench.
  const garage = image(paintGarage().base), gSpots = orphans(garage);
  out.push({ name: 'garage', image: garage, spots: gSpots, checks: { orphans: gSpots.length } });
  const garageHouse = paintGarageHouse().body.image(), ghSpots = orphans(garageHouse);
  out.push({ name: 'garage house', image: garageHouse, spots: ghSpots, checks: { orphans: ghSpots.length } });
  // The Core outside: symmetric in form about its doorway, the light aside.
  const core = paintCore().body.image(), coreSpots = orphans(core);
  out.push({ name: 'core', image: core, spots: coreSpots, checks: { orphans: coreSpots.length, 'plan asymmetry': asymmetry(paintCore(true).body.image(), CORE.w / 2, { shape: true }) } });
  prop('radio desk', G.radioDesk().r, false);
  prop('workbench', G.workbench().r, false);
  prop('terminal desk', G.terminalDesk().r, false);
  prop('crt', G.monitor(19, 16, 11, 0).piece.r, false);
  prop('desktop case', G.desktopCase(0).r, false);
  prop('keyboard', G.keyboard(0), false);
  prop('radio', G.radio().r, false);
  prop('microphone', G.microphone(), false);
  prop('headphones', G.headphones(), false);
  prop('logbook', G.logbook(), false);
  prop('server rack', G.serverRack().piece.r, false);
  prop('engine', G.engine().r, false);
  prop('tool chest', G.toolChest().r, false);
  prop('drum', G.drum(BLUE, 47).r, false);
  prop('fridge', G.fridge().r, false);
  prop('pizza box', G.pizzaBox(), false);
  prop('tyres', G.tyres().r, false);
  prop('bin', G.bin().r, false);
  prop('jerrycan', G.jerrycan().r, false);
  prop('crane', G.crane(52, 20, 40).r, false);
  prop('office chair', G.officeChair(), false);
  prop('broom', G.broom(), false);
  prop('pendant', G.pendant().r);
  prop('fixture', G.fixture().r);
  prop('boxes', G.boxes(), false);
  prop('mug', G.mug(BLUE), false);
  prop('can', G.can(BLUE), false);
  for (const h of garageHeads()) prop(`head ${h.name}`, h.r, false);

  // The arcade: the hall (no box, so no mirror check), its house outside, the cabinets, the desk, the sign and the
  // board.
  const arcade = image(paintArcadeHall().base), aSpots = orphans(arcade);
  out.push({ name: 'arcade', image: arcade, spots: aSpots, checks: { orphans: aSpots.length } });
  const arcadeHouse = paintArcadeHouse().body.image(), ahSpots = orphans(arcadeHouse);
  out.push({ name: 'arcade house', image: arcadeHouse, spots: ahSpots, checks: { orphans: ahSpots.length } });
  for (const u of UPRIGHTS) prop(`cabinet ${u.id}`, A.cabinet({ body: u.body, trim: u.trim, h: u.h, marquee: u.marquee(), ball: u.ball, buttons: u.buttons }).piece.r, false);
  prop('arcade desk', A.desk().r, false);
  prop('arcade bell', A.bell(), false);
  prop('neon', A.neon().on);
  prop('scoreboard', A.board().r);
  {
    const board = new Board();
    board.show(['CHOOSING SPEC…', '49×39 ROTATIONAL'], 'amber', 0);
    board.update(10);
    out.push({ name: 'sign', image: image(board.canvas), checks: {} });
  }

  {
    // The koi pond as the world lays it out: its water and banks, the pads over it, and its reeds.
    const pond = generateWorld().entities.find(e => e.pond)!.pond!, { base, over, reeds } = pondPieces(paintPond(pond));
    const bSpots = orphans(base), oSpots = orphans(over);
    out.push({ name: 'pond', image: base, spots: bSpots, checks: { orphans: bSpots.length } });
    out.push({ name: 'pond pads', image: over, spots: oSpots, checks: { orphans: oSpots.length } });
    frames('pond reeds', reeds);
  }

  const ring = channelPixels(0.4), img = new ImageData(ring.w, ring.h);
  for (const [px, c] of [...ring.dim.map(p => [p, 0x555555] as const), ...ring.lit.map(p => [p, 0xffffff] as const)]) {
    const i = ((px[1] + ring.h / 2) * ring.w + px[0] + ring.w / 2) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = c & 255; img.data[i + 3] = 255;
  }
  const whole = new ImageData(new Uint8ClampedArray(img.data.map((v, i) => (i % 4 === 3 ? v : v ? 255 : 0))), ring.w, ring.h);
  out.push({ name: 'channel ring', image: img, checks: { gaps: pieces(whole, 0xffffff) - 1, asymmetry: asymmetry(img, ring.w / 2, { shape: true }) } });
  return out;
}

function colourOf(img: ImageData, x: number, y: number) {
  const i = (y * img.width + x) * 4;
  return img.data[i + 3] ? (img.data[i] << 16) | (img.data[i + 1] << 8) | img.data[i + 2] : -1;
}
