import httpx
import pytest
from fastapi.testclient import TestClient

from backend.main import create_app
from backend.services.title_milestones import title_milestones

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
def client(tmp_path):
    failures = {}
    calls = []

    def upstream(request):
        endpoint = request.url.path.rsplit("/", 1)[-1]
        calls.append(request)
        if endpoint in failures:
            return httpx.Response(failures[endpoint], headers={"Retry-After": "30"})
        rows = DATA[endpoint]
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


def test_frontend_revalidates_cached_assets(client):
    api, _, _ = client
    for path in ("/", "/static/app.css?v=29", "/static/app.js?v=33", "/static/telemetry.js?v=8",
                 "/static/comparison.js?v=5", "/static/lap-analysis.js?v=7", "/static/tyre-strategy.js?v=3",
                 "/static/replay.js?v=7", "/static/replay-map.js?v=4", "/static/championship.js?v=7",
                 "/static/availability-timeline.js?v=1", "/static/replay-fia-markers.js?v=1", "/static/apex-logo.png",
                 "/static/championship-progression.js?v=3", "/static/settings.js?v=2", "/static/theme.js?v=1"):
        response = api.get(path)
        assert response.status_code == 200
        assert response.headers["Cache-Control"] == "no-cache"
        if path != "/":
            assert api.get(path, headers={"If-None-Match": response.headers["ETag"]}).status_code == 304


def test_catalogue(client):
    api, _, _ = client
    data = api.get("/api/v1/seasons/2024").json()
    assert data["events"][0]["sessions"] == [SESSION]
    assert data["championship_titles"]["drivers"]["meeting_key"] == 1250
    assert data["championship_titles"]["constructors"]["winner"] == "McLaren"
    assert api.get("/api/v1/seasons/2022").status_code == 422
    assert api.get("/api/v1/sessions/99/overview").status_code == 404


def test_title_milestones_keep_sprint_context_and_do_not_guess_unknown_years():
    assert title_milestones(2023)["drivers"]["session_name"] == "Sprint"
    assert title_milestones(2026)["drivers"]["winner"] == 12
    assert title_milestones(2026)["constructors"]["meeting_key"] == 1299
    assert title_milestones(2099) == {}


def test_championship_uses_post_race_points_and_source_order(client, monkeypatch):
    api, _, _ = client
    monkeypatch.setitem(DATA, "drivers", [
        {"driver_number": 44, "name_acronym": "TST", "full_name": "Test Driver",
         "team_name": "First team", "team_colour": "A1B2C3"},
    ])
    response = api.get("/api/v1/sessions/42/championship")
    assert response.status_code == 200
    data = response.json()
    assert [(row["driver_number"], row["position"], row["points"], row["gap_to_leader"])
            for row in data["drivers"]] == [(44, 1, 99.5, 0), (16, 2, 92, 7.5), (55, 3, 92, 7.5)]
    assert data["drivers"][0]["name"] == "Test Driver"
    assert data["drivers"][1]["name"] is None
    assert data["constructors"] == [
        {"team_name": "First team", "position": 1, "points": 191.5, "gap_to_leader": 0, "colour": "A1B2C3"},
        {"team_name": "Second team", "position": 2, "points": 180, "gap_to_leader": 11.5, "colour": None},
    ]


def test_championship_identifies_absent_drivers_using_only_earlier_races_and_sprints(client, monkeypatch):
    api, _, calls = client
    earlier = dict(SESSION, session_key=41, meeting_key=6,
                   date_start="2024-05-26T13:00:00Z", date_end="2024-05-26T15:00:00Z")
    sprint = dict(SESSION, session_key=39, session_name="Sprint",
                  date_start="2024-06-01T13:00:00Z", date_end="2024-06-01T14:00:00Z")
    practice = dict(sprint, session_key=38, session_name="Practice 1")
    later = dict(SESSION, session_key=43, meeting_key=8,
                 date_start="2024-06-09T13:00:00Z", date_end="2024-06-09T15:00:00Z")
    monkeypatch.setitem(DATA, "sessions", [SESSION, sprint, earlier, practice, later])
    monkeypatch.setitem(DATA, "meetings", [
        {"meeting_key": row["meeting_key"], "date_start": row["date_start"]}
        for row in (earlier, SESSION, later)
    ])
    monkeypatch.setitem(DATA, "drivers", [
        {"session_key": 42, "driver_number": 44, "full_name": "Current driver"},
        {"session_key": 41, "driver_number": 16, "full_name": "Absent driver", "team_name": "Old team"},
        {"session_key": 39, "driver_number": 16, "full_name": "Absent driver",
         "name_acronym": "ABS", "team_name": "Recent team", "team_colour": "A1B2C3"},
        {"session_key": 43, "driver_number": 16, "full_name": "Absent driver", "team_name": "Later team"},
        {"session_key": 38, "driver_number": 55, "full_name": "Practice driver"},
        {"session_key": 43, "driver_number": 55, "full_name": "Later driver"},
    ])
    response = api.get("/api/v1/sessions/42/championship")
    assert response.status_code == 200
    drivers = response.json()["drivers"]
    assert [(row["driver_number"], row["name"], row["team"]) for row in drivers] == [
        (44, "Current driver", None), (16, "Absent driver", "Recent team"), (55, None, None),
    ]
    assert drivers[1]["code"] == "ABS"
    assert drivers[1]["colour"] == "A1B2C3"
    fallback = next(call for call in calls if call.url.params.get_list("session_key") == ["39", "41"])
    assert fallback.url.params.get_list("driver_number") == ["16", "55"]


def test_championship_keeps_driver_standings_if_constructors_are_unavailable(client):
    api, failures, _ = client
    failures["championship_teams"] = 502
    response = api.get("/api/v1/sessions/42/championship")
    assert response.status_code == 200
    data = response.json()
    assert data["drivers"]
    assert not data["constructors"]
    assert data["warnings"] == ["Constructor standings could not be loaded from OpenF1."]
    assert data["retryable"] is True


def test_championship_does_not_use_sprint_only_standings(client, monkeypatch):
    api, _, calls = client
    monkeypatch.setitem(DATA, "sessions", [dict(SESSION, session_name="Sprint")])
    assert api.get("/api/v1/sessions/42/championship").status_code == 422
    assert all("championship" not in call.url.path for call in calls)


def test_championship_progression_batches_only_races_and_keeps_missing_rounds(client, monkeypatch):
    api, _, calls = client
    second = dict(SESSION, session_key=43, meeting_key=8,
                  date_start="2024-06-09T13:00:00Z", date_end="2024-06-09T15:00:00Z")
    sprint = dict(SESSION, session_key=44, session_name="Sprint")
    monkeypatch.setitem(DATA, "sessions", [second, sprint, SESSION])
    monkeypatch.setitem(DATA, "meetings", [
        {"meeting_key": 8, "meeting_name": "Second GP", "date_start": second["date_start"]},
        {"meeting_key": 7, "meeting_name": "First GP", "date_start": SESSION["date_start"]},
    ])
    monkeypatch.setitem(DATA, "championship_drivers", [
        {"session_key": 42, "driver_number": 44, "points_current": 0, "position_current": 2},
        {"session_key": 42, "driver_number": 16, "points_current": 47.5, "position_current": 1},
        {"session_key": 44, "driver_number": 44, "points_current": 90},
    ])
    response = api.get("/api/v1/seasons/2024/championship/drivers/progression")
    assert response.status_code == 200
    assert response.json() == {"rounds": [
        {"session_key": 42, "points": {"44": 0, "16": 47.5}, "leader_points": 47.5},
        {"session_key": 43, "points": {}, "leader_points": None},
    ], "stale": False, "retryable": False}
    request = next(call for call in calls if call.url.path.endswith("/championship_drivers"))
    assert request.url.params.get_list("session_key") == ["42", "43"]


def test_constructor_progression_preserves_provider_names(client, monkeypatch):
    api, _, _ = client
    monkeypatch.setitem(DATA, "championship_teams", [
        {"session_key": 42, "team_name": "First team", "points_current": 191.5},
    ])
    response = api.get("/api/v1/seasons/2024/championship/constructors/progression")
    assert response.status_code == 200
    assert response.json()["rounds"] == [
        {"session_key": 42, "points": {"First team": 191.5}, "leader_points": None},
    ]


def test_overview_with_cache(client):
    api, _, calls = client
    url = "/api/v1/sessions/42/overview"
    data = api.get(url).json()
    assert data["classification"][0]["driver"]["name_acronym"] == "TST"
    assert data["fastest_lap"]["lap_duration"] == 82.4
    assert data["comparison_laps"] == [
        {
            "driver_number": 44, "lap_number": 2, "lap_duration": 82.4,
            "driver": DATA["drivers"][0],
            "laps": [{"lap_number": 2, "lap_duration": 82.4}],
        },
        {
            "driver_number": 16, "lap_number": 3, "lap_duration": 84.0,
            "driver": None,
            "laps": [
                {"lap_number": 2, "lap_duration": 85.0},
                {"lap_number": 3, "lap_duration": 84.0},
            ],
        },
    ]
    count = len(calls)
    assert api.get(url).json() == data
    assert len(calls) == count


def test_circuit_order(client):
    api, _, calls = client
    data = api.get("/api/v1/sessions/42/circuit").json()
    assert data["points"][:2] == [[0, 0], [1, 1]]
    assert calls[-1].url.params["driver_number"] == "44"
    assert "date>" in calls[-1].url.params


def test_driver_lap_analysis_reuses_session_laps_and_preserves_missing_times(client):
    api, _, calls = client
    overview = api.get("/api/v1/sessions/42/overview").json()
    assert overview["lap_analysis_drivers"] == [
        {"driver_number": 16, "driver": None},
        {"driver_number": 44, "driver": DATA["drivers"][0]},
    ]
    count = len(calls)
    response = api.get("/api/v1/sessions/42/drivers/16/laps")
    assert response.status_code == 200
    assert response.json() == {"stale": False, "laps": [
        {"lap_number": 1, "lap_duration": 83.0, "sectors": [25.123, None, 29.456]},
        {"lap_number": 2, "lap_duration": 85.0, "sectors": [None, None, None]},
        {"lap_number": 3, "lap_duration": 84.0, "sectors": [None, None, None]},
        {"lap_number": 4, "lap_duration": None, "sectors": [None, None, None]},
    ]}
    assert len(calls) == count


def test_partial_results(client):
    api, failures, _ = client
    failures["weather"] = 502
    data = api.get("/api/v1/sessions/42/overview").json()
    assert data["weather"] is None
    assert data["classification"]
    assert data["warnings"] == ["Weather could not be loaded from OpenF1."]


def test_tyre_strategy_lists_stints_and_deduplicates_pit_laps(client):
    api, _, _ = client
    result = api.get("/api/v1/sessions/42/tyres")
    assert result.status_code == 200
    assert result.json() == {
        "stints": [
            {"driver_number": 16, "lap_start": 1, "lap_end": 6, "compound": "UNKNOWN"},
            {"driver_number": 44, "lap_start": 1, "lap_end": 2, "compound": "MEDIUM"},
            {"driver_number": 44, "lap_start": 3, "lap_end": 7, "compound": "HARD"},
        ],
        "pit_stops": [{"driver_number": 44, "lap_number": 2}],
        "pit_data_available": True,
        "stale": False,
    }


def test_tyre_strategy_keeps_stints_if_pit_source_fails(client):
    api, failures, _ = client
    failures["pit"] = 502
    result = api.get("/api/v1/sessions/42/tyres")
    assert result.status_code == 200
    assert len(result.json()["stints"]) == 3
    assert result.json()["pit_stops"] == []
    assert result.json()["pit_data_available"] is False


def test_race_replay_uses_only_positions_recorded_by_each_lap_boundary(client, monkeypatch):
    api, _, _ = client
    monkeypatch.setitem(DATA, "laps", [
        {"driver_number": 44, "lap_number": 1, "date_start": None, "lap_duration": 80},
        {"driver_number": 44, "lap_number": 2, "date_start": "2024-06-02T13:01:20Z", "lap_duration": 80},
        {"driver_number": 16, "lap_number": 2, "date_start": "2024-06-02T13:01:21Z", "lap_duration": 80},
    ])
    monkeypatch.setitem(DATA, "position", [
        {"driver_number": 44, "position": 1, "date": "2024-06-02T13:02:41Z"},
        {"driver_number": 44, "position": 1, "date": "2024-06-02T13:00:10Z"},
        {"driver_number": 16, "position": 1, "date": "2024-06-02T13:02:40Z"},
        {"driver_number": 16, "position": 2, "date": "2024-06-02T13:01:20Z"},
        {"driver_number": 44, "position": 2, "date": "2024-06-02T13:02:40Z"},
    ])
    response = api.get("/api/v1/sessions/42/replay")
    assert response.status_code == 200
    assert response.json() == {"stale": False, "drs": {
        "start": SESSION["date_start"], "events": [], "unavailable": False, "stale": False,
    }, "frames": [
        {"lap_number": 1, "date": "2024-06-02T13:01:20+00:00", "positions": [
            {"driver_number": 44, "position": 1},
            {"driver_number": 16, "position": 2},
        ]},
        {"lap_number": 2, "date": "2024-06-02T13:02:40+00:00", "positions": [
            {"driver_number": 16, "position": 1},
            {"driver_number": 44, "position": 2},
        ]},
    ]}


def test_race_replay_rejects_non_race_sessions(client, monkeypatch):
    api, _, calls = client
    monkeypatch.setitem(DATA, "sessions", [dict(SESSION, session_name="Sprint Qualifying")])
    assert api.get("/api/v1/sessions/42/replay").status_code == 422
    assert all(not call.url.path.endswith("/position") for call in calls)


def test_2026_replay_includes_chronological_session_overtake_states(client, monkeypatch):
    api, _, _ = client
    monkeypatch.setitem(DATA, "sessions", [dict(SESSION, year=2026)])
    monkeypatch.setitem(DATA, "position", [
        {"driver_number": 44, "position": 1, "date": SESSION["date_start"]},
    ])
    monkeypatch.setitem(DATA, "race_control", [
        {"date": "2024-06-02T13:02:00Z", "message": "OVERTAKE ENABLED"},
        {"date": "2024-06-02T12:58:00Z", "message": "OVERTAKE DISABLED"},
        {"date": "2024-06-02T13:01:00Z", "message": "OVERTAKE ENABLED", "driver_number": 44},
        {"date": "2024-06-02T13:01:10Z", "message": "OVERTAKE ENABLED", "scope": "Sector", "sector": 2},
        {"date": "invalid", "message": "OVERTAKE ENABLED"},
    ])
    result = api.get("/api/v1/sessions/42/replay")
    assert result.status_code == 200
    assert result.json()["frames"]
    assert result.json()["overtake"] == {
        "start": SESSION["date_start"], "unavailable": False, "stale": False,
        "events": [
            {"date": "2024-06-02T12:58:00+00:00", "enabled": False},
            {"date": "2024-06-02T13:02:00+00:00", "enabled": True},
        ],
    }


def test_historical_replay_keeps_zone_drs_messages_out_of_global_timeline(client, monkeypatch):
    api, _, _ = client
    monkeypatch.setitem(DATA, "position", [
        {"driver_number": 44, "position": 1, "date": SESSION["date_start"]},
    ])
    monkeypatch.setitem(DATA, "race_control", [
        {"date": "2024-06-02T13:02:00Z", "message": "DRS ENABLED IN ZONE 3"},
        {"date": "2024-06-02T13:00:00Z", "message": "DRS ENABLED"},
        {"date": "2024-06-02T13:01:00Z", "message": "DRS DISABLED IN ZONE 3"},
        {"date": "2024-06-02T13:01:15Z", "message": "OVERTAKE DISABLED"},
    ])
    result = api.get("/api/v1/sessions/42/replay")
    assert result.status_code == 200
    replay = result.json()
    assert "overtake" not in replay
    assert replay["drs"]["events"] == [{"date": "2024-06-02T13:00:00+00:00", "enabled": True}]
    assert replay["drs"]["zones"] == [
        {"date": "2024-06-02T13:01:00+00:00", "enabled": False, "zone": 3},
        {"date": "2024-06-02T13:02:00+00:00", "enabled": True, "zone": 3},
    ]


def test_2026_replay_keeps_positions_if_race_control_fails(client, monkeypatch):
    api, failures, _ = client
    monkeypatch.setitem(DATA, "sessions", [dict(SESSION, year=2026)])
    monkeypatch.setitem(DATA, "position", [
        {"driver_number": 44, "position": 1, "date": SESSION["date_start"]},
    ])
    failures["race_control"] = 502
    result = api.get("/api/v1/sessions/42/replay")
    assert result.status_code == 200
    assert result.json()["frames"]
    assert result.json()["overtake"]["unavailable"] is True
    assert result.json()["overtake"]["events"] == []


def test_replay_map_groups_samples_and_keeps_lap_timing_and_position_changes(client, monkeypatch):
    api, _, calls = client
    monkeypatch.setitem(DATA, "laps", [
        {"driver_number": 44, "lap_number": 1, "date_start": SESSION["date_start"], "lap_duration": 80},
        {"driver_number": 44, "lap_number": 2, "date_start": "2024-06-02T13:01:20Z", "lap_duration": 80},
    ])
    monkeypatch.setitem(DATA, "location", [
        {"driver_number": 44, "date": "2024-06-02T13:01:20.500Z", "x": 40, "y": 50},
        {"driver_number": 44, "date": "2024-06-02T12:59:59.500Z", "x": 0, "y": 10},
        {"driver_number": 16, "date": "2024-06-02T13:00:01Z", "x": 11, "y": 12},
        {"driver_number": 44, "date": "2024-06-02T13:01:22Z", "x": 80, "y": 85},
    ])
    monkeypatch.setitem(DATA, "position", [
        {"driver_number": 44, "position": 1, "date": "2024-06-02T12:59:59Z"},
        {"driver_number": 44, "position": 2, "date": "2024-06-02T13:00:01Z"},
        {"driver_number": 44, "position": 3, "date": "2024-06-02T13:01:22Z"},
    ])
    response = api.get("/api/v1/sessions/42/replay/laps/1/locations")
    assert response.status_code == 200
    assert response.json() == {
        "start": "2024-06-02T13:00:00+00:00", "duration_ms": 80000, "partial": False,
        "tracks": {"44": [[-500, 0, 10], [80500, 40, 50]], "16": [[1000, 11, 12]]},
        "position_events": [[0, 44, 1], [1000, 44, 2]], "stale": False,
    }
    query = next(call.url.params for call in calls if call.url.path.endswith("/location"))
    assert query["date>"] == "2024-06-02T12:59:59.250000+00:00"
    assert query["date<"] == "2024-06-02T13:01:20.750000+00:00"


def test_lap_telemetry_includes_gear_and_drs_and_preserves_null(client):
    api, _, calls = client
    url = "/api/v1/sessions/42/drivers/44/laps/2/speed"
    result = api.get(url)

    assert result.status_code == 200
    assert result.json()["drs_applicable"] is True
    assert result.json()["points"] == [
        {
            "elapsed_seconds": 0.5, "speed_kmh": 280, "throttle_pct": 100,
            "brake_raw": 0, "rpm": 11200, "gear": 8, "drs_state": 2,
        },
        {
            "elapsed_seconds": 1.25, "speed_kmh": 275, "throttle_pct": 80,
            "brake_raw": 1, "rpm": 10800, "gear": None, "drs_state": None,
        },
    ]
    assert calls[-1].url.path.endswith("/car_data")
    assert calls[-1].url.params["driver_number"] == "44"


def test_2026_lap_telemetry_treats_legacy_drs_codes_as_not_applicable(client, monkeypatch):
    api, _, _ = client
    # Keep the mock dates in the past so the 2026 season test also runs before the season starts.
    monkeypatch.setitem(DATA, "sessions", [dict(SESSION, year=2026)])
    result = api.get("/api/v1/sessions/42/drivers/44/laps/2/speed")
    assert result.status_code == 200
    data = result.json()
    assert data["drs_applicable"] is False
    assert [point["drs_state"] for point in data["points"]] == [None, None]
    assert [point["gear"] for point in data["points"]] == [8, None]


def test_retry_after(client):
    api, failures, _ = client
    failures["sessions"] = 429
    result = api.get("/api/v1/sessions/42/overview")
    assert result.status_code == 503
    assert result.headers["Retry-After"] == "30"


def test_selected_lap_uses_its_own_telemetry_window(client, monkeypatch):
    api, _, calls = client
    monkeypatch.setitem(DATA, "car_data", [{"date": "2024-06-02T13:02:01Z", "speed": 200}])
    result = api.get("/api/v1/sessions/42/drivers/16/laps/2/speed")
    assert result.status_code == 200
    assert result.json()["points"][0]["elapsed_seconds"] == 1
    assert calls[-1].url.params["date>"] == "2024-06-02T13:02:00+00:00"
    assert calls[-1].url.params["date<"] == "2024-06-02T13:03:25+00:00"


@pytest.mark.parametrize(("start", "duration"), [(None, 60), ("2024-06-02T13:00:00Z", None)])
def test_telemetry_can_estimate_one_missing_lap_boundary(client, monkeypatch, start, duration):
    api, _, calls = client
    monkeypatch.setitem(DATA, "laps", [
        {"driver_number": 44, "lap_number": 1, "date_start": start, "lap_duration": duration},
        {"driver_number": 16, "lap_number": 2, "date_start": "2024-06-02T13:01:10Z"},
        {"driver_number": 44, "lap_number": 2, "date_start": "2024-06-02T13:01:00Z"},
    ])
    result = api.get("/api/v1/sessions/42/drivers/44/laps/1/speed")
    assert result.status_code == 200
    assert result.json()["timing_estimated"] is True
    assert result.json()["points"][0]["elapsed_seconds"] == 0.5
    assert calls[-1].url.params["date>"] == "2024-06-02T13:00:00+00:00"
    assert calls[-1].url.params["date<"] == "2024-06-02T13:01:00+00:00"


def test_telemetry_does_not_estimate_a_lap_across_missing_lap_numbers(client, monkeypatch):
    api, _, calls = client
    monkeypatch.setitem(DATA, "laps", [
        {"driver_number": 44, "lap_number": 1, "date_start": "2024-06-02T13:00:00Z", "lap_duration": None},
        {"driver_number": 44, "lap_number": 3, "date_start": "2024-06-02T13:02:00Z"},
    ])
    result = api.get("/api/v1/sessions/42/drivers/44/laps/1/speed")
    assert result.status_code == 200
    assert result.json()["timing_unavailable"] is True
    assert result.json()["points"] == []
    assert all(not call.url.path.endswith("/car_data") for call in calls)
