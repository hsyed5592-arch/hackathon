import type {
  ApprovalDecisionResult,
  ApprovalItem,
  AuditLogItem,
  ChatActionItem,
  ChatApiResult,
  DamageReport,
  HealthData,
  OrderLineItem,
  OrderRecord,
  PaymentRecoveryResult,
  ProductItem,
  RefundClaimResult,
  RefundOutcome,
  TraceStep,
} from '../types/api';
import { sanitizeUrl } from './format';

export class ApiError extends Error {
  status: number;
  code?: string;
  detail?: unknown;

  constructor(message: string, status: number, code?: string, detail?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return undefined;
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string') {
    const cleaned = value.replace(/[₹$,\s]/g, '');
    if (!cleaned) return undefined;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function asBoolean(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const lower = value.toLowerCase().trim();
    if (lower === 'true' || lower === 'yes' || lower === '1') return true;
    if (lower === 'false' || lower === 'no' || lower === '0') return false;
  }
  return undefined;
}

function extractArray(
  payload: unknown,
  candidateKeys: string[]
): Array<Record<string, unknown>> {
  if (Array.isArray(payload)) {
    return payload.map((item) => asRecord(item));
  }
  const rec = asRecord(payload);
  for (const key of candidateKeys) {
    const val = rec[key];
    if (Array.isArray(val)) {
      return val.map((item) => asRecord(item));
    }
    if (val && typeof val === 'object') {
      const innerEntries = Object.entries(val as Record<string, unknown>);
      if (innerEntries.length > 0 && innerEntries.every(([, v]) => v && typeof v === 'object' && !Array.isArray(v))) {
        return innerEntries.map(([id, v]) => ({ __map_key: id, ...asRecord(v) }));
      }
    }
  }
  // Fallback: top-level dictionary of objects (e.g. { "ORD-9001": { ... } })
  const entries = Object.entries(rec);
  if (
    entries.length > 0 &&
    entries.every(([, v]) => v && typeof v === 'object' && !Array.isArray(v)) &&
    !candidateKeys.some((k) => k in rec)
  ) {
    return entries.map(([id, v]) => ({ __map_key: id, ...asRecord(v) }));
  }
  return [];
}

function extractErrorMessage(body: unknown, fallback: string): { message: string; code?: string } {
  const rec = asRecord(body);
  const code = asString(rec.error) ?? asString(rec.code);

  // FastAPI HTTPValidationError: { detail: [{ loc: [...], msg: "...", type: "..." }] }
  if (Array.isArray(rec.detail)) {
    const formatted = rec.detail
      .map((item) => {
        const err = asRecord(item);
        const loc = Array.isArray(err.loc) ? err.loc.slice(1).join('.') : '';
        const msg = asString(err.msg) ?? 'Invalid field';
        return loc ? `${loc}: ${msg}` : msg;
      })
      .join('; ');
    if (formatted) {
      return { message: formatted, code: code ?? 'VALIDATION_ERROR' };
    }
  }

  const msg =
    asString(rec.message) ??
    asString(rec.detail) ??
    asString(rec.error_message) ??
    (typeof body === 'string' && body.trim() ? body.trim().slice(0, 280) : undefined);

  return { message: msg ?? fallback, code };
}

async function requestJson<T>(
  path: string,
  options: RequestInit & { timeoutMs?: number } = {}
): Promise<T> {
  const { timeoutMs = 62_000, ...fetchOptions } = options;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`/api${path}`, {
      ...fetchOptions,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        ...(fetchOptions.headers ?? {}),
      },
    });

    const contentType = response.headers.get('content-type') || '';
    const isJson = contentType.includes('application/json');
    const rawBody: unknown = isJson
      ? await response.json().catch(() => null)
      : await response.text().catch(() => '');

    if (!response.ok) {
      const { message, code } = extractErrorMessage(
        rawBody,
        `Request failed with status ${response.status}.`
      );
      throw new ApiError(message, response.status, code, rawBody);
    }

    return rawBody as T;
  } catch (err) {
    if (err instanceof ApiError) {
      throw err;
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError(
        'The backend is taking longer than expected to wake up. Please retry in a moment.',
        504,
        'BACKEND_TIMEOUT'
      );
    }
    throw new ApiError(
      err instanceof Error ? err.message : 'Network error reaching CartPilot proxy.',
      502,
      'NETWORK_ERROR'
    );
  } finally {
    window.clearTimeout(timer);
  }
}

export function normalizeHealth(payload: unknown): HealthData {
  const rec = asRecord(payload);
  const checks = asRecord(rec.checks);
  const pending =
    asNumber(rec.pending_approvals) ??
    asNumber(checks.pending_approvals) ??
    asNumber(rec.pending_count) ??
    0;

  return {
    status: asString(rec.status) ?? 'ok',
    service: asString(rec.service) ?? asString(rec.name),
    version: asString(rec.version),
    pending_approvals: Math.max(0, Math.round(pending)),
    orders_count: asNumber(rec.orders_count) ?? asNumber(checks.orders_count),
    catalog_count: asNumber(rec.catalog_count) ?? asNumber(checks.catalog_count),
    audit_events: asNumber(rec.audit_events) ?? asNumber(checks.audit_events),
    timestamp: asString(rec.timestamp),
    raw: rec,
  };
}

export function normalizeCatalog(payload: unknown): ProductItem[] {
  const rows = extractArray(payload, ['catalog', 'products', 'items', 'data']);
  return rows
    .map((item, idx) => {
      const sku =
        asString(item.sku) ??
        asString(item.id) ??
        asString(item.__map_key) ??
        `SKU-${idx + 1}`;
      const title =
        asString(item.title) ??
        asString(item.name) ??
        asString(item.product_name) ??
        sku;
      const price =
        asNumber(item.price_inr) ??
        asNumber(item.price) ??
        asNumber(item.unit_price_inr) ??
        asNumber(item.amount_inr) ??
        0;
      const stockVal =
        asNumber(item.stock) ??
        asNumber(item.stock_count) ??
        asNumber(item.quantity) ??
        asNumber(item.inventory) ??
        null;
      const inStockExplicit = asBoolean(item.in_stock) ?? asBoolean(item.available);
      const in_stock =
        inStockExplicit !== undefined ? inStockExplicit : stockVal !== null ? stockVal > 0 : true;
      const codEligible =
        asBoolean(item.cod_eligible) ??
        asBoolean(item.cod_available) ??
        asBoolean(item.cod) ??
        asBoolean(item.cash_on_delivery) ??
        null;

      return {
        id: asString(item.id) ?? sku,
        sku,
        title,
        description: asString(item.description),
        category: asString(item.category),
        price_inr: price,
        stock: stockVal,
        in_stock,
        cod_eligible: codEligible,
        image_url: sanitizeUrl(asString(item.image_url) ?? asString(item.image)),
        warranty_days: asNumber(item.warranty_days),
        auto_refund_limit_inr: asNumber(item.auto_refund_limit_inr),
        raw: item,
      };
    })
    .filter((item) => Boolean(item.title));
}

export function normalizeOrders(payload: unknown): OrderRecord[] {
  const rows = extractArray(payload, ['orders', 'items', 'data']);
  return rows.map((item, idx) => {
    const orderId =
      asString(item.order_id) ??
      asString(item.id) ??
      asString(item.__map_key) ??
      `ORD-${idx + 1}`;

    const rawItems = Array.isArray(item.items) ? item.items : [];
    const items: OrderLineItem[] = rawItems.map((line) => {
      const l = asRecord(line);
      return {
        sku: asString(l.sku),
        title: asString(l.title) ?? asString(l.name) ?? asString(l.sku) ?? 'Item',
        quantity: asNumber(l.quantity) ?? asNumber(l.qty) ?? 1,
        unit_price_inr: asNumber(l.unit_price_inr) ?? asNumber(l.price_inr) ?? asNumber(l.price),
      };
    });

    const itemSummary =
      asString(item.item_summary) ??
      asString(item.item_name) ??
      asString(item.product_name) ??
      asString(item.product) ??
      asString(item.title) ??
      (items.length > 0
        ? items.map((l) => (l.quantity > 1 ? `${l.title} × ${l.quantity}` : l.title)).join(', ')
        : '—');

    const amount =
      asNumber(item.total_inr) ??
      asNumber(item.amount_inr) ??
      asNumber(item.total) ??
      asNumber(item.amount) ??
      asNumber(item.price_inr) ??
      asNumber(item.price) ??
      0;

    return {
      order_id: orderId,
      customer_name: asString(item.customer_name) ?? asString(item.customer),
      customer_email: asString(item.customer_email) ?? asString(item.email),
      item_summary: itemSummary,
      items,
      amount_inr: amount,
      status: asString(item.status) ?? asString(item.payment_status) ?? 'unknown',
      payment_method: asString(item.payment_method) ?? asString(item.payment_mode),
      fulfillment_status: asString(item.fulfillment_status) ?? asString(item.delivery_status),
      channel: asString(item.channel),
      shipping_city: asString(item.shipping_city) ?? asString(item.city),
      created_at: asString(item.created_at) ?? asString(item.timestamp),
      updated_at: asString(item.updated_at),
      failure_reason: asString(item.failure_reason),
      recovery_url: sanitizeUrl(asString(item.recovery_url) ?? asString(item.payment_link)) ?? undefined,
      thread_id: asString(item.thread_id),
      refund_id: asString(item.refund_id) ?? asString(item.refund_reference),
      raw: item,
    };
  });
}

function parseDamageReport(raw: unknown): DamageReport | null {
  const rec = asRecord(raw);
  if (Object.keys(rec).length === 0) return null;

  const damageDetected = asBoolean(rec.damage_detected);
  const outerBoxOnly = asBoolean(rec.outer_box_only);
  const confidenceRaw = asNumber(rec.confidence_pct) ?? asNumber(rec.confidence);
  let confidence: number | null = null;
  if (confidenceRaw !== undefined) {
    confidence = confidenceRaw <= 1 ? Math.round(confidenceRaw * 100) : Math.round(confidenceRaw);
  }

  return {
    damage_detected: damageDetected !== undefined ? damageDetected : null,
    outer_box_only: outerBoxOnly !== undefined ? outerBoxOnly : null,
    confidence,
    severity: asString(rec.severity),
    notes:
      asString(rec.notes) ??
      asString(rec.findings) ??
      asString(rec.reason) ??
      asString(rec.explanation) ??
      asString(rec.summary) ??
      asString(rec.description),
    item_match: asBoolean(rec.item_match) ?? null,
    recommended_decision: asString(rec.recommended_decision) ?? asString(rec.decision),
    analyzed_by: asString(rec.analyzed_by) ?? asString(rec.model),
    raw: rec,
  };
}

function parseTraceSteps(raw: unknown): TraceStep[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((entry, idx) => {
    if (typeof entry === 'string') {
      return {
        id: `step-${idx}`,
        step: entry,
      };
    }
    const rec = asRecord(entry);
    const stepName =
      asString(rec.step) ??
      asString(rec.node) ??
      asString(rec.name) ??
      asString(rec.action) ??
      asString(rec.event) ??
      `Step ${idx + 1}`;
    return {
      id: asString(rec.id) ?? `step-${idx}`,
      step: stepName,
      node: asString(rec.node),
      status: asString(rec.status) ?? asString(rec.outcome),
      summary:
        asString(rec.summary) ??
        asString(rec.message) ??
        asString(rec.detail) ??
        asString(rec.output) ??
        asString(rec.note),
      timestamp: asString(rec.timestamp) ?? asString(rec.created_at),
      duration_ms: asNumber(rec.duration_ms) ?? asNumber(rec.latency_ms),
      cost_usd: asNumber(rec.cost_usd) ?? asNumber(rec.cost),
      tokens: asNumber(rec.tokens) ?? asNumber(rec.total_tokens),
      raw: entry,
    };
  });
}

function classifyRefundOutcome(rec: Record<string, unknown>, statusStr: string): {
  outcome: RefundOutcome;
  interrupted: boolean;
  duplicate: boolean;
} {
  const lower = statusStr.toLowerCase();
  const reasonStr = (
    asString(rec.message) ??
    asString(rec.policy_reason) ??
    asString(rec.reason) ??
    asString(rec.detail) ??
    ''
  ).toLowerCase();

  const explicitDuplicate =
    asBoolean(rec.duplicate) === true ||
    asBoolean(rec.is_duplicate) === true ||
    asBoolean(rec.already_refunded) === true ||
    asBoolean(rec.idempotent) === true ||
    lower.includes('duplicate') ||
    lower.includes('already_refunded') ||
    lower.includes('already refunded') ||
    lower.includes('idempoten') ||
    reasonStr.includes('duplicate') ||
    reasonStr.includes('already refunded') ||
    reasonStr.includes('already processed');

  if (explicitDuplicate) {
    return { outcome: 'duplicate_prevented', interrupted: false, duplicate: true };
  }

  const explicitInterrupt =
    asBoolean(rec.interrupted) === true ||
    asBoolean(rec.requires_approval) === true ||
    asBoolean(rec.needs_approval) === true ||
    asBoolean(rec.hitl_paused) === true ||
    lower.includes('awaiting') ||
    lower.includes('pending') ||
    lower.includes('interrupt') ||
    lower.includes('paused') ||
    lower.includes('escalat') ||
    lower.includes('manual') ||
    lower.includes('review') ||
    lower.includes('approval');

  if (explicitInterrupt && !lower.includes('auto_approved') && !lower.includes('approved')) {
    return { outcome: 'hitl_paused', interrupted: true, duplicate: false };
  }

  if (
    lower.includes('auto_approved') ||
    lower.includes('auto approved') ||
    lower.includes('refunded') ||
    lower.includes('approved') ||
    lower.includes('processed')
  ) {
    return { outcome: 'auto_approved', interrupted: false, duplicate: false };
  }

  if (lower.includes('reject') || lower.includes('denied') || lower.includes('declined')) {
    return { outcome: 'rejected', interrupted: false, duplicate: false };
  }

  if (asBoolean(rec.requires_approval) === true) {
    return { outcome: 'hitl_paused', interrupted: true, duplicate: false };
  }

  return { outcome: 'unknown', interrupted: false, duplicate: false };
}

export function normalizeRefundClaim(payload: unknown, fallbackOrderId: string): RefundClaimResult {
  const rec = asRecord(payload);
  const statusStr =
    asString(rec.status) ??
    asString(rec.decision) ??
    asString(rec.outcome) ??
    asString(rec.result) ??
    'processed';

  const { outcome, interrupted, duplicate } = classifyRefundOutcome(rec, statusStr);

  const damageRaw =
    rec.damage_report ??
    rec.vision_assessment ??
    rec.vision_report ??
    rec.assessment ??
    rec.inspection ??
    null;

  const traceRaw =
    rec.trace ??
    rec.execution_trace ??
    rec.agent_trace ??
    rec.steps ??
    rec.events ??
    rec.logs ??
    [];

  const refundId =
    asString(rec.refund_id) ??
    asString(rec.refund_reference) ??
    asString(rec.refund_ref) ??
    asString(asRecord(rec.refund).refund_id) ??
    asString(asRecord(rec.refund).id);

  const message =
    asString(rec.message) ??
    asString(rec.policy_reason) ??
    asString(rec.reason) ??
    asString(rec.explanation) ??
    asString(rec.summary) ??
    (outcome === 'hitl_paused'
      ? 'This claim exceeded the auto-refund threshold and paused for manager approval.'
      : outcome === 'auto_approved'
        ? 'Damage verified and refund approved automatically.'
        : outcome === 'duplicate_prevented'
          ? 'A refund has already been processed for this order.'
          : 'Refund claim processed by the backend.');

  return {
    outcome,
    status: statusStr,
    order_id: asString(rec.order_id) ?? fallbackOrderId,
    thread_id: asString(rec.thread_id),
    refund_id: refundId,
    amount_inr: asNumber(rec.amount_inr) ?? asNumber(rec.amount) ?? asNumber(rec.refund_amount_inr),
    message,
    damage_report: parseDamageReport(damageRaw),
    trace: parseTraceSteps(traceRaw),
    interrupted,
    duplicate,
    evidence_url: sanitizeUrl(asString(rec.evidence_url) ?? asString(rec.image_url)),
    timestamp: asString(rec.timestamp),
    cost_usd: asNumber(rec.cost_usd) ?? asNumber(rec.cost) ?? null,
    tokens: asNumber(rec.tokens) ?? asNumber(rec.total_tokens) ?? null,
    raw: rec,
  };
}

export function normalizePaymentRecovery(
  payload: unknown,
  fallbackOrderId: string,
  fallbackReason: string
): PaymentRecoveryResult {
  const rec = asRecord(payload);
  const rawLink =
    asString(rec.payment_link) ??
    asString(rec.retry_url) ??
    asString(rec.recovery_url) ??
    asString(rec.checkout_url) ??
    asString(rec.link) ??
    asString(rec.url);

  const message =
    asString(rec.recovery_message) ??
    asString(rec.message) ??
    asString(rec.email_body) ??
    asString(rec.whatsapp_message) ??
    asString(rec.draft) ??
    asString(rec.reply) ??
    'Recovery workflow triggered.';

  return {
    order_id: asString(rec.order_id) ?? fallbackOrderId,
    status: asString(rec.status) ?? 'recovery_initiated',
    failure_reason: asString(rec.failure_reason) ?? fallbackReason,
    customer_email: asString(rec.customer_email),
    recovery_message: message,
    payment_link: sanitizeUrl(rawLink),
    thread_id: asString(rec.thread_id),
    recovery_action: asString(rec.recovery_action) ?? asString(rec.action),
    timestamp: asString(rec.timestamp),
    raw: rec,
  };
}

export function normalizeChatResponse(payload: unknown): ChatApiResult {
  const rec = asRecord(payload);
  const reply =
    asString(rec.reply) ??
    asString(rec.response) ??
    asString(rec.message) ??
    asString(rec.answer) ??
    asString(rec.output) ??
    '';

  const actionsRaw = Array.isArray(rec.actions_taken) ? rec.actions_taken : [];
  const actions_taken: ChatActionItem[] = actionsRaw.map((a) => {
    const ar = asRecord(a);
    return {
      action: asString(ar.action) ?? asString(ar.tool) ?? asString(ar.name) ?? 'Action',
      order_id: asString(ar.order_id) ?? null,
      result: asString(ar.result) ?? asString(ar.output),
    };
  });

  const followupsRaw = Array.isArray(rec.suggested_followups) ? rec.suggested_followups : [];
  const suggested_followups = followupsRaw
    .map((f) => asString(f))
    .filter((f): f is string => Boolean(f));

  const traceRaw = rec.trace ?? rec.execution_trace ?? rec.steps ?? [];

  return {
    reply: reply || JSON.stringify(rec, null, 2),
    thread_id: asString(rec.thread_id),
    order_id: asString(rec.order_id) ?? null,
    channel: asString(rec.channel),
    actions_taken,
    suggested_followups,
    model_used: asString(rec.model_used) ?? asString(rec.model),
    trace: parseTraceSteps(traceRaw),
    timestamp: asString(rec.timestamp),
    raw: rec,
  };
}

export function normalizeApprovals(payload: unknown): ApprovalItem[] {
  const rows = extractArray(payload, ['approvals', 'pending', 'queue', 'items', 'data']);
  return rows.map((item, idx) => {
    const threadId =
      asString(item.thread_id) ??
      asString(item.id) ??
      asString(item.__map_key) ??
      `thread-${idx + 1}`;
    const damageRaw =
      item.damage_report ?? item.vision_assessment ?? item.vision_report ?? item.assessment ?? null;

    return {
      thread_id: threadId,
      order_id: asString(item.order_id) ?? 'Unknown',
      customer_name: asString(item.customer_name),
      customer_email: asString(item.customer_email),
      item_summary: asString(item.item_summary) ?? asString(item.item_name) ?? asString(item.product),
      amount_inr: asNumber(item.amount_inr) ?? asNumber(item.total_inr) ?? asNumber(item.amount),
      claim_message: asString(item.claim_message) ?? asString(item.message) ?? asString(item.reason),
      policy_reason: asString(item.policy_check) ?? asString(item.policy_reason),
      risk_level: asString(item.risk_level),
      status: asString(item.status) ?? 'pending',
      evidence_url: sanitizeUrl(asString(item.evidence_image_url) ?? asString(item.evidence_url) ?? asString(item.image_url)),
      damage_report: parseDamageReport(damageRaw),
      refund_id: asString(item.refund_id) ?? asString(item.refund_reference),
      decided_at: asString(item.decided_at),
      decided_by: asString(item.decided_by),
      created_at: asString(item.created_at) ?? asString(item.timestamp),
      raw: item,
    };
  });
}

export function normalizeApprovalDecision(
  payload: unknown,
  threadId: string,
  approved: boolean
): ApprovalDecisionResult {
  const rec = asRecord(payload);
  return {
    thread_id: asString(rec.thread_id) ?? threadId,
    order_id: asString(rec.order_id),
    approved: asBoolean(rec.approved) ?? approved,
    status: asString(rec.status) ?? (approved ? 'approved' : 'rejected'),
    refund_id:
      asString(rec.refund_id) ??
      asString(rec.refund_reference) ??
      asString(rec.refund_ref) ??
      asString(asRecord(rec.refund).refund_id) ??
      asString(asRecord(rec.refund).id),
    amount_inr: asNumber(rec.amount_inr) ?? asNumber(rec.amount),
    message:
      asString(rec.message) ??
      (approved ? 'Refund approved and processed.' : 'Refund claim declined.'),
    decided_at: asString(rec.decided_at) ?? asString(rec.timestamp),
    raw: rec,
  };
}

export function normalizeAudit(payload: unknown): AuditLogItem[] {
  const rows = extractArray(payload, ['audit', 'logs', 'entries', 'events', 'items', 'data']);
  return rows.map((item, idx) => {
    const details = asRecord(item.details);
    const id = asString(item.id) ?? asString(item.event_id) ?? `audit-${idx + 1}`;
    const eventType =
      asString(item.event_type) ??
      asString(item.action) ??
      asString(item.event) ??
      asString(item.node) ??
      'event';
    const summary =
      asString(item.summary) ??
      asString(item.message) ??
      asString(item.description) ??
      asString(details.summary) ??
      eventType;

    return {
      id,
      timestamp: asString(item.timestamp) ?? asString(item.created_at),
      event_type: eventType,
      actor: asString(item.actor) ?? asString(item.agent) ?? asString(item.node),
      endpoint: asString(item.endpoint) ?? asString(item.path),
      order_id: asString(item.order_id) ?? asString(details.order_id),
      thread_id: asString(item.thread_id) ?? asString(details.thread_id),
      summary,
      outcome: asString(item.outcome) ?? asString(item.status),
      model: asString(item.model) ?? asString(item.model_used) ?? asString(details.model),
      tokens:
        asNumber(item.tokens) ??
        asNumber(item.total_tokens) ??
        asNumber(details.tokens) ??
        asNumber(details.total_tokens) ??
        null,
      input_tokens: asNumber(item.input_tokens) ?? asNumber(details.input_tokens) ?? null,
      output_tokens: asNumber(item.output_tokens) ?? asNumber(details.output_tokens) ?? null,
      cost_usd:
        asNumber(item.cost_usd) ??
        asNumber(item.total_cost_usd) ??
        asNumber(item.cost) ??
        asNumber(details.cost_usd) ??
        null,
      cost_inr: asNumber(item.cost_inr) ?? asNumber(details.cost_inr) ?? null,
      latency_ms:
        asNumber(item.latency_ms) ??
        asNumber(item.duration_ms) ??
        asNumber(details.latency_ms) ??
        null,
      raw: item,
    };
  });
}

// Strict OpenAPI 3.1.0 API surface (proxied via /api/*)

export async function fetchHealth(): Promise<HealthData> {
  const payload = await requestJson<unknown>('/health', { method: 'GET', timeoutMs: 55_000 });
  return normalizeHealth(payload);
}

export async function fetchCatalog(): Promise<ProductItem[]> {
  const payload = await requestJson<unknown>('/store/catalog', { method: 'GET', timeoutMs: 60_000 });
  return normalizeCatalog(payload);
}

export async function fetchOrders(): Promise<OrderRecord[]> {
  const payload = await requestJson<unknown>('/store/orders', { method: 'GET', timeoutMs: 60_000 });
  return normalizeOrders(payload);
}

export async function fetchApprovals(): Promise<ApprovalItem[]> {
  const payload = await requestJson<unknown>('/approvals', { method: 'GET', timeoutMs: 60_000 });
  return normalizeApprovals(payload);
}

export async function fetchAudit(): Promise<AuditLogItem[]> {
  const payload = await requestJson<unknown>('/audit', { method: 'GET', timeoutMs: 60_000 });
  return normalizeAudit(payload);
}

export async function postChat(params: {
  message: string;
  order_id?: string | null;
  channel?: string;
  thread_id?: string | null;
}): Promise<ChatApiResult> {
  const payload = await requestJson<unknown>('/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: params.message,
      order_id: params.order_id ?? null,
      channel: params.channel ?? 'web_chat',
      thread_id: params.thread_id ?? null,
    }),
    timeoutMs: 75_000,
  });
  return normalizeChatResponse(payload);
}

export async function postPaymentFailed(params: {
  order_id: string;
  failure_reason?: string;
  customer_email?: string | null;
}): Promise<PaymentRecoveryResult> {
  const reason = params.failure_reason?.trim() || 'UPI collect request timed out (GATEWAY_ERROR)';
  const payload = await requestJson<unknown>('/webhook/payment-failed', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      order_id: params.order_id.trim(),
      failure_reason: reason,
      customer_email: params.customer_email?.trim() || null,
    }),
    timeoutMs: 65_000,
  });
  return normalizePaymentRecovery(payload, params.order_id.trim(), reason);
}

export async function postRefundClaim(params: {
  order_id: string;
  message?: string;
  image?: File | null;
}): Promise<RefundClaimResult> {
  const formData = new FormData();
  formData.append('order_id', params.order_id.trim());
  formData.append('message', params.message?.trim() || 'My item arrived damaged');
  if (params.image) {
    formData.append('image', params.image, params.image.name);
  }

  // Do NOT set Content-Type header manually so the browser emits multipart/form-data with boundary.
  const payload = await requestJson<unknown>('/refund/claim', {
    method: 'POST',
    body: formData,
    timeoutMs: 75_000,
  });
  return normalizeRefundClaim(payload, params.order_id.trim());
}

export async function postRefundApprove(params: {
  thread_id: string;
  approved: boolean;
}): Promise<ApprovalDecisionResult> {
  const payload = await requestJson<unknown>('/refund/approve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      thread_id: params.thread_id,
      approved: params.approved,
    }),
    timeoutMs: 75_000,
  });
  return normalizeApprovalDecision(payload, params.thread_id, params.approved);
}
