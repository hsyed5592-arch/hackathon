"""Lightweight CartPilot Storefront + Autonomous Ops Console for Hackathon Demo."""

import json
import os
import sys
import uuid
from pathlib import Path

import requests
import streamlit as st

APP_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(APP_ROOT))

API_BASE = os.getenv("CARTPILOT_API_URL")
DEMO_MODE = not API_BASE
AUTO_REFUND_LIMIT_INR = 2000

st.set_page_config(page_title="CartPilot Ops — Autonomous E-Commerce", layout="wide")
st.title("CartPilot Ops")
st.caption("Autonomous E-Commerce Operations Team · LangGraph + Vision + LanceDB RAG + MCP + n8n + LangSmith")

if DEMO_MODE:
    st.info("Standalone demo mode: workflows are simulated from sample data; no live AI, payment, or refund calls are made.")
else:
    st.caption(f"Connected to backend: {API_BASE}")


def _demo_orders():
    if "demo_orders" not in st.session_state:
        st.session_state.demo_orders = json.loads((APP_ROOT / "data" / "orders.json").read_text(encoding="utf-8"))
    return st.session_state.demo_orders


def _demo_catalog():
    return json.loads((APP_ROOT / "data" / "catalog.json").read_text(encoding="utf-8"))


def _demo_audit(run_type: str, order_id: str, action: str, thread_id: str):
    audit = st.session_state.setdefault("demo_audit", [])
    audit.insert(
        0,
        {
            "type": run_type,
            "thread_id": thread_id,
            "order_id": order_id,
            "intent": run_type,
            "action": action,
            "model_used": "demo",
            "est_cost_inr": 0.0,
            "latency_ms": 0,
        },
    )


def _demo_state(final_response: str, events: list[str], **values):
    return {"state": {"final_response": final_response, "events": events, **values}}


def _demo_post(path: str, payload: dict):
    if path == "/webhook/payment-failed":
        order_id = payload["order_id"]
        order = next((item for item in _demo_orders() if item["order_id"] == order_id), None)
        if order is None:
            return _demo_state(f"Could not locate order {order_id} for payment recovery.", [])
        thread_id = f"payfail-{uuid.uuid4().hex[:8]}"
        payment_link = f"https://example.invalid/pay/{order_id}"
        reason = payload.get("failure_reason", "Payment timed out")
        response = (
            f"Demo payment recovery for {order_id}: {reason}. "
            f"Simulated payment link: {payment_link}"
        )
        _demo_audit("payment_failed", order_id, "completed", thread_id)
        return _demo_state(response, ["Demo mode: no payment link was created."], payment_link=payment_link)

    if path == "/chat":
        message = payload["message"]
        lowered = message.lower()
        order = next(
            (item for item in _demo_orders() if item["order_id"].lower() in lowered),
            None,
        )
        if order:
            response = (
                f"Demo order lookup: {order['order_id']} is {order['order_status']} "
                f"with payment status {order['payment_status']}."
            )
            order_id = order["order_id"]
        else:
            catalog = _demo_catalog()
            product = next((item for item in catalog if item["name"].lower() in lowered), None)
            if product:
                cod = "available" if product["cod_available"] else "not available"
                response = (
                    f"{product['name']} costs ₹{product['price_inr']}, has {product['stock']} "
                    f"units in stock, and Cash on Delivery is {cod}."
                )
            else:
                response = (
                    "Demo assistant: ask about an order ID or a product in the bundled sample catalog. "
                    "This mode does not call Gemini."
                )
            order_id = ""
        thread_id = f"chat-{uuid.uuid4().hex[:8]}"
        _demo_audit("chat", order_id, "completed", thread_id)
        return _demo_state(response, ["Answered from bundled sample data; no AI service was called."])

    if path == "/refund/approve":
        thread_id = payload["thread_id"]
        approvals = st.session_state.setdefault("demo_approvals", {})
        approval = approvals.pop(thread_id, None)
        if approval is None:
            return _demo_state("Pending demo approval was not found.", [])
        approved = payload["approved"]
        order = next(
            (item for item in _demo_orders() if item["order_id"] == approval["order_id"]),
            None,
        )
        if order is not None:
            order["refund_status"] = "simulated" if approved else "declined"
        action = "simulated_refund" if approved else "declined"
        response = (
            f"Demo refund {'approved' if approved else 'declined'} for {approval['order_id']}. "
            "No payment provider was contacted."
        )
        _demo_audit("hitl_resume", approval["order_id"], action, thread_id)
        return _demo_state(response, ["Manager decision recorded in this browser session."])

    raise ValueError(f"Unsupported demo action: {path}")


def api_get(path: str):
    if DEMO_MODE:
        if path == "/store/catalog":
            return _demo_catalog()
        if path == "/store/orders":
            return _demo_orders()
        if path == "/approvals":
            return list(st.session_state.setdefault("demo_approvals", {}).values())
        if path == "/audit":
            return st.session_state.setdefault("demo_audit", [])[:50]
        raise ValueError(f"Unsupported demo data request: {path}")

    r = requests.get(f"{API_BASE}{path}", timeout=10)
    r.raise_for_status()
    return r.json()


def api_post_json(path: str, payload: dict):
    if DEMO_MODE:
        return _demo_post(path, payload)

    r = requests.post(f"{API_BASE}{path}", json=payload, timeout=30)
    r.raise_for_status()
    return r.json()


def api_refund_claim(order_id: str, message: str, uploaded):
    if DEMO_MODE:
        order = next((item for item in _demo_orders() if item["order_id"] == order_id), None)
        if order is None:
            return _demo_state(f"Order {order_id} was not found in the demo data.", [])

        thread_id = f"refund-{uuid.uuid4().hex[:8]}"
        damage_summary = f"Demo claim: {message}"
        if uploaded is not None:
            damage_summary += " (photo attached; not analyzed in standalone demo mode)"

        if order["amount_inr"] > AUTO_REFUND_LIMIT_INR:
            approval = {
                "thread_id": thread_id,
                "order_id": order_id,
                "product_name": order["product_name"],
                "amount_inr": order["amount_inr"],
                "damage_report": {"summary": damage_summary},
            }
            st.session_state.setdefault("demo_approvals", {})[thread_id] = approval
            _demo_audit("refund_claim", order_id, "interrupted", thread_id)
            return {
                "interrupted": True,
                "interrupt_payload": approval,
                "state": {"order_id": order_id, "final_response": "Waiting for manager approval."},
            }

        order["refund_status"] = "simulated"
        _demo_audit("refund_claim", order_id, "simulated_refund", thread_id)
        return _demo_state(
            f"Demo refund simulated for {order_id} (₹{order['amount_inr']}). No payment provider was contacted.",
            [damage_summary, "Refund action simulated; no external service was called."],
            order_id=order_id,
        )

    files_payload = None
    if uploaded is not None:
        files_payload = {"image": (uploaded.name, uploaded.getvalue(), uploaded.type or "image/jpeg")}
    response = requests.post(
        f"{API_BASE}/refund/claim",
        data={"order_id": order_id, "message": message},
        files=files_payload,
        timeout=60,
    )
    response.raise_for_status()
    return response.json()


tab_store, tab_refund, tab_recovery, tab_chat, tab_admin = st.tabs(
    [
        "1. Storefront & Orders",
        "2. Snap-to-Refund (Vision + HITL)",
        "3. Failed Payment Webhook",
        "4. Support & Sales Chat",
        "5. Manager HITL Queue & Cost Audit",
    ]
)

with tab_store:
    try:
        catalog = api_get("/store/catalog")
        orders = api_get("/store/orders")
    except requests.RequestException as exc:
        st.error(f"Start the FastAPI backend first: `uvicorn agent.app_api:app --reload` ({exc})")
        st.stop()

    st.subheader("Live Catalog")
    cols = st.columns(len(catalog))
    for col, item in zip(cols, catalog):
        with col:
            st.markdown(f"**{item['name']}**")
            st.write(f"₹{item['price_inr']} · Stock: {item['stock']}")
            st.caption(f"{item['sku']} · COD: {'Yes' if item['cod_available'] else 'No'}")

    st.subheader("Orders Snapshot")
    st.dataframe(orders, use_container_width=True)

with tab_refund:
    st.subheader("Upload Damaged Product Photo")
    if DEMO_MODE:
        st.info(
            "Standalone demo: images are not analyzed. Try **ORD-9001** for a simulated auto-refund "
            "or **ORD-9003** for a simulated manager approval."
        )
    else:
        st.info(
            "Demo tip: Try **ORD-9001** (₹1,299 mug → **auto-refund**) vs "
            "**ORD-9003** (₹4,499 keypad → **pauses at LangGraph interrupt() for human approval**)."
        )
    order_id = st.selectbox("Select Order", ["ORD-9001", "ORD-9003", "ORD-9004"])
    claim_msg = st.text_input("Customer Complaint", "My item arrived cracked inside the box.")
    uploaded = st.file_uploader("Upload damaged item photo", type=["jpg", "jpeg", "png", "webp"])

    if st.button("Submit Damage Claim", type="primary"):
        out = api_refund_claim(order_id, claim_msg, uploaded)
        if out.get("interrupted"):
            st.warning("Paused at **LangGraph Human-in-the-Loop interrupt()**. Open Tab 5 to approve or decline.")
            st.json(out.get("interrupt_payload"))
        else:
            st.success(out["state"].get("final_response", "Processed."))
        with st.expander("Agent Execution Trace"):
            for e in out["state"].get("events", []):
                st.write("•", e)
            st.caption(
                f"Model: {out['state'].get('model_used')} | "
                f"Est. Cost: ₹{out['state'].get('est_cost_inr', 0)} | "
                f"Latency: {out['state'].get('latency_ms', 0)} ms"
            )

with tab_recovery:
    st.subheader("Simulate Razorpay `payment.failed` Webhook")
    fail_order = st.text_input("Order ID", "ORD-9002")
    fail_reason = st.text_input("Failure Reason", "UPI collect request timed out (GATEWAY_ERROR)")
    if st.button("Trigger Failed Payment Recovery", type="primary"):
        out = api_post_json("/webhook/payment-failed", {"order_id": fail_order, "failure_reason": fail_reason})
        st.success(out["state"].get("final_response"))
        if out["state"].get("payment_link"):
            st.code(out["state"]["payment_link"])
        with st.expander("Agent Execution Trace"):
            for e in out["state"].get("events", []):
                st.write("•", e)

with tab_chat:
    st.subheader("Customer Sales / Order Tracking Chat")
    msg = st.text_input("Ask anything", "Does the oversized cotton tee come in Olive Green and is COD available?")
    if st.button("Send Message"):
        out = api_post_json("/chat", {"message": msg})
        st.markdown(out["state"].get("final_response"))
        with st.expander("Agent Execution Trace"):
            for e in out["state"].get("events", []):
                st.write("•", e)

with tab_admin:
    st.subheader("Manager Human-in-the-Loop Queue")
    approvals = api_get("/approvals")
    if not approvals:
        st.write("No paused high-value refund threads right now.")
    else:
        for req in approvals:
            with st.container(border=True):
                st.markdown(f"**{req['order_id']}** — {req['product_name']} (**₹{req['amount_inr']}**)")
                st.write(req.get("damage_report", {}).get("summary", ""))
                c1, c2 = st.columns(2)
                with c1:
                    if st.button(f"Approve {req['order_id']}", key=f"ok-{req['thread_id']}", type="primary"):
                        res = api_post_json("/refund/approve", {"thread_id": req["thread_id"], "approved": True})
                        st.success(res["state"].get("final_response"))
                        st.rerun()
                with c2:
                    if st.button(f"Decline {req['order_id']}", key=f"no-{req['thread_id']}"):
                        res = api_post_json("/refund/approve", {"thread_id": req["thread_id"], "approved": False})
                        st.warning(res["state"].get("final_response"))
                        st.rerun()

    st.subheader("Live Audit & Cost Log")
    audit = api_get("/audit")
    if audit:
        st.dataframe(audit, use_container_width=True)
    else:
        st.write("Run any workflow above to populate live cost and latency logs.")
