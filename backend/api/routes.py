from datetime import UTC, datetime
from typing import Annotated
from fastapi import APIRouter, HTTPException, Path, Request

from backend.services.overview import catalogue, completed, get_circuit, get_driver_laps, get_overview
from backend.services.telemetry import get_lap_speed
from backend.services.tyres import get_tyre_strategy

router = APIRouter(prefix="/api/v1")
Key = Annotated[int, Path(gt=0)]


@router.get("/seasons/{year}")
async def seasons(year: Annotated[int, Path(ge=2023)], request: Request):
    """List events with completed sessions for a season."""
    if year > datetime.now(UTC).year:
        raise HTTPException(422, "Choose a season from 2023 through the current year.")
    return await catalogue(request.app.state.source, year)


async def require_session(source, key):
    rows, stale = await source.get("sessions", session_key=key, ttl=21600)
    for row in rows:
        if row["session_key"] == key and completed(row):
            return row, stale
    raise HTTPException(404, "Completed session not found.")


@router.get("/sessions/{key}/overview")
async def overview(key: Key, request: Request):
    """Return classification, fastest lap and starting conditions."""
    source = request.app.state.source
    session, stale = await require_session(source, key)
    return await get_overview(source, session, stale)


@router.get("/sessions/{key}/circuit")
async def circuit(key: Key, request: Request):
    """Return the sampled coordinates of one lap."""
    source = request.app.state.source
    _, stale = await require_session(source, key)
    return await get_circuit(source, key, stale)


@router.get("/sessions/{key}/drivers/{driver_number}/laps")
async def driver_laps(key: Key, driver_number: Key, request: Request):
    """Return one driver's recorded lap and sector durations."""
    source = request.app.state.source
    _, stale = await require_session(source, key)
    return await get_driver_laps(source, key, driver_number, stale)


@router.get("/sessions/{key}/tyres")
async def tyre_strategy(key: Key, request: Request):
    """Return recorded tyre stints and laps with pit visits for a historical session."""
    source = request.app.state.source
    _, stale = await require_session(source, key)
    return await get_tyre_strategy(source, key, stale)


@router.get("/sessions/{key}/drivers/{driver_number}/laps/{lap_number}/speed")
async def lap_speed(key: Key, driver_number: Key, lap_number: Key, request: Request):
    """Return speed samples for one historical lap."""
    source = request.app.state.source
    _, session_stale = await require_session(source, key)
    data = await get_lap_speed(source, key, driver_number, lap_number)
    if data is None:
        raise HTTPException(404, "Lap not found.")

    data["stale"] = data["stale"] or session_stale
    return data
