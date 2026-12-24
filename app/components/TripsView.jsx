'use client';

import { useEffect, useMemo, useRef } from 'react';
import { centroid, greatCircleRadians, blockHours } from '../../lib/geo';
import { createGlobe } from '../../lib/draw/globe';
import { createLegs } from '../../lib/draw/legs';
import { formatDate, formatDay, formatInt, plural } from '../../lib/format';
import { useFlightLog } from './FlightLog';
import GlobeStyle from './GlobeStyle';
import useDrawing from './useDrawing';

/** Share of the pane's short side the farthest stop may sit from the centre. */
const TRIP_SPREAD = 0.38;

/** Centre and zoom that hold every stop of a trip. */
function frameTrip(stops) {
  const middle = centroid(stops);
  const reach = Math.max(0.12, ...stops.map(stop => greatCircleRadians(middle, stop)));
  const radius = Math.min(1.7, Math.max(0.44, TRIP_SPREAD / Math.sin(Math.min(1.35, reach))));
  return { lat: middle.lat * 0.8, lng: middle.lng, radius };
}

export default function TripsView() {
  const { airportByCode, flights, focusAirport, full, globeStyle, onEarthFail, passport, setTripStart, tripStart, world } = useFlightLog();
  const trips = passport.trips;
  // Trip ids are renumbered per year window; start dates are not.
  const found = trips.findIndex(t => t.start === tripStart);
  const index = found < 0 ? trips.length - 1 : found;
  const trip = trips[index];

  const detail = useMemo(() => {
    const legs = flights.filter(f => f.date >= trip.start && f.date <= trip.end);
    const codes = [...new Set(legs.flatMap(leg => [leg.src, leg.dest]))];
    return {
      legs,
      frame: frameTrip(codes.map(code => airportByCode.get(code))),
      globe: { flights: legs, stats: codes.map(code => ({ code, visits: 1 })) },
      hours: legs.reduce((sum, leg) => sum + blockHours(leg.distanceKm), 0)
    };
  }, [airportByCode, flights, trip]);

  const globeOptions = useMemo(() => ({ ...detail.globe, earth: globeStyle === 'earth' }), [detail, globeStyle]);
  const [globeCanvas, globeRef] = useDrawing(createGlobe, globeOptions, () => ({
    world,
    airports: airportByCode,
    homeBases: full.homeBases,
    visitedCountries: full.stamps.map(s => s.country),
    trip: true,
    onEarthFail,
    ...detail.frame
  }));
  const [legsCanvas] = useDrawing(createLegs, detail);

  useEffect(() => {
    globeRef.current.fly(detail.frame);
  }, [detail, globeRef]);

  const listRef = useRef(null);
  useEffect(() => {
    // Not scrollIntoView, which would also scroll the page on a phone.
    const list = listRef.current;
    const selected = list.querySelector('[aria-pressed="true"]');
    list.scrollTop = selected.offsetTop - list.offsetTop - (list.clientHeight - selected.offsetHeight) / 2;
  }, []);

  const step = by => setTripStart(trips[index + by].start);

  return (
    <div className="shell trips">
      <aside className="side trip-list scroll" aria-label="Trips, newest first" ref={listRef}>
        {trips.slice().reverse().map(t => (
          <button key={t.start} type="button" className="pick trip" aria-pressed={t === trip} onClick={() => setTripStart(t.start)}>
            <span>{t.focus.city}</span>
            <span>{plural(t.days, 'day')}</span>
            <span>{formatDate(t.start)}</span>
            <span>{formatInt(t.distanceKm)} km</span>
          </button>
        ))}
      </aside>
      <main className="mid">
        <section className="stage globe" aria-label="Trip on the globe">
          <canvas ref={globeCanvas} role="img" aria-label={`Globe showing the ${plural(trip.legs, 'leg')} of the trip to ${trip.focus.city}`} />
          <GlobeStyle />
        </section>
        <section className="stage legs" aria-label="Legs to scale">
          <canvas ref={legsCanvas} role="img" aria-label="Each leg drawn as a hump, sized by distance" />
          <h2 className="stage-title">Legs to scale</h2>
        </section>
      </main>
      <aside className="side trip-detail scroll" aria-label="Trip details">
        <div className="trip-title">
          <button type="button" disabled={index === 0} onClick={() => step(-1)} aria-label="Earlier trip">←</button>
          <div>
            <h1>{trip.focus.city}</h1>
            <div className="dim">{formatDay(trip.start)} — {formatDate(trip.end)}</div>
          </div>
          <button type="button" disabled={index === trips.length - 1} onClick={() => step(1)} aria-label="Later trip">→</button>
        </div>
        <div className="trip-facts">
          <dl className="facts">
            <div><dt>Distance</dt><dd>{formatInt(trip.distanceKm)} km</dd></div>
            <div><dt>Days</dt><dd>{trip.days}</dd></div>
            <div><dt>In air</dt><dd>{detail.hours.toFixed(1)} h</dd></div>
          </dl>
          <div className="tags">
            <span>{trip.international ? 'International' : 'Domestic'}</span>
            {trip.openJaw && <span>Open jaw</span>}
          </div>
          <table>
            <thead>
              <tr><th scope="col">Date</th><th scope="col">Flight</th><th scope="col">Route</th><th scope="col" className="num">Km</th></tr>
            </thead>
            <tbody>
              {detail.legs.map(leg => (
                <tr key={leg.id}>
                  <td>{formatDay(leg.date)}</td>
                  <td>{leg.flightno ?? '—'}</td>
                  <td className="route">
                    <button type="button" onClick={() => focusAirport(leg.src)} aria-label={`Show ${leg.src.toUpperCase()} on the globe`}>{leg.src}</button>
                    <span aria-label="to">→</span>
                    <button type="button" onClick={() => focusAirport(leg.dest)} aria-label={`Show ${leg.dest.toUpperCase()} on the globe`}>{leg.dest}</button>
                  </td>
                  <td className="num">{formatInt(leg.distanceKm)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </aside>
    </div>
  );
}
