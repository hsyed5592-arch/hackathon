import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ImagePlus,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { type DragEvent, type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import type { OrderRecord, RefundClaimResult } from '../types/api';
import { ApiError, postRefundClaim } from '../lib/api';
import {
  formatDuration,
  formatINR,
  formatLabel,
  formatTimestamp,
  formatUsdCost,
  isValidImageFile,
} from '../lib/format';
import { DamageReportCard } from './DamageReportCard';

interface ReturnsViewProps {
  orders: OrderRecord[];
  initialOrderId?: string | null;
  onOrderSubmitted: (result: RefundClaimResult) => void;
  onJumpToApprovals: () => void;
}

const DEFAULT_COMPLAINT = 'My item arrived damaged';

export function ReturnsView({
  orders,
  initialOrderId,
  onOrderSubmitted,
  onJumpToApprovals,
}: ReturnsViewProps) {
  const [selectedOrderId, setSelectedOrderId] = useState<string>(initialOrderId || 'ORD-9001');
  const [useCustomOrder, setUseCustomOrder] = useState(false);
  const [customOrderId, setCustomOrderId] = useState('');
  const [message, setMessage] = useState(DEFAULT_COMPLAINT);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<RefundClaimResult | null>(null);
  const [traceExpanded, setTraceExpanded] = useState(true);
  const [rawExpanded, setRawExpanded] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (initialOrderId) {
      setSelectedOrderId(initialOrderId);
      setUseCustomOrder(false);
    }
  }, [initialOrderId]);

  useEffect(() => {
    // Prefer an actual order from backend if current selection isn't present and user hasn't typed custom
    if (orders.length > 0 && !useCustomOrder) {
      const exists = orders.some((o) => o.order_id === selectedOrderId);
      if (!exists && !initialOrderId) {
        const preferred =
          orders.find((o) => o.order_id === 'ORD-9001') ??
          orders.find((o) => o.order_id === 'ORD-9003') ??
          orders[0];
        setSelectedOrderId(preferred.order_id);
      }
    }
  }, [orders, selectedOrderId, useCustomOrder, initialOrderId]);

  useEffect(() => {
    if (!imageFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(imageFile);
    setPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [imageFile]);

  const activeOrder = useMemo(() => {
    const id = useCustomOrder ? customOrderId.trim() : selectedOrderId;
    return orders.find((o) => o.order_id === id) ?? null;
  }, [orders, useCustomOrder, customOrderId, selectedOrderId]);

  const effectiveOrderId = useCustomOrder ? customOrderId.trim() : selectedOrderId;

  // Build option list from real orders (never fabricating catalog/order data).
  // If backend hasn't returned orders yet, let user type or pick known test IDs cleanly.
  const orderOptions = useMemo(() => {
    if (orders.length > 0) {
      return orders;
    }
    return [];
  }, [orders]);

  function handleFileSelected(file: File | null) {
    setFileError(null);
    if (!file) {
      setImageFile(null);
      return;
    }
    const check = isValidImageFile(file);
    if (!check.valid) {
      setFileError(check.error || 'Invalid image file.');
      return;
    }
    setImageFile(file);
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0] ?? null;
    handleFileSelected(file);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!effectiveOrderId) {
      setSubmitError('Please select or enter an order ID.');
      return;
    }

    setSubmitError(null);
    setSubmitting(true);
    setResult(null);

    try {
      const claimResult = await postRefundClaim({
        order_id: effectiveOrderId,
        message: message.trim() || DEFAULT_COMPLAINT,
        image: imageFile,
      });
      setResult(claimResult);
      setTraceExpanded(claimResult.trace.length > 0);
      setRawExpanded(false);
      onOrderSubmitted(claimResult);
    } catch (err) {
      if (err instanceof ApiError) {
        setSubmitError(err.message);
      } else {
        setSubmitError('Failed to submit refund claim. Please check backend connectivity and try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleResetForm() {
    setMessage(DEFAULT_COMPLAINT);
    setImageFile(null);
    setFileError(null);
    setSubmitError(null);
    setResult(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }

  return (
    <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="border-b border-slate-800/80 pb-6">
        <p className="text-xs font-medium tracking-wide text-blue-400">
          Returns Portal · Snap-to-Refund
        </p>
        <h1 className="mt-1.5 font-display text-2xl font-semibold tracking-tight text-slate-50 sm:text-3xl">
          Submit a damage claim
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-slate-400 leading-relaxed">
          Upload a photo of your damaged item. Low-value verified claims are approved automatically, while high-value claims pause for manager approval via LangGraph HITL <code className="rounded bg-slate-800/90 px-1.5 py-0.5 font-mono text-xs text-slate-200">interrupt()</code>.
        </p>
      </div>

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
        {/* Form column */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#0F172A] p-6 space-y-5"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="refund-order-select"
                className="block text-sm font-medium text-slate-200"
              >
                Order ID
              </label>
              <button
                type="button"
                onClick={() => setUseCustomOrder((prev) => !prev)}
                className="text-xs font-medium text-blue-400 hover:text-blue-300 transition-colors cursor-pointer"
              >
                {useCustomOrder ? 'Select from orders' : 'Enter manually'}
              </button>
            </div>

            {useCustomOrder || orderOptions.length === 0 ? (
              <div className="mt-2 space-y-2">
                <input
                  id="refund-order-select"
                  type="text"
                  value={useCustomOrder ? customOrderId : selectedOrderId}
                  onChange={(e) => {
                    if (useCustomOrder) {
                      setCustomOrderId(e.target.value);
                    } else {
                      setSelectedOrderId(e.target.value);
                    }
                  }}
                  placeholder="e.g. ORD-9001 or ORD-9003"
                  required
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 font-mono text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                />
                {orderOptions.length === 0 && (
                  <div className="flex flex-wrap gap-2 text-xs">
                    <span className="text-slate-500">Quick fill:</span>
                    <button
                      type="button"
                      onClick={() => {
                        setUseCustomOrder(false);
                        setSelectedOrderId('ORD-9001');
                      }}
                      className="rounded border border-slate-700 bg-slate-800/80 px-2 py-0.5 font-mono text-slate-200 hover:border-blue-500/50 cursor-pointer"
                    >
                      ORD-9001 (₹1,299 Mug)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUseCustomOrder(false);
                        setSelectedOrderId('ORD-9003');
                      }}
                      className="rounded border border-slate-700 bg-slate-800/80 px-2 py-0.5 font-mono text-slate-200 hover:border-blue-500/50 cursor-pointer"
                    >
                      ORD-9003 (₹4,499 Keypad)
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <select
                id="refund-order-select"
                value={selectedOrderId}
                onChange={(e) => setSelectedOrderId(e.target.value)}
                className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
              >
                {orderOptions.map((order) => (
                  <option key={order.order_id} value={order.order_id}>
                    {order.order_id} — {formatINR(order.amount_inr)} · {order.item_summary} ({formatLabel(order.status)})
                  </option>
                ))}
              </select>
            )}

            {activeOrder && (
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                <span className="truncate max-w-[260px]">
                  {activeOrder.item_summary}
                </span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {formatINR(activeOrder.amount_inr)} · {formatLabel(activeOrder.status)}
                </span>
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="refund-complaint"
              className="block text-sm font-medium text-slate-200"
            >
              Describe the issue
            </label>
            <textarea
              id="refund-complaint"
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="My item arrived damaged…"
              className="mt-2 w-full resize-none rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          {/* Drag-and-drop Photo Uploader */}
          <div>
            <label className="block text-sm font-medium text-slate-200">
              Damage photo <span className="font-normal text-slate-500">(optional, recommended)</span>
            </label>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="sr-only"
              onChange={(e) => handleFileSelected(e.target.files?.[0] ?? null)}
            />

            {!previewUrl ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={onDrop}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`mt-2 flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-8 text-center transition-colors ${
                  isDragging
                    ? 'border-blue-400 bg-blue-500/10'
                    : 'border-slate-700 bg-slate-900/60 hover:border-slate-500 hover:bg-slate-900'
                }`}
              >
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-800 text-slate-300">
                  <ImagePlus className="h-5 w-5" aria-hidden="true" />
                </div>
                <p className="mt-3 text-sm font-medium text-slate-200">
                  Drop a photo here, or click to browse
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  JPG, PNG, WebP, or GIF up to 10 MB
                </p>
              </div>
            ) : (
              <div className="mt-2 overflow-hidden rounded-xl border border-slate-700 bg-slate-900">
                <div className="relative aspect-[16/10] w-full overflow-hidden bg-slate-950">
                  <img
                    src={previewUrl}
                    alt="Selected damage evidence preview"
                    className="h-full w-full object-contain"
                  />
                </div>
                <div className="flex items-center justify-between gap-3 border-t border-slate-800 px-3.5 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-slate-200">
                      {imageFile?.name}
                    </p>
                    {imageFile && (
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {(imageFile.size / 1024).toFixed(1)} KB
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
                    >
                      Replace
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setImageFile(null);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      aria-label="Remove uploaded image"
                      className="rounded-md p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {fileError && (
              <p className="mt-2 text-xs text-rose-400" role="alert">
                {fileError}
              </p>
            )}
          </div>

          {submitError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-3 text-xs text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
              <span>{submitError}</span>
            </div>
          )}

          <div className="flex items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={submitting || !effectiveOrderId}
              className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Analyzing Claim…</span>
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  <span>Submit Claim</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleResetForm}
              disabled={submitting}
              className="inline-flex items-center justify-center rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
              title="Reset form"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </form>

        {/* Results column */}
        <div className="lg:col-span-7 space-y-5">
          {!result && !submitting && (
            <div className="flex min-h-[340px] flex-col items-center justify-center rounded-xl border border-slate-800/80 bg-[#0F172A]/60 px-6 py-12 text-center">
              <ShieldCheck className="h-10 w-10 text-slate-600" aria-hidden="true" />
              <h2 className="mt-4 font-display text-base font-semibold text-slate-200">
                Instant claim triage
              </h2>
              <p className="mt-1.5 max-w-md text-sm text-slate-400 leading-relaxed">
                Submit a claim to see the live decision, structured damage report, and LangGraph execution trace returned by <code className="font-mono text-xs text-slate-300">POST /refund/claim</code>.
              </p>
              <div className="mt-6 grid w-full max-w-md grid-cols-1 gap-3 text-left text-xs text-slate-400 sm:grid-cols-3">
                <div className="rounded-lg bg-slate-900/90 p-3">
                  <p className="font-medium text-emerald-300">Auto-Approve</p>
                  <p className="mt-1 text-slate-500">Low-value verified damage (e.g. ORD-9001)</p>
                </div>
                <div className="rounded-lg bg-slate-900/90 p-3">
                  <p className="font-medium text-amber-300">HITL Interrupt</p>
                  <p className="mt-1 text-slate-500">High-value claims pause for manager review (e.g. ORD-9003)</p>
                </div>
                <div className="rounded-lg bg-slate-900/90 p-3">
                  <p className="font-medium text-slate-200">Idempotency</p>
                  <p className="mt-1 text-slate-500">Repeat claims are safely blocked</p>
                </div>
              </div>
            </div>
          )}

          {submitting && (
            <div className="flex min-h-[340px] flex-col items-center justify-center rounded-xl border border-slate-800 bg-[#0F172A] px-6 py-12 text-center">
              <Loader2 className="h-9 w-9 animate-spin text-blue-400" aria-hidden="true" />
              <h2 className="mt-4 font-display text-base font-semibold text-slate-100">
                Inspecting claim & evidence
              </h2>
              <p className="mt-1.5 max-w-sm text-sm text-slate-400">
                Forwarding multipart upload through the proxy to your FastAPI + LangGraph refund workflow…
              </p>
            </div>
          )}

          {result && (
            <>
              {/* Outcome Banner Card */}
              {result.outcome === 'auto_approved' && (
                <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/[0.07] p-6">
                  <div className="flex items-start gap-3.5">
                    <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-400" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="font-display text-lg font-semibold text-emerald-100">
                          Auto-Refund Approved
                        </h2>
                        {result.amount_inr !== undefined && (
                          <span className="font-mono text-lg font-semibold text-emerald-300 tabular-nums">
                            {formatINR(result.amount_inr)}
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 text-sm leading-relaxed text-emerald-100/85">
                        {result.message}
                      </p>
                      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-emerald-500/20 pt-3 text-xs text-emerald-200/80 font-mono tabular-nums">
                        <span>Order: {result.order_id}</span>
                        {result.refund_id && <span>Refund ID: {result.refund_id}</span>}
                        {result.thread_id && <span>Thread: {result.thread_id}</span>}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {result.outcome === 'hitl_paused' && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/[0.08] p-6">
                  <div className="flex items-start gap-3.5">
                    <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-amber-400" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="font-display text-lg font-semibold text-amber-100">
                          Paused for Manager Approval — LangGraph HITL <code className="font-mono text-base">interrupt()</code>
                        </h2>
                        {result.amount_inr !== undefined && (
                          <span className="font-mono text-lg font-semibold text-amber-300 tabular-nums">
                            {formatINR(result.amount_inr)}
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 text-sm leading-relaxed text-amber-100/85">
                        {result.message}
                      </p>
                      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-amber-500/20 pt-3.5">
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-amber-200/80 font-mono">
                          <span>Order: {result.order_id}</span>
                          {result.thread_id && <span>Thread: {result.thread_id}</span>}
                        </div>
                        <button
                          type="button"
                          onClick={onJumpToApprovals}
                          className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <span>Review in HITL Queue</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {result.outcome === 'duplicate_prevented' && (
                <div className="rounded-xl border border-emerald-500/25 bg-slate-900 p-6">
                  <div className="flex items-start gap-3.5">
                    <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-emerald-400" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <h2 className="font-display text-lg font-semibold text-slate-100">
                        Duplicate Refund Prevented
                      </h2>
                      <p className="mt-1.5 text-sm leading-relaxed text-slate-300">
                        {result.message}
                      </p>
                      <p className="mt-2 text-xs text-slate-400 leading-relaxed">
                        Idempotency safeguard active: repeated refund claims for the same order do not issue a second payout.
                      </p>
                      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-800 pt-3 text-xs text-slate-400 font-mono">
                        <span>Order: {result.order_id}</span>
                        <span>Status: {result.status}</span>
                        {result.refund_id && <span>Existing Refund: {result.refund_id}</span>}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {result.outcome === 'rejected' && (
                <div className="rounded-xl border border-rose-500/35 bg-rose-500/[0.06] p-6">
                  <div className="flex items-start gap-3.5">
                    <XCircle className="mt-0.5 h-6 w-6 shrink-0 text-rose-400" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <h2 className="font-display text-lg font-semibold text-rose-100">
                        Refund Claim Rejected
                      </h2>
                      <p className="mt-1.5 text-sm leading-relaxed text-rose-100/85">
                        {result.message}
                      </p>
                      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-rose-500/20 pt-3 text-xs text-rose-200/80 font-mono">
                        <span>Order: {result.order_id}</span>
                        <span>Status: {result.status}</span>
                        {result.thread_id && <span>Thread: {result.thread_id}</span>}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {result.outcome === 'unknown' && (
                <div className="rounded-xl border border-slate-700 bg-[#0F172A] p-6">
                  <div className="flex items-start gap-3.5">
                    <Clock className="mt-0.5 h-6 w-6 shrink-0 text-blue-400" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <h2 className="font-display text-lg font-semibold text-slate-100">
                        Claim Processed · {formatLabel(result.status)}
                      </h2>
                      <p className="mt-1.5 text-sm leading-relaxed text-slate-300">
                        {result.message}
                      </p>
                      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-800 pt-3 text-xs text-slate-400 font-mono">
                        <span>Order: {result.order_id}</span>
                        {result.refund_id && <span>Refund ID: {result.refund_id}</span>}
                        {result.thread_id && <span>Thread: {result.thread_id}</span>}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Structured Damage Report */}
              {result.damage_report && <DamageReportCard report={result.damage_report} />}

              {/* Expandable Agent Execution Trace */}
              <div className="rounded-xl border border-slate-800 bg-[#0F172A]">
                <button
                  type="button"
                  onClick={() => setTraceExpanded((v) => !v)}
                  className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <h3 className="font-display text-sm font-semibold text-slate-100">
                      Agent Execution Trace
                    </h3>
                    <span className="text-xs text-slate-400 tabular-nums">
                      {result.trace.length > 0 ? `${result.trace.length} steps` : 'Response details'}
                    </span>
                  </div>
                  {traceExpanded ? (
                    <ChevronUp className="h-4 w-4 text-slate-400" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden="true" />
                  )}
                </button>

                {traceExpanded && (
                  <div className="border-t border-slate-800/80 px-5 py-4">
                    {result.trace.length > 0 ? (
                      <ol className="space-y-4">
                        {result.trace.map((step, idx) => (
                          <li key={step.id} className="relative flex gap-3.5">
                            <div className="flex flex-col items-center">
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-slate-700 bg-slate-900 font-mono text-[11px] font-medium text-slate-300 tabular-nums">
                                {idx + 1}
                              </span>
                              {idx < result.trace.length - 1 && (
                                <span className="mt-1 w-px flex-1 bg-slate-800" aria-hidden="true" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1 pb-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-sm font-medium text-slate-100">
                                  {step.step}
                                </span>
                                <div className="flex items-center gap-3 font-mono text-[11px] text-slate-400 tabular-nums">
                                  {step.status && <span>{formatLabel(step.status)}</span>}
                                  {step.duration_ms !== undefined && <span>{formatDuration(step.duration_ms)}</span>}
                                  {step.tokens !== undefined && <span>{step.tokens} tok</span>}
                                  {step.cost_usd !== undefined && <span>{formatUsdCost(step.cost_usd)}</span>}
                                </div>
                              </div>
                              {step.summary && (
                                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                                  {step.summary}
                                </p>
                              )}
                              {step.timestamp && (
                                <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                                  {formatTimestamp(step.timestamp)}
                                </p>
                              )}
                            </div>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <p className="text-xs text-slate-400">
                        No step-by-step trace array was returned in this payload. Expand raw response below to inspect all backend fields.
                      </p>
                    )}

                    <div className="mt-4 border-t border-slate-800/80 pt-3">
                      <button
                        type="button"
                        onClick={() => setRawExpanded((v) => !v)}
                        className="text-xs font-medium text-blue-400 hover:text-blue-300 cursor-pointer"
                      >
                        {rawExpanded ? 'Hide raw API response' : 'View raw API response'}
                      </button>
                      {rawExpanded && (
                        <pre className="mt-2.5 max-h-64 overflow-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-300">
                          {JSON.stringify(result.raw, null, 2)}
                        </pre>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
