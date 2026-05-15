from pydantic import BaseModel, Field
from typing import List, Optional
from datetime import datetime


class SaleItem(BaseModel):
    product_id: str
    product_name: str
    quantity: float = Field(..., gt=0)
    price: float = Field(..., gt=0)
    taxable_amount: float = Field(default=0, ge=0)
    gst_number: Optional[str] = ""
    gst_percent: float = Field(default=0, ge=0, le=100)
    gst_amount: float = Field(default=0, ge=0)
    total: float = Field(..., gt=0)


class SaleCreate(BaseModel):
    items: List[SaleItem]
    customer_name: Optional[str] = "Walk-in Customer"
    customer_phone: Optional[str] = ""
    payment_method: str = "cash"
    discount: float = Field(default=0, ge=0)
    total_amount: float = Field(..., gt=0)
    paid_amount: float = Field(..., ge=0)
    bill_sent: bool = False
    change_denominations: Optional[dict] = None
    sale_uuid: Optional[str] = None
    device_id: Optional[str] = None
    client_created_at: Optional[datetime] = None
    client_invoice_number: Optional[str] = None


class SaleResponse(BaseModel):
    id: str
    invoice_number: str
    items: List[SaleItem]
    customer_name: str
    customer_phone: str
    payment_method: str
    discount: float
    total_amount: float
    paid_amount: float
    change_amount: float
    bill_sent: bool
    created_at: datetime
