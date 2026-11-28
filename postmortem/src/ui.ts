import { ABILITY_ATLAS } from './game/abilities';

const override = Number(new URLSearchParams(location.search).get('ui'));
/** Scales the whole DOM UI together; `?ui=1.5` overrides it for checking. CSS reads it as `--ui`. */
export const UI_SCALE = override > 0 ? override : 1;

/** Ability icons: 32 px scaled, snapped to a whole number of atlas cells so their pixels stay square. */
export const ICON_SIZE = ABILITY_ATLAS.cell * Math.max(1, Math.round((32 * UI_SCALE) / ABILITY_ATLAS.cell));

const root = document.documentElement.style;
root.setProperty('--ui', String(UI_SCALE));
root.setProperty('--icon', `${ICON_SIZE}px`);
