from fastapi import APIRouter, HTTPException
from bson import ObjectId
from datetime import datetime
from typing import Optional

from backend.database import products_collection, categories_collection, sales_collection
from backend.models.product import ProductCreate, ProductUpdate

router = APIRouter(prefix="/api/products", tags=["Products"])


def product_helper(product) -> dict:
    return {
        "id": str(product["_id"]),
        "name": product.get("name", ""),
        "name_kn": product.get("name_kn", ""),
        "category": product.get("category", ""),
        "brand": product.get("brand", ""),
        "price": product.get("price", 0),
        "cost_price": product.get("cost_price", 0),
        "gst_number": product.get("gst_number", ""),
        "gst_percent": product.get("gst_percent", 0),
        "quantity": product.get("quantity", 0),
        "min_stock": product.get("min_stock", 5),
        "description": product.get("description", ""),
        "unit": product.get("unit", "piece"),
        "created_at": product.get("created_at", datetime.utcnow()).isoformat(),
        "updated_at": product.get("updated_at", datetime.utcnow()).isoformat(),
    }


@router.get("/")
async def get_products(
    category: Optional[str] = None,
    search: Optional[str] = None,
    low_stock: Optional[bool] = False,
):
    query = {}
    if category:
        query["category"] = category
    if search:
        query["$or"] = [
            {"name": {"$regex": search, "$options": "i"}},
            {"name_kn": {"$regex": search, "$options": "i"}},
            {"brand": {"$regex": search, "$options": "i"}},
        ]
    if low_stock:
        query["$expr"] = {"$lte": ["$quantity", "$min_stock"]}

    products = []
    async for product in products_collection.find(query).sort("name", 1):
        products.append(product_helper(product))
    return products


@router.get("/sold-quantities")
async def get_sold_quantities():
    """Get total sold quantity per product from all sales."""
    pipeline = [
        {"$unwind": "$items"},
        {"$group": {"_id": "$items.product_id", "total_sold": {"$sum": "$items.quantity"}}},
    ]
    result = {}
    async for doc in sales_collection.aggregate(pipeline):
        result[doc["_id"]] = doc["total_sold"]
    return result


@router.get("/{product_id}")
async def get_product(product_id: str):
    if not ObjectId.is_valid(product_id):
        raise HTTPException(status_code=400, detail="Invalid product ID")
    product = await products_collection.find_one({"_id": ObjectId(product_id)})
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    return product_helper(product)


@router.post("/")
async def create_product(product: ProductCreate):
    product_dict = product.model_dump()
    product_dict["created_at"] = datetime.utcnow()
    product_dict["updated_at"] = datetime.utcnow()
    result = await products_collection.insert_one(product_dict)
    created = await products_collection.find_one({"_id": result.inserted_id})
    return product_helper(created)


@router.post("/bulk")
async def create_products_bulk(products: list[ProductCreate]):
    created_products = []
    for product in products:
        product_dict = product.model_dump()
        product_dict["created_at"] = datetime.utcnow()
        product_dict["updated_at"] = datetime.utcnow()
        result = await products_collection.insert_one(product_dict)
        created = await products_collection.find_one({"_id": result.inserted_id})
        created_products.append(product_helper(created))
    return {"message": f"{len(created_products)} products added", "products": created_products}


@router.put("/{product_id}")
async def update_product(product_id: str, product: ProductUpdate):
    if not ObjectId.is_valid(product_id):
        raise HTTPException(status_code=400, detail="Invalid product ID")

    update_data = {k: v for k, v in product.model_dump().items() if v is not None}
    if not update_data:
        raise HTTPException(status_code=400, detail="No fields to update")

    update_data["updated_at"] = datetime.utcnow()
    result = await products_collection.update_one(
        {"_id": ObjectId(product_id)}, {"$set": update_data}
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Product not found")

    updated = await products_collection.find_one({"_id": ObjectId(product_id)})
    return product_helper(updated)


@router.delete("/{product_id}")
async def delete_product(product_id: str):
    if not ObjectId.is_valid(product_id):
        raise HTTPException(status_code=400, detail="Invalid product ID")
    result = await products_collection.delete_one({"_id": ObjectId(product_id)})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Product not found")
    return {"message": "Product deleted successfully"}


@router.patch("/{product_id}/stock")
async def update_stock(product_id: str, quantity: int):
    if not ObjectId.is_valid(product_id):
        raise HTTPException(status_code=400, detail="Invalid product ID")
    result = await products_collection.update_one(
        {"_id": ObjectId(product_id)},
        {"$inc": {"quantity": quantity}, "$set": {"updated_at": datetime.utcnow()}},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Product not found")
    updated = await products_collection.find_one({"_id": ObjectId(product_id)})
    return product_helper(updated)


@router.get("/categories/list")
async def get_categories():
    categories = []
    async for cat in categories_collection.find():
        categories.append({
            "id": str(cat["_id"]),
            "name": cat["name"],
            "name_en": cat.get("name_en", ""),
        })
    return categories
