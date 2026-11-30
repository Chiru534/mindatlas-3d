import React, { useState } from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  Wand2,
  Activity,
  CheckCircle2,
  XCircle,
  FileCheck2,
  TrendingUp,
} from 'lucide-react';
import { AutopsyReport, Curse } from '../types/necromancer';

interface CurseInspectorPanelProps {
  report: AutopsyReport;
  beforeVitality: number | null;
  appliedFixes: string[];
  resurrectionMode: 'local-ast' | 'ai-assisted' | null;
  onSelectCurse: (line: number) => void;
  onExorciseSingle: (ruleId: string) => void;
}

export const CurseInspectorPanel: React.FC<CurseInspectorPanelProps> = ({
  report,
  beforeVitality,
  appliedFixes,
  resurrectionMode,
  onSelectCurse,
  onExorciseSingle,
}) => {
  const [tab, setTab] = useState<'curses' | 'kiro'>('curses');
  const [severityFilter, setSeverityFilter] = useState<Curse['severity'] | null>(null);

  const severities: Curse['severity'][] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];
  const countOf = (sev: Curse['severity']) => report.curses.filter((c) => c.severity === sev).length;
  // A filter that no longer matches anything (e.g. after a fix) falls back to showing everything
  const activeFilter = severityFilter && countOf(severityFilter) > 0 ? severityFilter : null;
  // Worst first, then top-to-bottom through the file
  const visibleCurses = report.curses
    .filter((c) => !activeFilter || c.severity === activeFilter)
    .sort(
      (a, b) => severities.indexOf(a.severity) - severities.indexOf(b.severity) || a.line - b.line
    );
  const titleCase = (sev: string) => sev.charAt(0) + sev.slice(1).toLowerCase();

  const stripeStyle = (sev: Curse['severity']) => {
    switch (sev) {
      case 'CRITICAL':
        return 'border-l-rose-500';
      case 'HIGH':
        return 'border-l-orange-400';
      case 'MEDIUM':
        return 'border-l-amber-400';
      default:
        return 'border-l-slate-500';
    }
  };

  const badgeStyle = (sev: Curse['severity']) => {
    switch (sev) {
      case 'CRITICAL':
        return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
      case 'HIGH':
        return 'bg-orange-500/15 text-orange-300 border-orange-500/30';
      case 'MEDIUM':
        return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
      default:
        return 'bg-slate-700/40 text-slate-300 border-slate-600/40';
    }
  };

  return (
    <aside className="flex flex-col h-full bg-slate-900 border border-slate-800/90 rounded-xl overflow-hidden">
      {/* Telemetry Metrics Strip */}
      <div className="grid grid-cols-3 border-b border-slate-800/90 bg-slate-850 divide-x divide-slate-800/80">
        <div className="p-2.5 text-center">
          <div className="text-[11px] text-slate-400">Complexity</div>
          <div className="text-sm font-bold font-mono text-white">
            {report.cyclomaticComplexity}
          </div>
        </div>
        <div className="p-2.5 text-center">
          <div className="text-[11px] text-slate-400">Est. cleanup</div>
          <div className="text-sm font-bold font-mono text-amber-400">
            {report.estimatedDebtHours}h
          </div>
        </div>
        <div className="p-2.5 text-center">
          <div className="text-[11px] text-slate-400">Compiler errors</div>
          <div
            className={`text-sm font-bold font-mono ${
              report.diagnostics.length === 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {report.diagnostics.length}
          </div>
        </div>
      </div>

      {/* Before -> After Vitality Delta Banner */}
      {beforeVitality !== null && beforeVitality < report.vitalityScore && (
        <div className="px-3 py-2 bg-emerald-500/10 border-b border-emerald-500/25 flex items-center justify-between text-xs font-mono">
          <span className="flex items-center gap-1.5 text-emerald-300 font-semibold">
            <TrendingUp className="w-3.5 h-3.5" />
            Restored by {resurrectionMode === 'ai-assisted' ? 'AI rewrite' : 'the local engine'}
          </span>
          <span className="text-white font-bold">
            {beforeVitality}% &rarr; <span className="text-emerald-400">{report.vitalityScore}%</span>
          </span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex border-b border-slate-800/90 bg-slate-850 p-1 gap-1">
        <button
          onClick={() => setTab('curses')}
          className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
            tab === 'curses'
              ? 'bg-slate-800 text-white'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
          <span>Curses ({report.curses.length})</span>
        </button>
        <button
          onClick={() => setTab('kiro')}
          className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
            tab === 'kiro'
              ? 'bg-slate-800 text-white'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <FileCheck2 className="w-3.5 h-3.5 text-emerald-400" />
          <span>
            Kiro policies ({report.policies.filter((p) => p.passed).length}/{report.policies.length})
          </span>
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {tab === 'curses' ? (
          report.curses.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-6 gap-3">
              <div className="w-12 h-12 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
                <ShieldCheck className="w-6 h-6 text-emerald-400" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">It&rsquo;s alive. No curses remain.</h3>
                <p className="text-xs text-slate-400 mt-1">
                  Every security, async and legacy-API problem this tool checks for is gone.
                </p>
              </div>
              {appliedFixes.length > 0 && (
                <div className="w-full mt-2 text-left bg-slate-900/80 border border-slate-800 rounded-lg p-3 space-y-1">
                  <div className="text-[11px] text-emerald-300 font-semibold mb-1.5">
                    What was fixed
                  </div>
                  {appliedFixes.map((fix, i) => (
                    <div key={i} className="text-[11px] text-slate-300 flex items-start gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                      <span>{fix}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by severity">
                {severities
                  .filter((sev) => countOf(sev) > 0)
                  .map((sev) => (
                    <button
                      key={sev}
                      onClick={() => setSeverityFilter(activeFilter === sev ? null : sev)}
                      aria-pressed={activeFilter === sev}
                      className={`px-2 py-1 rounded-md border text-[11px] font-semibold transition-colors cursor-pointer ${badgeStyle(
                        sev
                      )} ${
                        activeFilter === sev
                          ? 'ring-1 ring-slate-200'
                          : activeFilter
                          ? 'opacity-45 hover:opacity-80'
                          : 'hover:brightness-125'
                      }`}
                    >
                      {countOf(sev)} {titleCase(sev)}
                    </button>
                  ))}
              </div>
              {visibleCurses.map((curse) => (
              <div
                key={curse.id}
                onClick={() => onSelectCurse(curse.line)}
                className={`p-3 rounded-lg bg-slate-850 border border-slate-800 border-l-2 ${stripeStyle(
                  curse.severity
                )} hover:bg-slate-800/70 transition-colors cursor-pointer space-y-2`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${badgeStyle(
                      curse.severity
                    )}`}
                  >
                    {titleCase(curse.severity)}
                  </span>
                  <span className="text-[11px] font-mono text-slate-400">Line {curse.line}</span>
                </div>

                <h4 className="text-[13px] font-semibold text-slate-50 leading-snug">{curse.title}</h4>
                <p className="text-[11px] text-slate-400 leading-relaxed">{curse.description}</p>

                <div className="text-[11px] font-mono bg-slate-950 border border-slate-800/90 rounded px-2 py-1.5 text-rose-300 truncate">
                  {curse.snippet}
                </div>

                {curse.manualReview ? (
                  <div className="pt-1 text-[10px] leading-relaxed text-amber-300/90 bg-amber-500/10 border border-amber-500/25 rounded px-2 py-1.5">
                    <span className="font-semibold">Manual review:</span> {curse.manualReview}
                  </div>
                ) : (
                  <div className="pt-1 flex items-center justify-between gap-2">
                    <span className="text-[10px] text-emerald-400/90 truncate">
                      Fix: {curse.fixSummary}
                    </span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onExorciseSingle(curse.ruleId);
                      }}
                      title="Fixes every curse of this type"
                      className="shrink-0 flex items-center gap-1 px-2 py-1 rounded-md bg-violet-500/20 hover:bg-violet-500/30 text-violet-300 border border-violet-500/30 text-[10px] font-semibold transition-colors cursor-pointer"
                    >
                      <Wand2 className="w-3 h-3" />
                      <span>Fix</span>
                    </button>
                  </div>
                )}
              </div>
              ))}
            </>
          )
        ) : (
          <div className="space-y-2">
            <div className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-800 flex items-center gap-2 text-[11px] text-slate-300">
              <Activity className="w-4 h-4 text-violet-400 shrink-0" />
              <span>
                Checked live against{' '}
                <code className="text-violet-300 font-mono">
                  .kiro/hooks/resurrection-validator.json
                </code>
              </span>
            </div>
            {report.policies.map((policy) => (
              <div
                key={policy.id}
                className={`p-3 rounded-xl border ${
                  policy.passed
                    ? 'bg-emerald-500/5 border-emerald-500/25'
                    : 'bg-rose-500/5 border-rose-500/25'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono font-semibold text-white">
                    {policy.label}
                  </span>
                  {policy.passed ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  )}
                </div>
                <p className="text-[11px] text-slate-400 mt-1">{policy.detail}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
};
