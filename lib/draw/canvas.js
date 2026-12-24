/** Shared canvas plumbing for the console's stippled drawings. */

export const RED = '#ff5a47';
export const GREEN = '#6fe07a';

export const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

export const ink = alpha => `rgba(240, 241, 238, ${alpha})`;

export const prefersStill = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Size the backing store to the element; returns CSS width/height and the scale. */
export function fit(canvas) {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const k = Math.max(1.5, Math.min(2, window.devicePixelRatio || 1));
  const width = Math.round(w * k);
  const height = Math.round(h * k);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  return { w, h, k };
}

/** Canvas text ignores CSS inheritance, so read the family the page resolved. */
export const labelFont = canvas => `500 11px ${getComputedStyle(canvas).fontFamily}`;

/**
 * Dots batched by brightness: setting `fillStyle` once per level instead of once
 * per dot is what keeps tens of thousands of them at frame rate.
 */
export class Dots {
  constructor(levels = 10) {
    this.levels = Array.from({ length: levels }, () => []);
  }

  add(x, y, size, alpha) {
    const n = this.levels.length;
    this.levels[Math.max(0, Math.min(n - 1, Math.floor(alpha * n)))].push(x, y, size);
  }

  draw(ctx) {
    const n = this.levels.length;
    this.levels.forEach((level, i) => {
      if (!level.length) return;
      ctx.fillStyle = ink((i + 1) / n);
      for (let j = 0; j < level.length; j += 3) ctx.fillRect(level[j], level[j + 1], level[j + 2], level[j + 2]);
    });
  }
}

/** Keeps labels from printing over each other. Boxes are [x, y, width, height]. */
export class LabelSpace {
  constructor() {
    this.boxes = [];
  }

  free(box) {
    return !this.boxes.some(
      b => box[0] < b[0] + b[2] && box[0] + box[2] > b[0] && box[1] < b[1] + b[3] && box[1] + box[3] > b[1]
    );
  }

  claim(box) {
    if (!this.free(box)) return false;
    this.boxes.push(box);
    return true;
  }
}

/** Repaints a drawing when its element resizes, its options change, or the font arrives. */
export function stillDrawing(canvas, options, paint) {
  let frame = 0;
  let stopped = false;
  const run = () => {
    const size = fit(canvas);
    if (!size.w || !size.h) return;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(size.k, 0, 0, size.k, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    ctx.font = labelFont(canvas);
    paint(ctx, size, options);
  };
  const queue = () => {
    if (stopped) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(run);
  };
  const observer = new ResizeObserver(queue);
  observer.observe(canvas);
  document.fonts?.ready.then(queue);
  return {
    set(patch) {
      Object.assign(options, patch);
      queue();
    },
    stop() {
      stopped = true;
      observer.disconnect();
      cancelAnimationFrame(frame);
    }
  };
}
