import React, { useMemo } from 'react';

interface VitalityMonitorProps {
  vitalityScore: number;
  beforeVitality: number | null;
  curseCount: number;
}

const BEAT_WIDTH = 60;
const VIEW_WIDTH = 720; // 12 beats visible
const BEATS = 16; // plus 4 off-screen so the scroll loops seamlessly
const MID = 18;

/** One heartbeat (P bump, QRS spike, T bump) scaled by how alive the code is. */
function beatPath(x: number, strength: number): string {
  if (strength <= 0) return `L ${x + BEAT_WIDTH} ${MID}`;
  const p = 2.5 * strength;
  const r = 15 * strength;
  const s = 6 * strength;
  const t = 4 * strength;
  return [
    `L ${x + 10} ${MID}`,
    `Q ${x + 14} ${MID - p} ${x + 18} ${MID}`,
    `L ${x + 23} ${MID}`,
    `L ${x + 25} ${MID + s * 0.4}`,
    `L ${x + 28} ${MID - r}`,
    `L ${x + 31} ${MID + s}`,
    `L ${x + 34} ${MID}`,
    `L ${x + 40} ${MID}`,
    `Q ${x + 46} ${MID - t} ${x + 52} ${MID}`,
    `L ${x + BEAT_WIDTH} ${MID}`,
  ].join(' ');
}

/**
 * The header's vital-signs readout: a live ECG trace that flatlines on dead code
 * and beats harder as curses are removed.
 */
export const VitalityMonitor: React.FC<VitalityMonitorProps> = ({
  vitalityScore,
  beforeVitality,
  curseCount,
}) => {
  // Below 15% the patient is flatlining; above that the beat grows with the score.
  const strength = vitalityScore < 15 ? 0 : 0.35 + (vitalityScore / 100) * 0.65;

  const path = useMemo(() => {
    let d = `M 0 ${MID}`;
    for (let i = 0; i < BEATS; i++) d += ' ' + beatPath(i * BEAT_WIDTH, strength);
    return d;
  }, [strength]);

  const tone =
    vitalityScore >= 85
      ? { stroke: '#c2ea45', text: 'text-emerald-300', label: 'Alive' }
      : vitalityScore >= 50
      ? { stroke: '#fbbf24', text: 'text-amber-300', label: 'Weak pulse' }
      : vitalityScore >= 15
      ? { stroke: '#f96f69', text: 'text-rose-300', label: 'Critical' }
      : { stroke: '#f96f69', text: 'text-rose-300', label: 'No pulse' };

  const improved = beforeVitality !== null && beforeVitality < vitalityScore;

  return (
    <div
      role="status"
      aria-label={`Code vitality ${vitalityScore} percent, ${curseCount} problems found`}
      className="flex items-center gap-4 min-w-0 flex-1 h-12 pl-3 pr-4 rounded-lg bg-slate-950 border border-slate-800"
    >
      <svg
        viewBox={`0 0 ${VIEW_WIDTH} 36`}
        preserveAspectRatio="none"
        aria-hidden="true"
        className="flex-1 min-w-[80px] h-9 overflow-hidden"
      >
        <g className="ecg-trace">
          <path
            d={path}
            fill="none"
            stroke={tone.stroke}
            strokeWidth="1.6"
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </g>
      </svg>

      <div className="flex items-baseline gap-1.5 shrink-0 font-mono">
        {improved && (
          <span className="text-xs text-slate-500 line-through decoration-slate-600">
            {beforeVitality}
          </span>
        )}
        <span
          key={vitalityScore}
          className={`score-pop inline-block text-2xl font-bold leading-none tabular-nums ${tone.text}`}
        >
          {vitalityScore}
        </span>
        <span className="text-[11px] text-slate-400">% vitality</span>
      </div>

      <div className="hidden sm:flex flex-col shrink-0 leading-tight border-l border-slate-800 pl-3">
        <span className={`text-xs font-semibold ${tone.text}`}>{tone.label}</span>
        <span className="text-[11px] text-slate-400">
          {curseCount === 0 ? 'No curses left' : `${curseCount} ${curseCount === 1 ? 'curse' : 'curses'} found`}
        </span>
      </div>
    </div>
  );
};
