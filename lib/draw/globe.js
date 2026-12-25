import { subsolarPoint } from '../solar.js';
import { Dots, GREEN, LabelSpace, RED, fit, ink, labelFont, prefersStill } from './canvas.js';
import { loadEarth } from './earth.js';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
/** Must match COUNTRY_CHAR_BASE in scripts/build-world.mjs. */
const COUNTRY_CHAR_BASE = 0x100;
const OCEAN = -2;
const OTHER_LAND = -1;

/** Globe radius, as a share of the pane's short side, with the whole disc in view and at full zoom. */
const FAR_RADIUS = 0.455;
const NEAR_RADIUS = 1.3;
/** How far the disc's centre drops at full zoom, which is what leaves a horizon across the pane. */
const NEAR_DROP = 0.9;
const ZOOM_RATIO = NEAR_RADIUS / FAR_RADIUS;
const FLY_MS = 900;
const FRAME_MS = 33;
const NIGHT_REFRESH_MS = 60000;
const PICK_RADIUS = 18;
const CLICK_SLOP = 4;

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

export function toVector(lat, lng) {
  const p = lat * DEG_TO_RAD;
  const l = lng * DEG_TO_RAD;
  return [Math.cos(p) * Math.sin(l), Math.sin(p), Math.cos(p) * Math.cos(l)];
}

/** Rebuild the Fibonacci sphere the build step sampled: [x, y, z, country index | OCEAN | OTHER_LAND]. */
function buildDots(land) {
  const total = land.length;
  const dots = [];
  for (let i = 0; i < total; i += 1) {
    const char = land[i];
    if (char === '.' && i % 6) continue;
    const y = 1 - (2 * (i + 0.5)) / total;
    const r = Math.sqrt(1 - y * y);
    const angle = i * GOLDEN_ANGLE;
    const kind = char === '.' ? OCEAN : char === '0' ? OTHER_LAND : char.charCodeAt(0) - COUNTRY_CHAR_BASE;
    dots.push(r * Math.sin(angle), y, r * Math.cos(angle), kind);
  }
  return new Float32Array(dots);
}

/** One arc per airport pair, however often and in whichever direction it was flown. */
function buildArcs(flights, airports) {
  const pairs = new Map();
  for (const { src, dest } of flights) {
    const key = [src, dest].sort().join('-');
    const pair = pairs.get(key) ?? { a: src, b: dest, count: 0 };
    pair.count += 1;
    pairs.set(key, pair);
  }
  return [...pairs.values()].map((pair, index) => {
    const from = airports.get(pair.a);
    const to = airports.get(pair.b);
    const u = toVector(from.lat, from.lng);
    const v = toVector(to.lat, to.lng);
    const angle = Math.acos(clamp(u[0] * v[0] + u[1] * v[1] + u[2] * v[2], -1, 1));
    const steps = Math.max(24, Math.ceil(angle * 260));
    const points = new Float32Array((steps + 1) * 3);
    const sin = Math.sin(angle) || 1;
    for (let k = 0; k <= steps; k += 1) {
      const t = k / steps;
      const a = Math.sin((1 - t) * angle) / sin;
      const b = Math.sin(t * angle) / sin;
      const height = 1.004 + Math.sin(Math.PI * t) * Math.min(0.34, 0.015 + angle * 0.17);
      for (let c = 0; c < 3; c += 1) points[k * 3 + c] = (a * u[c] + b * v[c]) * height;
    }
    return { ...pair, points, steps, phase: (index * 0.618) % 1 };
  });
}

/**
 * The globe, stippled or (`earth`) in satellite imagery. `lat`/`lng` name the point at the centre of the pane, at
 * any zoom. `zoom` runs from 0 (whole disc) to 1 (close-up over the horizon).
 *
 * @param {HTMLCanvasElement} canvas
 * @param {Object} options
 * @param {{land: string, countries: string[]}} options.world
 * @param {Map<string, Object>} options.airports every airport by code
 * @param {Object[]} options.flights
 * @param {{code: string, visits: number}[]} options.stats airports to mark, most visited first
 */
export function createGlobe(canvas, options) {
  const o = {
    lat: 33,
    lng: -58,
    zoom: 0,
    radius: null,
    flights: [],
    stats: [],
    homeBases: [],
    visitedCountries: [],
    lock: null,
    visited: true,
    spikes: true,
    night: false,
    moving: true,
    /** Satellite imagery in place of the stipple; the stipple stands in until it loads. */
    earth: false,
    onEarthFail: null,
    /** Trip mode: every stop labelled, no spikes, brighter paths. */
    trip: false,
    zoomable: false,
    onPick: null,
    onZoom: null,
    ...options
  };
  const dots = buildDots(o.world.land);
  const base = document.createElement('canvas');
  let arcs = [];
  let marks = [];
  let visitedSet = new Set();
  let font = '';
  let view = { w: 0, h: 0, k: 1, R: 1, X: 0, Y: 0 };
  let turn = [1, 0, 1, 0];
  let baseStale = true;
  let paintStale = true;
  let flight = null;
  let frame = 0;
  let lastPaint = 0;
  let lastNight = 0;
  let earth = null;
  let earthPending = false;
  let stopped = false;

  function derive() {
    arcs = buildArcs(o.flights, o.airports);
    marks = o.stats.map(stat => {
      const airport = o.airports.get(stat.code);
      return { ...stat, vector: toVector(airport.lat, airport.lng), foot: null, tip: null, label: null };
    });
    visitedSet = new Set(o.visitedCountries.map(code => o.world.countries.indexOf(code)));
  }

  function wantEarth() {
    if (!o.earth || earthPending || (earth && !earth.lost())) return;
    earth = null;
    earthPending = true;
    loadEarth()
      .then(loaded => {
        earth = loaded;
      })
      .catch(err => {
        console.error(err);
        o.earth = false;
        if (!stopped) o.onEarthFail?.();
      })
      .finally(() => {
        earthPending = false;
        baseStale = true;
      });
  }

  function measure() {
    const { w, h, k } = fit(canvas);
    const side = Math.min(w, h);
    const R = side * (o.radius ?? FAR_RADIUS * ZOOM_RATIO ** o.zoom);
    const drop = o.radius ? 0 : side * NEAR_DROP * o.zoom;
    view = { w, h, k, R, X: w / 2, Y: h / 2 + drop };
    // The disc's centre sits below the pane's, so look that much further south
    // to keep the aimed-at point in the middle.
    const lat = o.lat * DEG_TO_RAD - Math.asin(clamp(drop / R, -1, 1));
    const lng = o.lng * DEG_TO_RAD;
    turn = [Math.cos(lng), Math.sin(lng), Math.cos(lat), Math.sin(lat)];
  }

  function rotate(x, y, z) {
    const X = x * turn[0] - z * turn[1];
    const Z = x * turn[1] + z * turn[0];
    return [X, y * turn[2] - Z * turn[3], y * turn[3] + Z * turn[2]];
  }
  const toScreen = q => [view.X + q[0] * view.R, view.Y - q[1] * view.R];
  /** In front of the globe, or far enough out to clear its edge. */
  const inSight = q => q[2] > 0 || q[0] * q[0] + q[1] * q[1] > 1;

  function paintBase() {
    const { w, h, k, R, X, Y } = view;
    base.width = canvas.width;
    base.height = canvas.height;
    const ctx = base.getContext('2d');
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i += 1) {
      ctx.fillStyle = ink(0.1 + 0.18 * ((i * 0.37) % 1));
      ctx.fillRect(((i * 0.754877) % 1) * w, ((i * 0.56984) % 1) * h, 1.5, 1.5);
    }
    const sunPoint = o.night ? subsolarPoint(new Date()) : null;
    const sun = sunPoint && toVector(sunPoint.lat, sunPoint.lng);
    baseStale = false;
    wantEarth();
    if (o.earth && earth) {
      const { width, height } = base;
      earth.paint(width, height, view, turn, sun);
      ctx.drawImage(earth.canvas, 0, earth.canvas.height - height, width, height, 0, 0, w, h);
      if (o.visited && !o.trip) paintVisited(ctx);
      return;
    }
    ctx.beginPath();
    ctx.arc(X, Y, R * 1.002, 0, Math.PI * 2);
    ctx.fillStyle = '#000';
    ctx.fill();

    const scale = clamp(R / 300, 1, 1.9);
    const batch = new Dots(12);
    for (let i = 0; i < dots.length; i += 4) {
      const x = dots[i];
      const y = dots[i + 1];
      const z = dots[i + 2];
      const q = rotate(x, y, z);
      if (q[2] < 0.01) continue;
      const sx = X + q[0] * R;
      const sy = Y - q[1] * R;
      if (sx < -2 || sy < -2 || sx > w || sy > h) continue;
      const kind = dots[i + 3];
      const visited = o.visited && kind >= 0 && visitedSet.has(kind);
      const light = Math.max(0, q[0] * -0.45 + q[1] * 0.55 + q[2] * 0.62);
      let alpha;
      if (kind === OCEAN) alpha = 0.13 + 0.1 * (1 - q[2]);
      else {
        alpha = visited ? 0.44 + 0.5 * light : 0.27 + 0.42 * light;
        if (q[2] < 0.3) alpha += 0.18 * (1 - q[2] / 0.3);
      }
      if (sun) {
        const day = x * sun[0] + y * sun[1] + z * sun[2];
        alpha *= day > 0.03 ? 1 : day > -0.12 ? 0.55 : 0.24;
      }
      batch.add(sx, sy, (visited ? 1.45 : 1.15) * scale, alpha);
    }
    batch.draw(ctx);

    ctx.lineWidth = 1;
    for (const [radius, alpha, gap] of [[1.012, 0.4, 3], [1.09, 0.14, 5]]) {
      ctx.strokeStyle = ink(alpha);
      ctx.setLineDash([1, gap]);
      ctx.beginPath();
      ctx.arc(X, Y, R * radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    if (sun) paintTerminator(ctx, sun);
  }

  /** On the imagery, visited countries carry the stipple as a light screen. */
  function paintVisited(ctx) {
    const size = clamp(view.R / 300, 1, 1.9);
    ctx.fillStyle = ink(0.42);
    for (let i = 0; i < dots.length; i += 4) {
      if (dots[i + 3] < 0 || !visitedSet.has(dots[i + 3])) continue;
      const q = rotate(dots[i], dots[i + 1], dots[i + 2]);
      if (q[2] < 0.05) continue;
      const [x, y] = toScreen(q);
      if (x > -2 && y > -2 && x < view.w && y < view.h) ctx.fillRect(x, y, size, size);
    }
  }

  /** The great circle 90° from the sun, spanned by two vectors perpendicular to it. */
  function paintTerminator(ctx, sun) {
    const length = Math.hypot(sun[2], sun[0]);
    const e = [sun[2] / length, 0, -sun[0] / length];
    const f = [
      sun[1] * e[2] - sun[2] * e[1],
      sun[2] * e[0] - sun[0] * e[2],
      sun[0] * e[1] - sun[1] * e[0]
    ];
    ctx.fillStyle = ink(0.8);
    for (let i = 0; i < 540; i += 1) {
      const t = (i / 540) * Math.PI * 2;
      const c = Math.cos(t);
      const s = Math.sin(t);
      const q = rotate(e[0] * c + f[0] * s, e[1] * c + f[1] * s, e[2] * c + f[2] * s);
      if (q[2] <= 0) continue;
      const [x, y] = toScreen(q);
      ctx.fillRect(x, y, 1.3, 1.3);
    }
  }

  function paintArcs(ctx, now) {
    const moving = o.moving && !prefersStill();
    const busiest = Math.max(1, ...arcs.map(arc => arc.count));
    const batch = new Dots(10);
    for (const arc of arcs) {
      const hot = o.lock && (arc.a === o.lock || arc.b === o.lock);
      let alpha = 0.62 + (0.3 * arc.count) / busiest;
      if (o.trip) alpha = 0.95;
      else if (hot) alpha = 0.8;
      else if (o.lock) alpha = 0.34;
      let size = (o.trip ? 1.9 : hot ? 1.6 : 1.2) * (view.R > 420 ? 1.25 : 1);
      if (o.earth && earth) {
        // Daylight is a brighter ground than black.
        size *= 1.25;
        alpha = Math.max(alpha, o.lock && !hot ? 0.6 : 0.95);
      }
      const head = moving ? (now / 3400 + arc.phase) % 1.25 : -1;
      let px = -99;
      let py = -99;
      for (let k = 0; k <= arc.steps; k += 1) {
        const q = rotate(arc.points[k * 3], arc.points[k * 3 + 1], arc.points[k * 3 + 2]);
        if (!inSight(q)) continue;
        const [x, y] = toScreen(q);
        const t = k / arc.steps;
        const lit = moving && t < head && t > head - 0.13;
        if (!lit && Math.abs(x - px) + Math.abs(y - py) < 2.6) continue;
        px = x;
        py = y;
        batch.add(x - size / 2, y - size / 2, lit ? size + 1 : size, lit ? 1 : alpha - 0.001);
      }
    }
    batch.draw(ctx);
  }

  function paintMarks(ctx) {
    const top = Math.max(1, ...marks.map(mark => mark.visits));
    const spikes = o.spikes && !o.trip;
    const labels = o.trip ? Infinity : view.w < 500 ? 4 : 8 + Math.round(8 * o.zoom);
    const space = new LabelSpace();
    let locked = null;
    ctx.font = font;
    const order = marks.map((mark, rank) => ({ mark, rank }));
    // The locked airport claims its label first.
    order.sort((a, b) => (b.mark.code === o.lock) - (a.mark.code === o.lock) || a.rank - b.rank);
    for (const { mark, rank } of order) {
      mark.foot = null;
      mark.label = null;
      const v = mark.vector;
      const q = rotate(v[0], v[1], v[2]);
      if (q[2] < 0.02) continue;
      const foot = toScreen(q);
      const isLock = mark.code === o.lock;
      let tip = foot;
      if (spikes) {
        const height = 1.03 + (0.26 * mark.visits) / top;
        tip = toScreen(rotate(v[0] * height, v[1] * height, v[2] * height));
        ctx.strokeStyle = ink(isLock ? 1 : 0.85);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(foot[0], foot[1]);
        ctx.lineTo(tip[0], tip[1]);
        ctx.stroke();
      }
      mark.foot = foot;
      mark.tip = tip;
      const size = spikes ? 3 : 4;
      ctx.fillStyle = '#fff';
      ctx.fillRect(tip[0] - size / 2, tip[1] - size / 2, size, size);
      if (isLock) locked = foot;
      if (rank >= labels && !isLock) continue;

      const text = mark.code.toUpperCase();
      const width = ctx.measureText(text).width;
      const spots = [
        [tip[0] + 7, tip[1] + 4],
        [tip[0] - width - 7, tip[1] + 4],
        [tip[0] - width / 2, tip[1] - 8],
        [tip[0] - width / 2, tip[1] + 16]
      ];
      for (const [x, y] of spots) {
        const box = [x - 3, y - 11, width + 6, 14];
        if (!space.claim(box)) continue;
        mark.label = box;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
        ctx.fillRect(...box);
        ctx.fillStyle = isLock ? '#fff' : o.homeBases.includes(mark.code) ? GREEN : ink(0.92);
        ctx.fillText(text, x, y);
        break;
      }
    }
    if (locked && !o.trip) paintReticle(ctx, locked);
  }

  function paintReticle(ctx, [x, y]) {
    const { w, h } = view;
    if (x < 0 || y < 0 || x > w || y > h) return;
    const r = 30;
    ctx.lineWidth = 1;
    ctx.strokeStyle = ink(0.3);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
    ctx.strokeStyle = '#fff';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.moveTo(x - r, y);
    ctx.lineTo(x + r, y);
    ctx.moveTo(x, y - r);
    ctx.lineTo(x, y + r);
    ctx.stroke();
    ctx.setLineDash([2, 3]);
    ctx.strokeStyle = ink(0.6);
    ctx.beginPath();
    ctx.arc(x, y, r * 1.55, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    const airport = o.airports.get(o.lock);
    const lat = `${Math.abs(airport.lat).toFixed(4)} ${airport.lat < 0 ? 'S' : 'N'}`;
    const lng = `${Math.abs(airport.lng).toFixed(4)} ${airport.lng < 0 ? 'W' : 'E'}`;
    const latWidth = ctx.measureText(lat).width;
    const lngWidth = ctx.measureText(lng).width;
    const lngX = clamp(x - lngWidth / 2, 8, w - lngWidth - 8);
    ctx.fillStyle = '#000';
    ctx.fillRect(w - latWidth - 22, y - 9, latWidth + 12, 18);
    ctx.fillRect(lngX - 6, h - 26, lngWidth + 12, 18);
    ctx.fillStyle = RED;
    ctx.fillText(lat, w - latWidth - 16, y + 4);
    ctx.fillText(lng, lngX, h - 13);
  }

  function paint(now) {
    measure();
    if (!view.w || !view.h) return;
    if (baseStale || base.width !== canvas.width || base.height !== canvas.height) paintBase();
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(base, 0, 0);
    ctx.setTransform(view.k, 0, 0, view.k, 0, 0);
    paintArcs(ctx, now);
    paintMarks(ctx);
  }

  function setZoom(zoom) {
    const next = clamp(zoom, 0, 1);
    if (next === o.zoom) return;
    o.zoom = next;
    baseStale = true;
    o.onZoom?.(next);
  }

  function step(now) {
    frame = requestAnimationFrame(step);
    if (flight) {
      const t = Math.min(1, (now - flight.start) / FLY_MS);
      const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      for (const key of Object.keys(flight.to)) o[key] = flight.from[key] + (flight.to[key] - flight.from[key]) * e;
      baseStale = true;
      if (t >= 1) flight = null;
    }
    if (o.night && now - lastNight > NIGHT_REFRESH_MS) {
      lastNight = now;
      baseStale = true;
    }
    if (!baseStale && !paintStale) {
      if (!o.moving || !arcs.length || prefersStill() || now - lastPaint < FRAME_MS) return;
    }
    lastPaint = now;
    paintStale = false;
    paint(now);
  }

  const pointers = new Map();
  let drag = null;

  const beginDrag = () => {
    const [pointer] = pointers.values();
    drag = pointer && { x: pointer.x, y: pointer.y, lat: o.lat, lng: o.lng };
  };
  const spread = () => {
    const [a, b] = pointers.values();
    return Math.hypot(a.x - b.x, a.y - b.y) || 1;
  };
  let travelled = 0;

  function onDown(event) {
    if (event.button) return;
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) travelled = 0;
    beginDrag();
  }

  /** The airport whose label is under the pointer, else the nearest spike along its whole length. */
  function airportAt(event) {
    const box = canvas.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    let best = null;
    let distance = PICK_RADIUS;
    for (const mark of marks) {
      if (!mark.foot) continue;
      const { foot, tip, label } = mark;
      if (label && x >= label[0] && x <= label[0] + label[2] && y >= label[1] && y <= label[1] + label[3]) return mark.code;
      const dx = tip[0] - foot[0];
      const dy = tip[1] - foot[1];
      const along = clamp(((x - foot[0]) * dx + (y - foot[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
      const d = Math.hypot(foot[0] + along * dx - x, foot[1] + along * dy - y);
      if (d < distance) {
        distance = d;
        best = mark.code;
      }
    }
    return best;
  }

  function onMove(event) {
    const pointer = pointers.get(event.pointerId);
    if (!pointer) {
      canvas.style.cursor = o.onPick && airportAt(event) ? 'pointer' : 'grab';
      return;
    }
    if (pointers.size === 2) {
      const before = spread();
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      travelled = Infinity;
      flight = null;
      if (o.zoomable) setZoom(o.zoom + Math.log(spread() / before) / Math.log(ZOOM_RATIO));
      beginDrag();
      return;
    }
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    travelled = Math.max(travelled, Math.hypot(dx, dy));
    if (travelled < CLICK_SLOP) return;
    canvas.style.cursor = 'grabbing';
    flight = null;
    const lat = clamp(drag.lat + (dy / view.R) * RAD_TO_DEG, -80, 80);
    // A degree of longitude covers less ground away from the equator.
    o.lng = drag.lng - ((dx / view.R) * RAD_TO_DEG) / Math.max(0.35, Math.cos(lat * DEG_TO_RAD));
    o.lat = lat;
    baseStale = true;
  }

  function onUp(event) {
    if (!pointers.delete(event.pointerId)) return;
    canvas.style.cursor = 'grab';
    beginDrag();
    if (event.type === 'pointerup' && travelled < CLICK_SLOP && o.onPick) {
      const code = airportAt(event);
      if (code) o.onPick(code);
    }
  }

  function onWheel(event) {
    event.preventDefault();
    flight = null;
    // Trackpad pinches arrive as ctrl+wheel with much smaller deltas.
    const pixels = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
    setZoom(o.zoom - pixels * (event.ctrlKey ? 0.01 : 0.0016));
  }

  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  if (o.zoomable) canvas.addEventListener('wheel', onWheel, { passive: false });

  const refresh = () => {
    font = labelFont(canvas);
    baseStale = true;
  };
  const observer = new ResizeObserver(refresh);
  observer.observe(canvas);
  document.fonts?.ready.then(refresh);
  derive();
  refresh();
  frame = requestAnimationFrame(step);

  return {
    set(patch) {
      Object.assign(o, patch);
      if (patch.flights || patch.stats || patch.visitedCountries) derive();
      baseStale = true;
    },
    /** Glide to any of `lat`, `lng`, `zoom`, `radius`, the short way round. */
    fly(target) {
      const to = { ...target };
      if (to.lng !== undefined) to.lng = o.lng + ((((to.lng - o.lng + 180) % 360) + 360) % 360) - 180;
      if (to.zoom !== undefined) o.onZoom?.(to.zoom);
      if (prefersStill()) {
        Object.assign(o, to);
        baseStale = true;
        flight = null;
        return;
      }
      // Finish what an interrupted flight was doing, unless this one overrides it.
      const merged = { ...flight?.to, ...to };
      const from = Object.fromEntries(Object.keys(merged).map(key => [key, o[key]]));
      flight = { from, to: merged, start: performance.now() };
    },
    camera: () => ({ lat: o.lat, lng: o.lng, zoom: o.zoom, ...flight?.to }),
    stop() {
      stopped = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('wheel', onWheel);
    }
  };
}
