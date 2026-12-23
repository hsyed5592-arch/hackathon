import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AppMode,
  ApprovalDecisionResult,
  ApprovalItem,
  AuditLogItem,
  BackendConnectionState,
  HealthData,
  OpsView,
  OrderRecord,
  ProductItem,
  RefundClaimResult,
  StorefrontView,
} from './types/api';
import {
  ApiError,
  fetchApprovals,
  fetchAudit,
  fetchCatalog,
  fetchHealth,
  fetchOrders,
} from './lib/api';
import { TopNav } from './components/TopNav';
import { BackendStatusBanner } from './components/BackendStatusBanner';
import { CatalogView } from './components/CatalogView';
import { ReturnsView } from './components/ReturnsView';
import { ChatView } from './components/ChatView';
import { OrdersView } from './components/OrdersView';
import { PaymentRecoveryView } from './components/PaymentRecoveryView';
import { ApprovalsAuditView } from './components/ApprovalsAuditView';

const AUTO_RETRY_SECONDS = 8;

export default function App() {
  const [mode, setMode] = useState<AppMode>('storefront');
  const [storefrontView, setStorefrontView] = useState<StorefrontView>('catalog');
  const [opsView, setOpsView] = useState<OpsView>('orders');

  // Health & backend wake-up state
  const [backendState, setBackendState] = useState<BackendConnectionState>('checking');
  const [backendMessage, setBackendMessage] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthData | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [nextRetryIn, setNextRetryIn] = useState<number | null>(null);
  const [isCheckingHealth, setIsCheckingHealth] = useState(false);

  // Domain data state (strictly from live backend — zero fake fallbacks)
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState<string | null>(null);

  const [approvals, setApprovals] = useState<ApprovalItem[]>([]);
  const [approvalsLoading, setApprovalsLoading] = useState(false);
  const [approvalsError, setApprovalsError] = useState<string | null>(null);

  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  // Cross-view handoff helpers
  const [chatPrompt, setChatPrompt] = useState<string | null>(null);
  const [refundOrderId, setRefundOrderId] = useState<string | null>(null);
  const [recoveryOrderId, setRecoveryOrderId] = useState<string | null>(null);

  const retryTimerRef = useRef<number | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const hasLoadedDataRef = useRef(false);

  const clearRetryTimers = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setNextRetryIn(null);
  }, []);

  const loadCatalog = useCallback(async () => {
    setCatalogLoading(true);
    setCatalogError(null);
    try {
      const items = await fetchCatalog();
      if (mountedRef.current) setProducts(items);
    } catch (err) {
      if (mountedRef.current) {
        setCatalogError(err instanceof ApiError ? err.message : 'Failed to load catalog.');
      }
    } finally {
      if (mountedRef.current) setCatalogLoading(false);
    }
  }, []);

  const loadOrders = useCallback(async () => {
    setOrdersLoading(true);
    setOrdersError(null);
    try {
      const items = await fetchOrders();
      if (mountedRef.current) setOrders(items);
    } catch (err) {
      if (mountedRef.current) {
        setOrdersError(err instanceof ApiError ? err.message : 'Failed to load orders.');
      }
    } finally {
      if (mountedRef.current) setOrdersLoading(false);
    }
  }, []);

  const loadApprovals = useCallback(async () => {
    setApprovalsLoading(true);
    setApprovalsError(null);
    try {
      const items = await fetchApprovals();
      if (mountedRef.current) setApprovals(items);
    } catch (err) {
      if (mountedRef.current) {
        setApprovalsError(err instanceof ApiError ? err.message : 'Failed to load approval queue.');
      }
    } finally {
      if (mountedRef.current) setApprovalsLoading(false);
    }
  }, []);

  const loadAudit = useCallback(async () => {
    setAuditLoading(true);
    setAuditError(null);
    try {
      const items = await fetchAudit();
      if (mountedRef.current) setAuditLogs(items);
    } catch (err) {
      if (mountedRef.current) {
        setAuditError(err instanceof ApiError ? err.message : 'Failed to load audit log.');
      }
    } finally {
      if (mountedRef.current) setAuditLoading(false);
    }
  }, []);

  const loadAllDomainData = useCallback(() => {
    void Promise.all([loadCatalog(), loadOrders(), loadApprovals(), loadAudit()]);
  }, [loadCatalog, loadOrders, loadApprovals, loadAudit]);

  const checkHealthRef = useRef<(isManual?: boolean) => Promise<void>>(async () => {});

  const scheduleAutoRetry = useCallback(() => {
    clearRetryTimers();
    let remaining = AUTO_RETRY_SECONDS;
    setNextRetryIn(remaining);

    countdownTimerRef.current = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        if (countdownTimerRef.current !== null) {
          window.clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
        }
        setNextRetryIn(0);
      } else {
        setNextRetryIn(remaining);
      }
    }, 1000);

    retryTimerRef.current = window.setTimeout(() => {
      void checkHealthRef.current(false);
    }, AUTO_RETRY_SECONDS * 1000);
  }, [clearRetryTimers]);

  const checkHealth = useCallback(
    async (isManual = false) => {
      clearRetryTimers();
      setIsCheckingHealth(true);
      if (isManual) {
        setBackendState((prev) => (prev === 'online' ? 'online' : 'checking'));
      }

      try {
        const data = await fetchHealth();
        if (!mountedRef.current) return;
        setHealth(data);
        setBackendState('online');
        setBackendMessage(null);
        setRetryCount(0);

        if (!hasLoadedDataRef.current || isManual) {
          hasLoadedDataRef.current = true;
          loadAllDomainData();
        }
      } catch (err) {
        if (!mountedRef.current) return;
        if (err instanceof ApiError) {
          if (err.code === 'CARTPILOT_API_URL_NOT_CONFIGURED') {
            setBackendState('unconfigured');
            setBackendMessage(err.message);
            return;
          }

          if (err.status === 502 || err.status === 503 || err.status === 504 || err.code === 'BACKEND_TIMEOUT' || err.code === 'BACKEND_UNREACHABLE' || err.code === 'NETWORK_ERROR') {
            setBackendState('waking');
            setBackendMessage(err.message);
            setRetryCount((c) => c + 1);
            scheduleAutoRetry();
            return;
          }

          setBackendState('error');
          setBackendMessage(err.message);
        } else {
          setBackendState('waking');
          setBackendMessage('Waiting for live backend to respond.');
          setRetryCount((c) => c + 1);
          scheduleAutoRetry();
        }
      } finally {
        if (mountedRef.current) {
          setIsCheckingHealth(false);
        }
      }
    },
    [clearRetryTimers, loadAllDomainData, scheduleAutoRetry]
  );

  useEffect(() => {
    checkHealthRef.current = checkHealth;
  }, [checkHealth]);

  useEffect(() => {
    mountedRef.current = true;
    void checkHealth(false);

    // Gentle background health check when online to keep pending_approvals badge fresh
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchHealth()
          .then((data) => {
            if (mountedRef.current) {
              setHealth(data);
              setBackendState('online');
              setBackendMessage(null);
            }
          })
          .catch(() => {
            // Do not aggressively reset UI on transient background poll failure
          });
      }
    }, 45_000);

    return () => {
      mountedRef.current = false;
      clearRetryTimers();
      window.clearInterval(poll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshHealthQuietly = useCallback(async () => {
    try {
      const data = await fetchHealth();
      if (mountedRef.current) {
        setHealth(data);
        setBackendState('online');
      }
    } catch {
      // Ignore quiet refresh error
    }
  }, []);

  const handleJumpToApprovals = useCallback(() => {
    setMode('ops');
    setOpsView('approvals');
    if (backendState === 'online') {
      void loadApprovals();
      void loadAudit();
    }
  }, [backendState, loadApprovals, loadAudit]);

  const handleAskAboutProduct = useCallback((product: ProductItem) => {
    setMode('storefront');
    setStorefrontView('chat');
    setChatPrompt(`Is ${product.title} (${product.sku}) in stock right now and eligible for Cash on Delivery?`);
  }, []);

  const handleRefundSubmitted = useCallback(
    (_result: RefundClaimResult) => {
      void refreshHealthQuietly();
      void loadOrders();
      void loadApprovals();
      void loadAudit();
    },
    [refreshHealthQuietly, loadOrders, loadApprovals, loadAudit]
  );

  const handlePaymentRecovered = useCallback(() => {
    void refreshHealthQuietly();
    void loadOrders();
    void loadAudit();
  }, [refreshHealthQuietly, loadOrders, loadAudit]);

  const handleApprovalDecision = useCallback(
    (_decision: ApprovalDecisionResult) => {
      void refreshHealthQuietly();
      void loadApprovals();
      void loadOrders();
      void loadAudit();
    },
    [refreshHealthQuietly, loadApprovals, loadOrders, loadAudit]
  );

  const pendingApprovals = health?.pending_approvals ?? 0;

  return (
    <div className="flex min-h-screen flex-col bg-[#0B1120] text-[#F8FAFC]">
      <TopNav
        mode={mode}
        storefrontView={storefrontView}
        opsView={opsView}
        backendState={backendState}
        pendingApprovals={pendingApprovals}
        onModeChange={(nextMode) => {
          setMode(nextMode);
          if (nextMode === 'ops' && backendState === 'online') {
            void loadOrders();
            void loadApprovals();
            void loadAudit();
          }
        }}
        onStorefrontViewChange={setStorefrontView}
        onOpsViewChange={(nextView) => {
          setOpsView(nextView);
          if (nextView === 'approvals' && backendState === 'online') {
            void loadApprovals();
            void loadAudit();
          } else if (nextView === 'orders' && backendState === 'online') {
            void loadOrders();
          }
        }}
        onJumpToApprovals={handleJumpToApprovals}
        onRetryHealth={() => void checkHealth(true)}
      />

      <BackendStatusBanner
        state={backendState}
        message={backendMessage}
        retryCount={retryCount}
        nextRetryIn={nextRetryIn}
        isRetrying={isCheckingHealth}
        onRetry={() => void checkHealth(true)}
      />

      <main className="flex-1">
        {mode === 'storefront' && storefrontView === 'catalog' && (
          <CatalogView
            products={products}
            loading={catalogLoading}
            error={catalogError}
            backendState={backendState}
            onRefresh={() => void loadCatalog()}
            onAskAboutProduct={handleAskAboutProduct}
          />
        )}

        {mode === 'storefront' && storefrontView === 'returns' && (
          <ReturnsView
            orders={orders}
            initialOrderId={refundOrderId}
            onOrderSubmitted={handleRefundSubmitted}
            onJumpToApprovals={handleJumpToApprovals}
          />
        )}

        {mode === 'storefront' && storefrontView === 'chat' && (
          <ChatView
            orders={orders}
            initialPrompt={chatPrompt}
            onPromptConsumed={() => setChatPrompt(null)}
          />
        )}

        {mode === 'ops' && opsView === 'orders' && (
          <OrdersView
            orders={orders}
            loading={ordersLoading}
            error={ordersError}
            onRefresh={() => void loadOrders()}
            onOpenRecovery={(id) => {
              setRecoveryOrderId(id);
              setOpsView('recovery');
            }}
            onOpenRefund={(id) => {
              setRefundOrderId(id);
              setMode('storefront');
              setStorefrontView('returns');
            }}
          />
        )}

        {mode === 'ops' && opsView === 'recovery' && (
          <PaymentRecoveryView
            orders={orders}
            initialOrderId={recoveryOrderId}
            onRecovered={handlePaymentRecovered}
          />
        )}

        {mode === 'ops' && opsView === 'approvals' && (
          <ApprovalsAuditView
            approvals={approvals}
            auditLogs={auditLogs}
            loadingApprovals={approvalsLoading}
            loadingAudit={auditLoading}
            approvalsError={approvalsError}
            auditError={auditError}
            onRefreshApprovals={() => {
              void loadApprovals();
              void refreshHealthQuietly();
            }}
            onRefreshAudit={() => void loadAudit()}
            onDecisionComplete={handleApprovalDecision}
          />
        )}
      </main>

      <footer className="mt-12 border-t border-slate-800/70 bg-[#0B1120]">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-4 py-6 text-xs text-slate-500 sm:flex-row sm:px-6 lg:px-8">
          <p>CartPilot Ops · Storefront & Autonomous Operations Console</p>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => {
                setMode('storefront');
                setStorefrontView('catalog');
              }}
              className="hover:text-slate-300 transition-colors cursor-pointer"
            >
              Catalog
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('storefront');
                setStorefrontView('returns');
              }}
              className="hover:text-slate-300 transition-colors cursor-pointer"
            >
              Returns Portal
            </button>
            <button
              type="button"
              onClick={handleJumpToApprovals}
              className="hover:text-slate-300 transition-colors cursor-pointer"
            >
              Approval Queue
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
