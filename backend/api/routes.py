from datetime import UTC, datetime
from typing import Annotated, Literal
from fastapi import APIRouter, Depends, HTTPException, Path, Request

from backend.services.championship import get_championship, get_points_progression
from backend.services.overview import (
    catalogue, completed, get_circuit, get_driver_laps, get_overview, get_session_weather, timestamp,
)
from backend.services.replay import RACE_NAMES, get_race_replay, get_replay_locations, get_replay_pits
from backend.services.telemetry import get_lap_speed
from backend.services.tyres import get_tyre_strategy

router = APIRouter(prefix="/api/v1")
SessionKey = Annotated[int, Path(gt=0)]
DriverNumber = Annotated[int, Path(gt=0)]
LapNumber = Annotated[int, Path(gt=0)]


async def validate_season(year: Annotated[int, Path(ge=2023)]):
    if year > datetime.now(UTC).year:
        raise HTTPException(422, "Choose a season from 2023 through the current year.")
    return year


Season = Annotated[int, Depends(validate_season)]


@router.get("/seasons/{year}")
async def seasons(year: Season, request: Request):
    """List events with completed sessions for a season."""
    data = await catalogue(request.app.state.source, year)
    data["championship_titles"] = request.app.state.title_milestones.get(str(year), {})
    return data


@router.get("/seasons/{year}/championship/{kind}/progression")
async def championship_progression(year: Season, kind: Literal["drivers", "constructors"], request: Request):
    """Return each completed Grand Prix's cumulative points for one championship."""
    source = request.app.state.source
    data = await catalogue(source, year)
    return await get_points_progression(source, data, kind)


async def require_session(key: SessionKey, request: Request):
    source = request.app.state.source
    rows, stale = await source.get("sessions", session_key=key)
    for row in rows:
        if row["session_key"] == key and completed(row):
            source.remember_session(key, timestamp(row["date_end"]))
            return row, stale
    raise HTTPException(404, "Completed session not found.")


CompletedSession = Annotated[tuple[dict, bool], Depends(require_session)]


async def get_session_year(completed_session: CompletedSession):
    session, _ = completed_session
    return int(session.get("year") or timestamp(session["date_start"]).year)


SessionYear = Annotated[int, Depends(get_session_year)]


@router.get("/sessions/{key}/overview")
async def overview(request: Request, completed_session: CompletedSession, include_weather: bool = True):
    """Return classification, fastest lap and optional starting conditions."""
    source = request.app.state.source
    session, stale = completed_session
    return await get_overview(source, session, stale, include_weather=include_weather)


@router.get("/sessions/{key}/weather")
async def weather(request: Request, completed_session: CompletedSession):
    """Return track conditions near the scheduled session start."""
    session, stale = completed_session
    return await get_session_weather(request.app.state.source, session, stale)


@router.get("/sessions/{key}/circuit")
async def circuit(request: Request, completed_session: CompletedSession):
    """Return the sampled coordinates of one lap."""
    source = request.app.state.source
    session, stale = completed_session
    return await get_circuit(source, session["session_key"], stale)


@router.get("/sessions/{key}/drivers/{driver_number}/laps")
async def driver_laps(driver_number: DriverNumber, request: Request, completed_session: CompletedSession):
    """Return one driver's recorded lap and sector durations."""
    source = request.app.state.source
    session, stale = completed_session
    return await get_driver_laps(source, session["session_key"], driver_number, stale)


@router.get("/sessions/{key}/tyres")
async def tyre_strategy(request: Request, completed_session: CompletedSession):
    """Return recorded tyre stints and laps with pit visits for a historical session."""
    source = request.app.state.source
    session, stale = completed_session
    return await get_tyre_strategy(source, session["session_key"], stale)


@router.get("/sessions/{key}/championship")
async def championship(request: Request, completed_session: CompletedSession):
    """Return post-race season standings for drivers and constructors."""
    source = request.app.state.source
    session, stale = completed_session
    if session.get("session_name") != "Race":
        raise HTTPException(422, "Championship standings are available after Grand Prix races.")
    return await get_championship(source, session, stale)


@router.get("/sessions/{key}/replay")
async def race_replay(request: Request, completed_session: CompletedSession, year: SessionYear):
    """Return recorded race positions at approximate lap boundaries."""
    source = request.app.state.source
    session, stale = completed_session
    if session.get("session_name") not in RACE_NAMES:
        raise HTTPException(422, "Race Replay is available for races and sprints.")
    return await get_race_replay(
        source, session["session_key"], stale, session_start=session["date_start"],
        system="OVERTAKE" if year >= 2026 else "DRS",
    )


@router.get("/sessions/{key}/replay/laps/{lap_number}/locations")
async def replay_locations(lap_number: LapNumber, request: Request, completed_session: CompletedSession):
    """Return recorded car samples and position changes in one replay lap window."""
    source = request.app.state.source
    session, stale = completed_session
    if session.get("session_name") not in RACE_NAMES:
        raise HTTPException(422, "Race Replay is available for races and sprints.")
    data = await get_replay_locations(source, session["session_key"], lap_number, stale)
    if data is None:
        raise HTTPException(404, "Timing boundaries for this lap are unavailable.")
    return data


@router.get("/sessions/{key}/replay/drivers/{driver_number}/pit")
async def replay_pits(driver_number: DriverNumber, request: Request, completed_session: CompletedSession):
    """Return timestamped pit visits for the followed driver in a replay."""
    session, stale = completed_session
    if session.get("session_name") not in RACE_NAMES:
        raise HTTPException(422, "Race Replay is available for races and sprints.")
    return await get_replay_pits(request.app.state.source, session["session_key"], driver_number, stale)


@router.get("/sessions/{key}/drivers/{driver_number}/laps/{lap_number}/speed")
async def lap_speed(
    driver_number: DriverNumber, lap_number: LapNumber, request: Request,
    completed_session: CompletedSession, year: SessionYear,
):
    """Return speed samples for one historical lap."""
    source = request.app.state.source
    session, session_stale = completed_session
    drs_applicable = year < 2026
    data = await get_lap_speed(source, session["session_key"], driver_number, lap_number, drs_applicable=drs_applicable)
    if data is None:
        raise HTTPException(404, "Lap not found.")

    data["stale"] = data["stale"] or session_stale
    data["drs_applicable"] = drs_applicable
    return data
