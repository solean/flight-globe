import { Dots, LabelSpace, MONTHS, ink, stillDrawing } from './canvas.js';

/** Months are drawn as if the busiest had this many flights, so relief stays readable as the log grows. */
const REFERENCE_PEAK = 6;
/** Space kept above the tallest summit for its label. */
const HEADROOM = 32;
/** Where the page prints this drawing's title; see .stage-title. */
const TITLE_BOX = [16, 10, 136, 24];

/**
 * Flights per month as a landscape: every summit is one calendar month, as tall
 * as the number of flights in it. `grid` lays years front to back and months
 * left to right; `line` runs every month along one ridge.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {Object} options
 * @param {{year: number, month: number, flights: number}[]} options.months
 * @param {number[]} options.years consecutive, ascending
 * @param {number} options.highest flights in the busiest month of the whole log
 * @param {number|null} options.year year to bring forward
 * @param {'grid'|'line'} options.mode
 * @param {boolean} options.titled whether the title is printed over the drawing
 */
export function createTerrain(canvas, options) {
  return stillDrawing(canvas, { mode: 'grid', titled: true, year: null, peaks: 5, ...options }, paint);
}

function paint(ctx, { w, h }, o) {
  const grid = o.mode === 'grid';
  const firstYear = o.years[0];
  const yearCount = o.years.length;
  const columnsOfMonths = grid ? 12 : yearCount * 12;
  const scale = REFERENCE_PEAK / Math.max(1, o.highest);
  const monthX = m => (grid ? m.month + 0.5 : (m.year - firstYear) * 12 + m.month + 0.5);
  const hills = o.months.map(m => ({ x: monthX(m), z: m.year - firstYear + 0.5, flights: m.flights * scale }));

  const heightAt = (u, v) => {
    let sum = 0;
    for (const hill of hills) {
      const dx = (u * columnsOfMonths - hill.x) / (grid ? 0.56 : 1.25);
      if (dx * dx >= 9) continue;
      const dz = grid ? (v * yearCount - hill.z) / 0.4 : (v - 0.55) / 0.2;
      const d = dx * dx + dz * dz;
      if (d < 9) sum += hill.flights * Math.exp(-d * (1 + 0.25 * Math.sin(u * 170 + v * 60)));
    }
    const grain = 0.13 * Math.abs(Math.sin(u * 41 + v * 17) * Math.sin(v * 37 - u * 23));
    return sum + grain + 0.05 * Math.sin(u * 190 + v * 90);
  };

  const footer = 26;
  const back = grid ? 0.42 : 0.6;
  const groundY = v => h * back + (h * (1 - back) - footer - 4) * v;
  // A busy month in an early year stands at the back, closest to the top edge.
  const unit = Math.max(
    0,
    hills.reduce((most, hill) => {
      const v = grid ? hill.z / yearCount : 0.55;
      return Math.min(most, (groundY(v) - HEADROOM) / heightAt(hill.x / columnsOfMonths, v));
    }, h * (grid ? 0.073 : 0.074))
  );
  const width = w * (grid ? 0.86 : 0.98);
  const centre = w * (grid ? 0.47 : 0.5);
  const project = (u, v, height) => {
    const spread = grid ? 0.66 + 0.34 * v : 0.94 + 0.08 * v;
    return [centre + (u - 0.5) * width * spread, groundY(v) - height * unit];
  };

  const rows = grid ? 84 : 46;
  const columns = Math.max(16, Math.round(w / 2.6));
  let previous = null;
  // Back to front, each row blacking out whatever it stands in front of.
  for (let j = 0; j <= rows; j += 1) {
    const v = j / rows;
    const rowYear = firstYear + Math.min(yearCount - 1, Math.floor(v * yearCount));
    const focusOf = u => {
      if (!o.year) return 1;
      const year = grid ? rowYear : firstYear + Math.min(yearCount - 1, Math.floor(u * yearCount));
      return year === o.year ? 1 : 0.3;
    };
    const row = [];
    for (let i = 0; i <= columns; i += 1) {
      const height = heightAt(i / columns, v);
      row.push([...project(i / columns, v, height), height]);
    }

    if (previous) {
      const mesh = new Dots();
      for (let i = 0; i <= columns; i += 8) {
        const focus = focusOf(i / columns);
        const a = previous[i];
        const b = row[i];
        for (let t = 0.25; t < 1; t += 0.25) {
          mesh.add(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 1.2, (0.2 + 0.12 * a[2]) * focus);
        }
        if (j % 3 === 0 && i + 8 <= columns) {
          const c = row[i + 8];
          for (let t = 0.1; t < 1; t += 0.12) {
            mesh.add(a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t, 1.1, (0.12 + 0.1 * a[2]) * focus);
          }
        }
      }
      mesh.draw(ctx);
    }

    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.moveTo(row[0][0], h);
    for (const point of row) ctx.lineTo(point[0], point[1]);
    ctx.lineTo(row[columns][0], h);
    ctx.fill();

    const contour = new Dots();
    for (let i = 0; i <= columns; i += 1) {
      const point = row[i];
      const before = row[Math.max(0, i - 1)];
      const slope = point[2] - before[2];
      const alpha = (0.2 + 0.15 * point[2] + slope * 1.6) * focusOf(i / columns);
      const steps = Math.max(1, Math.min(6, Math.round(Math.abs(point[1] - before[1]) / 2.8)));
      for (let t = 0; t < steps; t += 1) {
        const f = t / steps;
        contour.add(point[0] + (before[0] - point[0]) * f, point[1] + (before[1] - point[1]) * f, 1.4, alpha);
      }
    }
    contour.draw(ctx);
    previous = row;
  }

  ctx.fillStyle = '#000';
  ctx.fillRect(0, h - footer, w, footer);
  const space = new LabelSpace();
  if (o.titled) space.claim(TITLE_BOX);
  const yearInk = year => (o.year === year ? '#fff' : ink(o.year ? 0.45 : 0.62));
  if (grid) {
    const every = w < 460 ? 2 : 1;
    ctx.fillStyle = ink(0.62);
    MONTHS.forEach((month, i) => {
      if (i % every === 0) ctx.fillText(month, project((i + 0.5) / 12, 1, 0)[0] - 10, h - 9);
    });
    o.years.forEach((year, i) => {
      const [x, y] = project(1, (i + 0.5) / yearCount, 0);
      ctx.fillStyle = yearInk(year);
      ctx.fillText(String(year), x + 10, y + 4);
      space.claim([x + 8, y - 8, 32, 16]);
    });
  } else {
    o.years.forEach((year, i) => {
      const text = String(year);
      const x = project((i + 0.5) / yearCount, 1, 0)[0];
      ctx.fillStyle = yearInk(year);
      ctx.fillText(text, x - ctx.measureText(text).width / 2, h - 9);
    });
  }

  o.months
    .filter(m => !o.year || m.year === o.year)
    .sort((a, b) => b.flights - a.flights || a.year - b.year || a.month - b.month)
    .slice(0, o.peaks)
    .forEach(m => {
      const u = monthX(m) / columnsOfMonths;
      const v = grid ? (m.year - firstYear + 0.5) / yearCount : 0.55;
      const [x, y] = project(u, v, heightAt(u, v));
      const text = `${MONTHS[m.month]} ${m.year}  ${m.flights}`;
      const textWidth = ctx.measureText(text).width;
      let labelY = Math.max(14, y - 20);
      let left = false;
      for (let attempt = 0; attempt < 8 && labelY >= 12; attempt += 1) {
        const box = [left ? x - textWidth - 12 : x - 4, labelY - 12, textWidth + 16, 16];
        if (box[0] >= 2 && box[0] + box[2] <= w && space.claim(box)) {
          ctx.strokeStyle = ink(0.6);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x, labelY - 8);
          ctx.stroke();
          ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
          ctx.fillRect(left ? x - textWidth - 10 : x + 2, labelY - 11, textWidth + 8, 15);
          ctx.fillStyle = '#fff';
          ctx.fillText(text, left ? x - textWidth - 6 : x + 6, labelY);
          break;
        }
        left = !left;
        if (!left) labelY -= 17;
      }
    });
}
