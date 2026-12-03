import asyncio
from datetime import UTC, datetime, timedelta
from math import isfinite

from backend.services.openf1 import SourceError


def timestamp(value):
    return datetime.fromisoformat(value)


def completed(session):
    return not session.get("is_cancelled") and timestamp(session["date_end"]) <= datetime.now(UTC)


async def catalogue(source, year):
    (meetings, meeting_stale), (sessions, session_stale) = await asyncio.gather(
        source.get("meetings", year=year, ttl=21600),
        source.get("sessions", year=year, ttl=21600),
    )
    by_meeting = {}
    for session in sorted(sessions, key=lambda row: row["date_start"]):
        if completed(session):
            source.remember_session(session["session_key"], timestamp(session["date_end"]))
            by_meeting.setdefault(session["meeting_key"], []).append(session)
    events = [
        dict(meeting, sessions=by_meeting[meeting["meeting_key"]])
        for meeting in sorted(meetings, key=lambda row: row["date_start"])
        if meeting["meeting_key"] in by_meeting and not meeting.get("is_cancelled")
    ]
    return dict(events=events, stale=meeting_stale or session_stale)


def positive_duration(value):
    return value if isinstance(value, (int, float)) and isfinite(value) and value > 0 else None


def fastest(laps):
    timed = (row for row in laps if positive_duration(row.get("lap_duration")) is not None)
    return min(timed, key=lambda row: row["lap_duration"], default=None)


def comparison_choices(laps, by_number):
    laps_by_driver = {}
    for lap in laps:
        if not (positive_duration(lap.get("lap_duration")) and lap.get("date_start")
                and lap.get("lap_number") and lap.get("driver_number")):
            continue
        number = lap["driver_number"]
        lap_number = lap["lap_number"]
        laps_by_driver.setdefault(number, {}).setdefault(lap_number, {
            "lap_number": lap_number, "lap_duration": lap["lap_duration"],
        })

    choices = []
    for number, driver_laps in laps_by_driver.items():
        ordered = sorted(driver_laps.values(), key=lambda lap: lap["lap_number"])
        best = min(ordered, key=lambda lap: lap["lap_duration"])
        choices.append(dict(best, driver_number=number, driver=by_number.get(number), laps=ordered))
    return sorted(choices, key=lambda lap: (lap["lap_duration"], lap["driver_number"]))


def starting_weather(rows, session):
    start = timestamp(session["date_start"])
    return min(rows, key=lambda row: abs(timestamp(row["date"]) - start), default=None)


async def get_session_weather(source, session, stale):
    rows, weather_stale = await source.get("weather", session_key=session["session_key"])
    return dict(weather=starting_weather(rows, session), stale=stale or weather_stale)


async def get_overview(source, session, stale, *, include_weather=True):
    warnings = []

    async def optional(label, endpoint, **filters):
        nonlocal stale
        try:
            rows, old = await source.get(endpoint, **filters)
            stale |= old
            return rows
        except SourceError:
            warnings.append(f"{label} could not be loaded from OpenF1.")
            return []

    key = session["session_key"]
    requests = [
        optional("Circuit details", "meetings", meeting_key=session["meeting_key"]),
        optional("Driver details", "drivers", session_key=key),
        optional("Classification", "session_result", session_key=key),
        optional("Lap timing", "laps", session_key=key),
    ]
    if include_weather:
        requests.append(optional("Weather", "weather", session_key=key))
    meetings, drivers, results, laps, *weather = await asyncio.gather(*requests)
    by_number = {row["driver_number"]: row for row in drivers}
    classification = [
        dict(row, driver=by_number.get(row["driver_number"]))
        for row in sorted(results, key=lambda row: (row.get("position") is None, row.get("position") or 0))
    ]
    best = fastest(laps)
    analysis_numbers = sorted({row["driver_number"] for row in laps if row.get("driver_number") and row.get("lap_number")})
    return dict(
        session=session, meeting=next(iter(meetings), None), classification=classification,
        fastest_lap=dict(best, driver=by_number.get(best["driver_number"])) if best else None,
        comparison_laps=comparison_choices(laps, by_number),
        lap_analysis_drivers=[dict(driver_number=number, driver=by_number.get(number)) for number in analysis_numbers],
        weather=starting_weather(weather[0], session) if weather else None,
        driver_count=len(by_number.keys() | {row["driver_number"] for row in results}) or None,
        recorded_laps=len(laps) or None, warnings=sorted(warnings), stale=stale,
    )


async def get_driver_laps(source, key, driver_number, stale):
    laps, laps_stale = await source.get("laps", session_key=key)
    by_lap = {}
    for row in laps:
        number = row.get("lap_number")
        if row.get("driver_number") != driver_number or not isinstance(number, int) or number < 1:
            continue
        by_lap.setdefault(number, dict(
            lap_number=number,
            date_start=row.get("date_start"),
            lap_duration=positive_duration(row.get("lap_duration")),
            sectors=[positive_duration(row.get(f"duration_sector_{sector}")) for sector in (1, 2, 3)],
        ))
    return dict(laps=[by_lap[number] for number in sorted(by_lap)], stale=stale or laps_stale)


async def get_circuit(source, key, stale):
    laps, laps_stale = await source.get("laps", session_key=key)
    lap = fastest(laps)
    if not lap or not lap.get("date_start"):
        return dict(points=[], driver_number=None, lap_number=None, stale=stale or laps_stale)
    start = timestamp(lap["date_start"])
    end = start + timedelta(seconds=lap["lap_duration"])
    trace, trace_stale = await source.get(
        "location", session_key=key, driver_number=lap["driver_number"],
        window=(start.isoformat(), end.isoformat()),
    )
    points = [[row["x"], row["y"]] for row in sorted(trace, key=lambda row: row["date"])]
    return dict(points=points if len(points) >= 20 else [], driver_number=lap["driver_number"],
                lap_number=lap["lap_number"], stale=stale or laps_stale or trace_stale)
