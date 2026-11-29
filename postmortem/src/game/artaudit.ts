import type { Atlases } from './atlas';
import { channelPixels } from './combat/visuals';
import { asymmetry, doubles, orphans, pieces, type Raster } from './pixelart';
import { BLUE, MARBLE, NATURAL, paintAmphitheatre, rings, TERRA } from './rooms/amphitheatre';
import { BUILDING, BUILDING_STYLE, ROOM, ROOM_STYLE } from './rooms/coliseum';
import {
  bench, cloche, column, cushion, desk, FACADE, frame, hourglassFrames, P as GALLERY_P, paintFacade, paintGallery, planter, plinth, rope,
  stanchion, W as GALLERY_W,
} from './rooms/gallery';
import { cavePlan, paintCave, paintMouth, rubble, stalagmite } from './rooms/cavern';
import { catStatue, fishStatue } from './rooms/mementos';
import { banner, brazier, canopy, flameFrames, pennantFrames, statue, tablet, torch } from './rooms/props';

/**
 * The art we paint in code, rendered and checked against the rules in `pixelart.ts`: `scripts/art.mjs` runs it in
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
  prop('canopy', canopy(127, 20, 58));
  const frames = (name: string, rs: Raster[]) => {
    const imgs = rs.map(r => r.image());
    out.push({ name, image: imgs[0], checks: { orphans: imgs.reduce((n, img) => n + orphans(img).length, 0) } });
  };
  frames('flame', flameFrames(8, 1));
  frames('torch flame', flameFrames(8, 90, 7, 10));
  frames('pennant', pennantFrames(10, TERRA));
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
  prop('desk', desk());
  prop('bench', bench());
  prop('planter', planter(1));
  prop('stanchion', stanchion());
  prop('rope', rope(41, 3));
  prop('column', column(40));
  prop('frame', frame(20, 20));
  prop('museum tablet', tablet('MUSEUM'));

  // The cave: its painted floor and walls, and the rock standing on them.
  const caveArt = paintCave(cavePlan()), cave = image(caveArt.base), cSpots = orphans(cave);
  const caveFloor = (x: number, y: number) => { const g = caveArt.groundY[y * cave.width + x]; return g >= 0 && !caveArt.height[g * cave.width + x]; };
  out.push({ name: 'cave', image: cave, spots: cSpots, checks: { orphans: cSpots.length, 'floor orphans': orphans(cave, caveFloor).length } });
  prop('stalagmite', stalagmite(25, 40, 52), false);
  prop('small stalagmite', stalagmite(13, 18, 300), false);
  prop('rubble', rubble(90), false);
  prop('cave mouth', paintMouth().body, false);

  // The mementos.
  prop('fish statue', fishStatue().carving.raster());
  // The cat's form is symmetric; its tail, curled round one side, is not.
  prop('cat statue', catStatue(false).carving.raster());
  prop('cat statue tail', catStatue().carving.raster(), false);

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
