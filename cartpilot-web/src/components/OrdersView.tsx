import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Package,
  RefreshCw,
  RotateCcw,
  Search,
} from 'lucide-react';
import { Fragment, useMemo, useState } from 'react';
import type { OrderRecord } from '../types/api';
import { formatINR, formatLabel, formatTimestamp } from '../lib/format';

interface OrdersViewProps {
  orders: OrderRecord[];
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onOpenRecovery: (orderId: string) => void;
  onOpenRefund: (orderId: string) => void;
}

function getStatusBadgeClass(status: string): string {
  const s = status.toLowerCase();
  if (s.includes('refund_pending') || s.includes('awaiting') || s.includes('pending')) {
    return 'bg-amber-500/15 text-amber-300';
  }
  if (s.includes('fail') || s.includes('reject') || s.includes('cancel')) {
    return 'bg-rose-500/15 text-rose-300';
  }
  if (s.includes('refunded') || s.includes('delivered') || s.includes('paid') || s.includes('recovered')) {
    return 'bg-emerald-500/15 text-emerald-300';
  }
  return 'bg-slate-800 text-slate-300';
}

export function OrdersView({
  orders,
  loading,
  error,
  onRefresh,
  onOpenRecovery,
  onOpenRefund,
}: OrdersViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const stats = useMemo(() => {
    const totalValue = orders.reduce((acc, o) => acc + (o.amount_inr || 0), 0);
    const failedCount = orders.filter((o) => o.status.toLowerCase().includes('fail')).length;
    const pendingRefundCount = orders.filter((o) =>
      o.status.toLowerCase().includes('pending') || o.status.toLowerCase().includes('awaiting')
    ).length;
    return {
      count: orders.length,
      totalValue,
      failedCount,
      pendingRefundCount,
    };
  }, [orders]);

  const statuses = useMemo(() => {
    const set = new Set<string>();
    orders.forEach((o) => set.add(o.status));
    return Array.from(set);
  }, [orders]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (!q) return true;
      return (
        o.order_id.toLowerCase().includes(q) ||
        o.item_summary.toLowerCase().includes(q) ||
        (o.customer_name?.toLowerCase().includes(q) ?? false) ||
        (o.customer_email?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [orders, search, statusFilter]);

  return (
    <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-slate-800/80 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium tracking-wide text-blue-400">
            Operations Console · Orders
          </p>
          <h1 className="mt-1.5 font-display text-2xl font-semibold tracking-tight text-slate-50 sm:text-3xl">
            Orders snapshot
          </h1>
          <p className="mt-1.5 text-sm text-slate-400">
            Live order records pulled directly from <code className="font-mono text-xs text-slate-300">GET /store/orders</code>.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-2 self-start rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Refresh Orders</span>
        </button>
      </div>

      {/* Summary metrics strip derived strictly from live orders */}
      <dl className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-[#0F172A] px-4 py-4">
          <dt className="text-xs text-slate-400">Total Orders</dt>
          <dd className="mt-1 font-mono text-2xl font-semibold text-slate-50 tabular-nums">
            {stats.count}
          </dd>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0F172A] px-4 py-4">
          <dt className="text-xs text-slate-400">Order Volume</dt>
          <dd className="mt-1 font-mono text-2xl font-semibold text-slate-50 tabular-nums">
            {formatINR(stats.totalValue)}
          </dd>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0F172A] px-4 py-4">
          <dt className="text-xs text-slate-400">Failed Payments</dt>
          <dd className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${stats.failedCount > 0 ? 'text-rose-300' : 'text-slate-50'}`}>
            {stats.failedCount}
          </dd>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0F172A] px-4 py-4">
          <dt className="text-xs text-slate-400">Awaiting Approval</dt>
          <dd className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${stats.pendingRefundCount > 0 ? 'text-amber-300' : 'text-slate-50'}`}>
            {stats.pendingRefundCount}
          </dd>
        </div>
      </dl>

      {/* Toolbar */}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by order ID, item, or customer…"
            className="w-full rounded-lg border border-slate-800 bg-slate-900 py-2 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
        </div>

        {statuses.length > 0 && (
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by order status"
            className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-200 focus:border-blue-500 focus:outline-none self-start sm:self-auto"
          >
            <option value="all">All Statuses</option>
            {statuses.map((st) => (
              <option key={st} value={st}>
                {formatLabel(st)}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* States */}
      {loading && orders.length === 0 && (
        <div className="mt-6 space-y-2 rounded-xl border border-slate-800 bg-[#0F172A] p-4 animate-pulse">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-10 rounded bg-slate-800/70" />
          ))}
        </div>
      )}

      {!loading && error && orders.length === 0 && (
        <div className="mt-6 flex flex-col items-center justify-center rounded-xl border border-slate-800 bg-[#0F172A] px-6 py-12 text-center">
          <AlertCircle className="h-8 w-8 text-rose-400" aria-hidden="true" />
          <p className="mt-3 text-sm font-medium text-slate-100">Unable to load orders</p>
          <p className="mt-1 max-w-md text-xs text-slate-400">{error}</p>
          <button
            type="button"
            onClick={onRefresh}
            className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {!loading && !error && filtered.length === 0 && (
        <div className="mt-6 flex flex-col items-center justify-center rounded-xl border border-slate-800 bg-[#0F172A] px-6 py-12 text-center">
          <Package className="h-8 w-8 text-slate-500" aria-hidden="true" />
          <p className="mt-3 text-sm font-medium text-slate-100">
            {orders.length === 0 ? 'No orders returned yet' : 'No orders match your filter'}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {orders.length === 0
              ? 'Refresh once the live FastAPI backend is online.'
              : 'Clear your search query or change the status filter.'}
          </p>
        </div>
      )}

      {/* Table */}
      {filtered.length > 0 && (
        <div className="mt-6 overflow-hidden rounded-xl border border-slate-800 bg-[#0F172A]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800 bg-slate-900/70 text-xs font-medium text-slate-400">
                <tr>
                  <th className="px-4 py-3 whitespace-nowrap">Order ID</th>
                  <th className="px-4 py-3">Items</th>
                  <th className="px-4 py-3 whitespace-nowrap">Customer</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">Amount</th>
                  <th className="px-4 py-3 whitespace-nowrap">Status</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filtered.map((order) => {
                  const isExpanded = expandedId === order.order_id;
                  return (
                    <Fragment key={order.order_id}>
                      <tr className="hover:bg-slate-800/40 transition-colors">
                        <td className="px-4 py-3.5 font-mono text-xs font-semibold text-slate-100 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : order.order_id)}
                            className="inline-flex items-center gap-1.5 hover:text-blue-300 cursor-pointer"
                          >
                            {isExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                            )}
                            <span>{order.order_id}</span>
                          </button>
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-300 max-w-[260px] truncate">
                          {order.item_summary}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-400 whitespace-nowrap">
                          {order.customer_name || order.customer_email || '—'}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono text-xs font-semibold text-slate-100 whitespace-nowrap tabular-nums">
                          {formatINR(order.amount_inr)}
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium ${getStatusBadgeClass(order.status)}`}
                          >
                            {formatLabel(order.status)}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onOpenRecovery(order.order_id)}
                              title="Trigger failed payment recovery"
                              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-300 hover:border-blue-500/40 hover:text-blue-200 cursor-pointer"
                            >
                              <CreditCard className="h-3 w-3" aria-hidden="true" />
                              <span>Recover</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenRefund(order.order_id)}
                              title="Open Snap-to-Refund for this order"
                              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-300 hover:border-blue-500/40 hover:text-blue-200 cursor-pointer"
                            >
                              <RotateCcw className="h-3 w-3" aria-hidden="true" />
                              <span>Refund</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-slate-950/60">
                          <td colSpan={6} className="px-6 py-4">
                            <div className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-3">
                              <div>
                                <p className="text-slate-500">Payment & Fulfillment</p>
                                <p className="mt-1 text-slate-200">
                                  {order.payment_method ? formatLabel(order.payment_method) : '—'}
                                  {order.fulfillment_status ? ` · ${formatLabel(order.fulfillment_status)}` : ''}
                                </p>
                              </div>
                              <div>
                                <p className="text-slate-500">Customer Contact</p>
                                <p className="mt-1 text-slate-200">
                                  {order.customer_email || '—'}
                                  {order.shipping_city ? ` · ${order.shipping_city}` : ''}
                                </p>
                              </div>
                              <div>
                                <p className="text-slate-500">Timestamps / Reference</p>
                                <p className="mt-1 font-mono text-slate-300 tabular-nums">
                                  {formatTimestamp(order.updated_at || order.created_at)}
                                  {order.refund_id ? ` · ${order.refund_id}` : ''}
                                </p>
                              </div>
                            </div>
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
    </section>
  );
}
