'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { formatRange, plural } from '../../lib/format';
import { useFlightLog } from './FlightLog';

const VIEWS = [
  ['/', 'Globe'],
  ['/trips', 'Trips'],
  ['/stamps', 'Stamps'],
  ['/logbook', 'Logbook']
];

function summary(pathname, totals) {
  if (pathname === '/trips') return plural(totals.trips, 'trip');
  if (pathname === '/stamps') return plural(totals.countries, 'country', 'countries');
  return plural(totals.flights, 'flight');
}

/** The frame every view sits in: title, view tabs, and the year window. */
export default function Shell({ children }) {
  const pathname = usePathname();
  const { ready, error, passport, year, setYear, years } = useFlightLog();
  const onGlobe = pathname === '/';

  return (
    <div className="app" data-view={onGlobe ? 'globe' : pathname.slice(1)}>
      <header className="head">
        <Link href="/" className="brand">Flight globe</Link>
        <nav className="tabs" aria-label="Views">
          {VIEWS.map(([href, label]) => (
            <Link key={href} href={href} aria-current={pathname === href ? 'page' : undefined}>{label}</Link>
          ))}
        </nav>
        <div className="head-side">
          {ready && onGlobe && <span>{formatRange(passport.totals.firstFlight, passport.totals.lastFlight)}</span>}
          {ready && !onGlobe && (
            <>
              <span>{summary(pathname, passport.totals)}</span>
              <select
                aria-label="Year window"
                value={year ?? ''}
                onChange={event => setYear(Number(event.target.value) || null)}
              >
                <option value="">All years</option>
                {years.map(entry => (
                  <option key={entry.year} value={entry.year}>{entry.year}</option>
                ))}
              </select>
            </>
          )}
        </div>
      </header>
      {ready ? children : (
        <main className="notice" role="status">{error ? `${error}. Reload to try again.` : 'Loading flight log'}</main>
      )}
    </div>
  );
}
