import type { MinimapState } from '../scene/WorldScene';

interface MinimapProps {
  state: MinimapState | null;
  onToggleMode: () => void;
  onWhistle: () => void;
}

/**
 * Tactile circular radar minimap (inspired by pinos.world's explorer compass)
 * showing your live Walk-Mode position & heading cone, your PopPop, companions,
 * and key landmarks across the clearing.
 */
export function Minimap({ state, onToggleMode, onWhistle }: MinimapProps) {
  if (!state) return null;
  const R = Math.max(12, state.landRadius || 14);
  const size = 104;
  const cx = size / 2;
  const cy = size / 2;
  const scale = (size * 0.4) / R;

  const toMap = (x: number, z: number) => ({
    x: cx + x * scale,
    y: cy + z * scale,
  });

  const creaturePt = toMap(state.creatureX, state.creatureZ);
  const playerPt = toMap(state.playerX, state.playerZ);
  // yaw = 0 faces -Z (up on map); rotate clockwise for +X
  const deg = (-state.playerYaw * 180) / Math.PI;

  return (
    <div className="minimap-wrap" aria-label="Clearing radar">
      <button
        type="button"
        className="minimap-disc"
        onClick={onToggleMode}
        title={state.mode === 'walk' ? 'Click to switch back to God View (Tab)' : 'Click to step into First-Person Walk Mode (Tab)'}
      >
        <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden="true">
          {/* Island turf ring */}
          <circle cx={cx} cy={cy} r={size * 0.42} fill="#e8e2ce" stroke="#5a503f" strokeWidth="1.2" strokeDasharray="3 2.5" />
          {/* Pond landmark */}
          <circle cx={cx + 5.2 * scale} cy={cy - 4.8 * scale} r={3.2 * scale} fill="#7bb7c4" opacity="0.72" />
          {/* Companion dots */}
          {state.companions.map((c, idx) => {
            const p = toMap(c.x, c.z);
            return <circle key={idx} cx={p.x} cy={p.y} r="3.2" fill="#e59a4a" stroke="#2c241b" strokeWidth="1" />;
          })}
          {/* Resident PopPop dot */}
          <circle cx={creaturePt.x} cy={creaturePt.y} r="4.6" fill="#4f7c54" stroke="#fdf9ee" strokeWidth="1.4" />
          {/* Player heading arrow when in Walk Mode */}
          {state.mode === 'walk' && (
            <g transform={`translate(${playerPt.x}, ${playerPt.y}) rotate(${deg})`}>
              <path d="M 0 -13 L -7 2 L 7 2 Z" fill="rgba(79, 124, 84, 0.24)" />
              <path d="M 0 -6 L 4 4 L 0 2 L -4 4 Z" fill="#2b261e" stroke="#fdf9ee" strokeWidth="0.9" />
            </g>
          )}
        </svg>
        <span className="minimap-mode-badge">{state.mode === 'walk' ? 'Walk' : 'God'}</span>
      </button>
      {state.mode === 'walk' && (
        <button
          type="button"
          className="minimap-whistle-btn"
          onClick={onWhistle}
          title="Whistle to get your PopPop's attention (E)"
        >
          E · Whistle
        </button>
      )}
    </div>
  );
}
