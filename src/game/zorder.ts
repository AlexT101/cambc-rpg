import { Container } from 'pixi.js';
import { patchPixi } from './pixi-internals';

/**
 * Order-preserving zIndex. Pixi rebuilds a render group's whole draw order whenever a child's zIndex changes, though
 * most changes (a unit walking along a row, a projectile between two blades) leave the child where it already sits
 * among its siblings, sorted. Such a change is only stored here: Pixi's sort is stable, so sorting again would give
 * the same array and the same draw order. Patched once on Container's prototype, so every `zIndex =` in the game
 * takes it.
 *
 * The children count as sorted only after Pixi's own sort ran and nothing has disturbed them since: adding a child
 * to a container that doesn't sort, or moving one within its parent, clears that until the next sort.
 *
 * A `mover` may also lag: walking down through grass, a unit passes some blade's root nearly every frame, but the
 * order only shows where the two overlap. So while every sibling a mover would pass has a `fixed` box clear of the
 * mover's own (or draws nothing, at alpha 0), it keeps its place and its true zIndex waits aside; `settleDepths`,
 * each frame before drawing, checks that this still holds and sorts it in where it doesn't. Any sort of its parent
 * sorts it in by its true zIndex first, so the order drawn is always the plain sort's wherever two things overlap.
 *
 * A child that must move is moved where the stable sort would put it, rather than the whole layer sorted again.
 */

/** A box in the parent's space, covering every pixel a child can draw. */
export interface Box { x0: number; y0: number; x1: number; y1: number }

interface Z extends Container {
  _zIndex: number;
  /** A lagging mover's true zIndex (undefined unless lagging). */
  _zTrue?: number;
  /** The children are sorted by zIndex, as this sort left them. */
  _zSorted?: boolean;
}

const proto = Container.prototype as unknown as Z;
const zIndex = Object.getOwnPropertyDescriptor(proto, 'zIndex')!;
const byZ = (a: Z, b: Z) => a._zIndex - b._zIndex;
const fixedBoxes = new WeakMap<Container, Box>();
const movers = new WeakSet<Container>();
/** Lagging movers, with the parent they lag in. */
const lagging = new Map<Z, Z>();

/** Marks a child that never moves and draws only within `box`, so a mover may lag past it. */
export function fixed(child: Container, box: Box) { fixedBoxes.set(child, box); }

/** Lets a child's place lag behind its zIndex past `fixed` siblings it doesn't overlap. */
export function mover(child: Container) { movers.add(child); }

/** A child's drawn box in its parent's space, a pixel wider each way for rasterising, into `out` (a new box if none). */
export function boxOf(c: Container, out: Box = { x0: 0, y0: 0, x1: 0, y1: 0 }): Box {
  const b = c.getLocalBounds();
  c.updateLocalTransform();
  const m = c.localTransform;
  // The corners' extremes: each axis's terms reach theirs independently.
  const xa = m.a * b.minX, xb = m.a * b.maxX, xc = m.c * b.minY, xd = m.c * b.maxY;
  const ya = m.b * b.minX, yb = m.b * b.maxX, yc = m.d * b.minY, yd = m.d * b.maxY;
  out.x0 = m.tx + Math.min(xa, xb) + Math.min(xc, xd) - 1; out.x1 = m.tx + Math.max(xa, xb) + Math.max(xc, xd) + 1;
  out.y0 = m.ty + Math.min(ya, yb) + Math.min(yc, yd) - 1; out.y1 = m.ty + Math.max(ya, yb) + Math.max(yc, yd) + 1;
  return out;
}

/** A child's index in children sorted by zIndex, found by its stored key, or -1. */
function indexOf(children: Z[], child: Z) {
  const z = child._zIndex;
  let lo = 0, hi = children.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (children[m]._zIndex < z) lo = m + 1;
    else hi = m;
  }
  for (let i = lo; i < children.length && children[i]._zIndex === z; i++) if (children[i] === child) return i;
  return -1;
}

/**
 * Whether the child at i may keep its place with true key z: every sibling a stable sort would move it past is fixed
 * and clear of its box.
 */
function mayLag(c: Z[], i: number, z: number): boolean {
  const me = c[i];
  // A mover drawing nothing, a sprite waiting at alpha 0, may be anywhere in the order.
  if (me.alpha <= 0 && !me.filters?.length) return true;
  lagBoxFor = null;
  if (z > me._zIndex) { for (let j = i + 1; j < c.length && c[j]._zIndex < z; j++) if (!clearOf(me, c[j])) return false; }
  else for (let j = i - 1; j >= 0 && c[j]._zIndex > z; j--) if (!clearOf(me, c[j])) return false;
  return true;
}

/** `mayLag`'s mover's box, worked out at most once a call (`lagBoxFor` is the mover it is for, once it is). */
const lagBox: Box = { x0: 0, y0: 0, x1: 0, y1: 0 };
let lagBoxFor: Z | null = null;

/** Whether `mayLag`'s mover `me` may pass sibling `s`: fixed and clear of its box, or drawing nothing. */
function clearOf(me: Z, s: Z): boolean {
  if (s._zTrue !== undefined) return false;
  // Nor does it matter where a sibling drawing nothing is; checked again each frame, as the box is.
  if (s.alpha <= 0 && !s.filters?.length) return true;
  const f = fixedBoxes.get(s);
  if (!f) return false;
  if (lagBoxFor !== me) { boxOf(me, lagBox); lagBoxFor = me; }
  const box = lagBox;
  return f.x1 <= box.x0 || f.x0 >= box.x1 || f.y1 <= box.y0 || f.y0 >= box.y1;
}

/** A parent whose children are sorted, with no sort pending, so its children's places can be read off. */
const settled = (p: Z | null): p is Z => !!p && !!p._zSorted && !p.sortDirty && p.sortableChildren && !p.destroyed;

/**
 * Moves the child at i to where a stable sort by `value` would put it (after equal keys it was before, before those
 * it was after), and has its render group draw the new order.
 */
function place(c: Z[], i: number, value: number) {
  const child = c[i], up = value > child._zIndex;
  child._zIndex = value;
  c.splice(i, 1);
  let lo = up ? i : 0, hi = up ? c.length : i;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (up ? c[m]._zIndex < value : c[m]._zIndex <= value) lo = m + 1;
    else hi = m;
  }
  c.splice(lo, 0, child);
  if (child.parentRenderGroup) child.parentRenderGroup.structureDidChange = true;
}

/** Ends a lag; `sort` puts the child in its place by its true key, else only stores the key. */
function unlag(child: Z, sort: boolean) {
  const z = child._zTrue;
  if (z === undefined) return;
  const p = child.parent as Z | null, i = sort && settled(p) ? indexOf(p.children as Z[], child) : -1;
  child._zTrue = undefined;
  lagging.delete(child);
  if (i >= 0) { place(p!.children as Z[], i, z); return; }
  child._zIndex = z;
  if (sort) child.depthOfChildModified();
}

patchPixi('Container.prototype.zIndex (zorder.ts)', () => Object.defineProperty(proto, 'zIndex', {
  configurable: true,
  enumerable: zIndex.enumerable,
  get(this: Z) { return this._zTrue ?? this._zIndex; },
  set(this: Z, value: number) {
    if (value === (this._zTrue ?? this._zIndex)) return;
    const p = this.parent as Z | null;
    if (settled(p) && !this.parentRenderLayer && value === value) {
      const c = p.children as Z[], i = indexOf(c, this);
      if (i >= 0 && (i === 0 || c[i - 1]._zIndex <= value) && (i === c.length - 1 || c[i + 1]._zIndex >= value)) {
        if (this._zTrue !== undefined) { this._zTrue = undefined; lagging.delete(this); }
        this._zIndex = value;
        return;
      }
      if (i >= 0 && movers.has(this) && mayLag(c, i, value)) {
        this._zTrue = value;
        lagging.set(this, p);
        return;
      }
      // So the layer's thousands needn't be sorted again for one child.
      if (i >= 0) {
        if (this._zTrue !== undefined) { this._zTrue = undefined; lagging.delete(this); }
        place(c, i, value);
        return;
      }
    }
    if (this._zTrue !== undefined) { this._zTrue = undefined; lagging.delete(this); }
    this._zIndex = value;
    this.depthOfChildModified();
  },
}));

/**
 * Each frame before drawing: a lagging mover whose box now meets a sibling it skipped, or that skipped another
 * lagging mover, is sorted in.
 */
export function settleDepths() {
  if (!lagging.size) return;
  for (const [m, p] of lagging) {
    if (m.parent !== p || m.destroyed) { unlag(m, false); continue; }
    if (!settled(p)) continue;
    // Its order is drawn afresh anyway: sorted in for nothing, it has fewer siblings to check from here.
    if ((p.renderGroup ?? p.parentRenderGroup)?.structureDidChange) { unlag(m, true); continue; }
    const c = p.children as Z[], i = indexOf(c, m);
    if (i < 0 || !mayLag(c, i, m._zTrue!)) unlag(m, true);
  }
  // Two lagging movers in one parent stay in the order of their true keys.
  for (const [a, p] of lagging) {
    for (const [b, q] of lagging) {
      if (a === b || p !== q || !settled(p)) continue;
      const ia = indexOf(p.children as Z[], a), ib = indexOf(p.children as Z[], b);
      if ((ia < ib) !== (a._zTrue! < b._zTrue!) && a._zTrue !== b._zTrue) { unlag(a, true); unlag(b, true); break; }
    }
  }
}

/** Forgets every lagging mover, keeping its true key, for a game torn down: the map would otherwise hold its tree. */
export function resetDepths() {
  for (const m of [...lagging.keys()]) unlag(m, false);
}

patchPixi('Container.prototype.sortChildren, addChild, addChildAt, swapChildren, removeChild (zorder.ts)', () => {
  proto.sortChildren = function (this: Z) {
    if (!this.sortDirty) return;
    this.sortDirty = false;
    // Lagging children by their true keys, as the plain sort would place them.
    if (lagging.size) for (const [m, p] of lagging) if (p === this) unlag(m, false);
    (this.children as Z[]).sort(byZ);
    this._zSorted = true;
  };

  // What can leave the children out of order without a sort pending.
  for (const name of ['addChild', 'addChildAt', 'swapChildren'] as const) {
    const f = proto[name] as (...a: unknown[]) => unknown;
    (proto as unknown as Record<string, unknown>)[name] = function (this: Z, ...a: unknown[]) {
      // A lagging child moved elsewhere goes by its true key.
      if (name !== 'swapChildren') { const ch = a[0] as Z; if (ch?._zTrue !== undefined && ch.parent !== this) unlag(ch, false); }
      const r = f.apply(this, a);
      if (this._zSorted && !this.sortDirty) this._zSorted = false;
      return r;
    };
  }
  const removeChild = proto.removeChild as (...a: Container[]) => Container;
  proto.removeChild = function (this: Z, ...a: Container[]) {
    for (const ch of a as Z[]) if (ch._zTrue !== undefined) unlag(ch, false);
    return removeChild.apply(this, a);
  } as typeof proto.removeChild;
});

/**
 * Takes every child of `parent` that is in `gone` out of it in one pass, leaving the rest in their order, as
 * `removeChild` of each would: that searches and splices the children once per child, which on the outdoor layer's
 * thousands adds up. The bookkeeping is Pixi 8.23's `removeChild`'s for each child (and the patch's above), its events
 * given the indices of removing them first to last.
 */
export function removeMany(parent: Container, gone: Set<Container>) {
  for (const ch of gone as Set<Z>) if (ch._zTrue !== undefined) unlag(ch, false);
  const c = parent.children, out: Container[] = [], at: number[] = [];
  let n = 0;
  for (let i = 0; i < c.length; i++) {
    if (gone.has(c[i])) { out.push(c[i]); at.push(i - out.length + 1); }
    else c[n++] = c[i];
  }
  if (!out.length) return;
  c.length = n;
  const group = parent.renderGroup || parent.parentRenderGroup;
  (parent as unknown as { _didViewChangeTick: number })._didViewChangeTick += out.length;
  out.forEach((ch, j) => {
    group?.removeChild(ch);
    ch.parentRenderLayer?.detach(ch);
    ch.parent = null;
    parent.emit('childRemoved', ch, parent, at[j]);
    ch.emit('removed', parent);
  });
}
