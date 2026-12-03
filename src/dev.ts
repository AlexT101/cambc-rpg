/**
 * Testing features: the F (fog) and P (freeze bosses) keys, the URL options that skip or change play (`?at=`,
 * `?room=`, `?fight=`, `?fog=0`, `?boss=0`, `?seed=`, `?theme=`, `?rebake`, `?res=`, `?save=`, and the fights'
 * difficulty knobs `?dmg=` and `?lock=`), and `window.game`, which `shot.mjs`, `bake.mjs` and `art.mjs` drive. On in
 * the dev server, off in a build: replace with `true` or `false` to override.
 */
export const DEV: boolean = import.meta.env.DEV;
