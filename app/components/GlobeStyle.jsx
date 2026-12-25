import { useFlightLog } from './FlightLog';

/** Switches every globe between the stipple and satellite imagery. */
export default function GlobeStyle() {
  const { earthFailed, globeStyle, setGlobeStyle } = useFlightLog();
  return (
    <div className="switch switch-right" role="group" aria-label="Globe style">
      <button type="button" aria-pressed={globeStyle === 'dots'} onClick={() => setGlobeStyle('dots')}>Dots</button>
      <button
        type="button"
        aria-pressed={globeStyle === 'earth'}
        disabled={earthFailed}
        title={earthFailed ? 'The satellite imagery could not be shown in this browser' : undefined}
        onClick={() => setGlobeStyle('earth')}
      >
        Earth
      </button>
    </div>
  );
}
