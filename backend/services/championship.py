import asyncio
from math import isfinite

from backend.services.openf1 import SourceError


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


async def get_championship(source, key, stale):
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
    for row in drivers:
        driver = by_driver.get(row["driver_number"], {})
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
    return {
        "drivers": drivers,
        "constructors": constructors,
        "warnings": warnings,
        "retryable": bool(warnings),
        "stale": stale or drivers_stale or teams_stale or details_stale,
    }
