from datetime import datetime, timedelta

from backend.services.overview import timestamp

# https://openf1.org/docs/#car-data
DRS_STATES = {0: 0, 1: 0, 8: 1, 10: 2, 12: 2, 14: 2}


async def get_lap_speed(source, session_key: int, driver_number: int, lap_number: int, *, drs_applicable: bool):
    laps, laps_stale = await source.get(
        "laps",
        session_key=session_key,
        driver_number=driver_number,
        lap_number=lap_number,
    )
    if not laps:
        return None

    lap = laps[0]
    duration = lap.get("lap_duration")
    if not lap.get("date_start") or duration is None or duration <= 0:
        return {"points": [], "stale": laps_stale}

    start = timestamp(lap["date_start"])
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
        sample_time = datetime.fromisoformat(sample["date"])
        points.append({
            "elapsed_seconds": round((sample_time - start).total_seconds(), 3),
            "speed_kmh": sample["speed"],
            "throttle_pct": sample.get("throttle"),
            "brake_raw": sample.get("brake"),
            "rpm": sample.get("rpm"),
            "gear": sample.get("n_gear"),
            "drs_state": DRS_STATES.get(sample.get("drs")) if drs_applicable else None,
        })

    return {"points": points, "stale": laps_stale or samples_stale}
