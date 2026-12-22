"""Shared store operations used by both the MCP v2 server and the LangGraph backend."""

from __future__ import annotations

import json
import os
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

import requests

BASE_DIR = Path(__file__).resolve().parent.parent
CATALOG_PATH = BASE_DIR / "data" / "catalog.json"
ORDERS_PATH = BASE_DIR / "data" / "orders.json"


def _load_json(path: Path) -> List[Dict[str, Any]]:
    return json.loads(path.read_text(encoding="utf-8"))


def _save_json(path: Path, data: List[Dict[str, Any]]) -> None:
    path.write_text(json.dumps(data, indent=2), encoding="utf-8")


def list_catalog() -> List[Dict[str, Any]]:
    return _load_json(CATALOG_PATH)


def list_orders() -> List[Dict[str, Any]]:
    return _load_json(ORDERS_PATH)


def get_order(order_id: str) -> Dict[str, Any]:
    target = order_id.strip().upper()
    for order in _load_json(ORDERS_PATH):
        if order["order_id"].upper() == target:
            return order
    return {"error": f"Order {order_id} not found."}


def check_inventory(product_query: str) -> List[Dict[str, Any]]:
    q = product_query.lower().strip()
    matches = []
    for item in _load_json(CATALOG_PATH):
        haystack = " ".join(
            [
                item["sku"],
                item["name"],
                item["category"],
                item.get("description", ""),
                " ".join(item.get("colors", [])),
            ]
        ).lower()
        if any(tok in haystack for tok in q.split()) or not q:
            matches.append(item)
    return matches


def get_failed_payment_context(order_id: str) -> Dict[str, Any]:
    order = get_order(order_id)
    if "error" in order:
        return order
    product = next((p for p in _load_json(CATALOG_PATH) if p["sku"] == order["sku"]), None)
    return {
        "order": order,
        "product": product,
        "cod_eligible": bool(product and product.get("cod_available") and order["amount_inr"] <= 3000),
    }


def create_payment_link(order_id: str, amount_inr: int) -> Dict[str, Any]:
    """Generate a Razorpay Test payment link (or simulated link when keys are absent)."""
    key_id = os.getenv("RAZORPAY_KEY_ID", "").strip()
    key_secret = os.getenv("RAZORPAY_KEY_SECRET", "").strip()
    if key_id and key_secret:
        try:
            resp = requests.post(
                "https://api.razorpay.com/v1/payment_links",
                auth=(key_id, key_secret),
                json={
                    "amount": int(amount_inr) * 100,
                    "currency": "INR",
                    "description": f"CartPilot recovery payment for {order_id}",
                    "notes": {"order_id": order_id},
                },
                timeout=10,
            )
            if resp.ok:
                data = resp.json()
                return {"mode": "razorpay_test", "url": data.get("short_url"), "id": data.get("id")}
        except requests.RequestException:
            pass
    token = uuid.uuid4().hex[:8]
    return {
        "mode": "simulated",
        "id": f"plink_demo_{token}",
        "url": f"https://rzp.io/i/cartpilot-{order_id.lower()}-{token}",
    }


def issue_refund(order_id: str, amount_inr: Optional[int] = None, reason: str = "verified_damage") -> Dict[str, Any]:
    """Trigger Razorpay Test refund API (POST /v1/payments/:id/refund) or simulate."""
    orders = _load_json(ORDERS_PATH)
    order = next((o for o in orders if o["order_id"].upper() == order_id.strip().upper()), None)
    if not order:
        return {"error": f"Order {order_id} not found."}
    if order.get("refund_status") == "refunded":
        return {"status": "already_refunded", "order_id": order["order_id"]}

    refund_amount = int(amount_inr or order["amount_inr"])
    key_id = os.getenv("RAZORPAY_KEY_ID", "").strip()
    key_secret = os.getenv("RAZORPAY_KEY_SECRET", "").strip()

    refund_result: Dict[str, Any]
    if key_id and key_secret and not order["payment_id"].startswith("pay_demo_"):
        resp = requests.post(
            f"https://api.razorpay.com/v1/payments/{order['payment_id']}/refund",
            auth=(key_id, key_secret),
            json={"amount": refund_amount * 100, "notes": {"order_id": order["order_id"], "reason": reason}},
            timeout=10,
        )
        if resp.ok:
            data = resp.json()
            refund_result = {"mode": "razorpay_test", "refund_id": data.get("id"), "amount_inr": refund_amount}
        else:
            return {"error": f"Razorpay refund failed: {resp.status_code} {resp.text}"}
    else:
        refund_result = {
            "mode": "simulated",
            "refund_id": f"rfnd_sim_{int(time.time())}",
            "amount_inr": refund_amount,
        }

    order["refund_status"] = "refunded"
    order["order_status"] = "refunded"
    _save_json(ORDERS_PATH, orders)
    return {"status": "refunded", "order_id": order["order_id"], **refund_result}


def set_order_refund_status(order_id: str, status: str) -> None:
    orders = _load_json(ORDERS_PATH)
    for o in orders:
        if o["order_id"].upper() == order_id.strip().upper():
            o["refund_status"] = status
            break
    _save_json(ORDERS_PATH, orders)
