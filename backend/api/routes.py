from datetime import UTC, datetime
from typing import Annotated, Literal
from fastapi import APIRouter, HTTPException, Path, Request

from backend.services.championship import get_championship, get_points_progression
from backend.services.overview import catalogue, completed, get_circuit, get_driver_laps, get_overview, timestamp
from backend.services.replay import RACE_NAMES, get_race_replay, get_replay_locations
from backend.services.telemetry import get_lap_speed
from backend.services.title_milestones import title_milestones
from backend.services.tyres import get_tyre_strategy

router = APIRouter(prefix="/api/v1")
Key = Annotated[int, Path(gt=0)]
Season = Annotated[int, Path(ge=2023)]


@router.get("/seasons/{year}")
async def seasons(year: Season, request: Request):
    """List events with completed sessions for a season."""
    if year > datetime.now(UTC).year:
        raise HTTPException(422, "Choose a season from 2023 through the current year.")
    data = await catalogue(request.app.state.source, year)
    data["championship_titles"] = title_milestones(year)
    return data


@router.get("/seasons/{year}/championship/{kind}/progression")
async def championship_progression(year: Season, kind: Literal["drivers", "constructors"], request: Request):
    """Return each completed Grand Prix's cumulative points for one championship."""
    if year > datetime.now(UTC).year:
        raise HTTPException(422, "Choose a season from 2023 through the current year.")
    source = request.app.state.source
    data = await catalogue(source, year)
    return await get_points_progression(source, data, kind)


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


@router.get("/sessions/{key}/championship")
async def championship(key: Key, request: Request):
    """Return post-race season standings for drivers and constructors."""
    source = request.app.state.source
    session, stale = await require_session(source, key)
    if session.get("session_name") != "Race":
        raise HTTPException(422, "Championship standings are available after Grand Prix races.")
    return await get_championship(source, session, stale)


@router.get("/sessions/{key}/replay")
async def race_replay(key: Key, request: Request):
    """Return recorded race positions at approximate lap boundaries."""
    source = request.app.state.source
    session, stale = await require_session(source, key)
    if session.get("session_name") not in RACE_NAMES:
        raise HTTPException(422, "Race Replay is available for races and sprints.")
    year = int(session.get("year") or timestamp(session["date_start"]).year)
    return await get_race_replay(
        source, key, stale, session_start=session["date_start"], system="OVERTAKE" if year >= 2026 else "DRS",
    )


@router.get("/sessions/{key}/replay/laps/{lap_number}/locations")
async def replay_locations(key: Key, lap_number: Key, request: Request):
    """Return recorded car samples and position changes in one replay lap window."""
    source = request.app.state.source
    session, stale = await require_session(source, key)
    if session.get("session_name") not in RACE_NAMES:
        raise HTTPException(422, "Race Replay is available for races and sprints.")
    data = await get_replay_locations(source, key, lap_number, stale)
    if data is None:
        raise HTTPException(404, "Timing boundaries for this lap are unavailable.")
    return data


@router.get("/sessions/{key}/drivers/{driver_number}/laps/{lap_number}/speed")
async def lap_speed(key: Key, driver_number: Key, lap_number: Key, request: Request):
    """Return speed samples for one historical lap."""
    source = request.app.state.source
    session, session_stale = await require_session(source, key)
    year = int(session.get("year") or timestamp(session["date_start"]).year)
    drs_applicable = year < 2026
    data = await get_lap_speed(source, key, driver_number, lap_number, drs_applicable=drs_applicable)
    if data is None:
        raise HTTPException(404, "Lap not found.")

    data["stale"] = data["stale"] or session_stale
    data["drs_applicable"] = drs_applicable
    return data
