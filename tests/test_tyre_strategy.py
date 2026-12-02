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
