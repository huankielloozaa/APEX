import pytest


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


def test_2026_lap_telemetry_treats_legacy_drs_codes_as_not_applicable(client, monkeypatch, source_data, session_record):
    api, _, _ = client
    # Keep the mock dates in the past so the 2026 season test also runs before the season starts.
    monkeypatch.setitem(source_data, "sessions", [dict(session_record, year=2026)])
    result = api.get("/api/v1/sessions/42/drivers/44/laps/2/speed")
    assert result.status_code == 200
    data = result.json()
    assert data["drs_applicable"] is False
    assert [point["drs_state"] for point in data["points"]] == [None, None]
    assert [point["gear"] for point in data["points"]] == [8, None]


def test_selected_lap_uses_its_own_telemetry_window(client, monkeypatch, source_data):
    api, _, calls = client
    monkeypatch.setitem(source_data, "car_data", [{"date": "2024-06-02T13:02:01Z", "speed": 200}])
    result = api.get("/api/v1/sessions/42/drivers/16/laps/2/speed")
    assert result.status_code == 200
    assert result.json()["points"][0]["elapsed_seconds"] == 1
    assert calls[-1].url.params["date>"] == "2024-06-02T13:02:00+00:00"
    assert calls[-1].url.params["date<"] == "2024-06-02T13:03:25+00:00"


@pytest.mark.parametrize(("start", "duration"), [(None, 60), ("2024-06-02T13:00:00Z", None)])
def test_telemetry_can_estimate_one_missing_lap_boundary(client, monkeypatch, start, duration, source_data):
    api, _, calls = client
    monkeypatch.setitem(source_data, "laps", [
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


def test_telemetry_does_not_estimate_a_lap_across_missing_lap_numbers(client, monkeypatch, source_data):
    api, _, calls = client
    monkeypatch.setitem(source_data, "laps", [
        {"driver_number": 44, "lap_number": 1, "date_start": "2024-06-02T13:00:00Z", "lap_duration": None},
        {"driver_number": 44, "lap_number": 3, "date_start": "2024-06-02T13:02:00Z"},
    ])
    result = api.get("/api/v1/sessions/42/drivers/44/laps/1/speed")
    assert result.status_code == 200
    assert result.json()["timing_unavailable"] is True
    assert result.json()["points"] == []
    assert all(not call.url.path.endswith("/car_data") for call in calls)
