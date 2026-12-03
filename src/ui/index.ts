import { isWebGLSupported } from 'pixi.js';
import { ABILITY_ATLAS } from '../game/abilities';

const override = Number(new URLSearchParams(location.search).get('ui'));
/** Scales the whole DOM UI together; `?ui=1.5` overrides it for checking. CSS reads it as `--ui`. */
export const UI_SCALE = override > 0 ? override : 1;

/** Ability icons: 32 px scaled, snapped to a whole number of atlas cells so their pixels stay square. */
export const ICON_SIZE = ABILITY_ATLAS.cell * Math.max(1, Math.round((32 * UI_SCALE) / ABILITY_ATLAS.cell));

const root = document.documentElement.style;
root.setProperty('--ui', String(UI_SCALE));
root.setProperty('--icon', `${ICON_SIZE}px`);

/** A device with only a touch screen (no mouse or trackpad): the game needs a keyboard and mouse, so it shows a backdrop. */
export const TOUCH_ONLY = matchMedia('(hover: none) and (pointer: coarse)').matches;

/**
 * The browser can't give the game WebGL (turned off, or a blocked GPU): the fog, grass, light and lift are WebGL shaders,
 * so Pixi's fallbacks would draw a broken world (WebGPU skips them) or fail to start (its canvas renderer). The page
 * shows `NoWebGL` instead of the game. Pixi's own check, whose result Pixi's init reuses rather than testing again.
 */
export const NO_WEBGL = !isWebGLSupported();
