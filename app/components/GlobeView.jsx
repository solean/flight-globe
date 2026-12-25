'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createGlobe } from '../../lib/draw/globe';
import { createTerrain } from '../../lib/draw/terrain';
import { airportName, formatDate, formatInt, formatPosition, plural } from '../../lib/format';
import { buildPassport } from '../../lib/passport';
import { UNKNOWN_CARRIER, useFlightLog } from './FlightLog';
import GlobeStyle from './GlobeStyle';
import useDrawing from './useDrawing';

const LAYERS = [
  ['visited', 'Visited countries'],
  ['spikes', 'Airport spikes'],
  ['night', 'Day / night'],
  ['moving', 'Moving paths']
];
const START = { lat: 33, lng: -58, zoom: 0 };
/** Room for one tick per flight in the year list, in pixels. */
const YEAR_BAR = 112;
const NARROW = '(max-width: 900px)';

/** Whole globe: leave the airport a little up and left, clear of the readouts. Close-up: dead centre. */
function aimAt(airport, close) {
  return close
    ? { lat: airport.lat, lng: airport.lng }
    : { lat: Math.max(8, airport.lat - 8), lng: airport.lng + 18 };
}

function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const query = window.matchMedia(NARROW);
    const update = () => setNarrow(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return narrow;
}

export default function GlobeView() {
  const log = useFlightLog();
  const { airportByCode, cameraRef, flights, flyToRef, full, globeStyle, isolateBy, layers, legs, passport, reference, setLock, world, year } = log;
  const [close, setClose] = useState(() => (cameraRef.current?.zoom ?? 0) > 0.5);
  const narrow = useNarrow();

  const groupOf = useCallback(
    flight => (isolateBy === 'carrier' ? flight.carrier ?? UNKNOWN_CARRIER : flight.continent),
    [isolateBy]
  );
  const groups = useMemo(() => {
    const names = isolateBy === 'carrier'
      ? new Map(reference.airlines.map(a => [a.code, a.name]))
      : new Map(full.continents.map(c => [c.code, c.name]));
    const counts = new Map();
    for (const flight of flights) counts.set(groupOf(flight), (counts.get(groupOf(flight)) ?? 0) + 1);
    return [...counts]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([key, count]) => {
        const name = names.get(key) ?? 'Unknown operator';
        const code = key === UNKNOWN_CARRIER ? 'N/A' : key.toUpperCase();
        return { key, count, name, label: isolateBy === 'carrier' ? code : name };
      });
  }, [flights, full, groupOf, isolateBy, reference]);

  // A filter left over from another year may match nothing in this one.
  const isolated = groups.some(g => g.key === log.isolated) ? log.isolated : null;
  const shown = useMemo(
    () => (isolated ? flights.filter(f => groupOf(f) === isolated) : flights),
    [flights, groupOf, isolated]
  );
  const stats = useMemo(
    () => (isolated ? buildPassport({ ...reference, flights: shown, homeBases: full.homeBases }) : passport),
    [full, isolated, passport, reference, shown]
  );
  const locked = stats.airports.find(a => a.code === log.lock) ?? stats.airports[0] ?? null;
  const lockCode = locked?.code ?? null;

  const globeOptions = useMemo(
    () => ({
      flights: shown,
      stats: stats.airports,
      visitedCountries: stats.stamps.map(s => s.country),
      lock: lockCode,
      earth: globeStyle === 'earth',
      ...layers
    }),
    [globeStyle, layers, lockCode, shown, stats]
  );
  const [globeCanvas, globeRef] = useDrawing(createGlobe, globeOptions, () => ({
    world,
    airports: airportByCode,
    homeBases: full.homeBases,
    zoomable: true,
    onPick: setLock,
    onEarthFail: log.onEarthFail,
    onZoom: zoom => setClose(zoom > 0.5),
    ...(cameraRef.current ?? START)
  }));

  const terrainOptions = useMemo(() => {
    const months = new Map();
    for (const flight of legs) {
      if (isolated && groupOf(flight) !== isolated) continue;
      const key = flight.date.slice(0, 7);
      const month = months.get(key) ?? { year: flight.year, month: Number(key.slice(5)) - 1, flights: 0 };
      month.flights += 1;
      months.set(key, month);
    }
    return {
      months: [...months.values()],
      years: full.years.map(y => y.year),
      highest: Math.max(1, ...full.calendar.map(m => m.flights)),
      year,
      mode: close || narrow ? 'line' : 'grid',
      titled: !narrow,
      peaks: narrow ? 3 : 6
    };
  }, [close, full, groupOf, isolated, legs, narrow, year]);
  const [terrainCanvas] = useDrawing(createTerrain, terrainOptions);

  useEffect(() => {
    const globe = globeRef.current;
    const target = airportByCode.get(flyToRef.current);
    flyToRef.current = null;
    if (target) globe.fly(aimAt(target, globe.camera().zoom > 0.5));
    return () => {
      cameraRef.current = globe.camera();
    };
  }, [airportByCode, cameraRef, flyToRef, globeRef]);

  // Locking from the globe or another view can pick an airport further down the list.
  const listRef = useRef(null);
  useEffect(() => {
    const list = listRef.current;
    const row = list.querySelector('[aria-pressed="true"]');
    if (!row) return;
    const offset = row.getBoundingClientRect().top - list.getBoundingClientRect().top;
    if (offset < 0 || offset + row.offsetHeight > list.clientHeight) list.scrollTop += offset - list.clientHeight / 2;
  }, [lockCode]);

  const zoomTo = near => {
    const target = airportByCode.get(lockCode);
    globeRef.current.fly({ ...(target && aimAt(target, near)), zoom: near ? 1 : 0 });
  };
  const lockOn = code => {
    setLock(code);
    globeRef.current.fly(aimAt(airportByCode.get(code), close));
  };

  const { totals } = stats;
  const busiestYear = Math.max(1, ...full.years.map(y => y.flights));
  const yearRows = [{ year: null, flights: full.totals.flights }, ...full.years];

  return (
    <div className="shell">
      <h1 className="sr-only">Globe</h1>
      <aside className="side side-left" aria-label="Filters">
        <section className="panel years">
          <h2>Year window</h2>
          {yearRows.map(row => (
            <button key={row.year ?? 'all'} type="button" className="row" aria-pressed={year === row.year} onClick={() => log.setYear(row.year)}>
              <span className="year-label">{row.year ?? 'All'}</span>
              <span className="ticks" aria-hidden="true">
                <span style={{ width: row.year ? row.flights * Math.min(4, YEAR_BAR / busiestYear) : '100%' }} />
              </span>
              <span className="count">{row.flights}</span>
            </button>
          ))}
        </section>
        <section className="panel layers">
          <h2>Layers</h2>
          {LAYERS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="switch"
              aria-checked={layers[key]}
              className="row"
              onClick={() => log.setLayers({ ...layers, [key]: !layers[key] })}
            >
              <span>{label}</span>
              <span aria-hidden="true">{layers[key] ? 'On' : 'Off'}</span>
            </button>
          ))}
        </section>
        <section className="panel isolate">
          <div className="split">
            <h2>Isolate</h2>
            {[['carrier', 'Airline'], ['continent', 'Continent']].map(([key, label]) => (
              <button
                key={key}
                type="button"
                className="row"
                aria-pressed={isolateBy === key}
                onClick={() => {
                  log.setIsolateBy(key);
                  log.setIsolated(null);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <div className={isolateBy === 'carrier' ? 'groups two' : 'groups'} data-filtering={isolated ? '' : undefined}>
            {groups.map(group => (
              <button
                key={group.key}
                type="button"
                className="row"
                title={group.name}
                aria-label={`${group.name}, ${plural(group.count, 'flight')}`}
                aria-pressed={isolated === group.key}
                onClick={() => log.setIsolated(isolated === group.key ? null : group.key)}
              >
                <span>{group.label}</span>
                <span>{group.count}</span>
              </button>
            ))}
          </div>
        </section>
      </aside>

      <main className="mid" data-close={close ? '' : undefined}>
        <section className="stage globe" aria-label="Globe">
          <canvas
            ref={globeCanvas}
            role="img"
            aria-label="Globe of flown routes. Drag to rotate, scroll or pinch to zoom, click an airport to lock it. The airport list locks them too."
          />
          <div className="switch" role="group" aria-label="Zoom">
            <button type="button" aria-pressed={!close} onClick={() => zoomTo(false)}>Full</button>
            <button type="button" aria-pressed={close} onClick={() => zoomTo(true)}>Close-up</button>
          </div>
          <GlobeStyle />
        </section>
        <section className="stage terrain" aria-label="Flights per month">
          <canvas ref={terrainCanvas} role="img" aria-label="Terrain of flights per month. Each peak is one month, as tall as the flights in it." />
          <h2 className="stage-title">Flights per month</h2>
        </section>
      </main>

      <aside className="side side-right" aria-label="Totals and airports">
        <section className="panel totals">
          <div className="figure">{formatInt(totals.distanceKm)} <small>km</small></div>
          <div className="dim">{totals.earthCircuits.toFixed(2)} times around Earth</div>
          <dl className="pairs">
            <div className="row"><dt>Flights</dt><dd>{totals.flights}</dd></div>
            <div className="row"><dt>Hours</dt><dd>{totals.hoursInAir.toFixed(1)}</dd></div>
            <div className="row"><dt>Airports</dt><dd>{totals.airports}</dd></div>
            <div className="row"><dt>Countries</dt><dd>{totals.countries}</dd></div>
          </dl>
        </section>
        {locked && (
          <section className="panel locked" aria-live="polite">
            <div className="split baseline">
              <span className="figure">{locked.code}</span>
              <span>{plural(locked.visits, 'visit')}</span>
            </div>
            <div className="locked-name">{airportName(locked)}</div>
            <div className="position">{formatPosition(locked)}</div>
            <dl>
              <div className="row"><dt>Dep / arr</dt><dd>{locked.departures} / {locked.arrivals}</dd></div>
              <div className="row"><dt>First</dt><dd>{formatDate(locked.firstVisit)}</dd></div>
              <div className="row"><dt>Last</dt><dd>{formatDate(locked.lastVisit)}</dd></div>
            </dl>
          </section>
        )}
        <section className="airports">
          <div className="split dim"><h2>Airport</h2><span>Visits</span></div>
          <div className="scroll" ref={listRef}>
            {stats.airports.map(airport => (
              <button
                key={airport.code}
                type="button"
                className="row pick"
                aria-pressed={airport.code === lockCode}
                onClick={() => lockOn(airport.code)}
              >
                <span className="code">{airport.code}</span>
                <span className="city">{airport.city}</span>
                <span>{airport.visits}</span>
              </button>
            ))}
          </div>
        </section>
      </aside>
    </div>
  );
}
