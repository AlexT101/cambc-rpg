import { VERSION, type Container, type GlProgram, type Renderer, type Sprite, type WebGLRenderer } from 'pixi.js';
import { DEV } from '../dev';

/**
 * Where the game reaches past Pixi's public API: the place to look on a Pixi upgrade. Pixi is pinned at exactly
 * `PIXI_PINNED` in package.json; on any other version a dev build warns once (`attachRenderer`), naming all of it.
 *
 * Every patch of Pixi's classes goes through `patchPixi`, called by the feature it serves as its module loads: before
 * Pixi makes a renderer, a batcher or a batchable, as some patched fields are set once, as Pixi makes each object (a
 * batcher's `shader`, a batchable's `batcherName`), and set before the patch would hide it. The private fields read
 * outside the features built on them have typed accessors here, and the reset of the texture units after a lost
 * context is here. What each feature relies on besides its patches is in `RELIED_ON`, by file.
 */

/** The Pixi version every internal below was checked against. */
export const PIXI_PINNED = '8.23.0';

/**
 * What each file relies on besides its patches. `zorder.ts`, `runs.ts`, `sway.ts` and `lift.ts` keep their internals
 * in their own logic; each file's header says more, and README's development notes say how to check them.
 */
const RELIED_ON: Record<string, string> = {
  'pixi-internals.ts': 'GlTextureSystem._boundTextures, _activeTextureLocation, _activateLocation (attachRenderer, activateTextureUnit); '
    + 'a sprite\'s _roundPixels, _gpuData[uid].roundPixels, onViewUpdate (setRoundPixelsField, for foliage.ts); '
    + 'Container._markStructureAsChanged (markStructureChanged, for lift.ts); renderPipes.graphics._adaptor.shader (graphicsBatchProgram, for prewarm.ts)',
  'zorder.ts': '_zIndex; _didViewChangeTick; depthOfChildModified; Pixi sorting only through sortChildren; re-adding a child not setting sortDirty; removeChild\'s bookkeeping (removeMany)',
  'runs.ts': 'collectRenderables calling collectRenderablesSimple (set on the layer itself); a sprite\'s collect (blend push, addRenderable, pop); '
    + 'renderPipes.blendMode (and its _isAdvanced), .batch; Texture._source; the @internal container fields parentRenderLayer, '
    + 'globalDisplayStatus, includeInBuild, isSimple, renderPipeId, didViewUpdate, groupBlendMode; Batcher.break packing a non-quad by packAttributes and packIndex; '
    + 'BatchableSprite._attributeStart, _indexStart, _batcher, _textureId, _batch; _didContainerChangeTick, _didViewChangeTick, _gpuData; '
    + 'scripts/perf/runcheck.ts (dev ?runcheck): renderGroup._buildInstructions, _updateRenderables, renderPipes.batch._batchersByInstructionSet',
  'sway.ts': 'a batch syncing its shader\'s uniforms only on first bind; a batch shader\'s maxTextures (DefaultBatcher._updateMaxTextures); '
    + 'the batch\'s round-pixels vertex field (aTextureIdAndRound.x); batches taking units 0 to limits.maxBatchableTextures - 1',
  'lift.ts': 'a batchable\'s renderable (read by the batcherName patch); a Batcher subclass registered as an extension, its shader and name; '
    + 'BatcherPipe making batchers with limits.maxBatchableTextures; the same first-bind sync and maxTextures as sway.ts',
  'prewarm.ts': 'Pixi\'s program sources and attribute bindings (programs.json is keyed by Pixi\'s version)',
  'fog.ts': 'UNPACK_ALIGNMENT set to 1 behind Pixi, which sets it only for compressed textures',
  'landsheet.ts': 'TilingSprite._tileTransform',
  'rooms/night.ts': 'the GL state\'s blendModesMap, given a blend Pixi lacks (dst-over)',
};

const patches: string[] = [];

/**
 * Installs a patch of Pixi's classes (`install`, run now), recorded as `what` for the upgrade warning. Call it at a
 * module's top level, so it is in before Pixi makes anything.
 */
export function patchPixi(what: string, install: () => void) {
  patches.push(what);
  install();
}

let warned = false;

/** Once the renderer is made: on a Pixi other than the pinned one, a dev build warns once; and the units' reset below. */
export function attachRenderer(renderer: Renderer) {
  if (DEV && !warned && (VERSION as string) !== PIXI_PINNED) {
    warned = true;
    console.warn(`Pixi ${VERSION}, not ${PIXI_PINNED}: re-check the game's use of its internals (src/game/pixi-internals.ts).\n`
      + `Patched: ${patches.join('; ')}.\n`
      + Object.entries(RELIED_ON).map(([file, what]) => `${file}: ${what}.`).join('\n'));
  }
  // A context back from being lost: Pixi binds an empty texture to units 0-15 and forgets what they held, but keeps
  // its record of units 16-31 (used where a GPU batches 32 textures), so it would skip binding a texture it takes to
  // be there still and the batch would sample nothing. Nor does it forget which unit it last made active, though the
  // new context's is unit 0, so a bind to the unit it took to be active would land on unit 0. Both are cleared
  // before anything draws again. Not by `resetState`, which also marks every unit as maybe holding an integer
  // texture, so the next batch would bind the empty texture over the grass's parameters (`sway.ts`) for a frame.
  const textures = (renderer as WebGLRenderer).texture as unknown as { _boundTextures?: unknown[]; _activeTextureLocation: number };
  renderer.runners.contextChange.add({ contextChange: () => { textures._boundTextures?.fill(null); textures._activeTextureLocation = -1; } });
}

/** Makes `unit` the active texture unit, as Pixi's texture system does, keeping its record of which is active. */
export function activateTextureUnit(renderer: WebGLRenderer, unit: number) {
  (renderer.texture as unknown as { _activateLocation(n: number): void })._activateLocation(unit);
}

/**
 * Sets a sprite's per-vertex round-pixels field (0 or 1 to Pixi; `sway.ts` puts a blade's id there), in the sprite and
 * in its batchable for `renderer` if packed, which is packed again at the next frame.
 */
export function setRoundPixelsField(sprite: Sprite, renderer: Renderer, value: number) {
  const s = sprite as unknown as { _roundPixels: number; _gpuData: Record<number, { roundPixels: number } | undefined>; onViewUpdate(): void };
  s._roundPixels = value;
  const packed = s._gpuData[renderer.uid];
  if (packed) packed.roundPixels = value;
  s.onViewUpdate();
}

/** Has `c`'s render group collect it again, as setting a filter does. */
export function markStructureChanged(c: Container) {
  (c as unknown as { _markStructureAsChanged(): void })._markStructureAsChanged();
}

/** The graphics pipe's batch program, which its adaptor makes when the context is made. */
export const graphicsBatchProgram = (renderer: Renderer): GlProgram | undefined =>
  (renderer.renderPipes as unknown as { graphics?: { _adaptor?: { shader?: { glProgram?: GlProgram } } } }).graphics?._adaptor?.shader?.glProgram;
