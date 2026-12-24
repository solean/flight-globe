import { Dots, ink, stillDrawing } from './canvas.js';

const PAD = 34;
const MIN_WIDTH = 52;
const RIBS = 26;

/** One hump per leg; width and height both grow with the distance flown. */
export function createLegs(canvas, options) {
  return stillDrawing(canvas, options, paint);
}

function paint(ctx, { w, h }, { legs }) {
  if (!legs.length) return;
  const total = legs.reduce((sum, leg) => sum + leg.distanceKm, 0) || 1;
  const longest = Math.max(1, ...legs.map(leg => leg.distanceKm));
  const span = w - PAD * 2;
  const minimum = Math.min(MIN_WIDTH, span / legs.length);
  const flexible = span - minimum * legs.length;
  const base = h - 46;
  const headroom = h > 200 ? 66 : 30;
  let left = PAD;

  const tick = x => {
    ctx.strokeStyle = ink(0.35);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 0.5, base + 2);
    ctx.lineTo(x + 0.5, base + 12);
    ctx.stroke();
  };

  legs.forEach((leg, n) => {
    const width = minimum + (flexible * leg.distanceKm) / total;
    const height = (base - headroom) * (0.12 + (0.88 * leg.distanceKm) / longest);
    const dots = new Dots();
    const columns = Math.ceil(width / 2.4);
    for (let r = 0; r < RIBS; r += 1) {
      const k = 1 - r / RIBS;
      for (let i = 0; i <= columns; i += 1) {
        const t = i / columns;
        const rise = Math.max(0, Math.sin(Math.PI * t)) ** 0.8;
        const wobble = Math.sin(t * 37 + r * 1.7 + n) * 1.6 * k;
        dots.add(left + width * t, base - height * rise * k + wobble * rise, r ? 1.15 : 1.8, 0.14 + 0.75 * k ** 3 + 0.12 * (1 - t));
      }
    }
    dots.draw(ctx);
    tick(left);

    // On an open jaw the last arrival and this departure are different airports.
    const landed = legs[n - 1]?.dest;
    const from = landed && landed !== leg.src ? `${landed}/${leg.src}` : leg.src;
    const label = from.toUpperCase();
    ctx.fillStyle = '#fff';
    ctx.fillText(label, n ? left - ctx.measureText(label).width / 2 : left, base + 27);

    const distance = `${Math.round(leg.distanceKm).toLocaleString('en-US')} KM`;
    const distanceWidth = ctx.measureText(distance).width;
    if (distanceWidth < width + 2) {
      ctx.fillStyle = ink(0.75);
      ctx.fillText(distance, left + width / 2 - distanceWidth / 2, base - height - 12);
    }
    left += width;
  });

  tick(left - 1);
  ctx.fillStyle = '#fff';
  ctx.fillText(legs[legs.length - 1].dest.toUpperCase(), left - 11, base + 27);
  ctx.fillStyle = ink(0.35);
  ctx.fillRect(PAD, base + 2, span, 1);
}
