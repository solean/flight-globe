'use client';

import { useMemo } from 'react';
import { createShape } from '../../lib/draw/shape';
import { formatInt, formatRange, plural } from '../../lib/format';
import { useFlightLog } from './FlightLog';
import useDrawing from './useDrawing';

const COUNTRIES_IN_WORLD = 195;

function Stamp({ stamp }) {
  const { airportByCode, focusAirport, world } = useFlightLog();
  const options = useMemo(
    () => ({ shape: world.shapes[stamp.country], airports: stamp.airports.map(code => airportByCode.get(code)) }),
    [airportByCode, stamp, world]
  );
  const [canvas] = useDrawing(createShape, options);
  return (
    <article className="cell stamp">
      <div className="split baseline">
        <h2>
          <button type="button" onClick={() => focusAirport(stamp.airports[0])} title="Show on the globe">{stamp.name}</button>
        </h2>
        <span className={stamp.home ? 'home' : undefined}>{stamp.home ? 'Home' : plural(stamp.entries, 'entry', 'entries')}</span>
      </div>
      <div className="stamp-shape">
        <canvas
          ref={canvas}
          role="img"
          aria-label={`Outline of ${stamp.name}. Airports: ${stamp.airports.map(code => code.toUpperCase()).join(', ')}`}
        />
      </div>
      <div>{formatRange(stamp.firstVisit, stamp.lastVisit)}</div>
      <div className="split dim">
        <span>{plural(stamp.legs, 'leg')}{stamp.home && `, ${plural(stamp.entries, 'entry', 'entries')}`}</span>
        <span>{formatInt(stamp.distanceKm)} km</span>
      </div>
    </article>
  );
}

export default function StampsView() {
  const { passport } = useFlightLog();
  const { totals, continents } = passport;
  const stamps = useMemo(
    () => passport.stamps.slice().sort((a, b) => b.entries - a.entries || a.firstVisit.localeCompare(b.firstVisit)),
    [passport]
  );
  return (
    <main className="cells">
      <section className="cell">
        <div className="split baseline">
          <h1 className="figure">{totals.worldPercent.toFixed(1)}%</h1>
          <span>{totals.countries} of {COUNTRIES_IN_WORLD} countries</span>
        </div>
        <div className="world" aria-hidden="true">
          {Array.from({ length: COUNTRIES_IN_WORLD }, (_, i) => <i key={i} data-on={i < totals.countries ? '' : undefined} />)}
        </div>
        <dl className="continents">
          {continents.map(c => (
            <div key={c.code} className="split"><dt>{c.name}</dt><dd>{c.countries}</dd></div>
          ))}
        </dl>
      </section>
      {stamps.map(stamp => <Stamp key={stamp.country} stamp={stamp} />)}
    </main>
  );
}
