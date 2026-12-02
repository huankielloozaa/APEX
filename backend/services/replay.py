import asyncio
import re
from datetime import timedelta
from math import isfinite

from backend.services.openf1 import SourceError
from backend.services.overview import positive_duration, timestamp


RACE_NAMES = {"Race", "Sprint"}


def lap_boundaries(laps):
    """Find the earliest recorded completion of each race lap."""
    completions = {}
    next_starts = {}
    for row in laps:
        lap = row.get("lap_number")
        if type(lap) is not int or lap < 1 or not row.get("date_start"):
            continue
        start = timestamp(row["date_start"])
        if lap > 1:
            next_starts[lap - 1] = min(next_starts.get(lap - 1, start), start)
        duration = positive_duration(row.get("lap_duration"))
        if duration is not None:
            end = start + timedelta(seconds=duration)
            completions[lap] = min(completions.get(lap, end), end)
    for lap, start in next_starts.items():
        completions[lap] = min(completions.get(lap, start), start)
    return sorted(completions.items())


def position_events(position_rows):
    events = [
        (timestamp(row["date"]), row["driver_number"], row["position"])
        for row in position_rows
        if row.get("date")
        and type(row.get("driver_number")) is int and row["driver_number"] > 0
        and type(row.get("position")) is int and row["position"] > 0
    ]
    events.sort(key=lambda event: event[0])
    return events


def event_timestamp(value):
    if not isinstance(value, str):
        return None
    try:
        date = timestamp(value)
    except ValueError:
        return None
    return date if date.tzinfo is not None else None


def system_availability(rows, system, stale):
    states = {f"{system} ENABLED": True, f"{system} DISABLED": False}
    events = []
    zones = []
    for row in rows:
        message = str(row.get("message", "")).strip().upper()
        zone = re.fullmatch(r"DRS (ENABLED|DISABLED) IN ZONE ([1-9]\d*)", message) if system == "DRS" else None
        provided_date = row.get("date")
        if ((message not in states and zone is None) or not isinstance(provided_date, str) or row.get("driver_number") is not None
                or row.get("sector") is not None or row.get("scope") not in (None, "Track")):
            continue
        date = event_timestamp(provided_date)
        if date is None:
            continue
        if message in states:
            events.append((date, states[message]))
        elif zone:
            zones.append((date, zone[1] == "ENABLED", int(zone[2])))
    events.sort(key=lambda event: event[0])
    result = {
        "events": [{"date": date.isoformat(), "enabled": enabled} for date, enabled in events],
        "unavailable": False,
        "stale": stale,
    }
    if zones:
        result["zones"] = [
            {"date": date.isoformat(), "enabled": enabled, "zone": zone}
            for date, enabled, zone in sorted(zones, key=lambda event: event[0])
        ]
    return result


def race_control_events(rows):
    events = {}
    for row in rows:
        date = event_timestamp(row.get("date"))
        message = row.get("message")
        if date is None or not isinstance(message, str) or not message.strip():
            continue
        if row.get("driver_number") is not None or row.get("sector") is not None or row.get("scope") not in (None, "Track"):
            continue
        kind = None
        normalized = message.strip().upper()
        if row.get("flag") == "RED":
            kind = "red-flag"
        elif row.get("category") == "SafetyCar":
            if normalized.startswith(("VIRTUAL SAFETY CAR", "VSC ")):
                kind = "vsc"
            elif normalized.startswith("SAFETY CAR"):
                kind = "safety-car"
        if kind:
            events.setdefault((date, kind, message), {"date": row["date"], "kind": kind, "message": message})
    return [event for _, event in sorted(events.items())]


async def get_race_replay(source, key, stale, *, session_start, system):
    async def get_race_control():
        try:
            return await source.get("race_control", session_key=key)
        except SourceError:
            return None, False

    (laps, laps_stale), (position_rows, positions_stale), (control, control_stale) = await asyncio.gather(
        source.get("laps", session_key=key),
        source.get("position", session_key=key),
        get_race_control(),
    )
    events = position_events(position_rows)
    frames = []
    positions = {}
    index = 0
    previous_time = None
    for lap, boundary in lap_boundaries(laps):
        if previous_time is not None and boundary <= previous_time:
            continue
        previous_time = boundary
        while index < len(events) and events[index][0] <= boundary:
            _, driver, position = events[index]
            positions[driver] = position
            index += 1
        if positions:
            frames.append({
                "lap_number": lap,
                "date": boundary.isoformat(),
                "positions": [
                    {"driver_number": driver, "position": position}
                    for driver, position in sorted(positions.items(), key=lambda pair: (pair[1], pair[0]))
                ],
            })
    availability = system_availability(control, system, control_stale) if control is not None else {
        "events": [], "unavailable": True, "stale": False,
    }
    return {
        "frames": frames,
        "stale": stale or laps_stale or positions_stale,
        system.lower(): {"start": session_start, **availability},
        "race_events": {"events": race_control_events(control or []), "unavailable": control is None, "stale": control_stale},
    }


async def get_replay_pits(source, key, driver, stale):
    rows, pits_stale = await source.get("pit", session_key=key)
    events = {}
    for row in rows:
        date = event_timestamp(row.get("date"))
        if row.get("driver_number") != driver or date is None:
            continue
        lap = row.get("lap_number")
        lap = lap if type(lap) is int and lap > 0 else None
        events.setdefault((date, lap or 0), {"date": row["date"], "kind": "pit", "lap_number": lap})
    return {"events": [event for _, event in sorted(events.items())], "stale": stale or pits_stale}


def lap_window(laps, lap_number):
    boundaries = dict(lap_boundaries(laps))
    end = boundaries.get(lap_number)
    if end is None:
        return None
    start = boundaries.get(lap_number - 1)
    if start is None:
        starts = [
            timestamp(row["date_start"]) for row in laps
            if row.get("lap_number") == lap_number and row.get("date_start")
        ]
        start = min((value for value in starts if value < end), default=None)
    if start is None or start >= end:
        return None
    return start, end


async def get_replay_locations(source, key, lap_number, stale):
    laps, laps_stale = await source.get("laps", session_key=key)
    window = lap_window(laps, lap_number)
    if window is None:
        return None
    lap_start, end = window
    # Limit the request during long suspensions and keep samples just outside either boundary.
    start = max(lap_start, end - timedelta(minutes=3))
    padding = timedelta(milliseconds=750)
    (locations, locations_stale), (positions, positions_stale) = await asyncio.gather(
        source.get("location", session_key=key, window=((start - padding).isoformat(), (end + padding).isoformat())),
        source.get("position", session_key=key),
    )
    tracks = {}
    for row in locations:
        number, x, y = row.get("driver_number"), row.get("x"), row.get("y")
        if type(number) is not int or number < 1 or not row.get("date"):
            continue
        if any(not isinstance(value, (int, float)) or not isfinite(value) for value in (x, y)):
            continue
        sample = timestamp(row["date"])
        if start - padding <= sample <= end + padding:
            ms = round((sample - start).total_seconds() * 1000)
            tracks.setdefault(number, {})[ms] = [ms, x, y]

    initial = {}
    events = []
    for date, number, position in position_events(positions):
        if date > end:
            break
        if date <= start:
            initial[number] = position
        else:
            events.append([round((date - start).total_seconds() * 1000), number, position])
    return {
        "start": start.isoformat(),
        "duration_ms": round((end - start).total_seconds() * 1000),
        "partial": start > lap_start,
        "tracks": {number: [track[ms] for ms in sorted(track)] for number, track in tracks.items()},
        "position_events": [[0, number, position] for number, position in initial.items()] + events,
        "stale": stale or laps_stale or locations_stale or positions_stale,
    }
