'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { greatCircleKm } from '../../lib/geo';
import { buildPassport } from '../../lib/passport';

const FlightLogContext = createContext(null);

/** Key for flights whose number has no known carrier prefix. */
export const UNKNOWN_CARRIER = '?';

export const useFlightLog = () => useContext(FlightLogContext);

async function load(name) {
  const res = await fetch(`/api/${name}`);
  if (!res.ok) throw new Error(`Failed to load ${name}: ${res.status}`);
  return res.json();
}

/**
 * Loads the log once and holds what the views share: the year window, the
 * globe's filters and layers, and the locked airport. It sits in the root
 * layout, so all of that survives moving between views.
 */
export default function FlightLog({ children }) {
  const router = useRouter();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [year, setYear] = useState(null);
  const [isolateBy, setIsolateBy] = useState('carrier');
  const [isolated, setIsolated] = useState(null);
  const [layers, setLayers] = useState({ visited: true, spikes: true, night: false, moving: true });
  /** 'dots' or 'earth'. */
  const [globeStyle, setGlobeStyle] = useState('dots');
  const [earthFailed, setEarthFailed] = useState(false);
  const [lock, setLock] = useState(null);
  const [tripStart, setTripStart] = useState(null);
  /** Where the globe was left, and the airport another view asked it to fly to. */
  const cameraRef = useRef(null);
  const flyToRef = useRef(null);

  useEffect(() => {
    let mounted = true;
    Promise.all(['airports', 'flights', 'countries', 'airlines', 'world'].map(load))
      .then(([airports, flights, countries, airlines, world]) => {
        if (!mounted) return;
        const airportByCode = new Map(airports.map(a => [a.code, a]));
        const continentOf = new Map(countries.map(c => [c.code, c.continent]));
        const legs = flights
          .filter(f => f.date && airportByCode.has(f.src) && airportByCode.has(f.dest))
          .map(f => ({
            ...f,
            year: Number(f.date.slice(0, 4)),
            distanceKm: greatCircleKm(airportByCode.get(f.src), airportByCode.get(f.dest)),
            continent: continentOf.get(airportByCode.get(f.dest).country)
          }));
        const reference = { airports, countries, airlines };
        const full = buildPassport({ ...reference, flights: legs });
        setData({ reference, legs, world, airportByCode, full });
      })
      .catch(err => {
        console.error(err);
        if (mounted) setError(err instanceof Error ? err.message : 'Unknown error');
      });
    return () => {
      mounted = false;
    };
  }, []);

  const flights = useMemo(() => (data?.legs ?? []).filter(f => !year || f.year === year), [data, year]);

  /**
   * A year window reuses the home bases derived from the whole log. Deriving
   * them from a single year starts closing trips at whichever holiday airport
   * happens to dominate that year's dwell time.
   */
  const passport = useMemo(() => {
    if (!data) return null;
    if (!year) return data.full;
    return buildPassport({ ...data.reference, flights, homeBases: data.full.homeBases });
  }, [data, flights, year]);

  const onEarthFail = useCallback(() => {
    setEarthFailed(true);
    setGlobeStyle('dots');
  }, []);

  const focusAirport = useCallback(
    code => {
      setIsolated(null);
      setLock(code);
      flyToRef.current = code;
      router.push('/');
    },
    [router]
  );

  const value = {
    ...data,
    ready: Boolean(data),
    error,
    year,
    setYear,
    years: data?.full.years ?? [],
    flights,
    passport,
    isolateBy,
    setIsolateBy,
    isolated,
    setIsolated,
    layers,
    setLayers,
    globeStyle,
    setGlobeStyle,
    earthFailed,
    onEarthFail,
    lock,
    setLock,
    tripStart,
    setTripStart,
    focusAirport,
    cameraRef,
    flyToRef
  };
  return <FlightLogContext.Provider value={value}>{children}</FlightLogContext.Provider>;
}
