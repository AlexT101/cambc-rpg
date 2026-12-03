import { Graphics } from 'pixi.js';

/**
 * A circular wipe for changing levels: everything outside a circle round a point is covered, its edge stepped on
 * a grid of `px` screen pixels (the world's art pixels), so it closes and opens as pixel art.
 */
export class Iris {
  readonly view = new Graphics();

  constructor(private color: number) { this.view.visible = false; }

  /** Covers all but a circle of `radius` screen pixels round (cx, cy); a radius past the corners hides the iris. */
  draw(width: number, height: number, cx: number, cy: number, radius: number, px: number) {
    const g = this.view;
    const far = Math.hypot(Math.max(cx, width - cx), Math.max(cy, height - cy));
    g.clear();
    g.visible = radius < far;
    if (!g.visible) return;
    px = Math.max(1, Math.round(px));
    // Rows of whole art pixels, laid from the circle's centre so the shape is symmetric.
    const oy = cy - Math.ceil(cy / px) * px;
    for (let y = oy; y < height; y += px) {
      const dy = Math.abs(y + px / 2 - cy);
      if (dy >= radius) { g.rect(0, y, width, px); continue; }
      const half = Math.round(Math.sqrt(radius * radius - dy * dy) / px) * px;
      g.rect(0, y, Math.max(0, cx - half), px);
      g.rect(cx + half, y, Math.max(0, width - cx - half), px);
    }
    g.fill(this.color);
  }
}
