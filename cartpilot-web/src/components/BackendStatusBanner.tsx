import { AlertCircle, Loader2, RefreshCw, Settings2 } from 'lucide-react';
import type { BackendConnectionState } from '../types/api';

interface BackendStatusBannerProps {
  state: BackendConnectionState;
  message: string | null;
  retryCount: number;
  nextRetryIn: number | null;
  isRetrying: boolean;
  onRetry: () => void;
}

export function BackendStatusBanner({
  state,
  message,
  retryCount,
  nextRetryIn,
  isRetrying,
  onRetry,
}: BackendStatusBannerProps) {
  if (state === 'online' || state === 'checking') {
    return null;
  }

  if (state === 'waking') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="mx-auto mt-4 max-w-7xl px-4 sm:px-6 lg:px-8"
      >
        <div className="flex flex-col gap-3 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-amber-400" aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-amber-100">
                Waking up live backend…
              </p>
              <p className="mt-0.5 text-xs text-amber-200/75 leading-relaxed">
                The Render free-tier FastAPI server spins down when idle and typically wakes within ~50 seconds.
                {nextRetryIn !== null && nextRetryIn > 0
                  ? ` Auto-retrying in ${nextRetryIn}s (attempt ${retryCount + 1}).`
                  : ` Checking status (attempt ${retryCount + 1})…`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRetry}
            disabled={isRetrying}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-amber-400/30 bg-amber-500/15 px-3.5 py-2 text-xs font-medium text-amber-100 hover:bg-amber-500/25 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRetrying ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Retry Now</span>
          </button>
        </div>
      </div>
    );
  }

  if (state === 'unconfigured') {
    return (
      <div
        role="alert"
        className="mx-auto mt-4 max-w-7xl px-4 sm:px-6 lg:px-8"
      >
        <div className="flex flex-col gap-3 rounded-xl border border-slate-700 bg-slate-900/90 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Settings2 className="mt-0.5 h-5 w-5 shrink-0 text-blue-400" aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-slate-100">
                Backend URL not configured
              </p>
              <p className="mt-0.5 text-xs text-slate-400 leading-relaxed">
                Set <code className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-200">CARTPILOT_API_URL</code> in{' '}
                <span className="text-slate-200">Settings → Secrets</span> to your FastAPI server base URL (no trailing slash). Requests are proxied server-side via <code className="font-mono text-[11px] text-slate-300">/api/*</code>.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRetry}
            disabled={isRetrying}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-100 hover:bg-slate-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRetrying ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Check Again</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      role="alert"
      className="mx-auto mt-4 max-w-7xl px-4 sm:px-6 lg:px-8"
    >
      <div className="flex flex-col gap-3 rounded-xl border border-rose-500/30 bg-rose-500/[0.06] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" aria-hidden="true" />
          <div>
            <p className="text-sm font-medium text-rose-100">
              Could not reach live backend
            </p>
            <p className="mt-0.5 text-xs text-rose-200/75 leading-relaxed">
              {message || 'The server proxy could not reach your FastAPI backend. Please verify it is running and retry.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onRetry}
          disabled={isRetrying}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-rose-400/30 bg-rose-500/15 px-3.5 py-2 text-xs font-medium text-rose-100 hover:bg-rose-500/25 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isRetrying ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Retry</span>
        </button>
      </div>
    </div>
  );
}
