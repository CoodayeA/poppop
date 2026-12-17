import { useEffect, type CSSProperties } from 'react';
import type { GrowthCelebration } from '../../shared/types';
import { clearingAudio } from '../lib/audio';
import { celebrationCopy } from '../lib/celebration';

interface LevelUpCelebrationProps {
  event: GrowthCelebration;
  name: string;
  onDone: () => void;
}

const DISMISS_MS = 6000;

type SparkleStyle = CSSProperties & { '--dx': string; '--dy': string; '--d': string };

// Fixed burst positions so renders stay deterministic.
const SPARKLES: SparkleStyle[] = [
  { '--dx': '-118px', '--dy': '-34px', '--d': '0ms' },
  { '--dx': '-84px', '--dy': '-62px', '--d': '120ms' },
  { '--dx': '-40px', '--dy': '-78px', '--d': '60ms' },
  { '--dx': '8px', '--dy': '-86px', '--d': '180ms' },
  { '--dx': '52px', '--dy': '-70px', '--d': '40ms' },
  { '--dx': '96px', '--dy': '-48px', '--d': '150ms' },
  { '--dx': '124px', '--dy': '-10px', '--d': '90ms' },
  { '--dx': '-130px', '--dy': '18px', '--d': '210ms' },
  { '--dx': '112px', '--dy': '30px', '--d': '240ms' },
  { '--dx': '-20px', '--dy': '46px', '--d': '270ms' },
];

export function LevelUpCelebration({ event, name, onDone }: LevelUpCelebrationProps) {
  const copy = celebrationCopy(event, name);

  useEffect(() => {
    clearingAudio.playLevelUp();
    const timer = window.setTimeout(onDone, DISMISS_MS);
    return () => window.clearTimeout(timer);
    // Keyed by the event: a new growth moment restarts the chime and timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event.id]);

  return (
    <div className="levelup-overlay">
      <div
        key={event.id}
        className={`levelup-card${event.stageChanged ? ' is-stage' : ''}`}
        onClick={onDone}
      >
        <div className="levelup-sparkles" aria-hidden="true">
          {SPARKLES.map((style, i) => (
            <span key={i} className={`levelup-sparkle${i % 3 === 0 ? ' is-petal' : ''}`} style={style} />
          ))}
        </div>
        <div className="levelup-badges">
          <span className="levelup-level">Level {event.level}</span>
          <span className="levelup-stage">{copy.badge}</span>
        </div>
        <p className="levelup-title">{copy.title}</p>
        <p className="levelup-subtitle">{copy.subtitle}</p>
        <button
          type="button"
          className="levelup-close"
          aria-label="Dismiss"
          onClick={(e) => {
            e.stopPropagation();
            onDone();
          }}
        >
          ×
        </button>
      </div>
    </div>
  );
}
