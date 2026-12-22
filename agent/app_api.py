"""FastAPI backend exposing CartPilot LangGraph endpoints for n8n and Streamlit."""

from __future__ import annotations

import base64
import uuid
from typing import Any, Dict, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from pydantic import BaseModel

load_dotenv()

from agent.graph import resume_hitl, run_ops_workflow  # noqa: E402
from mcp_server import store_tools  # noqa: E402

app = FastAPI(title="CartPilot Autonomous E-Commerce Ops API", version="1.0.0")

# In-memory queue of paused HITL refund threads (for quick hackathon demo dashboard)
PENDING_APPROVALS: Dict[str, Dict[str, Any]] = {}
AUDIT_LOG: list[Dict[str, Any]] = []


class ChatRequest(BaseModel):
    message: str
    order_id: Optional[str] = None
    channel: str = "web_chat"
    thread_id: Optional[str] = None


class PaymentFailedWebhook(BaseModel):
    order_id: str
    failure_reason: str = "UPI collect request timed out (GATEWAY_ERROR)"
    customer_email: Optional[str] = None


class ApprovalRequest(BaseModel):
    thread_id: str
    approved: bool


def _log_run(run_type: str, out: Dict[str, Any]) -> None:
    st = out.get("state", {})
    AUDIT_LOG.insert(
        0,
        {
            "type": run_type,
            "thread_id": out.get("thread_id"),
            "order_id": st.get("order_id"),
            "intent": st.get("intent"),
            "action": st.get("refund_action") or ("interrupted" if out.get("interrupted") else "completed"),
            "model_used": st.get("model_used"),
            "est_cost_inr": st.get("est_cost_inr", 0.0),
            "latency_ms": st.get("latency_ms", 0),
        },
    )


@app.get("/health")
def health():
    return {"status": "ok", "pending_approvals": len(PENDING_APPROVALS)}


@app.get("/store/catalog")
def get_catalog():
    return store_tools.list_catalog()


@app.get("/store/orders")
def get_orders():
    return store_tools.list_orders()


@app.get("/approvals")
def list_approvals():
    return list(PENDING_APPROVALS.values())


@app.get("/audit")
def list_audit():
    return AUDIT_LOG[:50]


@app.post("/chat")
def chat_endpoint(req: ChatRequest):
    tid = req.thread_id or f"chat-{uuid.uuid4().hex[:8]}"
    out = run_ops_workflow(
        {"user_message": req.message, "order_id": req.order_id, "channel": req.channel},
        thread_id=tid,
    )
    _log_run("chat", out)
    return out


@app.post("/webhook/payment-failed")
def payment_failed_webhook(req: PaymentFailedWebhook):
    tid = f"payfail-{uuid.uuid4().hex[:8]}"
    out = run_ops_workflow(
        {
            "user_message": f"Payment failed for {req.order_id}",
            "order_id": req.order_id,
            "failure_reason": req.failure_reason,
            "channel": "razorpay_webhook",
        },
        thread_id=tid,
    )
    _log_run("payment_failed", out)
    return out


@app.post("/refund/claim")
async def refund_claim(
    order_id: str = Form(...),
    message: str = Form("My item arrived damaged"),
    image: Optional[UploadFile] = File(None),
):
    tid = f"refund-{uuid.uuid4().hex[:8]}"
    image_b64 = None
    image_mime = None
    if image is not None:
        raw = await image.read()
        if raw:
            image_b64 = base64.b64encode(raw).decode("utf-8")
            image_mime = image.content_type or "image/jpeg"

    out = run_ops_workflow(
        {
            "user_message": f"{message} (Order {order_id})",
            "order_id": order_id,
            "image_b64": image_b64,
            "image_mime": image_mime,
            "channel": "refund_portal",
        },
        thread_id=tid,
    )
    if out.get("interrupted"):
        PENDING_APPROVALS[tid] = {
            "thread_id": tid,
            **(out.get("interrupt_payload") or {}),
        }
    _log_run("refund_claim", out)
    return out


@app.post("/refund/approve")
def approve_refund(req: ApprovalRequest):
    if req.thread_id not in PENDING_APPROVALS:
        raise HTTPException(status_code=404, detail="Pending approval thread not found.")
    out = resume_hitl(req.thread_id, approved=req.approved)
    PENDING_APPROVALS.pop(req.thread_id, None)
    _log_run("hitl_resume", out)
    return out
