from datetime import datetime, timedelta
from typing import Optional

from bson import ObjectId
from fastapi import APIRouter, HTTPException

from backend.database import (
    get_next_invoice_number,
    products_collection,
    sales_collection,
)
from backend.models.sale import SaleCreate

router = APIRouter(prefix="/api/sales", tags=["Sales"])


def sale_helper(sale) -> dict:
    return {
        "id": str(sale["_id"]),
        "sale_uuid": sale.get("sale_uuid"),
        "invoice_number": sale.get("invoice_number", ""),
        "client_invoice_number": sale.get("client_invoice_number"),
        "device_id": sale.get("device_id"),
        "items": sale.get("items", []),
        "customer_name": sale.get("customer_name", "Walk-in Customer"),
        "customer_phone": sale.get("customer_phone", ""),
        "payment_method": sale.get("payment_method", "cash"),
        "discount": sale.get("discount", 0),
        "total_amount": sale.get("total_amount", 0),
        "paid_amount": sale.get("paid_amount", 0),
        "change_amount": sale.get("change_amount", 0),
        "change_denominations": sale.get("change_denominations"),
        "bill_sent": sale.get("bill_sent", False),
        "created_at": sale.get("created_at", datetime.utcnow()).isoformat(),
        "client_created_at": sale.get("client_created_at").isoformat()
        if sale.get("client_created_at")
        else None,
    }


@router.post("/")
async def create_sale(sale: SaleCreate):
    if sale.sale_uuid:
        existing = await sales_collection.find_one({"sale_uuid": sale.sale_uuid})
        if existing:
            return sale_helper(existing)

    validated_items = []
    for item in sale.items:
        if not ObjectId.is_valid(item.product_id):
            raise HTTPException(status_code=400, detail=f"Invalid product ID: {item.product_id}")
        product = await products_collection.find_one({"_id": ObjectId(item.product_id)})
        if not product:
            raise HTTPException(status_code=404, detail=f"Product not found: {item.product_id}")
        if product["quantity"] < item.quantity:
            raise HTTPException(
                status_code=400,
                detail=f"Insufficient stock for {product['name']}. Available: {product['quantity']}",
            )
        item_dict = item.model_dump()
        item_dict["cost_price"] = product.get("cost_price", 0)
        item_dict["gst_number"] = product.get("gst_number", "")
        item_dict["gst_percent"] = float(product.get("gst_percent", 0) or 0)
        item_dict["taxable_amount"] = round(item.price * item.quantity, 2)
        item_dict["gst_amount"] = round(item_dict["taxable_amount"] * item_dict["gst_percent"] / 100, 2)
        item_dict["total"] = round(item_dict["taxable_amount"] + item_dict["gst_amount"], 2)
        validated_items.append(item_dict)

    subtotal = round(sum(item["total"] for item in validated_items), 2)
    if sale.discount >= subtotal:
        raise HTTPException(
            status_code=400,
            detail=f"Discount (Rs.{sale.discount}) cannot be equal to or exceed subtotal (Rs.{subtotal})",
        )

    invoice_number = await get_next_invoice_number("GA")
    sale_dict = sale.model_dump(exclude_none=True)
    sale_dict["items"] = validated_items
    sale_dict["invoice_number"] = invoice_number
    sale_dict["total_amount"] = round(subtotal - sale.discount, 2)
    sale_dict["change_amount"] = round(sale.paid_amount - sale_dict["total_amount"], 2)
    sale_dict["created_at"] = datetime.utcnow()

    result = await sales_collection.insert_one(sale_dict)

    for item in validated_items:
        await products_collection.update_one(
            {"_id": ObjectId(item["product_id"])},
            {
                "$inc": {"quantity": -item["quantity"]},
                "$set": {"updated_at": datetime.utcnow()},
            },
        )

    created = await sales_collection.find_one({"_id": result.inserted_id})
    return sale_helper(created)


@router.get("/")
async def get_sales(
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    limit: int = 50,
):
    query = {}
    if date_from:
        query.setdefault("created_at", {})["$gte"] = datetime.fromisoformat(date_from)
    if date_to:
        query.setdefault("created_at", {})["$lte"] = datetime.fromisoformat(date_to) + timedelta(days=1)

    sales = []
    async for sale in sales_collection.find(query).sort("created_at", -1).limit(limit):
        sales.append(sale_helper(sale))
    return sales


@router.get("/today")
async def get_today_sales():
    today_start = datetime.utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
    sales = []
    async for sale in sales_collection.find({"created_at": {"$gte": today_start}}).sort("created_at", -1):
        sales.append(sale_helper(sale))
    return sales


@router.get("/stats")
async def get_dashboard_stats():
    today_start = datetime.utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
    week_start = today_start - timedelta(days=today_start.weekday())
    month_start = today_start.replace(day=1)

    total_products = await products_collection.count_documents({})

    low_stock_pipeline = [
        {"$match": {"$expr": {"$lte": ["$quantity", "$min_stock"]}}},
        {"$count": "count"},
    ]
    low_stock_result = await products_collection.aggregate(low_stock_pipeline).to_list(1)
    low_stock_count = low_stock_result[0]["count"] if low_stock_result else 0

    today_pipeline = [
        {"$match": {"created_at": {"$gte": today_start}}},
        {"$group": {"_id": None, "total": {"$sum": "$total_amount"}, "count": {"$sum": 1}}},
    ]
    today_result = await sales_collection.aggregate(today_pipeline).to_list(1)
    today_sales = today_result[0]["total"] if today_result else 0
    today_count = today_result[0]["count"] if today_result else 0

    week_pipeline = [
        {"$match": {"created_at": {"$gte": week_start}}},
        {"$group": {"_id": None, "total": {"$sum": "$total_amount"}}},
    ]
    week_result = await sales_collection.aggregate(week_pipeline).to_list(1)
    week_sales = week_result[0]["total"] if week_result else 0

    month_pipeline = [
        {"$match": {"created_at": {"$gte": month_start}}},
        {"$group": {"_id": None, "total": {"$sum": "$total_amount"}}},
    ]
    month_result = await sales_collection.aggregate(month_pipeline).to_list(1)
    month_sales = month_result[0]["total"] if month_result else 0

    async def calc_main_profit(date_filter):
        cost = 0
        revenue = 0
        async for sale in sales_collection.find({"created_at": date_filter}):
            revenue += sale.get("total_amount", 0)
            for item in sale.get("items", []):
                cost += item.get("cost_price", 0) * item.get("quantity", 0)
        return revenue - cost

    today_profit = await calc_main_profit({"$gte": today_start})
    month_profit = await calc_main_profit({"$gte": month_start})

    inv_pipeline = [
        {"$group": {"_id": None, "value": {"$sum": {"$multiply": ["$cost_price", "$quantity"]}}}},
    ]
    inv_result = await products_collection.aggregate(inv_pipeline).to_list(1)
    inventory_value = inv_result[0]["value"] if inv_result else 0

    recent_sales = []
    async for sale in sales_collection.find().sort("created_at", -1).limit(5):
        recent_sales.append(sale_helper(sale))

    low_stock_products = []
    async for product in products_collection.find(
        {"$expr": {"$lte": ["$quantity", "$min_stock"]}}
    ).limit(10):
        low_stock_products.append(
            {
                "id": str(product["_id"]),
                "name": product["name"],
                "quantity": product["quantity"],
                "min_stock": product["min_stock"],
            }
        )

    return {
        "total_products": total_products,
        "low_stock_count": low_stock_count,
        "today_sales": today_sales,
        "today_sales_count": today_count,
        "today_profit": today_profit,
        "week_sales": week_sales,
        "month_sales": month_sales,
        "month_profit": month_profit,
        "inventory_value": inventory_value,
        "recent_sales": recent_sales,
        "low_stock_products": low_stock_products,
    }


@router.patch("/{sale_id}/customer-phone")
async def update_customer_phone(sale_id: str, phone: str):
    if not ObjectId.is_valid(sale_id):
        raise HTTPException(status_code=400, detail="Invalid sale ID")
    result = await sales_collection.update_one(
        {"_id": ObjectId(sale_id)},
        {"$set": {"customer_phone": phone}},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Sale not found")
    sale = await sales_collection.find_one({"_id": ObjectId(sale_id)})
    return sale_helper(sale)


@router.patch("/{sale_id}/bill-sent")
async def mark_bill_sent(sale_id: str):
    if not ObjectId.is_valid(sale_id):
        raise HTTPException(status_code=400, detail="Invalid sale ID")
    result = await sales_collection.update_one(
        {"_id": ObjectId(sale_id)},
        {"$set": {"bill_sent": True}},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Sale not found")
    return {"success": True}


@router.get("/customer-history/{phone}")
async def get_customer_history(phone: str):
    pipeline = [
        {"$match": {"customer_phone": phone}},
        {
            "$group": {
                "_id": None,
                "purchase_count": {"$sum": 1},
                "total_spent": {"$sum": "$total_amount"},
                "first_purchase": {"$min": "$created_at"},
                "last_purchase": {"$max": "$created_at"},
            }
        },
    ]
    result = await sales_collection.aggregate(pipeline).to_list(1)
    if not result:
        return {"phone": phone, "purchase_count": 0, "total_spent": 0}
    record = result[0]
    return {
        "phone": phone,
        "purchase_count": record["purchase_count"],
        "total_spent": record["total_spent"],
        "first_purchase": record["first_purchase"].isoformat()
        if record.get("first_purchase")
        else None,
        "last_purchase": record["last_purchase"].isoformat()
        if record.get("last_purchase")
        else None,
    }


@router.get("/{sale_id}")
async def get_sale(sale_id: str):
    if not ObjectId.is_valid(sale_id):
        raise HTTPException(status_code=400, detail="Invalid sale ID")
    sale = await sales_collection.find_one({"_id": ObjectId(sale_id)})
    if not sale:
        raise HTTPException(status_code=404, detail="Sale not found")
    return sale_helper(sale)
