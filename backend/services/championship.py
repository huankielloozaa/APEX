import asyncio
from math import isfinite

from backend.services.openf1 import SourceError
from backend.services.overview import catalogue, timestamp

PROGRESSION_SOURCES = {
    "drivers": ("championship_drivers", "driver_number"),
    "constructors": ("championship_teams", "team_name"),
}
ROUNDS_PER_REQUEST = 8

def ranked(rows, identity_field):
    standings = []
    for row in rows:
        identity = row.get(identity_field)
        position = row.get("position_current")
        points = row.get("points_current")
        if (identity is None or type(position) is not int or position < 1
                or type(points) not in (int, float) or not isfinite(points)):
            continue
        standings.append({identity_field: identity, "position": position, "points": points})
    standings.sort(key=lambda row: row["position"])
    leader = next((row["points"] for row in standings if row["position"] == 1), None)
    for row in standings:
        row["gap_to_leader"] = None if leader is None else round(leader - row["points"], 3)
    return standings


async def earlier_driver_details(source, session, numbers):
    start = timestamp(session["date_start"])
    season = await catalogue(source, session.get("year", start.year))
    earlier = {
        row["session_key"]: timestamp(row["date_start"])
        for event in season["events"]
        for row in event["sessions"]
        if row["session_name"] in ("Race", "Sprint") and timestamp(row["date_end"]) <= start
    }
    if not earlier:
        return {}, season["stale"]

    details, stale = await source.get(
        "drivers", driver_number=tuple(sorted(numbers)), session_key=tuple(sorted(earlier)),
    )
    latest = {}
    for row in details:
        key, number = row.get("session_key"), row.get("driver_number")
        if key not in earlier or number not in numbers or not row.get("full_name"):
            continue
        previous = latest.get(number)
        if previous is None or earlier[key] > earlier[previous["session_key"]]:
            latest[number] = row
    return latest, stale or season["stale"]


async def get_championship(source, session, stale):
    key = session["session_key"]
    async def optional(endpoint):
        try:
            rows, old = await source.get(endpoint, session_key=key)
            return rows, old, None
        except SourceError as error:
            return [], False, error

    (driver_rows, drivers_stale, driver_error), (team_rows, teams_stale, team_error), (
        driver_details, details_stale, details_error,
    ) = await asyncio.gather(
        optional("championship_drivers"),
        optional("championship_teams"),
        optional("drivers"),
    )
    if driver_error and team_error:
        raise driver_error

    by_driver = {row["driver_number"]: row for row in driver_details if "driver_number" in row}
    team_colours = {
        row["team_name"]: row.get("team_colour") for row in driver_details if row.get("team_name")
    }
    drivers = ranked(driver_rows, "driver_number")
    missing = {row["driver_number"] for row in drivers if not by_driver.get(row["driver_number"], {}).get("full_name")}
    historical = {}
    history_stale = False
    history_error = None
    if missing:
        try:
            historical, history_stale = await earlier_driver_details(source, session, missing)
        except SourceError as error:
            history_error = error
    for row in drivers:
        number = row["driver_number"]
        driver = historical.get(number, {}) | {
            field: value for field, value in by_driver.get(number, {}).items() if value
        }
        row.update(
            name=driver.get("full_name"),
            code=driver.get("name_acronym"),
            team=driver.get("team_name"),
            colour=driver.get("team_colour"),
        )
    constructors = ranked(team_rows, "team_name")
    for row in constructors:
        row["colour"] = team_colours.get(row["team_name"])

    warnings = []
    if driver_error:
        warnings.append("Driver standings could not be loaded from OpenF1.")
    if team_error:
        warnings.append("Constructor standings could not be loaded from OpenF1.")
    if details_error and drivers:
        warnings.append("Driver names could not be loaded from OpenF1.")
    elif history_error:
        warnings.append("Earlier driver details could not be loaded from OpenF1.")
    return {
        "drivers": drivers,
        "constructors": constructors,
        "warnings": warnings,
        "retryable": bool(warnings),
        "stale": stale or drivers_stale or teams_stale or details_stale or history_stale,
    }


async def get_points_progression(source, season, kind):
    endpoint, identity = PROGRESSION_SOURCES[kind]
    keys = [
        session["session_key"]
        for event in season["events"]
        for session in event["sessions"]
        if session["session_name"] == "Race"
    ]
    points = {key: {} for key in keys}
    leader_points = {}
    stale = season["stale"]
    errors = []
    for offset in range(0, len(keys), ROUNDS_PER_REQUEST):
        batch = tuple(keys[offset:offset + ROUNDS_PER_REQUEST])
        try:
            rows, old = await source.get(endpoint, session_key=batch)
        except SourceError as error:
            errors.append(error)
            if error.retry_after is not None:
                break
            continue
        stale = stale or old
        for row in rows:
            key, competitor, total = row.get("session_key"), row.get(identity), row.get("points_current")
            if key not in batch or type(competitor) not in (int, str):
                continue
            if type(total) in (int, float) and isfinite(total):
                points[key][str(competitor)] = total
                position = row.get("position_current")
                if type(position) is int and position == 1:
                    leader_points[key] = total

    if errors and not any(points.values()):
        raise errors[0]
    return {
        "rounds": [
            {"session_key": key, "points": totals, "leader_points": leader_points.get(key)}
            for key, totals in points.items()
        ],
        "retryable": bool(errors),
        "stale": stale,
    }
