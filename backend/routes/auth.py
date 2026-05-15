import os
import hashlib
import secrets
import time

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from backend.auth_utils import active_tokens, purge_expired, get_token_data
from backend.database import branches_collection

router = APIRouter(prefix="/api/auth", tags=["Auth"])

# ── Admin credentials (from environment) ──────────────────────────
_ADMIN_USERNAME = os.environ.get("ADMIN_USERNAME", "admin")
_ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "Admin@123")
_SALT = os.environ.get("PASSWORD_SALT", "grandige_angadi_2026")
_TOKEN_EXPIRY_SECONDS = int(os.environ.get("TOKEN_EXPIRY_HOURS", "24")) * 3600


def _hash(password: str) -> str:
    return hashlib.sha256(f"{_SALT}{password}".encode()).hexdigest()


_ADMIN_HASH = _hash(_ADMIN_PASSWORD)


# ── Schemas ────────────────────────────────────────────────────────

class LoginRequest(BaseModel):
    username: str
    password: str


class BranchLoginRequest(BaseModel):
    branch_id: str
    password: str


class LoginResponse(BaseModel):
    token: str
    message: str


# ── Admin login ────────────────────────────────────────────────────

@router.post("/login", response_model=LoginResponse)
async def login(req: LoginRequest):
    purge_expired()
    if req.username == _ADMIN_USERNAME and _hash(req.password) == _ADMIN_HASH:
        token = secrets.token_hex(32)
        active_tokens[token] = {
            "username": req.username,
            "role": "admin",
            "branch_id": None,
            "expires_at": time.time() + _TOKEN_EXPIRY_SECONDS,
        }
        return LoginResponse(token=token, message="Login successful")
    raise HTTPException(status_code=401, detail="Invalid username or password")


# ── Branch login ───────────────────────────────────────────────────

@router.post("/branch-login")
async def branch_login(req: BranchLoginRequest):
    """Authenticate a branch seller using the branch's own password.

    Returns a token with role='branch' and the branch_id embedded.
    This token can only be used to access that specific branch's data.
    """
    from bson import ObjectId
    if not ObjectId.is_valid(req.branch_id):
        raise HTTPException(status_code=400, detail="Invalid branch ID")

    branch = await branches_collection.find_one({"_id": ObjectId(req.branch_id)})
    if not branch:
        raise HTTPException(status_code=404, detail="Branch not found")

    stored_password = branch.get("password", "")
    if not stored_password or req.password != stored_password:
        raise HTTPException(status_code=401, detail="Invalid branch password")

    token = secrets.token_hex(32)
    active_tokens[token] = {
        "username": branch.get("name", "Branch"),
        "role": "branch",
        "branch_id": req.branch_id,
        "branch_name": branch.get("name", ""),
        "branch_name_kn": branch.get("name_kn", ""),
        "expires_at": time.time() + _TOKEN_EXPIRY_SECONDS,
    }
    return {
        "token": token,
        "role": "branch",
        "branch_id": req.branch_id,
        "branch_name": branch.get("name", ""),
        "branch_name_kn": branch.get("name_kn", ""),
        "message": "Branch login successful",
    }


# ── Verify ─────────────────────────────────────────────────────────

@router.get("/verify")
async def verify_token(token: str):
    data = get_token_data(token)
    if data is None:
        raise HTTPException(status_code=401, detail="Invalid or expired token. Please login again.")
    return {
        "valid": True,
        "username": data["username"],
        "role": data.get("role", "admin"),
        "branch_id": data.get("branch_id"),
        "branch_name": data.get("branch_name", ""),
        "branch_name_kn": data.get("branch_name_kn", ""),
    }


# ── Logout ─────────────────────────────────────────────────────────

@router.post("/logout")
async def logout(token: str):
    active_tokens.pop(token, None)
    return {"message": "Logged out"}
