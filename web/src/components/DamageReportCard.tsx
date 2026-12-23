import { CheckCircle2, Eye, HelpCircle, XCircle } from 'lucide-react';
import type { DamageReport } from '../types/api';
import { formatLabel } from '../lib/format';

interface DamageReportCardProps {
  report: DamageReport;
  compact?: boolean;
}

function BoolValue({
  value,
  trueLabel,
  falseLabel,
  trueTone = 'emerald',
}: {
  value: boolean | null;
  trueLabel: string;
  falseLabel: string;
  trueTone?: 'emerald' | 'amber' | 'rose';
}) {
  if (value === null) {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-400">
        <HelpCircle className="h-4 w-4" aria-hidden="true" />
        <span>Not reported</span>
      </span>
    );
  }

  const toneClass =
    value
      ? trueTone === 'amber'
        ? 'text-amber-300'
        : trueTone === 'rose'
          ? 'text-rose-300'
          : 'text-emerald-300'
      : 'text-slate-300';

  const Icon = value ? CheckCircle2 : XCircle;

  return (
    <span className={`inline-flex items-center gap-1.5 text-sm font-semibold ${toneClass}`}>
      <Icon className="h-4 w-4" aria-hidden="true" />
      <span>{value ? trueLabel : falseLabel}</span>
    </span>
  );
}

export function DamageReportCard({ report, compact = false }: DamageReportCardProps) {
  return (
    <div className={compact ? 'space-y-3' : 'rounded-xl border border-slate-800 bg-[#0F172A] p-5'}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Eye className="h-4 w-4 text-blue-400" aria-hidden="true" />
          <h3 className="font-display text-sm font-semibold text-slate-100">
            Structured Damage Report
          </h3>
        </div>
        {report.analyzed_by && (
          <span className="text-xs text-slate-400 font-mono truncate max-w-[180px]">
            {report.analyzed_by}
          </span>
        )}
      </div>

      <dl className="mt-4 grid grid-cols-1 gap-4 border-t border-slate-800/80 pt-4 sm:grid-cols-3">
        <div>
          <dt className="text-xs text-slate-400">Damage Detected</dt>
          <dd className="mt-1">
            <BoolValue
              value={report.damage_detected}
              trueLabel="Yes — Damaged"
              falseLabel="No damage"
              trueTone="emerald"
            />
          </dd>
        </div>

        <div>
          <dt className="text-xs text-slate-400">Outer Box Only</dt>
          <dd className="mt-1">
            <BoolValue
              value={report.outer_box_only}
              trueLabel="Yes — Packaging only"
              falseLabel="No — Product affected"
              trueTone="amber"
            />
          </dd>
        </div>

        <div>
          <dt className="text-xs text-slate-400">Confidence</dt>
          <dd className="mt-1 flex items-center gap-2">
            {report.confidence !== null ? (
              <>
                <span className="font-mono text-sm font-semibold text-slate-100 tabular-nums">
                  {report.confidence}%
                </span>
                <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full rounded-full ${
                      report.confidence >= 80
                        ? 'bg-emerald-500'
                        : report.confidence >= 55
                          ? 'bg-amber-500'
                          : 'bg-rose-500'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, report.confidence))}%` }}
                  />
                </div>
              </>
            ) : (
              <span className="text-sm text-slate-400">—</span>
            )}
          </dd>
        </div>
      </dl>

      {(report.severity || report.recommended_decision || report.item_match !== null && report.item_match !== undefined) && (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-800/60 pt-3 text-xs text-slate-400">
          {report.severity && (
            <span>
              Severity: <strong className="font-medium text-slate-200">{formatLabel(report.severity)}</strong>
            </span>
          )}
          {report.item_match !== null && report.item_match !== undefined && (
            <span>
              Item match:{' '}
              <strong className={report.item_match ? 'font-medium text-emerald-300' : 'font-medium text-rose-300'}>
                {report.item_match ? 'Verified' : 'Mismatch'}
              </strong>
            </span>
          )}
          {report.recommended_decision && (
            <span>
              Recommendation:{' '}
              <strong className="font-medium text-slate-200">
                {formatLabel(report.recommended_decision)}
              </strong>
            </span>
          )}
        </div>
      )}

      {report.notes && (
        <p className="mt-3 rounded-lg bg-slate-900/90 px-3.5 py-2.5 text-sm leading-relaxed text-slate-300">
          {report.notes}
        </p>
      )}
    </div>
  );
}
