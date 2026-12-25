import { Dots, LabelSpace, stillDrawing } from './canvas.js';

const PAD = 14;

/**
 * A country's silhouette in dots, with the airports used there marked.
 * @param {HTMLCanvasElement} canvas
 * @param {{shape: Object|undefined, airports: {code: string, lat: number, lng: number}[]}} options
 */
export function createShape(canvas, options) {
  return stillDrawing(canvas, options, paint);
}

function paint(ctx, { w, h }, { shape, airports }) {
  // No outline this coarse for the smallest countries: mark the airport alone.
  const s = shape ?? {
    rows: [],
    width: 1,
    height: 1,
    west: airports[0].lng - 1,
    east: airports[0].lng + 1,
    south: airports[0].lat - 1,
    north: airports[0].lat + 1
  };
  const k = Math.min((w - PAD * 2 - 30) / s.width, (h - PAD * 2) / s.height);
  const left = (w - s.width * k) / 2;
  const top = (h - s.height * k) / 2;
  const dots = new Dots();
  const solid = (row, i) => s.rows[row]?.[i] === '1';
  s.rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i += 1) {
      if (row[i] !== '1') continue;
      const edge = !solid(j, i - 1) || !solid(j, i + 1) || !solid(j - 1, i) || !solid(j + 1, i);
      const grain = 0.5 + 0.5 * Math.sin(i * 0.31 + j * 0.17) * Math.cos(j * 0.23 - i * 0.11);
      const x = left + ((i + (j % 2 ? 0.5 : 0)) * k * s.width) / row.length;
      const y = top + (j * k * s.height) / s.rows.length;
      dots.add(x, y, edge ? 1.5 : 1.35, edge ? 1 : 0.36 + 0.42 * grain);
    }
  });
  dots.draw(ctx);

  const space = new LabelSpace();
  for (const airport of airports) {
    const lng = airport.lng < s.west - 180 ? airport.lng + 360 : airport.lng;
    const fx = (lng - s.west) / (s.east - s.west);
    const fy = (s.north - airport.lat) / (s.north - s.south);
    if (fx < 0 || fx > 1 || fy < 0 || fy > 1) continue;
    const x = left + fx * s.width * k;
    const y = top + fy * s.height * k;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x - 6, y);
    ctx.lineTo(x + 6, y);
    ctx.moveTo(x, y - 6);
    ctx.lineTo(x, y + 6);
    ctx.stroke();
    const text = airport.code.toUpperCase();
    const width = ctx.measureText(text).width;
    const spots = [[x + 9, y - 4], [x - width - 9, y - 4], [x + 9, y + 14], [x - width - 9, y + 14]];
    for (const [tx, ty] of spots) {
      const box = [tx - 2, ty - 10, width + 4, 13];
      if (box[0] < 0 || box[0] + box[2] > w || !space.claim(box)) continue;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
      ctx.fillRect(...box);
      ctx.fillStyle = '#fff';
      ctx.fillText(text, tx, ty);
      break;
    }
  }
}
