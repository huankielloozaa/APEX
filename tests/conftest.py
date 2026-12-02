from copy import deepcopy

import httpx
import pytest
from fastapi.testclient import TestClient

from backend.main import create_app


SESSION = {
    "session_key": 42, "meeting_key": 7, "session_name": "Race",
    "date_start": "2024-06-02T13:00:00Z", "date_end": "2024-06-02T15:00:00Z",
}
DATA = {
    "sessions": [SESSION],
    "meetings": [{"meeting_key": 7, "meeting_name": "Test GP", "date_start": SESSION["date_start"]}],
    "drivers": [{"driver_number": 44, "name_acronym": "TST"}],
    "session_result": [{"driver_number": 44, "position": 1}],
    "race_control": [],
    "championship_drivers": [
        {"driver_number": 16, "position_current": 2, "points_current": 92, "points_start": 84},
        {"driver_number": 44, "position_current": 1, "points_current": 99.5, "points_start": 75.5},
        {"driver_number": 55, "position_current": 3, "points_current": 92},
        {"driver_number": 63, "position_current": None, "points_current": 70},
    ],
    "championship_teams": [
        {"team_name": "Second team", "position_current": 2, "points_current": 180},
        {"team_name": "First team", "position_current": 1, "points_current": 191.5},
    ],
    "laps": [
        {"driver_number": 44, "lap_number": 2, "lap_duration": 82.4, "date_start": SESSION["date_start"]},
        {"driver_number": 16, "lap_number": 1, "lap_duration": 83.0, "date_start": None,
         "duration_sector_1": 25.123, "duration_sector_2": 0, "duration_sector_3": 29.456},
        {"driver_number": 16, "lap_number": 3, "lap_duration": 84.0, "date_start": SESSION["date_start"]},
        {"driver_number": 16, "lap_number": 2, "lap_duration": 85.0, "date_start": "2024-06-02T13:02:00Z"},
        {"driver_number": 16, "lap_number": 4, "lap_duration": None, "date_start": SESSION["date_start"]},
    ],
    "weather": [{"date": SESSION["date_start"], "air_temperature": 22.1}],
    "stints": [
        {"driver_number": 44, "lap_start": 3, "lap_end": 7, "compound": "hard"},
        {"driver_number": 44, "lap_start": 1, "lap_end": 2, "compound": "MEDIUM"},
        {"driver_number": 16, "lap_start": 1, "lap_end": 6, "compound": None},
        {"driver_number": 16, "lap_start": 7, "lap_end": None, "compound": "SOFT"},
    ],
    "pit": [
        {"driver_number": 44, "lap_number": 2},
        {"driver_number": 44, "lap_number": 2},
        {"driver_number": 16, "lap_number": None},
    ],
    "location": [{"date": f"2024-06-02T13:00:{i:02}Z", "x": i, "y": i} for i in reversed(range(20))],
    "car_data": [
        {
            "date": "2024-06-02T13:00:00.500Z", "speed": 280,
            "throttle": 100, "brake": 0, "rpm": 11200, "n_gear": 8, "drs": 12,
        },
        {
            "date": "2024-06-02T13:00:01.250Z", "speed": 275,
            "throttle": 80, "brake": 1, "rpm": 10800, "n_gear": None,
        },
    ],
}


@pytest.fixture
def session_record():
    return deepcopy(SESSION)


@pytest.fixture
def source_data():
    return deepcopy(DATA)


@pytest.fixture
def client(tmp_path, source_data):
    failures = {}
    calls = []

    def upstream(request):
        endpoint = request.url.path.rsplit("/", 1)[-1]
        calls.append(request)
        if endpoint in failures:
            return httpx.Response(failures[endpoint], headers={"Retry-After": "30"})
        rows = source_data[endpoint]
        if endpoint == "drivers":
            rows = [
                row for row in rows
                if all(field not in row or not request.url.params.get_list(field)
                       or str(row[field]) in request.url.params.get_list(field)
                       for field in ("driver_number", "session_key"))
            ]
        if endpoint == "laps":
            rows = [
                row for row in rows
                if all(
                    request.url.params.get(field, str(row[field])) == str(row[field])
                    for field in ("driver_number", "lap_number")
                )
            ]
        return httpx.Response(200, json=rows)

    with TestClient(create_app(tmp_path / "cache.sqlite3", httpx.MockTransport(upstream))) as api:
        yield api, failures, calls
