from pydantic import BaseModel, Field
from typing import Optional
from datetime import datetime


class ProductCreate(BaseModel):
    name: str
    name_kn: Optional[str] = ""
    category: str
    brand: Optional[str] = ""
    price: float = Field(..., gt=0)
    cost_price: float = Field(..., gt=0)
    gst_number: Optional[str] = ""
    gst_percent: float = Field(default=0, ge=0, le=100)
    quantity: float = Field(..., ge=0)
    min_stock: float = Field(default=5, ge=0)
    description: Optional[str] = ""
    unit: str = "piece"


class ProductUpdate(BaseModel):
    name: Optional[str] = None
    name_kn: Optional[str] = None
    category: Optional[str] = None
    brand: Optional[str] = None
    price: Optional[float] = None
    cost_price: Optional[float] = None
    gst_number: Optional[str] = None
    gst_percent: Optional[float] = Field(default=None, ge=0, le=100)
    quantity: Optional[float] = None
    min_stock: Optional[float] = None
    description: Optional[str] = None
    unit: Optional[str] = None


class ProductResponse(BaseModel):
    id: str
    name: str
    name_kn: str
    category: str
    brand: str
    price: float
    cost_price: float
    gst_number: str
    gst_percent: float
    quantity: float
    min_stock: float
    description: str
    unit: str
    created_at: datetime
    updated_at: datetime
