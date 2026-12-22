"""LangGraph multi-agent orchestration for CartPilot Autonomous E-Commerce Ops.

Architecture:
  START -> supervisor_router
      |-- "refund_claim"      -> inspect_damage_vision -> policy_rag_check -> refund_decision
      |                              |-- auto_approve  -> execute_refund -> END
      |                              |-- human_review  -> human_approval (interrupt!) -> execute_refund / reject -> END
      |                              |-- reject        -> END
      |-- "payment_recovery"  -> recovery_agent -> END
      |-- "order_tracking"    -> support_agent -> END
      |-- "sales_faq"         -> support_agent -> END
"""

from __future__ import annotations

import base64
import os
import re
import time
from typing import Any, Dict, List, Literal, Optional, TypedDict

import requests
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt
from langsmith import traceable

from agent.schemas import DamageAssessment, IntentRoute, RecoveryMessage
from mcp_server import store_tools
from rag.policy_index import query_policies

AUTO_REFUND_LIMIT_INR = int(os.getenv("AUTO_REFUND_LIMIT_INR", "2000"))
MODEL_NAME = os.getenv("MODEL_NAME", "gemini-3.8-flash")


class OpsState(TypedDict, total=False):
    thread_id: str
    channel: str
    user_message: str
    order_id: Optional[str]
    image_b64: Optional[str]
    image_mime: Optional[str]
    failure_reason: Optional[str]

    # Routing & context
    intent: str
    order_data: Dict[str, Any]
    policy_context: str
    damage_report: Dict[str, Any]
    refund_action: str  # auto_approve | human_review | reject | refunded | rejected
    human_decision: Optional[bool]
    payment_link: Optional[str]

    # Output & observability metrics
    final_response: str
    events: List[str]
    est_cost_inr: float
    latency_ms: int
    start_ts: float
    model_used: str


def _is_live_llm() -> bool:
    demo = os.getenv("DEMO_MODE", "true").lower() == "true"
    has_key = bool(os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY"))
    return (not demo) and has_key


def _get_genai_client():
    from google import genai

    return genai.Client(api_key=os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY"))


def _extract_order_id(text: str) -> Optional[str]:
    match = re.search(r"\bORD-\d{4}\b", text.upper())
    return match.group(0) if match else None


def _append_event(state: OpsState, msg: str) -> List[str]:
    return [*state.get("events", []), msg]


def _notify_n8n(url_env: str, payload: Dict[str, Any]) -> None:
    url = os.getenv(url_env, "").strip()
    if not url:
        return
    try:
        requests.post(url, json=payload, timeout=5)
    except requests.RequestException:
        pass


@traceable(name="supervisor_router")
def supervisor_router(state: OpsState) -> Dict[str, Any]:
    start_ts = state.get("start_ts") or time.perf_counter()
    text = state.get("user_message", "")
    order_id = state.get("order_id") or _extract_order_id(text)
    has_image = bool(state.get("image_b64"))

    if state.get("failure_reason"):
        intent = "payment_recovery"
        model_used = "deterministic-webhook-router"
        cost = 0.0
    elif has_image or any(k in text.lower() for k in ["refund", "broken", "damaged", "crack", "defect", "return"]):
        intent = "refund_claim"
        model_used = "rule-fastpath"
        cost = 0.0
    elif _is_live_llm():
        from google.genai import types

        client = _get_genai_client()
        resp = client.models.generate_content(
            model=MODEL_NAME,
            contents=(
                "Classify this e-commerce customer message into one intent: "
                "refund_claim, payment_recovery, order_tracking, or sales_faq.\n"
                f"Message: {text}"
            ),
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=IntentRoute,
            ),
        )
        parsed: IntentRoute = resp.parsed
        intent = parsed.intent
        order_id = order_id or parsed.extracted_order_id
        model_used = MODEL_NAME
        cost = 0.08
    else:
        lower = text.lower()
        if any(k in lower for k in ["failed", "payment", "pay link", "upi"]):
            intent = "payment_recovery"
        elif any(k in lower for k in ["track", "where is", "order", "status", "ord-"]):
            intent = "order_tracking"
        else:
            intent = "sales_faq"
        model_used = "demo-router (Safe Mode)"
        cost = 0.0

    order_data = store_tools.get_order(order_id) if order_id else {}
    return {
        "intent": intent,
        "order_id": order_id,
        "order_data": order_data,
        "start_ts": start_ts,
        "model_used": model_used,
        "est_cost_inr": round(state.get("est_cost_inr", 0.0) + cost, 2),
        "events": _append_event(state, f"Router -> intent={intent}, order_id={order_id or 'none'} ({model_used})"),
    }


def route_after_supervisor(state: OpsState) -> Literal["inspect_damage", "recovery_agent", "support_agent"]:
    intent = state.get("intent", "sales_faq")
    if intent == "refund_claim":
        return "inspect_damage"
    if intent == "payment_recovery":
        return "recovery_agent"
    return "support_agent"


@traceable(name="inspect_damage_vision")
def inspect_damage(state: OpsState) -> Dict[str, Any]:
    image_b64 = state.get("image_b64")
    image_mime = state.get("image_mime") or "image/jpeg"
    user_message = state.get("user_message", "")

    if not image_b64:
        report = DamageAssessment(
            damage_detected=False,
            outer_box_only=False,
            severity="none",
            confidence=0.95,
            summary="No photo evidence attached to claim.",
        ).model_dump()
        return {
            "damage_report": report,
            "events": _append_event(state, "Vision -> No image provided."),
        }

    if _is_live_llm():
        from google.genai import types

        client = _get_genai_client()
        raw_bytes = base64.b64decode(image_b64)
        resp = client.models.generate_content(
            model=MODEL_NAME,
            contents=[
                (
                    "You are an e-commerce returns inspector. Examine this uploaded photo for "
                    "product damage, cracks, broken parts, or defects. Distinguish outer-box-only "
                    "dents from actual product damage. Customer note: " + user_message
                ),
                types.Part.from_bytes(data=raw_bytes, mime_type=image_mime),
            ],
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=DamageAssessment,
            ),
        )
        report = resp.parsed.model_dump()
        cost_add = 0.22
        model_label = MODEL_NAME
    else:
        # Demo Mode: treat uploaded image as verified moderate transit damage
        report = DamageAssessment(
            damage_detected=True,
            outer_box_only=False,
            severity="moderate",
            confidence=0.91,
            summary="[DEMO MODE] Visible structural crack / transit damage detected on product surface.",
            suspected_mismatch_or_fraud=False,
        ).model_dump()
        cost_add = 0.22
        model_label = "demo-vision (Safe Mode)"

    return {
        "damage_report": report,
        "model_used": model_label,
        "est_cost_inr": round(state.get("est_cost_inr", 0.0) + cost_add, 2),
        "events": _append_event(
            state,
            f"Vision -> damage={report['damage_detected']}, severity={report['severity']}, conf={report['confidence']}",
        ),
    }


@traceable(name="policy_rag_check")
def policy_rag_check(state: OpsState) -> Dict[str, Any]:
    policy = query_policies("damaged item auto approval limit human review refund window outer box")
    return {
        "policy_context": policy,
        "events": _append_event(state, "RAG (LlamaIndex/LanceDB) -> Retrieved return & refund policy."),
    }


@traceable(name="refund_decision")
def refund_decision(state: OpsState) -> Dict[str, Any]:
    order = state.get("order_data") or {}
    report = state.get("damage_report") or {}
    amount = int(order.get("amount_inr", 0))
    order_id = state.get("order_id")

    if not order_id or "error" in order:
        return {
            "refund_action": "reject",
            "final_response": "Please share a valid Order ID (e.g., ORD-9001 or ORD-9003) along with a photo of the damaged item.",
            "latency_ms": int((time.perf_counter() - state.get("start_ts", time.perf_counter())) * 1000),
            "events": _append_event(state, "Decision -> rejected (missing/invalid order ID)."),
        }

    if order.get("refund_status") == "refunded":
        return {
            "refund_action": "reject",
            "final_response": f"Order **{order_id}** has already been refunded.",
            "latency_ms": int((time.perf_counter() - state.get("start_ts", time.perf_counter())) * 1000),
            "events": _append_event(state, "Decision -> rejected (duplicate refund prevented)."),
        }

    if not state.get("image_b64"):
        return {
            "refund_action": "reject",
            "final_response": (
                f"To process a damage claim for **{order_id}** ({order['product_name']}, ₹{amount}), "
                "please upload a clear photo showing the issue."
            ),
            "latency_ms": int((time.perf_counter() - state.get("start_ts", time.perf_counter())) * 1000),
            "events": _append_event(state, "Decision -> awaiting photo evidence."),
        }

    if report.get("outer_box_only") or not report.get("damage_detected"):
        return {
            "refund_action": "reject",
            "final_response": (
                f"Our inspection did not confirm product damage for **{order_id}** ({report.get('summary')}). "
                "Per our policy, outer-box dents alone are not eligible for a cash refund—we can offer a 10% courtesy coupon instead."
            ),
            "latency_ms": int((time.perf_counter() - state.get("start_ts", time.perf_counter())) * 1000),
            "events": _append_event(state, "Decision -> rejected (no product damage / outer box only)."),
        }

    # Check threshold & confidence for autonomous refund vs Human-in-the-Loop interrupt
    limit = int(os.getenv("AUTO_REFUND_LIMIT_INR", str(AUTO_REFUND_LIMIT_INR)))
    high_value = amount > limit
    low_conf = float(report.get("confidence", 0.0)) < 0.70
    suspicious = bool(report.get("suspected_mismatch_or_fraud", False))

    if high_value or low_conf or suspicious:
        store_tools.set_order_refund_status(order_id, "pending_approval")
        _notify_n8n(
            "N8N_REFUND_ESCALATION_WEBHOOK",
            {
                "order_id": order_id,
                "product_name": order["product_name"],
                "amount_inr": amount,
                "reason": "high_value" if high_value else ("low_confidence" if low_conf else "suspected_fraud"),
                "damage_summary": report.get("summary"),
                "thread_id": state.get("thread_id"),
            },
        )
        return {
            "refund_action": "human_review",
            "events": _append_event(
                state,
                f"Decision -> HITL ESCALATION (₹{amount} > ₹{limit} limit or low confidence). Pausing via LangGraph interrupt().",
            ),
        }

    return {
        "refund_action": "auto_approve",
        "events": _append_event(
            state,
            f"Decision -> AUTO-APPROVE (₹{amount} <= ₹{limit}, confidence={report['confidence']}).",
        ),
    }


def route_after_decision(state: OpsState) -> Literal["execute_refund", "human_approval", "end"]:
    action = state.get("refund_action")
    if action == "auto_approve":
        return "execute_refund"
    if action == "human_review":
        return "human_approval"
    return "end"


def human_approval(state: OpsState) -> Dict[str, Any]:
    """Pause graph cleanly using LangGraph interrupt() until manager approves/rejects."""
    order = state.get("order_data", {})
    payload = {
        "order_id": state.get("order_id"),
        "product_name": order.get("product_name"),
        "amount_inr": order.get("amount_inr"),
        "damage_report": state.get("damage_report"),
        "message": f"Approve refund of ₹{order.get('amount_inr')} for {state.get('order_id')}?",
    }
    approved = interrupt(payload)
    if approved:
        return {
            "human_decision": True,
            "refund_action": "auto_approve",
            "events": _append_event(state, "HITL -> Manager APPROVED refund. Resuming graph."),
        }

    store_tools.set_order_refund_status(state["order_id"], "rejected")
    return {
        "human_decision": False,
        "refund_action": "rejected",
        "final_response": (
            f"Refund request for **{state.get('order_id')}** (₹{order.get('amount_inr')}) "
            "was reviewed and **declined** by operations. Our support team will follow up with next steps."
        ),
        "latency_ms": int((time.perf_counter() - state.get("start_ts", time.perf_counter())) * 1000),
        "events": _append_event(state, "HITL -> Manager REJECTED refund."),
    }


def route_after_human(state: OpsState) -> Literal["execute_refund", "end"]:
    return "execute_refund" if state.get("human_decision") else "end"


@traceable(name="execute_refund")
def execute_refund(state: OpsState) -> Dict[str, Any]:
    order_id = state["order_id"]
    order = state.get("order_data", {})
    amount = int(order.get("amount_inr", 0))
    res = store_tools.issue_refund(order_id, amount_inr=amount, reason=state.get("damage_report", {}).get("summary", "damage"))
    approval_tag = "after manager approval" if state.get("human_decision") else "autonomously"
    refund_id = res.get("refund_id", "N/A")
    mode = res.get("mode", "simulated")
    return {
        "refund_action": "refunded",
        "final_response": (
            f"Refund **approved {approval_tag}** for **{order_id}** ({order.get('product_name')}).\n\n"
            f"- **Amount:** ₹{amount}\n"
            f"- **Refund ID:** `{refund_id}` ({mode})\n"
            f"- **Inspection Note:** {state.get('damage_report', {}).get('summary')}\n"
            "- **Settlement:** Original payment method within 3–5 business days."
        ),
        "latency_ms": int((time.perf_counter() - state.get("start_ts", time.perf_counter())) * 1000),
        "events": _append_event(state, f"Action -> Refund executed ({refund_id}, mode={mode})."),
    }


@traceable(name="payment_recovery_agent")
def recovery_agent(state: OpsState) -> Dict[str, Any]:
    order_id = state.get("order_id") or "ORD-9002"
    ctx = store_tools.get_failed_payment_context(order_id)
    if "error" in ctx:
        return {
            "final_response": f"Could not locate order {order_id} for payment recovery.",
            "latency_ms": int((time.perf_counter() - state.get("start_ts", time.perf_counter())) * 1000),
            "events": _append_event(state, "Recovery -> order not found."),
        }

    order = ctx["order"]
    reason = state.get("failure_reason") or order.get("failure_reason") or "Payment timed out"
    link_info = store_tools.create_payment_link(order_id, order["amount_inr"])
    cod_line = "Cash on Delivery (COD) is also available for this order." if ctx["cod_eligible"] else "Prepaid payment is required for this item."

    if _is_live_llm():
        from google.genai import types

        client = _get_genai_client()
        resp = client.models.generate_content(
            model=MODEL_NAME,
            contents=(
                f"Write a helpful, non-pushy payment recovery message for customer {order['customer_name']} "
                f"who tried to buy {order['product_name']} (INR {order['amount_inr']}). "
                f"Failure reason: {reason}. Fresh payment link: {link_info['url']}. "
                f"COD note: {cod_line} Mention inventory is held for 30 minutes."
            ),
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=RecoveryMessage,
            ),
        )
        msg_obj: RecoveryMessage = resp.parsed
        whatsapp_txt = msg_obj.whatsapp_text
        subject = msg_obj.subject
        cost_add = 0.09
    else:
        subject = f"Complete your {order['product_name']} order (held for 30 mins)"
        whatsapp_txt = (
            f"Hi {order['customer_name']}, looks like your payment for **{order['product_name']}** "
            f"(₹{order['amount_inr']}) didn't go through ({reason}). We've reserved your item for 30 minutes! "
            f"Retry instantly via card/UPI here: {link_info['url']} — {cod_line} "
            "Reply here if you have any questions about specs or colors!"
        )
        cost_add = 0.0

    _notify_n8n(
        "N8N_RECOVERY_NOTIFY_WEBHOOK",
        {
            "order_id": order_id,
            "customer_name": order["customer_name"],
            "customer_email": order["customer_email"],
            "subject": subject,
            "whatsapp_text": whatsapp_txt,
            "payment_link": link_info["url"],
        },
    )

    return {
        "order_data": order,
        "payment_link": link_info["url"],
        "final_response": f"**{subject}**\n\n{whatsapp_txt}",
        "est_cost_inr": round(state.get("est_cost_inr", 0.0) + cost_add, 2),
        "latency_ms": int((time.perf_counter() - state.get("start_ts", time.perf_counter())) * 1000),
        "events": _append_event(state, f"Recovery -> generated fresh link ({link_info['mode']}) + notified n8n."),
    }


@traceable(name="support_and_sales_agent")
def support_agent(state: OpsState) -> Dict[str, Any]:
    text = state.get("user_message", "")
    order = state.get("order_data") or {}
    inventory = store_tools.check_inventory(text)
    policy = query_policies(text)

    if _is_live_llm():
        client = _get_genai_client()
        prompt = (
            "You are CartPilot's autonomous e-commerce support & sales assistant. "
            "Answer accurately using ONLY the live store facts below. Be concise and helpful.\n\n"
            f"Customer message: {text}\n"
            f"Order data: {order}\n"
            f"Matching inventory: {inventory[:3]}\n"
            f"Store policy snippet: {policy[:1200]}"
        )
        resp = client.models.generate_content(model=MODEL_NAME, contents=prompt)
        reply = resp.text
        cost_add = 0.08
    else:
        if order and "error" not in order:
            reply = (
                f"Order **{order['order_id']}** ({order['product_name']}, ₹{order['amount_inr']}):\n"
                f"- **Payment:** {order['payment_status']}\n"
                f"- **Order Status:** {order['order_status']}\n"
                f"- **Tracking ID:** `{order.get('tracking_id') or 'Pending dispatch'}`\n"
                f"- **Refund Status:** {order['refund_status']}"
            )
        elif inventory:
            lines = [
                f"- **{item['name']}** (`{item['sku']}`) — ₹{item['price_inr']} | "
                f"In stock: {item['stock']} | Colors: {', '.join(item.get('colors', []))} | "
                f"COD: {'Yes' if item.get('cod_available') else 'No'}"
                for item in inventory[:3]
            ]
            reply = "Here's what I found in live inventory:\n\n" + "\n".join(lines)
        else:
            reply = f"Based on our store policies:\n\n{policy[:500]}"
        cost_add = 0.0

    return {
        "final_response": reply,
        "policy_context": policy,
        "est_cost_inr": round(state.get("est_cost_inr", 0.0) + cost_add, 2),
        "latency_ms": int((time.perf_counter() - state.get("start_ts", time.perf_counter())) * 1000),
        "events": _append_event(state, "Support/Sales -> queried live MCP store tools + policy RAG."),
    }


def build_graph():
    builder = StateGraph(OpsState)
    builder.add_node("supervisor_router", supervisor_router)
    builder.add_node("inspect_damage", inspect_damage)
    builder.add_node("policy_rag_check", policy_rag_check)
    builder.add_node("refund_decision", refund_decision)
    builder.add_node("human_approval", human_approval)
    builder.add_node("execute_refund", execute_refund)
    builder.add_node("recovery_agent", recovery_agent)
    builder.add_node("support_agent", support_agent)

    builder.add_edge(START, "supervisor_router")
    builder.add_conditional_edges(
        "supervisor_router",
        route_after_supervisor,
        {
            "inspect_damage": "inspect_damage",
            "recovery_agent": "recovery_agent",
            "support_agent": "support_agent",
        },
    )
    builder.add_edge("inspect_damage", "policy_rag_check")
    builder.add_edge("policy_rag_check", "refund_decision")
    builder.add_conditional_edges(
        "refund_decision",
        route_after_decision,
        {
            "execute_refund": "execute_refund",
            "human_approval": "human_approval",
            "end": END,
        },
    )
    builder.add_conditional_edges(
        "human_approval",
        route_after_human,
        {"execute_refund": "execute_refund", "end": END},
    )
    builder.add_edge("execute_refund", END)
    builder.add_edge("recovery_agent", END)
    builder.add_edge("support_agent", END)

    checkpointer = InMemorySaver()
    return builder.compile(checkpointer=checkpointer)


# Singleton graph instance for FastAPI / Streamlit session
ops_graph = build_graph()


def run_ops_workflow(payload: Dict[str, Any], thread_id: str) -> Dict[str, Any]:
    config = {"configurable": {"thread_id": thread_id}}
    result = ops_graph.invoke({**payload, "thread_id": thread_id}, config=config)
    interrupted = "__interrupt__" in result
    return {
        "thread_id": thread_id,
        "interrupted": interrupted,
        "interrupt_payload": result["__interrupt__"][0].value if interrupted else None,
        "state": {k: v for k, v in result.items() if k not in ("image_b64", "__interrupt__")},
    }


def resume_hitl(thread_id: str, approved: bool) -> Dict[str, Any]:
    config = {"configurable": {"thread_id": thread_id}}
    result = ops_graph.invoke(Command(resume=approved), config=config)
    return {
        "thread_id": thread_id,
        "interrupted": False,
        "state": {k: v for k, v in result.items() if k not in ("image_b64", "__interrupt__")},
    }
