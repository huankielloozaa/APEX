import asyncio
import json
import logging
import os
from contextlib import asynccontextmanager, suppress
from datetime import UTC, datetime
from pathlib import Path

import httpx
from fastapi import FastAPI, Request
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from backend.api.routes import router
from backend.database.cache import Cache
from backend.services.openf1 import OpenF1, SourceError
from backend.services.overview import catalogue, get_overview, timestamp

ROOT = Path(__file__).resolve().parents[1]
log = logging.getLogger(__name__)


async def warm_latest_race(source):
    try:
        for year in range(datetime.now(UTC).year, 2022, -1):
            data = await catalogue(source, year)
            races = (
                session for event in data["events"] for session in event["sessions"]
                if session["session_name"] == "Race"
            )
            latest = max(races, key=lambda session: timestamp(session["date_end"]), default=None)
            if latest is not None:
                await source.get("sessions", session_key=latest["session_key"])
                await get_overview(source, latest, data["stale"], include_weather=False)
                return
    except SourceError as error:
        log.info("Could not warm the latest race: %s", error)


def create_app(cache_path=None, transport=None):
    @asynccontextmanager
    async def lifespan(app):
        path = cache_path or Path(os.environ.get("APEX_CACHE_PATH", ROOT / "data/openf1.sqlite3"))
        with (ROOT / "data/milestones.json").open(encoding="utf-8") as file:
            app.state.title_milestones = json.load(file)
        async with httpx.AsyncClient(base_url="https://api.openf1.org/v1/", timeout=12, transport=transport) as http:
            app.state.source = OpenF1(http, Cache(path))
            warmup = None
            if os.environ.get("APEX_WARM_CACHE") == "1":
                warmup = asyncio.create_task(warm_latest_race(app.state.source))
            try:
                yield
            finally:
                if warmup is not None:
                    warmup.cancel()
                    with suppress(asyncio.CancelledError):
                        await warmup

    app = FastAPI(title="APEX", version="1.0.0", lifespan=lifespan)
    app.add_middleware(GZipMiddleware, minimum_size=1000, compresslevel=4)
    app.include_router(router)
    app.mount("/static", StaticFiles(directory=ROOT / "frontend"), name="static")

    @app.middleware("http")
    async def revalidate_frontend(request: Request, call_next):
        response = await call_next(request)
        if request.url.path == "/" or request.url.path.startswith("/static/"):
            response.headers["Cache-Control"] = "no-cache"
        return response

    @app.get("/", include_in_schema=False)
    async def dashboard():
        return FileResponse(ROOT / "frontend/index.html")

    @app.exception_handler(SourceError)
    async def source_error(request: Request, error: SourceError):
        headers = {"Retry-After": str(error.retry_after)} if error.retry_after else None
        return JSONResponse({"detail": str(error)}, status_code=503, headers=headers)

    return app


app = create_app()
