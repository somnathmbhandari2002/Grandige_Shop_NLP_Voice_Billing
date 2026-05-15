# Grandige Angadi

Grandige Angadi is a bilingual Kannada/English bookstore and stationery shop management system. It combines inventory management, point-of-sale billing, sales tracking, branch stock transfers, and offline-capable billing in one FastAPI + MongoDB web app.

The product is built for small retail teams that need a simple main-store dashboard, branch-level stock control, GST-aware billing, and a browser-based interface that works on desktop and mobile.

## Highlights

- Main dashboard with sales, profit, inventory value, recent sales, and low-stock alerts
- Product management with Kannada and English names, category, brand, unit, GST, cost price, selling price, and stock thresholds
- Single-product and bulk product entry
- Main-store POS billing with cart management, discounts, paid amount, change calculation, denominations, invoices, and customer phone tracking
- Sales history with date filters, invoice details, customer history, and bill-sent status
- Branch management for creating branches, setting branch passwords, and tracking manager/contact details
- Stock transfer workflow from the main store to branches
- Branch inventory editing, transfer history, return-stock flow, and branch performance dashboard
- Branch seller portal with branch-specific login and branch billing
- Offline-first billing support using IndexedDB, cached product data, queued sales, offline invoice numbers, and sync endpoints
- PWA shell with service worker and web app manifest
- Render deployment blueprint included

## Tech Stack

- Backend: FastAPI, Uvicorn, Pydantic
- Database: MongoDB with Motor async driver
- Frontend: HTML, CSS, vanilla JavaScript
- Offline storage: IndexedDB
- Deployment: Render Web Service blueprint

## Project Structure

```text
grandige_angadi/
|-- backend/
|   |-- main.py                 # FastAPI app, route registration, static frontend serving
|   |-- config.py               # MongoDB environment configuration
|   |-- database.py             # MongoDB collections, indexes, invoice counters, seed categories
|   |-- auth_utils.py           # In-memory token helpers for admin and branch sessions
|   |-- models/
|   |   |-- product.py          # Product schemas
|   |   |-- sale.py             # Main-store sale schemas
|   |   |-- branch.py           # Branch schemas
|   |   `-- branch_ops.py       # Branch transfer, sale, and return-stock schemas
|   `-- routes/
|       |-- auth.py             # Admin and branch login APIs
|       |-- products.py         # Product CRUD, categories, sold quantities
|       |-- sales.py            # Main-store billing, history, stats, customer history
|       |-- branches.py         # Branch CRUD
|       |-- branch_ops.py       # Transfers, branch inventory, branch sales, branch stats
|       `-- sync.py             # Offline sale sync endpoints
|-- frontend/
|   |-- index.html              # Admin dashboard
|   |-- manifest.webmanifest    # PWA manifest
|   |-- service-worker.js       # App shell caching
|   |-- css/style.css           # Shared styling
|   |-- js/
|   |   |-- app.js              # Shared frontend helpers
|   |   |-- offline-store.js    # IndexedDB offline cache and pending sale queue
|   |   |-- billing.js          # Main-store billing logic
|   |   |-- branch-dashboard.js # Branch seller billing/dashboard logic
|   |   |-- products.js         # Product listing and management
|   |   |-- add-product.js      # Product creation and bulk add logic
|   |   |-- sales.js            # Sales history logic
|   |   `-- voice-input.js      # Voice input helpers
|   `-- pages/
|       |-- login.html
|       |-- products.html
|       |-- add-product.html
|       |-- billing.html
|       |-- sales.html
|       |-- branches.html
|       |-- branch-detail.html
|       |-- branch-portal.html
|       `-- branch-dashboard.html
|-- requirements.txt
|-- run.py
|-- render.yaml
`-- README.md
```

## Prerequisites

- Python 3.10 or newer
- MongoDB running locally, or a MongoDB Atlas connection string
- pip

## Local Setup

1. Create and activate a virtual environment.

```bash
python -m venv .venv
.venv\Scripts\activate
```

On macOS/Linux:

```bash
python -m venv .venv
source .venv/bin/activate
```

2. Install dependencies.

```bash
pip install -r requirements.txt
```

3. Start MongoDB locally, or set `MONGODB_URL` to a hosted MongoDB instance.

4. Run the application.

```bash
python run.py
```

5. Open the app.

```text
http://127.0.0.1:8000
```

FastAPI documentation is available at:

```text
http://127.0.0.1:8000/docs
```

## Default Login

The app supports admin login and branch login.

Default admin credentials for local development:

```text
Username: admin
Password: Admin@123
```

Change these values before production deployment by setting environment variables.

Branch users log in from `/branch-portal` with a branch ID and the password configured for that branch.

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `MONGODB_URL` | `mongodb://localhost:27017` | MongoDB connection string |
| `DATABASE_NAME` | `grandige_angadi` | MongoDB database name |
| `ADMIN_USERNAME` | `admin` | Admin login username |
| `ADMIN_PASSWORD` | `Admin@123` | Admin login password |
| `PASSWORD_SALT` | `grandige_angadi_2026` | Salt used for hashing the admin password |
| `TOKEN_EXPIRY_HOURS` | `24` | Session token expiry time in hours |
| `PORT` | `8000` | Server port used by `run.py` |
| `RENDER` | unset | When set, `run.py` binds to `0.0.0.0` and disables reload |

PowerShell example:

```powershell
$env:MONGODB_URL="mongodb://localhost:27017"
$env:DATABASE_NAME="grandige_angadi"
$env:ADMIN_USERNAME="admin"
$env:ADMIN_PASSWORD="change-this-password"
python run.py
```

## Main Pages

| Page | URL | Purpose |
| --- | --- | --- |
| Admin dashboard | `/` | Shop overview, sales stats, profit, inventory value, low-stock products |
| Admin login | `/login` | Admin authentication |
| Products | `/products` | Search, filter, edit, and delete products |
| Add products | `/add-product` | Add one product or bulk products |
| Main billing | `/billing` | Main-store point-of-sale billing |
| Sales history | `/sales` | Review transactions and customer purchase history |
| Branches | `/branches` | Create and manage branches |
| Branch detail | `/branch-detail?id=<branch_id>` | Transfer stock, view branch inventory, returns, sales, and stats |
| Branch portal | `/branch-portal` | Branch seller login |
| Branch dashboard | `/branch-dashboard` | Branch billing, branch sales, and branch stock view |

## API Overview

### Auth

| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/api/auth/login` | Admin login |
| `POST` | `/api/auth/branch-login` | Branch seller login |
| `GET` | `/api/auth/verify` | Verify a token |
| `POST` | `/api/auth/logout` | Logout and remove token |

### Products

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/products/` | List products with optional `category`, `search`, and `low_stock` filters |
| `POST` | `/api/products/` | Create a product |
| `POST` | `/api/products/bulk` | Create multiple products |
| `GET` | `/api/products/sold-quantities` | Get total sold quantity per product |
| `GET` | `/api/products/categories/list` | List seeded product categories |
| `GET` | `/api/products/{product_id}` | Get one product |
| `PUT` | `/api/products/{product_id}` | Update a product |
| `DELETE` | `/api/products/{product_id}` | Delete a product |
| `PATCH` | `/api/products/{product_id}/stock` | Increment or decrement product stock |

### Main Sales

| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/api/sales/` | Create a main-store sale and deduct stock |
| `GET` | `/api/sales/` | List sales with optional date range and limit |
| `GET` | `/api/sales/today` | List today's sales |
| `GET` | `/api/sales/stats` | Dashboard sales, profit, and inventory metrics |
| `PATCH` | `/api/sales/{sale_id}/customer-phone` | Update customer phone |
| `PATCH` | `/api/sales/{sale_id}/bill-sent` | Mark bill as sent |
| `GET` | `/api/sales/customer-history/{phone}` | Get customer purchase summary |
| `GET` | `/api/sales/{sale_id}` | Get sale details |

### Branches

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/branches/` | List branches |
| `POST` | `/api/branches/` | Create a branch |
| `GET` | `/api/branches/{branch_id}` | Get branch details |
| `PUT` | `/api/branches/{branch_id}` | Update branch details |
| `DELETE` | `/api/branches/{branch_id}` | Delete a branch |

### Branch Operations

| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/api/branch-ops/transfer` | Transfer products from main stock to a branch |
| `PUT` | `/api/branch-ops/transfer/{transfer_id}` | Update a transfer and rebalance inventory |
| `DELETE` | `/api/branch-ops/transfer/{transfer_id}` | Delete a transfer and reverse inventory |
| `GET` | `/api/branch-ops/transfers/{branch_id}` | Get branch transfer history |
| `GET` | `/api/branch-ops/inventory/{branch_id}` | Get branch inventory |
| `PUT` | `/api/branch-ops/inventory/{item_id}` | Update branch inventory item |
| `DELETE` | `/api/branch-ops/inventory/{item_id}` | Delete branch inventory item and return remaining stock |
| `POST` | `/api/branch-ops/return-stock` | Return selected stock from a branch to the main store |
| `POST` | `/api/branch-ops/sales` | Create a branch sale and deduct branch stock |
| `GET` | `/api/branch-ops/sales/{branch_id}` | Get branch sales |
| `GET` | `/api/branch-ops/stats/{branch_id}` | Get branch performance stats |

### Offline Sync

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/sync/status` | Health check endpoint |
| `POST` | `/api/sync/main-sales` | Sync queued main-store sales |
| `POST` | `/api/sync/branch-sales` | Sync queued branch sales |

## Offline Billing

The frontend includes an offline billing layer in `frontend/js/offline-store.js`.

When products or branch inventory are loaded, they can be cached in IndexedDB. If the browser is offline during billing, sales are queued locally with a `sale_uuid`, `device_id`, client timestamp, and offline invoice number. When the browser comes back online, pending sales are sent to `/api/sync/main-sales` or `/api/sync/branch-sales`.

The backend uses a unique partial index on `sale_uuid`, so repeated sync attempts do not duplicate sales.

## Product Categories

The database seeds default categories on startup if the categories collection is empty:

- Textbooks
- Notebooks
- Pens
- Pencils
- Erasers
- Sharpeners
- Scale/Ruler
- Bags
- Color Pencils/Crayons
- Drawing Sheets
- Chart Paper
- Glue/Adhesive
- Scissors
- Geometry Box
- Files/Folders
- Others

## Deployment on Render

This repository includes `render.yaml` for deploying the app as a Render Web Service.

Recommended production steps:

1. Create a MongoDB Atlas database or another externally reachable MongoDB instance.
2. Deploy the repository to Render using the included blueprint.
3. Set production environment variables in Render:

```text
MONGODB_URL
DATABASE_NAME
ADMIN_USERNAME
ADMIN_PASSWORD
PASSWORD_SALT
TOKEN_EXPIRY_HOURS
```

Render start command:

```bash
uvicorn backend.main:app --host 0.0.0.0 --port $PORT
```

The Render health check path is:

```text
/api/sync/status
```

## Security Notes

- Replace the default admin password before deployment.
- Use a strong `PASSWORD_SALT` in production.
- Branch passwords are currently stored directly in branch records. For production, hash branch passwords before storing them.
- Tokens are stored in memory, so sessions reset when the server restarts. For multi-instance production deployments, move sessions to a shared store such as Redis or use signed JWTs.
- Review CORS settings before exposing the API publicly. The current app allows all origins.

## Development Notes

- The app serves the frontend from FastAPI, so no separate frontend build step is required.
- MongoDB indexes are created during application startup.
- Invoice numbers are generated atomically with date-based counters, for example `GA-20260413-0001` and `BR-20260413-0001`.
- Static files are mounted at `/static`.
- The service worker caches the main app shell for offline access.
