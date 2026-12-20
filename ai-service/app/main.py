import os
from pathlib import Path

import uvicorn
from dotenv import load_dotenv
from fastapi import FastAPI

from .routes.analysis import router as analysis_router

load_dotenv(Path(__file__).resolve().parents[1] / ".env")

app = FastAPI(title="CrediGuide AI Service")
app.include_router(analysis_router)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "service": "crediguide-ai-service"}


if __name__ == "__main__":
    uvicorn.run(
        app,
        host=os.getenv("AI_SERVICE_HOST", "127.0.0.1"),
        port=int(os.getenv("AI_SERVICE_PORT", "8000")),
    )
