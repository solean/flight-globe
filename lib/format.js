import { MONTHS } from './draw/canvas.js';

export const formatInt = value => Math.round(value).toLocaleString('en-US');
export const plural = (count, noun, many = `${noun}s`) => `${formatInt(count)} ${count === 1 ? noun : many}`;

/** `2026-08-21` -> `21.AUG` */
export const formatDay = iso => `${iso.slice(8)}.${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
/** `2026-08-21` -> `21.AUG.2026` */
export const formatDate = iso => (iso ? `${formatDay(iso)}.${iso.slice(0, 4)}` : '');
/** Collapses to a single date when both ends match. */
export const formatRange = (from, to) => (!from || from === to ? formatDate(from) : `${formatDate(from)} — ${formatDate(to)}`);
/** Restyles the ISO dates embedded in the passport's record strings. */
export const restyleDates = text => text.replace(/\d{4}-\d{2}-\d{2}/g, formatDate);

export function formatPosition({ lat, lng }) {
  return `${Math.abs(lat).toFixed(4)} ${lat < 0 ? 'S' : 'N'}  ${Math.abs(lng).toFixed(4)} ${lng < 0 ? 'W' : 'E'}`;
}

/** The airport names end in their own code, which is always shown beside them. */
export const airportName = airport => airport.name.replace(/ \([A-Z]{3}\)$/, '');
