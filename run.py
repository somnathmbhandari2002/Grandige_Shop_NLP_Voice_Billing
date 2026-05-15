import os
import uvicorn

if __name__ == "__main__":
    port = int(os.getenv("PORT", 8000))
    host = "0.0.0.0" if os.getenv("RENDER") else "127.0.0.1"
    reload = not os.getenv("RENDER")
    uvicorn.run("backend.main:app", host=host, port=port, reload=reload)
