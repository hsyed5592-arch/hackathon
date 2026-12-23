import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Loader2,
  Zap,
} from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import type { OrderRecord, PaymentRecoveryResult } from '../types/api';
import { ApiError, postPaymentFailed } from '../lib/api';
import { formatINR, formatLabel, formatTimestamp } from '../lib/format';

interface PaymentRecoveryViewProps {
  orders: OrderRecord[];
  initialOrderId?: string | null;
  onRecovered: () => void;
}

const FAILURE_PRESETS = [
  {
    id: 'upi_timeout',
    label: 'UPI timed out',
    value: 'UPI collect request timed out (GATEWAY_ERROR)',
  },
  {
    id: 'bank_declined',
    label: 'Bank declined',
    value: 'Bank declined transaction (ISSUER_DECLINED)',
  },
  {
    id: 'insufficient',
    label: 'Insufficient balance',
    value: 'Insufficient balance in account (INSUFFICIENT_FUNDS)',
  },
  {
    id: 'auth_failed',
    label: 'OTP / 3DS failed',
    value: 'Customer authentication timed out (3DS_TIMEOUT)',
  },
  {
    id: 'custom',
    label: 'Custom reason…',
    value: '',
  },
];

export function PaymentRecoveryView({
  orders,
  initialOrderId,
  onRecovered,
}: PaymentRecoveryViewProps) {
  const [orderId, setOrderId] = useState(initialOrderId || 'ORD-9002');
  const [presetId, setPresetId] = useState('upi_timeout');
  const [customReason, setCustomReason] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PaymentRecoveryResult | null>(null);
  const [copiedMessage, setCopiedMessage] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [showRaw, setShowRaw] = useState(false);

  useEffect(() => {
    if (initialOrderId) {
      setOrderId(initialOrderId);
    }
  }, [initialOrderId]);

  useEffect(() => {
    const matched = orders.find((o) => o.order_id === orderId);
    if (matched?.customer_email && !customerEmail) {
      setCustomerEmail(matched.customer_email);
    }
  }, [orders, orderId, customerEmail]);

  const selectedReason =
    presetId === 'custom'
      ? customReason.trim()
      : FAILURE_PRESETS.find((p) => p.id === presetId)?.value ?? FAILURE_PRESETS[0].value;

  const matchedOrder = orders.find((o) => o.order_id === orderId.trim());

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!orderId.trim()) {
      setError('Please enter an order ID.');
      return;
    }

    setError(null);
    setSubmitting(true);
    setResult(null);
    setCopiedMessage(false);
    setCopiedLink(false);

    try {
      const response = await postPaymentFailed({
        order_id: orderId.trim(),
        failure_reason: selectedReason || 'UPI collect request timed out (GATEWAY_ERROR)',
        customer_email: customerEmail.trim() || null,
      });
      setResult(response);
      setShowRaw(false);
      onRecovered();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Failed to trigger payment recovery webhook.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function copyText(text: string, type: 'message' | 'link') {
    try {
      await navigator.clipboard.writeText(text);
      if (type === 'message') {
        setCopiedMessage(true);
        window.setTimeout(() => setCopiedMessage(false), 2000);
      } else {
        setCopiedLink(true);
        window.setTimeout(() => setCopiedLink(false), 2000);
      }
    } catch {
      // Clipboard blocked in restricted browser contexts — ignore gracefully
    }
  }

  return (
    <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="border-b border-slate-800/80 pb-6">
        <p className="text-xs font-medium tracking-wide text-blue-400">
          Operations Console · Payment Recovery
        </p>
        <h1 className="mt-1.5 font-display text-2xl font-semibold tracking-tight text-slate-50 sm:text-3xl">
          Failed payment recovery
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-slate-400 leading-relaxed">
          Simulate or trigger a failed payment webhook via <code className="font-mono text-xs text-slate-300">POST /webhook/payment-failed</code> to generate a tailored customer recovery message and retry link.
        </p>
      </div>

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
        {/* Trigger panel */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#0F172A] p-6 space-y-5"
        >
          <div>
            <label
              htmlFor="recovery-order-id"
              className="block text-sm font-medium text-slate-200"
            >
              Order ID
            </label>
            <input
              id="recovery-order-id"
              type="text"
              value={orderId}
              onChange={(e) => setOrderId(e.target.value)}
              placeholder="ORD-9002"
              required
              className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 font-mono text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
            {orders.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {orders.slice(0, 5).map((o) => (
                  <button
                    key={o.order_id}
                    type="button"
                    onClick={() => {
                      setOrderId(o.order_id);
                      if (o.customer_email) setCustomerEmail(o.customer_email);
                    }}
                    className={`rounded border px-2 py-0.5 font-mono text-[11px] transition-colors cursor-pointer ${
                      orderId === o.order_id
                        ? 'border-blue-500/60 bg-blue-500/15 text-blue-200'
                        : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                    }`}
                  >
                    {o.order_id}
                  </button>
                ))}
              </div>
            )}
            {matchedOrder && (
              <p className="mt-2 text-xs text-slate-400 tabular-nums">
                {matchedOrder.item_summary} · <span className="font-mono text-slate-200">{formatINR(matchedOrder.amount_inr)}</span>
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="failure-reason-select"
              className="block text-sm font-medium text-slate-200"
            >
              Failure reason
            </label>
            <select
              id="failure-reason-select"
              value={presetId}
              onChange={(e) => setPresetId(e.target.value)}
              className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
            >
              {FAILURE_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
            </select>

            {presetId !== 'custom' ? (
              <p className="mt-1.5 font-mono text-[11px] text-slate-500">
                {selectedReason}
              </p>
            ) : (
              <input
                type="text"
                value={customReason}
                onChange={(e) => setCustomReason(e.target.value)}
                placeholder="Describe gateway failure reason…"
                className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            )}
          </div>

          <div>
            <label
              htmlFor="recovery-email"
              className="block text-sm font-medium text-slate-200"
            >
              Customer email <span className="font-normal text-slate-500">(optional)</span>
            </label>
            <input
              id="recovery-email"
              type="email"
              value={customerEmail}
              onChange={(e) => setCustomerEmail(e.target.value)}
              placeholder="customer@example.com"
              className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-3 text-xs text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !orderId.trim()}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-60 transition-colors cursor-pointer"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Generating Recovery…</span>
              </>
            ) : (
              <>
                <Zap className="h-4 w-4" aria-hidden="true" />
                <span>Trigger Payment Recovery</span>
              </>
            )}
          </button>
        </form>

        {/* Output column */}
        <div className="lg:col-span-7">
          {!result && !submitting && (
            <div className="flex min-h-[320px] flex-col items-center justify-center rounded-xl border border-slate-800/80 bg-[#0F172A]/60 px-6 py-12 text-center">
              <CreditCard className="h-10 w-10 text-slate-600" aria-hidden="true" />
              <h2 className="mt-4 font-display text-base font-semibold text-slate-200">
                Ready to recover abandoned checkouts
              </h2>
              <p className="mt-1.5 max-w-md text-sm text-slate-400">
                Send a failed payment webhook (default <code className="font-mono text-xs text-slate-300">ORD-9002</code>) to preview the generated customer outreach message and secure payment retry link.
              </p>
            </div>
          )}

          {submitting && (
            <div className="flex min-h-[320px] flex-col items-center justify-center rounded-xl border border-slate-800 bg-[#0F172A] px-6 py-12 text-center">
              <Loader2 className="h-9 w-9 animate-spin text-blue-400" aria-hidden="true" />
              <p className="mt-4 text-sm font-medium text-slate-200">
                Running recovery workflow…
              </p>
            </div>
          )}

          {result && (
            <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800/80 pb-4">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" aria-hidden="true" />
                  <div>
                    <h2 className="font-display text-lg font-semibold text-slate-50">
                      Recovery Message Generated
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-400 font-mono tabular-nums">
                      {result.order_id} · {formatLabel(result.status)}
                      {result.timestamp ? ` · ${formatTimestamp(result.timestamp)}` : ''}
                    </p>
                  </div>
                </div>
                {result.thread_id && (
                  <span className="rounded-md bg-slate-800 px-2.5 py-1 font-mono text-[11px] text-slate-300">
                    Thread: {result.thread_id}
                  </span>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-medium text-slate-400">
                    Generated Outreach Message
                  </h3>
                  <button
                    type="button"
                    onClick={() => void copyText(result.recovery_message, 'message')}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-400 hover:text-blue-300 cursor-pointer"
                  >
                    {copiedMessage ? (
                      <>
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copy message</span>
                      </>
                    )}
                  </button>
                </div>
                <div className="mt-2 rounded-lg border border-slate-800 bg-slate-950/80 p-4 text-sm leading-relaxed text-slate-200 whitespace-pre-wrap">
                  {result.recovery_message}
                </div>
              </div>

              <div>
                <h3 className="text-xs font-medium text-slate-400">Payment Retry Link</h3>
                {result.payment_link ? (
                  <div className="mt-2 flex flex-col gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] p-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <a
                      href={result.payment_link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-w-0 items-center gap-2 font-mono text-xs text-emerald-300 hover:text-emerald-200 underline underline-offset-2"
                    >
                      <span className="truncate">{result.payment_link}</span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    </a>
                    <button
                      type="button"
                      onClick={() => void copyText(result.payment_link!, 'link')}
                      className="inline-flex items-center justify-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-100 hover:bg-emerald-500/25 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {copiedLink ? (
                        <>
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Copy Link</span>
                        </>
                      )}
                    </button>
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-slate-500">
                    No separate payment retry URL was returned in this payload.
                  </p>
                )}
              </div>

              <div className="border-t border-slate-800/80 pt-3 text-xs">
                <p className="text-slate-400">
                  Trigger reason: <span className="text-slate-200">{result.failure_reason}</span>
                  {result.customer_email ? ` · Recipient: ${result.customer_email}` : ''}
                </p>
                <button
                  type="button"
                  onClick={() => setShowRaw((v) => !v)}
                  className="mt-2.5 font-medium text-blue-400 hover:text-blue-300 cursor-pointer"
                >
                  {showRaw ? 'Hide raw API response' : 'View raw API response'}
                </button>
                {showRaw && (
                  <pre className="mt-2 max-h-60 overflow-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-300">
                    {JSON.stringify(result.raw, null, 2)}
                  </pre>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
