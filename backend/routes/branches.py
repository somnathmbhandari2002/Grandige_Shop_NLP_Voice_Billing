from fastapi import APIRouter, HTTPException
from bson import ObjectId
from datetime import datetime
from typing import List

from backend.database import branches_collection
from backend.models.branch import BranchCreate, BranchUpdate, BranchResponse

router = APIRouter(prefix="/api/branches", tags=["Branches"])


def branch_helper(branch) -> dict:
    return {
        "id": str(branch["_id"]),
        "name": branch.get("name", ""),
        "name_kn": branch.get("name_kn", ""),
        "address": branch.get("address", ""),
        "phone": branch.get("phone", ""),
        "manager": branch.get("manager", ""),
        "password": branch.get("password", ""),
        "status": branch.get("status", "active"),
        "created_at": branch.get("created_at", datetime.utcnow()),
        "updated_at": branch.get("updated_at", datetime.utcnow()),
    }


@router.get("/", response_model=List[BranchResponse])
async def get_branches():
    """Get all branches."""
    branches = []
    async for branch in branches_collection.find().sort("created_at", -1):
        branches.append(branch_helper(branch))
    return branches


@router.post("/", response_model=BranchResponse)
async def create_branch(branch: BranchCreate):
    """Create a new branch."""
    branch_dict = branch.model_dump()
    branch_dict["created_at"] = datetime.utcnow()
    branch_dict["updated_at"] = datetime.utcnow()

    result = await branches_collection.insert_one(branch_dict)
    new_branch = await branches_collection.find_one({"_id": result.inserted_id})
    return branch_helper(new_branch)


@router.get("/{branch_id}", response_model=BranchResponse)
async def get_branch(branch_id: str):
    """Get a single branch by ID."""
    if not ObjectId.is_valid(branch_id):
        raise HTTPException(status_code=400, detail="Invalid branch ID")
    branch = await branches_collection.find_one({"_id": ObjectId(branch_id)})
    if not branch:
        raise HTTPException(status_code=404, detail="Branch not found")
    return branch_helper(branch)


@router.put("/{branch_id}", response_model=BranchResponse)
async def update_branch(branch_id: str, branch: BranchUpdate):
    """Update an existing branch."""
    if not ObjectId.is_valid(branch_id):
        raise HTTPException(status_code=400, detail="Invalid branch ID")

    update_data = {k: v for k, v in branch.model_dump().items() if v is not None}
    if not update_data:
        raise HTTPException(status_code=400, detail="No fields to update")

    update_data["updated_at"] = datetime.utcnow()

    result = await branches_collection.update_one(
        {"_id": ObjectId(branch_id)}, {"$set": update_data}
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Branch not found")

    updated = await branches_collection.find_one({"_id": ObjectId(branch_id)})
    return branch_helper(updated)


@router.delete("/{branch_id}")
async def delete_branch(branch_id: str):
    """Delete a branch."""
    if not ObjectId.is_valid(branch_id):
        raise HTTPException(status_code=400, detail="Invalid branch ID")

    result = await branches_collection.delete_one({"_id": ObjectId(branch_id)})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Branch not found")
    return {"message": "Branch deleted successfully"}
