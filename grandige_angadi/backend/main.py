from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from contextlib import asynccontextmanager
import os

from backend.database import init_db
from backend.routes.products import router as products_router
from backend.routes.sales import router as sales_router
from backend.routes.auth import router as auth_router
from backend.routes.branches import router as branches_router
from backend.routes.branch_ops import router as branch_ops_router
from backend.routes.sync import router as sync_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    yield


app = FastAPI(
    title="ಗ್ರಂದಿಗೆ ಅಂಗಡಿ - Grandige Angadi",
    description="Bookstore & Stationery Shop Management System",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# API Routes
app.include_router(products_router)
app.include_router(sales_router)
app.include_router(auth_router)
app.include_router(branches_router)
app.include_router(branch_ops_router)
app.include_router(sync_router)

# Serve frontend static files
frontend_dir = os.path.join(os.path.dirname(os.path.dirname(__file__)), "frontend")
app.mount("/static", StaticFiles(directory=frontend_dir), name="static")


@app.get("/")
async def serve_index():
    return FileResponse(os.path.join(frontend_dir, "index.html"))


@app.get("/products")
async def serve_products():
    return FileResponse(os.path.join(frontend_dir, "pages", "products.html"))


@app.get("/add-product")
async def serve_add_product():
    return FileResponse(os.path.join(frontend_dir, "pages", "add-product.html"))


@app.get("/billing")
async def serve_billing():
    return FileResponse(os.path.join(frontend_dir, "pages", "billing.html"))


@app.get("/sales")
async def serve_sales():
    return FileResponse(os.path.join(frontend_dir, "pages", "sales.html"))


@app.get("/login")
async def serve_login():
    return FileResponse(os.path.join(frontend_dir, "pages", "login.html"))


@app.get("/branches")
async def serve_branches():
    return FileResponse(os.path.join(frontend_dir, "pages", "branches.html"))


@app.get("/branch-detail")
async def serve_branch_detail():
    return FileResponse(os.path.join(frontend_dir, "pages", "branch-detail.html"))


@app.get("/branch-portal")
async def serve_branch_portal():
    return FileResponse(os.path.join(frontend_dir, "pages", "branch-portal.html"))


@app.get("/branch-dashboard")
async def serve_branch_dashboard():
    return FileResponse(os.path.join(frontend_dir, "pages", "branch-dashboard.html"))


@app.get("/manifest.webmanifest")
async def serve_manifest():
    return FileResponse(os.path.join(frontend_dir, "manifest.webmanifest"))


@app.get("/service-worker.js")
async def serve_service_worker():
    return FileResponse(os.path.join(frontend_dir, "service-worker.js"))
