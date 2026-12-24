#!/usr/bin/env node
/**
 * Build step: samples the Natural Earth outlines in data/world.geo.json into the
 * stipple the globe and the stamps draw, and writes data/world.json. Runs after
 * build-data.mjs, whose data/flights.json says which countries to tell apart.
 *
 * - `land`: one character per point of a Fibonacci sphere, `.` for ocean, `0` for
 *   land in a country the log never touches, otherwise U+0100 + the country's
 *   index in `countries`.
 * - `shapes`: per country, a grid of `1`/`0` rows plus the frame it covers.
 */
import fs from 'node:fs';
import path from 'node:path';
import { geoBounds, geoContains } from 'd3-geo';

const DATA_DIR = path.join(process.cwd(), 'data');
const OUT = path.join(DATA_DIR, 'world.json');
const read = file => JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'));

/** Must match the sphere rebuilt in lib/draw/globe.js, which reads N off the string length. */
const POINTS = 90000;
const GOLDEN_ANGLE = 180 * (3 - Math.sqrt(5));
const RAD_TO_DEG = 180 / Math.PI;
/** Columns in the widest stamp. */
const SHAPE_COLUMNS = 76;
const COUNTRY_CHAR_BASE = 0x100;

/** Frames for countries whose far-flung parts would shrink the rest to a smudge: [west, south, east, north]. */
const FRAMES = {
  us: [-125, 24.5, -66.5, 49.6],
  ca: [-141, 41.7, -52.6, 72],
  fr: [-5.2, 41.3, 9.6, 51.2]
};

const { airports, flights } = read('flights.json');
const flown = new Set(flights.flatMap(f => [f.src, f.dest]));
const visited = airports.filter(a => flown.has(a.code));
const countries = [...new Set(visited.map(a => a.country))].sort();

const outlines = read('world.geo.json').features.map(feature => {
  const [[west, south], [east, north]] = geoBounds(feature);
  return { feature, iso: feature.properties.iso, west, south, east, north };
});

function contains(outline, lng, lat) {
  if (lat < outline.south || lat > outline.north) return false;
  const inside = outline.west <= outline.east
    ? lng >= outline.west && lng <= outline.east
    : lng >= outline.west || lng <= outline.east;
  return inside && geoContains(outline.feature, [lng, lat]);
}

const wrap = lng => ((((lng + 180) % 360) + 360) % 360) - 180;

let land = '';
for (let i = 0; i < POINTS; i += 1) {
  const lat = Math.asin(1 - (2 * (i + 0.5)) / POINTS) * RAD_TO_DEG;
  const lng = wrap(i * GOLDEN_ANGLE);
  const hit = outlines.find(outline => contains(outline, lng, lat));
  const index = hit ? countries.indexOf(hit.iso) : -1;
  if (!hit) land += '.';
  else land += index < 0 ? '0' : String.fromCharCode(COUNTRY_CHAR_BASE + index);
}

const shapes = {};
const missing = [];
for (const country of countries) {
  const outline = outlines.find(o => o.iso === country);
  if (!outline) {
    missing.push(country);
    continue;
  }
  const frame = FRAMES[country];
  let [west, south, east, north] = frame ?? [outline.west, outline.south, outline.east, outline.north];
  if (east < west) east += 360;
  if (!frame) {
    // The outlines drop small islands, so stretch the frame to hold every airport used.
    for (const airport of visited.filter(a => a.country === country)) {
      const lng = airport.lng < west - 180 ? airport.lng + 360 : airport.lng;
      west = Math.min(west, lng);
      east = Math.max(east, lng);
      south = Math.min(south, airport.lat);
      north = Math.max(north, airport.lat);
    }
  }
  const width = (east - west) * Math.cos((south + north) / 2 / RAD_TO_DEG);
  const height = north - south;
  const step = Math.max(width, height * 1.35) / SHAPE_COLUMNS;
  const columns = Math.max(1, Math.round(width / step));
  const lines = Math.max(1, Math.round(height / step));
  const rows = [];
  for (let j = 0; j < lines; j += 1) {
    let row = '';
    for (let i = 0; i < columns; i += 1) {
      const lng = west + ((i + (j % 2 ? 0.5 : 0) + 0.3) * (east - west)) / columns;
      const lat = north - ((j + 0.5) * height) / lines;
      row += contains(outline, wrap(lng), lat) ? '1' : '0';
    }
    rows.push(row);
  }
  shapes[country] = { west, south, east, north, width, height, rows };
}

if (missing.length) {
  console.warn(`build-world: no outline for ${missing.join(', ')} — their stamps show airports only`);
}
fs.writeFileSync(OUT, `${JSON.stringify({ countries, land, shapes })}\n`);
console.log(`build-world: ${countries.length} countries, ${Object.keys(shapes).length} outlines -> data/world.json`);
