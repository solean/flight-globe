'use client';

import { formatDate, formatInt, plural, restyleDates } from '../../lib/format';
import { useFlightLog } from './FlightLog';

export default function LogbookView() {
  const { focusAirport, passport } = useFlightLog();
  const { airports, records, years } = passport;
  const carriers = passport.carriers.filter(c => c.flights > 0);
  const topShare = Math.max(...carriers.map(c => c.share), Number.EPSILON);
  const named = passport.totals.carriers;

  return (
    <main>
      <h1 className="sr-only">Logbook</h1>
      <dl className="cells records">
        {records.map(record => (
          <div key={record.id} className="cell">
            <dt>{record.label}</dt>
            <dd className="record-value">{record.value}</dd>
            <dd className="dim">{restyleDates(record.detail)}</dd>
          </div>
        ))}
      </dl>
      <div className="ledgers">
        <section>
          <h2>{plural(airports.length, 'airport')}</h2>
          <table>
            <thead>
              <tr>
                <th scope="col">Code</th><th scope="col">City</th><th scope="col" className="num">Visits</th>
                <th scope="col" className="num">Dep</th><th scope="col" className="num">Arr</th>
                <th scope="col" className="num">First</th><th scope="col" className="num">Last</th>
              </tr>
            </thead>
            <tbody>
              {airports.map(a => (
                <tr key={a.code} className="linked">
                  <th scope="row">
                    <button type="button" title="Show on the globe" onClick={() => focusAirport(a.code)}>{a.code}</button>
                  </th>
                  <td>{a.city}</td>
                  <td className="num">{a.visits}</td>
                  <td className="num">{a.departures}</td>
                  <td className="num">{a.arrivals}</td>
                  <td className="num">{formatDate(a.firstVisit)}</td>
                  <td className="num">{formatDate(a.lastVisit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section>
          <h2>{plural(named, 'carrier')} by distance</h2>
          <table>
            <thead>
              <tr>
                <th scope="col">Carrier</th><th scope="col" className="num">Flights</th><th scope="col" className="num">Km</th>
                <th scope="col" className="num">Share</th><td className="bar" />
              </tr>
            </thead>
            <tbody>
              {carriers.map(c => (
                <tr key={c.code ?? 'unknown'}>
                  <th scope="row">{c.name}</th>
                  <td className="num">{c.flights}</td>
                  <td className="num">{formatInt(c.distanceKm)}</td>
                  <td className="num">{(c.share * 100).toFixed(1)}%</td>
                  <td className="bar"><span className="ticks" aria-hidden="true"><span style={{ width: `${Math.max(1.5, (c.share / topShare) * 100)}%` }} /></span></td>
                </tr>
              ))}
            </tbody>
          </table>
          <h2>{plural(years.length, 'year')}</h2>
          <table>
            <thead>
              <tr>
                <th scope="col">Year</th><th scope="col" className="num">Flights</th><th scope="col" className="num">Km</th>
                <th scope="col" className="num">Hours</th><th scope="col" className="num">Countries</th><th scope="col" className="num">Trips</th>
              </tr>
            </thead>
            <tbody>
              {years.map(y => (
                <tr key={y.year}>
                  <th scope="row">{y.year}</th>
                  <td className="num">{y.flights}</td>
                  <td className="num">{formatInt(y.distanceKm)}</td>
                  <td className="num">{y.hours.toFixed(1)}</td>
                  <td className="num">{y.countries}</td>
                  <td className="num">{y.trips}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </main>
  );
}
