"""Standalone MCP Python SDK v2 server exposing CartPilot store tools.

Run via:
  python mcp_server/store_mcp_server.py          # stdio transport (for Claude/Cursor/Inspector)
  python mcp_server/store_mcp_server.py --http   # Streamable HTTP transport (default :8000/mcp)

Note: Uses MCP Python SDK v2 (`from mcp.server import MCPServer`).
If your course environment pins `mcp<2`, swap to `from mcp.server.fastmcp import FastMCP`.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from mcp.server import MCPServer

# Ensure project root is importable when launched directly by an MCP host
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from mcp_server import store_tools  # noqa: E402

mcp = MCPServer("CartPilot Store MCP")


@mcp.tool()
def get_order_status(order_id: str) -> str:
    """Look up live order, payment, tracking, and refund status by order ID."""
    return json.dumps(store_tools.get_order(order_id), indent=2)


@mcp.tool()
def check_product_inventory(product_query: str) -> str:
    """Search live stock, INR price, colors, sizes, and COD eligibility."""
    return json.dumps(store_tools.check_inventory(product_query), indent=2)


@mcp.tool()
def get_failed_payment_details(order_id: str) -> str:
    """Fetch failed payment reason, product specs, and COD eligibility for cart recovery."""
    return json.dumps(store_tools.get_failed_payment_context(order_id), indent=2)


@mcp.tool()
def generate_recovery_payment_link(order_id: str, amount_inr: int) -> str:
    """Create a fresh Razorpay Test payment link for a failed checkout."""
    return json.dumps(store_tools.create_payment_link(order_id, amount_inr), indent=2)


@mcp.tool()
def process_order_refund(order_id: str, amount_inr: int, reason: str = "verified_damage") -> str:
    """Issue a refund via Razorpay Test API (or simulated test refund)."""
    return json.dumps(store_tools.issue_refund(order_id, amount_inr, reason), indent=2)


@mcp.resource("catalog://products")
def catalog_resource() -> str:
    """Full JSON product catalog."""
    return json.dumps(store_tools.list_catalog(), indent=2)


if __name__ == "__main__":
    transport = "streamable-http" if "--http" in sys.argv else "stdio"
    mcp.run(transport=transport)
