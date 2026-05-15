from fastapi import APIRouter, HTTPException, Body, Header
from bson import ObjectId
from datetime import datetime, timedelta
from typing import Optional

from backend.auth_utils import can_access_branch
from backend.database import (
    products_collection,
    branches_collection,
    branch_inventory_collection,
    branch_transfers_collection,
    branch_sales_collection,
    get_next_invoice_number,
)
from backend.models.branch_ops import TransferCreate, BranchSaleCreate, ReturnStockCreate

router = APIRouter(prefix="/api/branch-ops", tags=["Branch Operations"])


# ─── TRANSFER PRODUCTS TO BRANCH ────────────────────────────────────

@router.post("/transfer")
async def transfer_products(transfer: TransferCreate):
    """Send products from main store to a branch."""
    if not ObjectId.is_valid(transfer.branch_id):
        raise HTTPException(status_code=400, detail="Invalid branch ID")
    branch = await branches_collection.find_one({"_id": ObjectId(transfer.branch_id)})
    if not branch:
        raise HTTPException(status_code=404, detail="Branch not found")

    # Validate all stock first before touching anything
    for item in transfer.items:
        if not ObjectId.is_valid(item.product_id):
            raise HTTPException(status_code=400, detail=f"Invalid product ID: {item.product_id}")
        product = await products_collection.find_one({"_id": ObjectId(item.product_id)})
        if not product:
            raise HTTPException(status_code=404, detail=f"Product not found: {item.product_id}")
        if product["quantity"] < item.quantity:
            raise HTTPException(
                status_code=400,
                detail=f"Insufficient stock for {product['name']}. Available: {product['quantity']}"
            )

    # Deduct from main store and add to branch inventory
    for item in transfer.items:
        product = await products_collection.find_one({"_id": ObjectId(item.product_id)})
        await products_collection.update_one(
            {"_id": ObjectId(item.product_id)},
            {"$inc": {"quantity": -item.quantity}, "$set": {"updated_at": datetime.utcnow()}}
        )
        existing = await branch_inventory_collection.find_one({
            "branch_id": transfer.branch_id,
            "product_id": item.product_id,
        })
        if existing:
            await branch_inventory_collection.update_one(
                {"_id": existing["_id"]},
                {
                    "$inc": {"quantity": item.quantity, "total_sent": item.quantity},
                    "$set": {
                        "cost_price": item.cost_price,
                        "selling_price": item.selling_price,
                        "gst_number": item.gst_number or product.get("gst_number", ""),
                        "gst_percent": item.gst_percent or product.get("gst_percent", 0),
                        "updated_at": datetime.utcnow(),
                    },
                }
            )
        else:
            await branch_inventory_collection.insert_one({
                "branch_id": transfer.branch_id,
                "product_id": item.product_id,
                "product_name": item.product_name,
                "quantity": item.quantity,
                "total_sent": item.quantity,
                "total_sold": 0,
                "cost_price": item.cost_price,
                "selling_price": item.selling_price,
                "gst_number": item.gst_number or product.get("gst_number", ""),
                "gst_percent": item.gst_percent or product.get("gst_percent", 0),
                "created_at": datetime.utcnow(),
                "updated_at": datetime.utcnow(),
            })

    transfer_record = {
        "branch_id": transfer.branch_id,
        "branch_name": branch.get("name", ""),
        "items": [i.model_dump() for i in transfer.items],
        "total_items": sum(i.quantity for i in transfer.items),
        "total_value": sum(i.cost_price * i.quantity for i in transfer.items),
        "notes": transfer.notes,
        "created_at": datetime.utcnow(),
    }
    await branch_transfers_collection.insert_one(transfer_record)

    return {"message": f"Successfully transferred {len(transfer.items)} product(s) to {branch['name']}"}


# ─── RETURN STOCK FROM BRANCH TO MAIN STORE ─────────────────────────

@router.post("/return-stock")
async def return_stock_to_main(
    data: ReturnStockCreate,
    x_branch_token: Optional[str] = Header(None),
):
    """Return unsold stock from a branch back to the main store.

    This is the reverse of a transfer: it deducts from branch_inventory
    and adds back to the main products collection.  Only the quantity
    currently in the branch can be returned (you cannot return more than
    what the branch actually holds).
    """
    if x_branch_token and not can_access_branch(x_branch_token, data.branch_id):
        raise HTTPException(status_code=403, detail="Access denied: token not authorised for this branch")

    if not ObjectId.is_valid(data.branch_id):
        raise HTTPException(status_code=400, detail="Invalid branch ID")
    branch = await branches_collection.find_one({"_id": ObjectId(data.branch_id)})
    if not branch:
        raise HTTPException(status_code=404, detail="Branch not found")

    # Validate every item before touching data
    for item in data.items:
        inv = await branch_inventory_collection.find_one({
            "branch_id": data.branch_id,
            "product_id": item.product_id,
        })
        if not inv:
            raise HTTPException(
                status_code=404,
                detail=f"Product '{item.product_name}' is not in this branch's inventory"
            )
        if inv["quantity"] < item.quantity:
            raise HTTPException(
                status_code=400,
                detail=f"Cannot return {item.quantity} of '{item.product_name}'. Branch only has {inv['quantity']}."
            )

    # Apply the return
    returned = []
    for item in data.items:
        # Deduct from branch inventory
        await branch_inventory_collection.update_one(
            {"branch_id": data.branch_id, "product_id": item.product_id},
            {
                "$inc": {"quantity": -item.quantity},
                "$set": {"updated_at": datetime.utcnow()},
            }
        )
        # Add back to main store
        if ObjectId.is_valid(item.product_id):
            await products_collection.update_one(
                {"_id": ObjectId(item.product_id)},
                {"$inc": {"quantity": item.quantity}, "$set": {"updated_at": datetime.utcnow()}}
            )
        returned.append({"product_name": item.product_name, "quantity": item.quantity})

    return {
        "message": f"Returned {len(returned)} product(s) from {branch['name']} to main store",
        "returned": returned,
    }


# ─── BRANCH INVENTORY ───────────────────────────────────────────────

@router.get("/inventory/{branch_id}")
async def get_branch_inventory(branch_id: str):
    """Get all products in a branch's inventory."""
    if not ObjectId.is_valid(branch_id):
        raise HTTPException(status_code=400, detail="Invalid branch ID")

    items = []
    async for inv in branch_inventory_collection.find({"branch_id": branch_id}).sort("product_name", 1):
        items.append({
            "id": str(inv["_id"]),
            "product_id": inv["product_id"],
            "product_name": inv.get("product_name", ""),
            "quantity": inv.get("quantity", 0),
            "total_sent": inv.get("total_sent", inv.get("quantity", 0)),
            "total_sold": inv.get("total_sold", 0),
            "cost_price": inv.get("cost_price", 0),
            "selling_price": inv.get("selling_price", 0),
            "gst_number": inv.get("gst_number", ""),
            "gst_percent": inv.get("gst_percent", 0),
            "inventory_value": inv.get("quantity", 0) * inv.get("cost_price", 0),
            "updated_at": inv.get("updated_at", datetime.utcnow()).isoformat(),
        })
    return items


# ─── UPDATE BRANCH INVENTORY ITEM ───────────────────────────────────

@router.put("/inventory/{item_id}")
async def update_inventory_item(item_id: str, data: dict = Body(...)):
    """Update a branch inventory item."""
    if not ObjectId.is_valid(item_id):
        raise HTTPException(status_code=400, detail="Invalid inventory item ID")

    inv = await branch_inventory_collection.find_one({"_id": ObjectId(item_id)})
    if not inv:
        raise HTTPException(status_code=404, detail="Inventory item not found")

    update_fields = {"updated_at": datetime.utcnow()}
    for field in ["quantity", "cost_price", "selling_price", "gst_number", "gst_percent", "total_sent", "total_sold"]:
        if field in data:
            update_fields[field] = data[field]

    await branch_inventory_collection.update_one(
        {"_id": ObjectId(item_id)},
        {"$set": update_fields}
    )
    return {"message": "Inventory item updated"}


# ─── DELETE BRANCH INVENTORY ITEM ───────────────────────────────────

@router.delete("/inventory/{item_id}")
async def delete_inventory_item(item_id: str):
    """Delete a branch inventory item and return remaining stock to main store."""
    if not ObjectId.is_valid(item_id):
        raise HTTPException(status_code=400, detail="Invalid inventory item ID")

    inv = await branch_inventory_collection.find_one({"_id": ObjectId(item_id)})
    if not inv:
        raise HTTPException(status_code=404, detail="Inventory item not found")

    remaining = inv.get("quantity", 0)
    if remaining > 0 and ObjectId.is_valid(inv.get("product_id", "")):
        await products_collection.update_one(
            {"_id": ObjectId(inv["product_id"])},
            {"$inc": {"quantity": remaining}, "$set": {"updated_at": datetime.utcnow()}}
        )

    await branch_inventory_collection.delete_one({"_id": ObjectId(item_id)})
    return {"message": f"Inventory item deleted. {remaining} units returned to main store."}


# ─── TRANSFER HISTORY ───────────────────────────────────────────────

@router.get("/transfers/{branch_id}")
async def get_branch_transfers(branch_id: str, limit: int = 50):
    """Get transfer history for a branch."""
    if not ObjectId.is_valid(branch_id):
        raise HTTPException(status_code=400, detail="Invalid branch ID")

    transfers = []
    async for t in branch_transfers_collection.find({"branch_id": branch_id}).sort("created_at", -1).limit(limit):
        transfers.append({
            "id": str(t["_id"]),
            "items": t.get("items", []),
            "total_items": t.get("total_items", 0),
            "total_value": t.get("total_value", 0),
            "notes": t.get("notes", ""),
            "created_at": t.get("created_at", datetime.utcnow()).isoformat(),
        })
    return transfers


# ─── DELETE TRANSFER ────────────────────────────────────────────────

@router.delete("/transfer/{transfer_id}")
async def delete_transfer(transfer_id: str):
    """Delete a transfer and reverse inventory changes."""
    if not ObjectId.is_valid(transfer_id):
        raise HTTPException(status_code=400, detail="Invalid transfer ID")

    transfer = await branch_transfers_collection.find_one({"_id": ObjectId(transfer_id)})
    if not transfer:
        raise HTTPException(status_code=404, detail="Transfer not found")

    for item in transfer.get("items", []):
        await products_collection.update_one(
            {"_id": ObjectId(item["product_id"])},
            {"$inc": {"quantity": item["quantity"]}, "$set": {"updated_at": datetime.utcnow()}}
        )
        inv = await branch_inventory_collection.find_one({
            "branch_id": transfer["branch_id"],
            "product_id": item["product_id"],
        })
        if inv:
            new_qty = max(0, inv["quantity"] - item["quantity"])
            new_sent = max(0, inv.get("total_sent", 0) - item["quantity"])
            await branch_inventory_collection.update_one(
                {"_id": inv["_id"]},
                {"$set": {"quantity": new_qty, "total_sent": new_sent, "updated_at": datetime.utcnow()}}
            )

    await branch_transfers_collection.delete_one({"_id": ObjectId(transfer_id)})
    return {"message": "Transfer deleted and inventory reversed"}


# ─── UPDATE TRANSFER ────────────────────────────────────────────────

@router.put("/transfer/{transfer_id}")
async def update_transfer(transfer_id: str, transfer: TransferCreate):
    """Update a transfer: reverse old quantities, then apply new ones."""
    if not ObjectId.is_valid(transfer_id):
        raise HTTPException(status_code=400, detail="Invalid transfer ID")

    old_transfer = await branch_transfers_collection.find_one({"_id": ObjectId(transfer_id)})
    if not old_transfer:
        raise HTTPException(status_code=404, detail="Transfer not found")

    # Reverse old transfer
    for item in old_transfer.get("items", []):
        await products_collection.update_one(
            {"_id": ObjectId(item["product_id"])},
            {"$inc": {"quantity": item["quantity"]}, "$set": {"updated_at": datetime.utcnow()}}
        )
        inv = await branch_inventory_collection.find_one({
            "branch_id": old_transfer["branch_id"],
            "product_id": item["product_id"],
        })
        if inv:
            new_qty = max(0, inv["quantity"] - item["quantity"])
            new_sent = max(0, inv.get("total_sent", 0) - item["quantity"])
            await branch_inventory_collection.update_one(
                {"_id": inv["_id"]},
                {"$set": {"quantity": new_qty, "total_sent": new_sent, "updated_at": datetime.utcnow()}}
            )

    # Validate new stock availability
    for item in transfer.items:
        if not ObjectId.is_valid(item.product_id):
            raise HTTPException(status_code=400, detail=f"Invalid product ID: {item.product_id}")
        product = await products_collection.find_one({"_id": ObjectId(item.product_id)})
        if not product:
            raise HTTPException(status_code=404, detail=f"Product not found: {item.product_id}")
        if product["quantity"] < item.quantity:
            raise HTTPException(
                status_code=400,
                detail=f"Insufficient stock for {product['name']}. Available: {product['quantity']}"
            )

    # Apply new transfer
    for item in transfer.items:
        product = await products_collection.find_one({"_id": ObjectId(item.product_id)})
        await products_collection.update_one(
            {"_id": ObjectId(item.product_id)},
            {"$inc": {"quantity": -item.quantity}, "$set": {"updated_at": datetime.utcnow()}}
        )
        existing = await branch_inventory_collection.find_one({
            "branch_id": transfer.branch_id,
            "product_id": item.product_id,
        })
        if existing:
            await branch_inventory_collection.update_one(
                {"_id": existing["_id"]},
                {
                    "$inc": {"quantity": item.quantity, "total_sent": item.quantity},
                    "$set": {
                        "cost_price": item.cost_price,
                        "selling_price": item.selling_price,
                        "gst_number": item.gst_number or product.get("gst_number", ""),
                        "gst_percent": item.gst_percent or product.get("gst_percent", 0),
                        "updated_at": datetime.utcnow(),
                    },
                }
            )
        else:
            await branch_inventory_collection.insert_one({
                "branch_id": transfer.branch_id,
                "product_id": item.product_id,
                "product_name": item.product_name,
                "quantity": item.quantity,
                "total_sent": item.quantity,
                "total_sold": 0,
                "cost_price": item.cost_price,
                "selling_price": item.selling_price,
                "gst_number": item.gst_number or product.get("gst_number", ""),
                "gst_percent": item.gst_percent or product.get("gst_percent", 0),
                "created_at": datetime.utcnow(),
                "updated_at": datetime.utcnow(),
            })

    branch = await branches_collection.find_one({"_id": ObjectId(transfer.branch_id)})
    await branch_transfers_collection.update_one(
        {"_id": ObjectId(transfer_id)},
        {"$set": {
            "items": [i.model_dump() for i in transfer.items],
            "total_items": sum(i.quantity for i in transfer.items),
            "total_value": sum(i.cost_price * i.quantity for i in transfer.items),
            "notes": transfer.notes,
            "updated_at": datetime.utcnow(),
        }}
    )
    return {"message": "Transfer updated successfully"}


# ─── BRANCH SALES ───────────────────────────────────────────────────

@router.post("/sales")
async def create_branch_sale(
    sale: BranchSaleCreate,
    x_branch_token: Optional[str] = Header(None),
):
    """Record a sale at a branch. Deducts from branch inventory.

    When called from the branch portal the X-Branch-Token header must be
    present and valid for this branch.  Admin pages omit the header and
    are allowed through unchanged (backwards-compatible).
    """
    if x_branch_token and not can_access_branch(x_branch_token, sale.branch_id):
        raise HTTPException(status_code=403, detail="Access denied: token not authorised for this branch")

    if sale.sale_uuid:
        existing = await branch_sales_collection.find_one({"sale_uuid": sale.sale_uuid})
        if existing:
            return {
                "id": str(existing["_id"]),
                "sale_uuid": existing.get("sale_uuid"),
                "invoice_number": existing["invoice_number"],
                "client_invoice_number": existing.get("client_invoice_number"),
                "total_amount": existing["total_amount"],
                "change_amount": existing["change_amount"],
                "created_at": existing["created_at"].isoformat(),
            }

    if not ObjectId.is_valid(sale.branch_id):
        raise HTTPException(status_code=400, detail="Invalid branch ID")
    branch = await branches_collection.find_one({"_id": ObjectId(sale.branch_id)})
    if not branch:
        raise HTTPException(status_code=404, detail="Branch not found")

    # ── Validate stock & collect cost prices in one pass ─────────
    validated_items = []
    for item in sale.items:
        inv = await branch_inventory_collection.find_one({
            "branch_id": sale.branch_id,
            "product_id": item.product_id,
        })
        if not inv:
            raise HTTPException(
                status_code=404,
                detail=f"Product '{item.product_name}' is not in this branch's inventory"
            )
        if inv["quantity"] < item.quantity:
            raise HTTPException(
                status_code=400,
                detail=f"Insufficient branch stock for {item.product_name}. Available: {inv['quantity']}"
            )
        item_dict = item.model_dump()
        # Embed cost_price at time of sale so profit calc stays accurate later
        item_dict["cost_price"] = inv.get("cost_price", 0)
        item_dict["gst_number"] = inv.get("gst_number", "")
        item_dict["gst_percent"] = float(inv.get("gst_percent", 0) or 0)
        item_dict["taxable_amount"] = round(item.price * item.quantity, 2)
        item_dict["gst_amount"] = round(item_dict["taxable_amount"] * item_dict["gst_percent"] / 100, 2)
        item_dict["total"] = round(item_dict["taxable_amount"] + item_dict["gst_amount"], 2)
        validated_items.append((item_dict, inv))

    subtotal = round(sum(item[0]["total"] for item in validated_items), 2)
    if sale.discount >= subtotal:
        raise HTTPException(
            status_code=400,
            detail=f"Discount (₹{sale.discount}) cannot be equal to or exceed subtotal (₹{subtotal})"
        )

    # ── Insert sale record BEFORE deducting stock ─────────────────
    invoice_number = await get_next_invoice_number(f"BR")
    sale_dict = {
        "branch_id": sale.branch_id,
        "branch_name": branch.get("name", ""),
        "sale_uuid": sale.sale_uuid,
        "device_id": sale.device_id,
        "invoice_number": invoice_number,
        "client_invoice_number": sale.client_invoice_number,
        "items": [v[0] for v in validated_items],
        "customer_name": sale.customer_name,
        "customer_phone": sale.customer_phone,
        "payment_method": sale.payment_method,
        "discount": sale.discount,
        "total_amount": round(subtotal - sale.discount, 2),
        "paid_amount": sale.paid_amount,
        "change_amount": round(sale.paid_amount - (subtotal - sale.discount), 2),
        "created_at": datetime.utcnow(),
        "client_created_at": sale.client_created_at,
    }
    sale_dict = {key: value for key, value in sale_dict.items() if value is not None}
    result = await branch_sales_collection.insert_one(sale_dict)

    # ── Deduct from branch inventory ──────────────────────────────
    for item_dict, inv in validated_items:
        await branch_inventory_collection.update_one(
            {"branch_id": sale.branch_id, "product_id": item_dict["product_id"]},
            {
                "$inc": {"quantity": -item_dict["quantity"], "total_sold": item_dict["quantity"]},
                "$set": {"updated_at": datetime.utcnow()},
            }
        )

    created = await branch_sales_collection.find_one({"_id": result.inserted_id})
    return {
        "id": str(created["_id"]),
        "sale_uuid": created.get("sale_uuid"),
        "invoice_number": created["invoice_number"],
        "client_invoice_number": created.get("client_invoice_number"),
        "total_amount": created["total_amount"],
        "change_amount": created["change_amount"],
        "created_at": created["created_at"].isoformat(),
    }


@router.get("/sales/{branch_id}")
async def get_branch_sales(branch_id: str, limit: int = 50):
    """Get sales history for a branch."""
    if not ObjectId.is_valid(branch_id):
        raise HTTPException(status_code=400, detail="Invalid branch ID")

    sales = []
    async for sale in branch_sales_collection.find({"branch_id": branch_id}).sort("created_at", -1).limit(limit):
        sales.append({
            "id": str(sale["_id"]),
            "sale_uuid": sale.get("sale_uuid"),
            "invoice_number": sale.get("invoice_number", ""),
            "client_invoice_number": sale.get("client_invoice_number"),
            "items": sale.get("items", []),
            "customer_name": sale.get("customer_name", "Walk-in Customer"),
            "payment_method": sale.get("payment_method", "cash"),
            "discount": sale.get("discount", 0),
            "total_amount": sale.get("total_amount", 0),
            "created_at": sale.get("created_at", datetime.utcnow()).isoformat(),
        })
    return sales


# ─── BRANCH STATS / PERFORMANCE ─────────────────────────────────────

@router.get("/stats/{branch_id}")
async def get_branch_stats(branch_id: str):
    """Get full performance stats for a branch."""
    if not ObjectId.is_valid(branch_id):
        raise HTTPException(status_code=400, detail="Invalid branch ID")
    branch = await branches_collection.find_one({"_id": ObjectId(branch_id)})
    if not branch:
        raise HTTPException(status_code=404, detail="Branch not found")

    today_start = datetime.utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
    week_start = today_start - timedelta(days=today_start.weekday())
    month_start = today_start.replace(day=1)
    base_match = {"branch_id": branch_id}

    # Inventory stats
    total_inv_qty = 0
    total_inv_value = 0
    async for inv in branch_inventory_collection.find(base_match):
        qty = inv.get("quantity", 0)
        cp = inv.get("cost_price", 0)
        total_inv_qty += qty
        total_inv_value += qty * cp

    async def sales_agg(date_filter=None):
        match = dict(base_match)
        if date_filter:
            match["created_at"] = date_filter
        pipeline = [
            {"$match": match},
            {"$group": {"_id": None, "total": {"$sum": "$total_amount"}, "count": {"$sum": 1}}},
        ]
        result = await branch_sales_collection.aggregate(pipeline).to_list(1)
        return (result[0]["total"], result[0]["count"]) if result else (0, 0)

    today_sales, today_count = await sales_agg({"$gte": today_start})
    week_sales, week_count = await sales_agg({"$gte": week_start})
    month_sales, month_count = await sales_agg({"$gte": month_start})
    total_sales, total_count = await sales_agg()

    # Profit — only use cost_price stored in each sale item
    async def calc_profit(date_filter=None):
        match = dict(base_match)
        if date_filter:
            match["created_at"] = date_filter
        total_cost = 0
        total_revenue = 0
        async for sale in branch_sales_collection.find(match):
            total_revenue += sale.get("total_amount", 0) - sale.get("discount", 0)
            for item in sale.get("items", []):
                total_cost += item.get("cost_price", 0) * item.get("quantity", 0)
        return total_revenue - total_cost

    today_profit = await calc_profit({"$gte": today_start})
    month_profit = await calc_profit({"$gte": month_start})
    total_profit = await calc_profit()

    transfer_pipeline = [
        {"$match": base_match},
        {"$group": {"_id": None, "total_value": {"$sum": "$total_value"}, "count": {"$sum": 1}}},
    ]
    transfer_result = await branch_transfers_collection.aggregate(transfer_pipeline).to_list(1)
    total_transfers = transfer_result[0]["count"] if transfer_result else 0
    total_transfer_value = transfer_result[0]["total_value"] if transfer_result else 0

    recent_sales = []
    async for sale in branch_sales_collection.find(base_match).sort("created_at", -1).limit(5):
        recent_sales.append({
            "id": str(sale["_id"]),
            "invoice_number": sale.get("invoice_number", ""),
            "customer_name": sale.get("customer_name", ""),
            "total_amount": sale.get("total_amount", 0),
            "created_at": sale.get("created_at", datetime.utcnow()).isoformat(),
        })

    return {
        "branch_name": branch.get("name", ""),
        "branch_status": branch.get("status", "active"),
        "inventory_qty": total_inv_qty,
        "inventory_value": total_inv_value,
        "today_sales": today_sales,
        "today_count": today_count,
        "today_profit": today_profit,
        "week_sales": week_sales,
        "week_count": week_count,
        "month_sales": month_sales,
        "month_count": month_count,
        "month_profit": month_profit,
        "total_sales": total_sales,
        "total_count": total_count,
        "total_profit": total_profit,
        "total_transfers": total_transfers,
        "total_transfer_value": total_transfer_value,
        "recent_sales": recent_sales,
    }
