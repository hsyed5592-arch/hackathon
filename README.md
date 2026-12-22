# CartPilot Ops — Autonomous E-Commerce Operations Team

Hackathon starter project combining:
- **LangGraph** multi-agent supervisor + Human-in-the-Loop (`interrupt()` / `Command(resume=...)`)
- **Gemini 3.8 Flash** (`google-genai`) multimodal vision inspection + structured Pydantic outputs
- **LlamaIndex + LanceDB** policy RAG (`data/policies/`)
- **MCP Python SDK v2** (`MCPServer`) exposing live store tools (`get_order_status`, `check_product_inventory`, `process_order_refund`)
- **n8n** webhook orchestration (`n8n/*.json`)
- **Razorpay Test Mode** refund & payment-link integration (with safe simulation fallback)
- **LangSmith** tracing for cost & latency proof on stage

## Quick Start (Python 3.11+)

```bash
python -m venv .venv
# Windows: .venv\Scripts\activate
# Mac/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

### 1. Run instantly in Safe Mode (`DEMO_MODE=true`)
Terminal 1 — FastAPI + LangGraph Backend:
```bash
uvicorn agent.app_api:app --reload --port 8000
```

Terminal 2 — Streamlit Demo Storefront & Admin Console:
```bash
streamlit run frontend/streamlit_app.py
```

The Streamlit app runs in standalone demo mode by default, using the bundled sample data and simulated workflows. To connect it to the local FastAPI backend instead, set `CARTPILOT_API_URL` before launching Streamlit (PowerShell):
```powershell
$env:CARTPILOT_API_URL = "http://127.0.0.1:8000"
streamlit run frontend/streamlit_app.py
```

### Deploy the standalone demo to Streamlit Community Cloud
1. Create an app from this GitHub repository.
2. Choose branch `main` and main file path `frontend/streamlit_app.py`.
3. No API keys or secrets are required for standalone demo mode.

### 2. Turn on Live Gemini 3.8 Flash + LanceDB + LangSmith
In `.env`:
1. Set `DEMO_MODE=false`
2. Paste `GEMINI_API_KEY=...` from Google AI Studio
3. Optional: Set `LANGSMITH_TRACING=true` and `LANGSMITH_API_KEY=...` (do not mix `LANGSMITH_PROJECT` with `LANGSMITH_AGENT_ID`)
4. Build the LanceDB vector index:
```bash
python rag/policy_index.py
```

### 3. Run the Standalone MCP v2 Server
```bash
# stdio mode (for Claude Desktop / Cursor / MCP Inspector)
python mcp_server/store_mcp_server.py

# Streamable HTTP mode (note: binds default port; stop FastAPI or adjust runner)
python mcp_server/store_mcp_server.py --http
```
Note: `mcp>=2.4.0` uses `from mcp.server import MCPServer` (renamed from v1 `FastMCP`). If your environment pins `mcp<2`, change that import to `from mcp.server.fastmcp import FastMCP`.

### 4. Import n8n Workflows
1. Open n8n -> **Import from File** -> import `n8n/payment_failed_recovery.json` and `n8n/refund_escalation_alert.json`.
2. If n8n runs inside Docker, replace `http://localhost:8000` with `http://host.docker.internal:8000` in the HTTP Request node.
3. Copy the escalation webhook URL into `N8N_REFUND_ESCALATION_WEBHOOK` in `.env` and attach your Discord/Slack/Gmail node after `Format Manager Alert`.

## Demo Walkthrough for Judges
1. **Tab 2 (`ORD-9001`, ₹1,299):** Upload a damaged product photo -> auto-approved refund via Vision + RAG policy check.
2. **Tab 2 (`ORD-9003`, ₹4,499):** Upload a photo -> pauses cleanly at LangGraph `interrupt()` and alerts n8n.
3. **Tab 5:** Click **Approve** -> LangGraph resumes via `Command(resume=True)` and completes the refund.
4. **Tab 3 (`ORD-9002`):** Fire a simulated `payment.failed` webhook -> personalized recovery message + fresh link.
5. **Tab 5 + LangSmith:** Show the live execution trace, latency, and estimated INR cost per ticket.
