from typing import List

from fastapi import APIRouter
from pydantic import BaseModel

from backend.models.branch_ops import BranchSaleCreate
from backend.models.sale import SaleCreate
from backend.routes.branch_ops import create_branch_sale
from backend.routes.sales import create_sale

router = APIRouter(prefix="/api/sync", tags=["Sync"])


class MainSalesSyncRequest(BaseModel):
    sales: List[SaleCreate]


class BranchSalesSyncRequest(BaseModel):
    sales: List[BranchSaleCreate]


@router.get("/status")
async def get_sync_status():
    return {"ok": True}


@router.post("/main-sales")
async def sync_main_sales(payload: MainSalesSyncRequest):
    results = []
    for sale in payload.sales:
        created = await create_sale(sale)
        results.append(
            {
                "sale_uuid": created.get("sale_uuid"),
                "invoice_number": created.get("invoice_number"),
                "id": created.get("id"),
                "status": "synced",
            }
        )
    return {"results": results}


@router.post("/branch-sales")
async def sync_branch_sales(payload: BranchSalesSyncRequest):
    results = []
    for sale in payload.sales:
        created = await create_branch_sale(sale, x_branch_token=None)
        results.append(
            {
                "sale_uuid": created.get("sale_uuid"),
                "invoice_number": created.get("invoice_number"),
                "id": created.get("id"),
                "status": "synced",
            }
        )
    return {"results": results}
