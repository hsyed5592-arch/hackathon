"""Pydantic schemas for structured Gemini 3.8 Flash outputs and LangGraph routing."""

from typing import Literal, Optional

from pydantic import BaseModel, Field


class IntentRoute(BaseModel):
    intent: Literal["refund_claim", "payment_recovery", "order_tracking", "sales_faq"]
    extracted_order_id: Optional[str] = Field(default=None, description="Order ID like ORD-9001 if present")
    confidence: float = Field(ge=0.0, le=1.0)
    rationale: str


class DamageAssessment(BaseModel):
    damage_detected: bool = Field(description="True if product shows visible physical damage or defect")
    outer_box_only: bool = Field(description="True if only shipping box is dented with undamaged product")
    severity: Literal["none", "minor", "moderate", "severe"]
    confidence: float = Field(ge=0.0, le=1.0)
    summary: str = Field(description="Short factual visual inspection note")
    suspected_mismatch_or_fraud: bool = False


class RecoveryMessage(BaseModel):
    subject: str
    whatsapp_text: str
    email_body: str
    recommended_action: str
