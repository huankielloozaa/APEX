import asyncio

from backend.services.openf1 import SourceError


def positive_integer(value):
    return type(value) is int and value > 0


async def get_tyre_strategy(source, key, stale):
    async def get_pits():
        try:
            return await source.get("pit", session_key=key)
        except SourceError:
            return None, False

    (stints, stints_stale), (pit_rows, pits_stale) = await asyncio.gather(
        source.get("stints", session_key=key),
        get_pits(),
    )
    timeline = []
    for row in stints:
        driver, start, end = (row.get(field) for field in ("driver_number", "lap_start", "lap_end"))
        if not (positive_integer(driver) and positive_integer(start) and positive_integer(end) and end >= start):
            continue
        compound = row.get("compound")
        timeline.append(dict(
            driver_number=driver,
            lap_start=start,
            lap_end=end,
            compound=(compound.strip().upper() or "UNKNOWN") if isinstance(compound, str) else "UNKNOWN",
        ))

    stops = {
        (row["driver_number"], row["lap_number"])
        for row in pit_rows or []
        if positive_integer(row.get("driver_number")) and positive_integer(row.get("lap_number"))
    }
    return dict(
        stints=sorted(timeline, key=lambda row: (row["driver_number"], row["lap_start"], row["lap_end"])),
        pit_stops=[dict(driver_number=driver, lap_number=lap) for driver, lap in sorted(stops)],
        pit_data_available=pit_rows is not None,
        stale=stale or stints_stale or pits_stale,
    )
