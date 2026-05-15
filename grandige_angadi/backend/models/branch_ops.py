from pydantic import BaseModel, Field
from typing import List, Optional
from datetime import datetime


class TransferItem(BaseModel):
    product_id: str
    product_name: str
    quantity: float = Field(..., gt=0)
    cost_price: float = Field(..., ge=0)
    selling_price: float = Field(..., ge=0)
    gst_number: Optional[str] = ""
    gst_percent: float = Field(default=0, ge=0, le=100)


class TransferCreate(BaseModel):
    branch_id: str
    items: List[TransferItem]
    notes: Optional[str] = ""


class BranchSaleItem(BaseModel):
    product_id: str
    product_name: str
    quantity: float = Field(..., gt=0)
    price: float = Field(..., gt=0)
    cost_price: float = Field(default=0, ge=0)
    taxable_amount: float = Field(default=0, ge=0)
    gst_number: Optional[str] = ""
    gst_percent: float = Field(default=0, ge=0, le=100)
    gst_amount: float = Field(default=0, ge=0)
    total: float = Field(..., gt=0)


class BranchSaleCreate(BaseModel):
    branch_id: str
    items: List[BranchSaleItem]
    customer_name: Optional[str] = "Walk-in Customer"
    customer_phone: Optional[str] = ""
    payment_method: str = "cash"
    discount: float = Field(default=0, ge=0)
    total_amount: float = Field(..., gt=0)
    paid_amount: float = Field(..., ge=0)
    sale_uuid: Optional[str] = None
    device_id: Optional[str] = None
    client_created_at: Optional[datetime] = None
    client_invoice_number: Optional[str] = None


class ReturnStockItem(BaseModel):
    product_id: str
    product_name: str
    quantity: float = Field(..., gt=0)


class ReturnStockCreate(BaseModel):
    branch_id: str
    items: List[ReturnStockItem]
    notes: Optional[str] = ""
