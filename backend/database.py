from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import ReturnDocument
from pymongo.errors import OperationFailure
from datetime import datetime
from backend.config import MONGODB_URL, DATABASE_NAME

client = AsyncIOMotorClient(MONGODB_URL)
db = client[DATABASE_NAME]

# Collections
products_collection = db["products"]
sales_collection = db["sales"]
categories_collection = db["categories"]
branches_collection = db["branches"]
branch_inventory_collection = db["branch_inventory"]
branch_transfers_collection = db["branch_transfers"]
branch_sales_collection = db["branch_sales"]
# Atomic sequence counters (one document per prefix-date key)
counters_collection = db["_counters"]


async def ensure_sale_uuid_index(collection):
    """Keep offline sync UUIDs unique without indexing normal online sales."""
    await collection.update_many({"sale_uuid": None}, {"$unset": {"sale_uuid": ""}})

    for index_name, index_info in (await collection.index_information()).items():
        if index_info.get("key") == [("sale_uuid", 1)]:
            try:
                await collection.drop_index(index_name)
            except OperationFailure:
                pass

    await collection.create_index(
        "sale_uuid",
        unique=True,
        name="sale_uuid_unique",
        partialFilterExpression={"sale_uuid": {"$type": "string"}},
    )


async def get_next_invoice_number(prefix: str = "GA") -> str:
    """Return a unique invoice number like GA-20260413-0001.

    Uses findOneAndUpdate with upsert so that even concurrent requests
    get different sequence numbers — no race condition.
    """
    today = datetime.utcnow().strftime("%Y%m%d")
    key = f"{prefix}-{today}"
    doc = await counters_collection.find_one_and_update(
        {"_id": key},
        {"$inc": {"seq": 1}},
        upsert=True,
        return_document=ReturnDocument.AFTER,
    )
    return f"{key}-{doc['seq']:04d}"


async def init_db():
    """Initialize database with default categories if empty."""
    await ensure_sale_uuid_index(sales_collection)
    await ensure_sale_uuid_index(branch_sales_collection)
    await products_collection.create_index("updated_at")
    await branch_inventory_collection.create_index([("branch_id", 1), ("product_id", 1)])

    count = await categories_collection.count_documents({})
    if count == 0:
        default_categories = [
            {"name": "ಪಠ್ಯಪುಸ್ತಕಗಳು", "name_en": "Textbooks"},
            {"name": "ನೋಟ್‌ಬುಕ್‌ಗಳು", "name_en": "Notebooks"},
            {"name": "ಪೆನ್ನುಗಳು", "name_en": "Pens"},
            {"name": "ಪೆನ್ಸಿಲ್‌ಗಳು", "name_en": "Pencils"},
            {"name": "ಅಳಿಸುವ ರಬ್ಬರ್", "name_en": "Erasers"},
            {"name": "ಶಾರ್ಪನರ್", "name_en": "Sharpeners"},
            {"name": "ಸ್ಕೇಲ್/ರೂಲರ್", "name_en": "Scale/Ruler"},
            {"name": "ಬ್ಯಾಗ್‌ಗಳು", "name_en": "Bags"},
            {"name": "ಕಲರ್ ಪೆನ್ಸಿಲ್/ಕ್ರಯಾನ್ಸ್", "name_en": "Color Pencils/Crayons"},
            {"name": "ಡ್ರಾಯಿಂಗ್ ಶೀಟ್", "name_en": "Drawing Sheets"},
            {"name": "ಚಾರ್ಟ್ ಪೇಪರ್", "name_en": "Chart Paper"},
            {"name": "ಗಮ್/ಅಂಟು", "name_en": "Glue/Adhesive"},
            {"name": "ಕತ್ತರಿ", "name_en": "Scissors"},
            {"name": "ಜಾಮೆಟ್ರಿ ಬಾಕ್ಸ್", "name_en": "Geometry Box"},
            {"name": "ಫೈಲ್‌ಗಳು/ಫೋಲ್ಡರ್", "name_en": "Files/Folders"},
            {"name": "ಇತರೆ", "name_en": "Others"},
        ]
        await categories_collection.insert_many(default_categories)
