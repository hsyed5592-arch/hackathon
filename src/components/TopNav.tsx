import {
  ClipboardCheck,
  CreditCard,
  Loader2,
  MessageSquare,
  Package,
  RotateCcw,
  ShoppingBag,
  ShieldAlert,
  Store,
  LayoutDashboard,
} from 'lucide-react';
import type {
  AppMode,
  BackendConnectionState,
  OpsView,
  StorefrontView,
} from '../types/api';

interface TopNavProps {
  mode: AppMode;
  storefrontView: StorefrontView;
  opsView: OpsView;
  backendState: BackendConnectionState;
  pendingApprovals: number;
  onModeChange: (mode: AppMode) => void;
  onStorefrontViewChange: (view: StorefrontView) => void;
  onOpsViewChange: (view: OpsView) => void;
  onJumpToApprovals: () => void;
  onRetryHealth: () => void;
}

export function TopNav({
  mode,
  storefrontView,
  opsView,
  backendState,
  pendingApprovals,
  onModeChange,
  onStorefrontViewChange,
  onOpsViewChange,
  onJumpToApprovals,
  onRetryHealth,
}: TopNavProps) {
  const storefrontTabs: Array<{
    id: StorefrontView;
    label: string;
    icon: typeof ShoppingBag;
  }> = [
    { id: 'catalog', label: 'Catalog', icon: ShoppingBag },
    { id: 'returns', label: 'Snap-to-Refund', icon: RotateCcw },
    { id: 'chat', label: 'Support Chat', icon: MessageSquare },
  ];

  const opsTabs: Array<{
    id: OpsView;
    label: string;
    icon: typeof Package;
    badge?: number;
  }> = [
    { id: 'orders', label: 'Orders Snapshot', icon: Package },
    { id: 'recovery', label: 'Payment Recovery', icon: CreditCard },
    {
      id: 'approvals',
      label: 'HITL Queue & Audit',
      icon: ClipboardCheck,
      badge: pendingApprovals > 0 ? pendingApprovals : undefined,
    },
  ];

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#0B1120]/95 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* Brand Wordmark */}
        <button
          type="button"
          onClick={() => {
            onModeChange('storefront');
            onStorefrontViewChange('catalog');
          }}
          className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white font-display font-bold text-sm tracking-tight">
            CP
          </span>
          <span className="font-display text-lg font-semibold tracking-tight text-slate-50">
            CartPilot Ops
          </span>
        </button>

        {/* Two-mode Switch (desktop center) */}
        <nav
          aria-label="Workspace mode"
          className="hidden sm:flex items-center gap-1 rounded-lg bg-slate-900 p-1 border border-slate-800"
        >
          <button
            type="button"
            onClick={() => onModeChange('storefront')}
            className={`flex items-center gap-2 rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'storefront'
                ? 'bg-slate-800 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Store className="h-4 w-4" aria-hidden="true" />
            <span>Storefront</span>
          </button>
          <button
            type="button"
            onClick={() => onModeChange('ops')}
            className={`flex items-center gap-2 rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'ops'
                ? 'bg-slate-800 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
            <span>Ops Console</span>
            {pendingApprovals > 0 && (
              <span className="ml-0.5 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-amber-500/20 px-1.5 font-mono text-[11px] font-semibold text-amber-300 tabular-nums">
                {pendingApprovals}
              </span>
            )}
          </button>
        </nav>

        {/* Live Backend Status & Pending Approvals Badge */}
        <div className="flex items-center gap-2.5 shrink-0">
          {backendState === 'online' && (
            <div
              className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300 whitespace-nowrap shrink-0"
              aria-live="polite"
            >
              <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
              <span className="hidden md:inline">Backend Online</span>
              <span className="md:hidden">Online</span>
            </div>
          )}

          {(backendState === 'waking' || backendState === 'checking') && (
            <button
              type="button"
              onClick={onRetryHealth}
              className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-300 hover:bg-amber-500/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              aria-live="polite"
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              <span className="hidden md:inline">
                {backendState === 'checking' ? 'Connecting…' : 'Waking up live backend…'}
              </span>
              <span className="md:hidden">Waking…</span>
            </button>
          )}

          {(backendState === 'unconfigured' || backendState === 'error') && (
            <button
              type="button"
              onClick={onRetryHealth}
              className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/30 bg-rose-500/10 px-3 py-1 text-xs font-medium text-rose-300 hover:bg-rose-500/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              aria-live="polite"
            >
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden md:inline">
                {backendState === 'unconfigured' ? 'API Unset' : 'Offline — Retry'}
              </span>
              <span className="md:hidden">Retry</span>
            </button>
          )}

          {backendState === 'online' && (
            <button
              type="button"
              onClick={onJumpToApprovals}
              title="Open Manager HITL Approval Queue"
              className={`hidden sm:inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                pendingApprovals > 0
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600'
              }`}
            >
              <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{pendingApprovals} Pending</span>
            </button>
          )}
        </div>
      </div>

      {/* Sub-navigation bar (plus mobile mode toggle) */}
      <div className="border-t border-slate-800/70 bg-[#0D1526]">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 overflow-x-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-1 sm:gap-2">
            {mode === 'storefront'
              ? storefrontTabs.map((tab) => {
                  const Icon = tab.icon;
                  const active = storefrontView === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => onStorefrontViewChange(tab.id)}
                      className={`relative flex items-center gap-2 px-3 py-3 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                        active
                          ? 'border-blue-500 text-slate-50'
                          : 'border-transparent text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })
              : opsTabs.map((tab) => {
                  const Icon = tab.icon;
                  const active = opsView === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => onOpsViewChange(tab.id)}
                      className={`relative flex items-center gap-2 px-3 py-3 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                        active
                          ? 'border-blue-500 text-slate-50'
                          : 'border-transparent text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      <span>{tab.label}</span>
                      {tab.badge !== undefined && (
                        <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-amber-500/20 px-1.5 font-mono text-[11px] font-semibold text-amber-300 tabular-nums">
                          {tab.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
          </div>

          {/* Mobile mode switcher */}
          <div className="flex sm:hidden items-center gap-1 py-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onModeChange('storefront')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                mode === 'storefront'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400'
              }`}
            >
              Store
            </button>
            <button
              type="button"
              onClick={() => onModeChange('ops')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                mode === 'ops'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400'
              }`}
            >
              Ops{pendingApprovals > 0 ? ` (${pendingApprovals})` : ''}
            </button>
          </div>

          <span className="hidden lg:inline text-xs text-slate-500 whitespace-nowrap shrink-0">
            {mode === 'storefront' ? 'Customer View' : 'Manager Operations'}
          </span>
        </div>
      </div>
    </header>
  );
}
