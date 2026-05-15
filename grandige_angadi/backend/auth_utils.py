"""
auth_utils.py — shared token store and helper functions.

Both auth.py (writes tokens) and branch_ops.py (reads tokens to guard routes)
import from here so there is only one token dict in memory.
"""
import time

# In-memory token store: { token_hex -> { username, role, branch_id, expires_at } }
active_tokens: dict = {}


def get_token_data(token: str) -> dict | None:
    """Return the token payload if the token exists and has not expired.
    Silently removes the entry if it has expired.
    """
    data = active_tokens.get(token)
    if not data:
        return None
    if time.time() > data["expires_at"]:
        del active_tokens[token]
        return None
    return data


def purge_expired() -> None:
    """Remove all expired tokens.  Call this on login to keep memory lean."""
    now = time.time()
    expired = [t for t, d in active_tokens.items() if d["expires_at"] < now]
    for t in expired:
        del active_tokens[t]


def can_access_branch(token: str, branch_id: str) -> bool:
    """
    Return True when the token is valid AND is authorised for branch_id.

    Rules:
      - Admin token  → allowed on every branch
      - Branch token → only allowed on the branch_id embedded in the token
      - Invalid / expired token → denied
    """
    data = get_token_data(token)
    if not data:
        return False
    role = data.get("role", "admin")
    if role == "admin":
        return True
    return role == "branch" and data.get("branch_id") == branch_id
