from datetime import timedelta

from backend.services.overview import positive_duration, timestamp

# https://openf1.org/docs/#car-data
DRS_STATES = {0: 0, 1: 0, 8: 1, 10: 2, 12: 2, 14: 2}


async def get_lap_speed(source, session_key: int, driver_number: int, lap_number: int, *, drs_applicable: bool):
    rows, laps_stale = await source.get("laps", session_key=session_key)
    laps = [row for row in rows if row.get("driver_number") == driver_number]
    lap = next((row for row in laps if row.get("lap_number") == lap_number), None)
    if lap is None:
        return None

    duration = positive_duration(lap.get("lap_duration"))
    start = timestamp(lap["date_start"]) if lap.get("date_start") else None
    estimated = start is None or duration is None
    if estimated:
        next_lap = next((row for row in laps if row.get("lap_number") == lap_number + 1 and row.get("date_start")), None)
        if next_lap is None or (start is None and duration is None):
            return {"points": [], "stale": laps_stale, "timing_unavailable": True}
        end = timestamp(next_lap["date_start"])
        if start is None:
            start = end - timedelta(seconds=duration)
        if end <= start:
            return {"points": [], "stale": laps_stale, "timing_unavailable": True}
    else:
        end = start + timedelta(seconds=duration)

    samples, samples_stale = await source.get(
        "car_data",
        session_key=session_key,
        driver_number=driver_number,
        window=(start.isoformat(), end.isoformat()),
    )

    points = []
    for sample in sorted(samples, key=lambda row: row["date"]):
        if sample.get("speed") is None:
            continue
        sample_time = timestamp(sample["date"])
        if not start <= sample_time <= end:
            continue
        points.append({
            "elapsed_seconds": round((sample_time - start).total_seconds(), 3),
            "speed_kmh": sample["speed"],
            "throttle_pct": sample.get("throttle"),
            "brake_raw": sample.get("brake"),
            "rpm": sample.get("rpm"),
            "gear": sample.get("n_gear"),
            "drs_state": DRS_STATES.get(sample.get("drs")) if drs_applicable else None,
        })

    return {"points": points, "stale": laps_stale or samples_stale, "timing_estimated": estimated}
