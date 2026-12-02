def test_race_replay_uses_only_positions_recorded_by_each_lap_boundary(client, monkeypatch, source_data, session_record):
    api, _, _ = client
    monkeypatch.setitem(source_data, "laps", [
        {"driver_number": 44, "lap_number": 1, "date_start": None, "lap_duration": 80},
        {"driver_number": 44, "lap_number": 2, "date_start": "2024-06-02T13:01:20Z", "lap_duration": 80},
        {"driver_number": 16, "lap_number": 2, "date_start": "2024-06-02T13:01:21Z", "lap_duration": 80},
    ])
    monkeypatch.setitem(source_data, "position", [
        {"driver_number": 44, "position": 1, "date": "2024-06-02T13:02:41Z"},
        {"driver_number": 44, "position": 1, "date": "2024-06-02T13:00:10Z"},
        {"driver_number": 16, "position": 1, "date": "2024-06-02T13:02:40Z"},
        {"driver_number": 16, "position": 2, "date": "2024-06-02T13:01:20Z"},
        {"driver_number": 44, "position": 2, "date": "2024-06-02T13:02:40Z"},
    ])
    response = api.get("/api/v1/sessions/42/replay")
    assert response.status_code == 200
    assert response.json() == {"stale": False, "race_events": {"events": [], "unavailable": False, "stale": False}, "drs": {
        "start": session_record["date_start"], "events": [], "unavailable": False, "stale": False,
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


def test_race_replay_rejects_non_race_sessions(client, monkeypatch, source_data, session_record):
    api, _, calls = client
    monkeypatch.setitem(source_data, "sessions", [dict(session_record, session_name="Sprint Qualifying")])
    assert api.get("/api/v1/sessions/42/replay").status_code == 422
    assert all(not call.url.path.endswith("/position") for call in calls)


def test_2026_replay_includes_chronological_session_overtake_states(client, monkeypatch, source_data, session_record):
    api, _, _ = client
    monkeypatch.setitem(source_data, "sessions", [dict(session_record, year=2026)])
    monkeypatch.setitem(source_data, "position", [
        {"driver_number": 44, "position": 1, "date": session_record["date_start"]},
    ])
    monkeypatch.setitem(source_data, "race_control", [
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
        "start": session_record["date_start"], "unavailable": False, "stale": False,
        "events": [
            {"date": "2024-06-02T12:58:00+00:00", "enabled": False},
            {"date": "2024-06-02T13:02:00+00:00", "enabled": True},
        ],
    }


def test_historical_replay_keeps_zone_drs_messages_out_of_global_timeline(client, monkeypatch, source_data, session_record):
    api, _, _ = client
    monkeypatch.setitem(source_data, "position", [
        {"driver_number": 44, "position": 1, "date": session_record["date_start"]},
    ])
    monkeypatch.setitem(source_data, "race_control", [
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


def test_2026_replay_keeps_positions_if_race_control_fails(client, monkeypatch, source_data, session_record):
    api, failures, _ = client
    monkeypatch.setitem(source_data, "sessions", [dict(session_record, year=2026)])
    monkeypatch.setitem(source_data, "position", [
        {"driver_number": 44, "position": 1, "date": session_record["date_start"]},
    ])
    failures["race_control"] = 502
    result = api.get("/api/v1/sessions/42/replay")
    assert result.status_code == 200
    assert result.json()["frames"]
    assert result.json()["overtake"]["unavailable"] is True
    assert result.json()["overtake"]["events"] == []
    assert result.json()["race_events"] == {"events": [], "unavailable": True, "stale": False}


def test_replay_preserves_and_sorts_track_incident_messages(client, monkeypatch, source_data):
    api, _, calls = client
    monkeypatch.setitem(source_data, "position", [])
    safety_car = {"date": "2024-06-02T13:02:00Z", "category": "SafetyCar", "message": "SAFETY CAR DEPLOYED"}
    vsc = {"date": "2024-06-02T13:01:01+00:00", "category": "SafetyCar", "message": "VSC ENDING"}
    red = {"date": "2024-06-02T13:01:00Z", "flag": "RED", "scope": "Track", "message": "RED FLAG"}
    monkeypatch.setitem(source_data, "race_control", [
        safety_car, vsc, red, safety_car,
        dict(red, flag="YELLOW"), dict(red, scope="Sector", sector=2), dict(vsc, date="invalid"),
        dict(safety_car, driver_number=44), {"date": red["date"], "message": "DRS DISABLED"},
    ])
    replay = api.get("/api/v1/sessions/42/replay").json()
    assert replay["race_events"] == {
        "events": [dict(date=row["date"], kind=kind, message=row["message"])
                   for row, kind in [(red, "red-flag"), (vsc, "vsc"), (safety_car, "safety-car")]],
        "unavailable": False, "stale": False,
    }
    assert replay["drs"]["events"]
    assert sum(call.url.path.endswith("/race_control") for call in calls) == 1


def test_replay_pit_visits_use_timestamps_and_share_source_cache(client, monkeypatch, source_data):
    api, _, calls = client
    first = {"driver_number": 44, "date": "2024-06-02T13:01:01.234Z", "lap_number": 2}
    second = {"driver_number": 16, "date": "2024-06-02T13:01:05Z", "lap_number": 2}
    other = {"driver_number": 44, "date": "2024-06-02T13:01:07Z"}
    monkeypatch.setitem(source_data, "pit", [other, second, first, first, dict(first, date=None)])
    base = "/api/v1/sessions/42/replay/drivers/"
    assert api.get(base + "44/pit").json()["events"] == [
        {"date": first["date"], "kind": "pit", "lap_number": 2},
        {"date": other["date"], "kind": "pit", "lap_number": None},
    ]
    assert api.get(base + "16/pit").json()["events"] == [{"date": second["date"], "kind": "pit", "lap_number": 2}]
    assert sum(call.url.path.endswith("/pit") for call in calls) == 1


def test_replay_map_groups_samples_and_keeps_lap_timing_and_position_changes(client, monkeypatch, source_data, session_record):
    api, _, calls = client
    monkeypatch.setitem(source_data, "laps", [
        {"driver_number": 44, "lap_number": 1, "date_start": session_record["date_start"], "lap_duration": 80},
        {"driver_number": 44, "lap_number": 2, "date_start": "2024-06-02T13:01:20Z", "lap_duration": 80},
    ])
    monkeypatch.setitem(source_data, "location", [
        {"driver_number": 44, "date": "2024-06-02T13:01:20.500Z", "x": 40, "y": 50},
        {"driver_number": 44, "date": "2024-06-02T12:59:59.500Z", "x": 0, "y": 10},
        {"driver_number": 16, "date": "2024-06-02T13:00:01Z", "x": 11, "y": 12},
        {"driver_number": 44, "date": "2024-06-02T13:01:22Z", "x": 80, "y": 85},
    ])
    monkeypatch.setitem(source_data, "position", [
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
