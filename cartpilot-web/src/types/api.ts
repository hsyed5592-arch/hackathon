export type BackendConnectionState =
  | 'checking'
  | 'online'
  | 'waking'
  | 'unconfigured'
  | 'error';

export type AppMode = 'storefront' | 'ops';

export type StorefrontView = 'catalog' | 'returns' | 'chat';
export type OpsView = 'orders' | 'recovery' | 'approvals';

export interface HealthData {
  status: string;
  service?: string;
  version?: string;
  pending_approvals: number;
  orders_count?: number;
  catalog_count?: number;
  audit_events?: number;
  timestamp?: string;
  raw: Record<string, unknown>;
}

export interface ProductItem {
  id: string;
  sku: string;
  title: string;
  description?: string;
  category?: string;
  price_inr: number;
  stock: number | null;
  in_stock: boolean;
  cod_eligible: boolean | null;
  image_url: string | null;
  warranty_days?: number;
  auto_refund_limit_inr?: number;
  raw: Record<string, unknown>;
}

export interface OrderLineItem {
  sku?: string;
  title: string;
  quantity: number;
  unit_price_inr?: number;
}

export interface OrderRecord {
  order_id: string;
  customer_name?: string;
  customer_email?: string;
  item_summary: string;
  items: OrderLineItem[];
  amount_inr: number;
  status: string;
  payment_method?: string;
  fulfillment_status?: string;
  channel?: string;
  shipping_city?: string;
  created_at?: string;
  updated_at?: string;
  failure_reason?: string;
  recovery_url?: string;
  thread_id?: string;
  refund_id?: string;
  raw: Record<string, unknown>;
}

export interface DamageReport {
  damage_detected: boolean | null;
  outer_box_only: boolean | null;
  confidence: number | null;
  severity?: string;
  notes?: string;
  item_match?: boolean | null;
  recommended_decision?: string;
  analyzed_by?: string;
  raw: Record<string, unknown>;
}

export interface TraceStep {
  id: string;
  step: string;
  node?: string;
  status?: string;
  summary?: string;
  timestamp?: string;
  duration_ms?: number;
  cost_usd?: number;
  tokens?: number;
  raw?: unknown;
}

export type RefundOutcome =
  | 'auto_approved'
  | 'hitl_paused'
  | 'duplicate_prevented'
  | 'rejected'
  | 'unknown';

export interface RefundClaimResult {
  outcome: RefundOutcome;
  status: string;
  order_id: string;
  thread_id?: string;
  refund_id?: string;
  amount_inr?: number;
  message: string;
  damage_report: DamageReport | null;
  trace: TraceStep[];
  interrupted: boolean;
  duplicate: boolean;
  evidence_url?: string | null;
  timestamp?: string;
  cost_usd?: number | null;
  tokens?: number | null;
  raw: Record<string, unknown>;
}

export interface PaymentRecoveryResult {
  order_id: string;
  status: string;
  failure_reason: string;
  customer_email?: string;
  recovery_message: string;
  payment_link: string | null;
  thread_id?: string;
  recovery_action?: string;
  timestamp?: string;
  raw: Record<string, unknown>;
}

export interface ChatActionItem {
  action: string;
  order_id?: string | null;
  result?: string;
}

export interface ChatMessageEntry {
  id: string;
  role: 'user' | 'assistant' | 'error';
  content: string;
  timestamp: string;
  order_id?: string | null;
  channel?: string;
  actions_taken?: ChatActionItem[];
  suggested_followups?: string[];
  model_used?: string;
  trace?: TraceStep[];
  raw?: Record<string, unknown>;
}

export interface ChatApiResult {
  reply: string;
  thread_id?: string;
  order_id?: string | null;
  channel?: string;
  actions_taken: ChatActionItem[];
  suggested_followups: string[];
  model_used?: string;
  trace: TraceStep[];
  timestamp?: string;
  raw: Record<string, unknown>;
}

export interface ApprovalItem {
  thread_id: string;
  order_id: string;
  customer_name?: string;
  customer_email?: string;
  item_summary?: string;
  amount_inr?: number;
  claim_message?: string;
  policy_reason?: string;
  risk_level?: string;
  status: string;
  evidence_url?: string | null;
  damage_report: DamageReport | null;
  refund_id?: string;
  decided_at?: string;
  decided_by?: string;
  created_at?: string;
  raw: Record<string, unknown>;
}

export interface ApprovalDecisionResult {
  thread_id: string;
  order_id?: string;
  approved: boolean;
  status: string;
  refund_id?: string;
  amount_inr?: number;
  message: string;
  decided_at?: string;
  raw: Record<string, unknown>;
}

export interface AuditLogItem {
  id: string;
  timestamp?: string;
  event_type: string;
  actor?: string;
  endpoint?: string;
  order_id?: string;
  thread_id?: string;
  summary: string;
  outcome?: string;
  model?: string;
  tokens?: number | null;
  input_tokens?: number | null;
  output_tokens?: number | null;
  cost_usd?: number | null;
  cost_inr?: number | null;
  latency_ms?: number | null;
  raw: Record<string, unknown>;
}
