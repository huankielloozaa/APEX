def test_driver_lap_analysis_reuses_session_laps_and_preserves_missing_times(client, source_data):
    api, _, calls = client
    overview = api.get("/api/v1/sessions/42/overview").json()
    assert overview["lap_analysis_drivers"] == [
        {"driver_number": 16, "driver": None},
        {"driver_number": 44, "driver": source_data["drivers"][0]},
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
