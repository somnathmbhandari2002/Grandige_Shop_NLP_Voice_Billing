from pydantic import BaseModel, Field
from typing import Optional
from datetime import datetime


class BranchCreate(BaseModel):
    name: str
    name_kn: Optional[str] = ""
    address: str
    phone: Optional[str] = ""
    manager: Optional[str] = ""
    password: str = ""
    status: str = "active"  # active / inactive


class BranchUpdate(BaseModel):
    name: Optional[str] = None
    name_kn: Optional[str] = None
    address: Optional[str] = None
    phone: Optional[str] = None
    manager: Optional[str] = None
    password: Optional[str] = None
    status: Optional[str] = None


class BranchResponse(BaseModel):
    id: str
    name: str
    name_kn: str
    address: str
    phone: str
    manager: str
    password: str
    status: str
    created_at: datetime
    updated_at: datetime
