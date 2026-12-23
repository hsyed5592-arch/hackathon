import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { Fragment, useMemo, useState } from 'react';
import type { ApprovalDecisionResult, ApprovalItem, AuditLogItem } from '../types/api';
import { ApiError, postRefundApprove } from '../lib/api';
import {
  formatDuration,
  formatINR,
  formatINRCost,
  formatLabel,
  formatTimestamp,
  formatUsdCost,
} from '../lib/format';
import { DamageReportCard } from './DamageReportCard';

interface ApprovalsAuditViewProps {
  approvals: ApprovalItem[];
  auditLogs: AuditLogItem[];
  loadingApprovals: boolean;
  loadingAudit: boolean;
  approvalsError: string | null;
  auditError: string | null;
  onRefreshApprovals: () => void;
  onRefreshAudit: () => void;
  onDecisionComplete: (decision: ApprovalDecisionResult) => void;
}

export function ApprovalsAuditView({
  approvals,
  auditLogs,
  loadingApprovals,
  loadingAudit,
  approvalsError,
  auditError,
  onRefreshApprovals,
  onRefreshAudit,
  onDecisionComplete,
}: ApprovalsAuditViewProps) {
  const [submittingThread, setSubmittingThread] = useState<string | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [recentDecisions, setRecentDecisions] = useState<Record<string, ApprovalDecisionResult>>({});
  const [auditSearch, setAuditSearch] = useState('');
  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null);

  const pendingItems = useMemo(
    () =>
      approvals.filter((a) => {
        const s = a.status.toLowerCase();
        return s === 'pending' || s.includes('awaiting') || s.includes('paused') || s.includes('interrupt');
      }),
    [approvals]
  );

  const decidedItems = useMemo(
    () =>
      approvals.filter((a) => {
        const s = a.status.toLowerCase();
        return !(s === 'pending' || s.includes('awaiting') || s.includes('paused') || s.includes('interrupt'));
      }),
    [approvals]
  );

  const auditSummary = useMemo(() => {
    const totalTokens = auditLogs.reduce((sum, entry) => sum + (entry.tokens ?? 0), 0);
    const totalCostUsd = auditLogs.reduce((sum, entry) => sum + (entry.cost_usd ?? 0), 0);
    const totalCostInr = auditLogs.reduce((sum, entry) => sum + (entry.cost_inr ?? 0), 0);
    const hasCostUsd = auditLogs.some((e) => e.cost_usd !== null);
    const hasCostInr = auditLogs.some((e) => e.cost_inr !== null);
    const hasTokens = auditLogs.some((e) => e.tokens !== null);
    return { totalTokens, totalCostUsd, totalCostInr, hasCostUsd, hasCostInr, hasTokens };
  }, [auditLogs]);

  const filteredAudit = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (entry) =>
        entry.summary.toLowerCase().includes(q) ||
        entry.event_type.toLowerCase().includes(q) ||
        (entry.order_id?.toLowerCase().includes(q) ?? false) ||
        (entry.thread_id?.toLowerCase().includes(q) ?? false) ||
        (entry.actor?.toLowerCase().includes(q) ?? false) ||
        (entry.model?.toLowerCase().includes(q) ?? false)
    );
  }, [auditLogs, auditSearch]);

  async function handleDecision(threadId: string, approved: boolean) {
    setSubmittingThread(threadId);
    setDecisionError(null);
    try {
      const result = await postRefundApprove({ thread_id: threadId, approved });
      setRecentDecisions((prev) => ({ ...prev, [threadId]: result }));
      onDecisionComplete(result);
    } catch (err) {
      setDecisionError(
        err instanceof ApiError
          ? err.message
          : 'Could not submit manager decision. Please try again.'
      );
    } finally {
      setSubmittingThread(null);
    }
  }

  return (
    <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-10">
      {/* Section 1: Manager HITL Queue */}
      <div>
        <div className="flex flex-col gap-4 border-b border-slate-800/80 pb-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-medium tracking-wide text-amber-400">
              Operations Console · Human-in-the-Loop
            </p>
            <h1 className="mt-1.5 font-display text-2xl font-semibold tracking-tight text-slate-50 sm:text-3xl">
              Manager approval queue
            </h1>
            <p className="mt-1.5 text-sm text-slate-400">
              Review paused high-value refund claims from <code className="font-mono text-xs text-slate-300">GET /approvals</code> and resume threads via <code className="font-mono text-xs text-slate-300">POST /refund/approve</code>.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              onRefreshApprovals();
              onRefreshAudit();
            }}
            disabled={loadingApprovals || loadingAudit}
            className="inline-flex items-center gap-2 self-start rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer sm:self-auto"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loadingApprovals || loadingAudit ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Refresh Queue & Audit</span>
          </button>
        </div>

        {decisionError && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
            <span>{decisionError}</span>
          </div>
        )}

        {/* Recent decision confirmation banner */}
        {Object.values(recentDecisions).length > 0 && (
          <div className="mt-4 space-y-2">
            {Object.values(recentDecisions).slice(-2).map((d) => (
              <div
                key={`${d.thread_id}-${d.decided_at ?? d.status}`}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
                  d.approved
                    ? 'border-emerald-500/35 bg-emerald-500/[0.08] text-emerald-100'
                    : 'border-slate-700 bg-slate-900 text-slate-200'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  {d.approved ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-400" aria-hidden="true" />
                  ) : (
                    <XCircle className="h-5 w-5 text-rose-400" aria-hidden="true" />
                  )}
                  <span>
                    <strong className="font-semibold">
                      {d.approved ? 'Refund Approved' : 'Claim Declined'}
                    </strong>{' '}
                    — {d.message}
                  </span>
                </div>
                <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
                  {d.order_id && <span>{d.order_id}</span>}
                  {d.refund_id && (
                    <span className="rounded-md bg-emerald-500/20 px-2 py-0.5 font-semibold text-emerald-200">
                      Refund ID: {d.refund_id}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {loadingApprovals && approvals.length === 0 && (
          <div className="mt-6 grid grid-cols-1 gap-4 animate-pulse">
            <div className="h-44 rounded-xl border border-slate-800 bg-[#0F172A]" />
          </div>
        )}

        {!loadingApprovals && approvalsError && approvals.length === 0 && (
          <div className="mt-6 flex flex-col items-center justify-center rounded-xl border border-slate-800 bg-[#0F172A] px-6 py-10 text-center">
            <AlertCircle className="h-7 w-7 text-rose-400" aria-hidden="true" />
            <p className="mt-2.5 text-sm font-medium text-slate-100">Unable to load approvals</p>
            <p className="mt-1 max-w-md text-xs text-slate-400">{approvalsError}</p>
          </div>
        )}

        {!loadingApprovals && !approvalsError && pendingItems.length === 0 && (
          <div className="mt-6 flex flex-col items-center justify-center rounded-xl border border-slate-800/80 bg-[#0F172A]/70 px-6 py-10 text-center">
            <ClipboardCheck className="h-8 w-8 text-emerald-500/70" aria-hidden="true" />
            <h2 className="mt-3 font-display text-base font-semibold text-slate-100">
              Queue is clear
            </h2>
            <p className="mt-1 max-w-md text-xs text-slate-400">
              No claims are currently paused for manager review. Submit a high-value claim (like ORD-9003) in Snap-to-Refund to trigger a HITL approval card here.
            </p>
          </div>
        )}

        {/* Pending Queue Cards */}
        {pendingItems.length > 0 && (
          <div className="mt-6 space-y-4">
            {pendingItems.map((item) => {
              const busy = submittingThread === item.thread_id;
              return (
                <article
                  key={item.thread_id}
                  className="rounded-xl border border-amber-500/35 bg-[#0F172A] p-6"
                >
                  <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 flex-1 space-y-4">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="inline-flex items-center gap-1.5 rounded-md bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-300">
                          <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Awaiting Manager Approval</span>
                        </span>
                        <span className="font-mono text-sm font-semibold text-slate-100">
                          {item.order_id}
                        </span>
                        <span className="font-mono text-xs text-slate-500 truncate max-w-[240px]">
                          Thread: {item.thread_id}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
                        {item.amount_inr !== undefined && (
                          <span className="font-mono text-2xl font-semibold text-slate-50 tabular-nums">
                            {formatINR(item.amount_inr)}
                          </span>
                        )}
                        {item.item_summary && (
                          <span className="text-sm text-slate-300">{item.item_summary}</span>
                        )}
                        {item.customer_name && (
                          <span className="text-xs text-slate-400">
                            Customer: {item.customer_name}
                            {item.customer_email ? ` (${item.customer_email})` : ''}
                          </span>
                        )}
                      </div>

                      {item.claim_message && (
                        <p className="text-sm leading-relaxed text-slate-300">
                          “{item.claim_message}”
                        </p>
                      )}

                      {item.policy_reason && (
                        <p className="text-xs text-amber-200/80">
                          Policy trigger: {item.policy_reason}
                        </p>
                      )}

                      {item.damage_report && (
                        <div className="border-t border-slate-800/80 pt-4">
                          <DamageReportCard report={item.damage_report} compact />
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col gap-3 lg:w-64 shrink-0">
                      {item.evidence_url && (
                        <div className="overflow-hidden rounded-lg border border-slate-800 bg-slate-950">
                          <img
                            src={item.evidence_url}
                            alt={`Damage evidence for ${item.order_id}`}
                            referrerPolicy="no-referrer"
                            className="aspect-[4/3] w-full object-cover"
                          />
                        </div>
                      )}

                      <div className="flex flex-col gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDecision(item.thread_id, true)}
                          className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-60 transition-colors cursor-pointer"
                        >
                          {busy ? (
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          ) : (
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          )}
                          <span>Approve Refund</span>
                        </button>

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDecision(item.thread_id, false)}
                          className="flex w-full items-center justify-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-sm font-medium text-rose-200 hover:bg-rose-500/20 disabled:opacity-60 transition-colors cursor-pointer"
                        >
                          <XCircle className="h-4 w-4" aria-hidden="true" />
                          <span>Decline Claim</span>
                        </button>
                      </div>

                      {item.created_at && (
                        <p className="text-center font-mono text-[11px] text-slate-500 tabular-nums">
                          Queued {formatTimestamp(item.created_at)}
                        </p>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Recently Decided Approvals */}
        {decidedItems.length > 0 && (
          <div className="mt-6">
            <h2 className="text-xs font-medium text-slate-400">
              Completed Decisions ({decidedItems.length})
            </h2>
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
              {decidedItems.map((item) => {
                const isApproved = item.status.toLowerCase().includes('approv');
                return (
                  <div
                    key={`${item.thread_id}-decided`}
                    className="flex items-start justify-between gap-4 rounded-xl border border-slate-800 bg-[#0F172A] px-4 py-3.5"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-slate-100">
                          {item.order_id}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium ${
                            isApproved
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-rose-500/15 text-rose-300'
                          }`}
                        >
                          {isApproved ? (
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <XCircle className="h-3 w-3" aria-hidden="true" />
                          )}
                          <span>{formatLabel(item.status)}</span>
                        </span>
                      </div>
                      {item.refund_id && (
                        <p className="mt-1.5 font-mono text-[11px] text-emerald-300">
                          Refund ID: {item.refund_id}
                        </p>
                      )}
                      {item.decided_at && (
                        <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                          {formatTimestamp(item.decided_at)}
                        </p>
                      )}
                    </div>
                    {item.amount_inr !== undefined && (
                      <span className="font-mono text-sm font-semibold text-slate-200 whitespace-nowrap tabular-nums">
                        {formatINR(item.amount_inr)}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Section 2: Cost & Audit Log */}
      <div className="border-t border-slate-800/80 pt-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-display text-xl font-semibold tracking-tight text-slate-50">
              Audit & cost log
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Execution events and token/cost records returned by <code className="font-mono text-xs text-slate-300">GET /audit</code>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {auditSummary.hasTokens && (
              <span className="text-xs text-slate-400 font-mono tabular-nums">
                {auditSummary.totalTokens.toLocaleString('en-IN')} tokens
              </span>
            )}
            {auditSummary.hasCostUsd && (
              <span className="text-xs text-slate-300 font-mono tabular-nums">
                Total: {formatUsdCost(auditSummary.totalCostUsd)}
              </span>
            )}
            {auditSummary.hasCostInr && !auditSummary.hasCostUsd && (
              <span className="text-xs text-slate-300 font-mono tabular-nums">
                Total: {formatINRCost(auditSummary.totalCostInr)}
              </span>
            )}
            <button
              type="button"
              onClick={onRefreshAudit}
              disabled={loadingAudit}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingAudit ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Refresh Log</span>
            </button>
          </div>
        </div>

        <div className="mt-4 relative max-w-sm">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
            aria-hidden="true"
          />
          <input
            type="search"
            value={auditSearch}
            onChange={(e) => setAuditSearch(e.target.value)}
            placeholder="Filter audit events, order IDs, models…"
            className="w-full rounded-lg border border-slate-800 bg-slate-900 py-2 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
        </div>

        {loadingAudit && auditLogs.length === 0 && (
          <div className="mt-4 space-y-2 rounded-xl border border-slate-800 bg-[#0F172A] p-4 animate-pulse">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-9 rounded bg-slate-800/70" />
            ))}
          </div>
        )}

        {!loadingAudit && auditError && auditLogs.length === 0 && (
          <div className="mt-4 rounded-xl border border-slate-800 bg-[#0F172A] px-5 py-8 text-center text-xs text-rose-300">
            {auditError}
          </div>
        )}

        {!loadingAudit && !auditError && filteredAudit.length === 0 && (
          <div className="mt-4 rounded-xl border border-slate-800 bg-[#0F172A] px-5 py-8 text-center text-xs text-slate-400">
            {auditLogs.length === 0
              ? 'No audit events recorded yet.'
              : 'No audit rows match your search.'}
          </div>
        )}

        {filteredAudit.length > 0 && (
          <div className="mt-4 overflow-hidden rounded-xl border border-slate-800 bg-[#0F172A]">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 bg-slate-900/70 font-medium text-slate-400">
                  <tr>
                    <th className="px-4 py-3 whitespace-nowrap">Time</th>
                    <th className="px-4 py-3 whitespace-nowrap">Event</th>
                    <th className="px-4 py-3 whitespace-nowrap">Order</th>
                    <th className="px-4 py-3">Summary</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Tokens</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Cost</th>
                    <th className="px-4 py-3 whitespace-nowrap">Outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {filteredAudit.map((entry) => {
                    const expanded = expandedAuditId === entry.id;
                    const outcomeLower = (entry.outcome ?? '').toLowerCase();
                    const outcomeTone = outcomeLower.includes('fail') || outcomeLower.includes('reject')
                      ? 'text-rose-300'
                      : outcomeLower.includes('escalat') || outcomeLower.includes('pending') || outcomeLower.includes('warn')
                        ? 'text-amber-300'
                        : 'text-emerald-300';

                    return (
                      <Fragment key={entry.id}>
                        <tr
                          onClick={() => setExpandedAuditId(expanded ? null : entry.id)}
                          className="cursor-pointer hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="px-4 py-3 font-mono text-[11px] text-slate-400 whitespace-nowrap tabular-nums">
                            <span className="inline-flex items-center gap-1.5">
                              {expanded ? (
                                <ChevronUp className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                              )}
                              <span>{formatTimestamp(entry.timestamp)}</span>
                            </span>
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-200 whitespace-nowrap">
                            {formatLabel(entry.event_type)}
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-300 whitespace-nowrap">
                            {entry.order_id || '—'}
                          </td>
                          <td className="px-4 py-3 text-slate-300 max-w-[300px] truncate">
                            {entry.summary}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-slate-300 whitespace-nowrap tabular-nums">
                            {typeof entry.tokens === 'number' ? entry.tokens.toLocaleString('en-IN') : '—'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-slate-200 whitespace-nowrap tabular-nums">
                            {typeof entry.cost_usd === 'number'
                              ? formatUsdCost(entry.cost_usd)
                              : typeof entry.cost_inr === 'number'
                                ? formatINRCost(entry.cost_inr)
                                : '—'}
                          </td>
                          <td className={`px-4 py-3 whitespace-nowrap font-medium ${outcomeTone}`}>
                            {entry.outcome ? formatLabel(entry.outcome) : '—'}
                          </td>
                        </tr>
                        {expanded && (
                          <tr className="bg-slate-950/60">
                            <td colSpan={7} className="px-6 py-4 space-y-2.5">
                              <div className="flex flex-wrap gap-x-6 gap-y-1 text-[11px] text-slate-400 font-mono">
                                {entry.actor && <span>Actor: {entry.actor}</span>}
                                {entry.endpoint && <span>Endpoint: {entry.endpoint}</span>}
                                {entry.model && <span>Model: {entry.model}</span>}
                                {entry.thread_id && <span>Thread: {entry.thread_id}</span>}
                                {entry.latency_ms !== null && <span>Latency: {formatDuration(entry.latency_ms)}</span>}
                              </div>
                              <pre className="max-h-56 overflow-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-300 border border-slate-800">
                                {JSON.stringify(entry.raw, null, 2)}
                              </pre>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
