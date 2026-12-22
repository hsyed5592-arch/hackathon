"""Lightweight CartPilot Storefront + Autonomous Ops Console for Hackathon Demo."""

import os
import sys
from pathlib import Path

import requests
import streamlit as st

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

API_BASE = os.getenv("CARTPILOT_API_URL", "http://127.0.0.1:8000")

st.set_page_config(page_title="CartPilot Ops — Autonomous E-Commerce", layout="wide")
st.title("CartPilot Ops")
st.caption("Autonomous E-Commerce Operations Team · LangGraph + Vision + LanceDB RAG + MCP + n8n + LangSmith")


def api_get(path: str):
    r = requests.get(f"{API_BASE}{path}", timeout=10)
    r.raise_for_status()
    return r.json()


def api_post_json(path: str, payload: dict):
    r = requests.post(f"{API_BASE}{path}", json=payload, timeout=30)
    r.raise_for_status()
    return r.json()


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
    except Exception as exc:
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
    st.info(
        "Demo tip: Try **ORD-9001** (₹1,299 mug → **auto-refund**) vs "
        "**ORD-9003** (₹4,499 keypad → **pauses at LangGraph interrupt() for human approval**)."
    )
    order_id = st.selectbox("Select Order", ["ORD-9001", "ORD-9003", "ORD-9004"])
    claim_msg = st.text_input("Customer Complaint", "My item arrived cracked inside the box.")
    uploaded = st.file_uploader("Upload damaged item photo", type=["jpg", "jpeg", "png", "webp"])

    if st.button("Submit Damage Claim", type="primary"):
        files_payload = None
        if uploaded is not None:
            files_payload = {"image": (uploaded.name, uploaded.getvalue(), uploaded.type or "image/jpeg")}
        resp = requests.post(
            f"{API_BASE}/refund/claim",
            data={"order_id": order_id, "message": claim_msg},
            files=files_payload,
            timeout=60,
        )
        out = resp.json()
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
