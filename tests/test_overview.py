def test_catalogue(client, session_record):
    api, _, _ = client
    data = api.get("/api/v1/seasons/2024").json()
    assert data["events"][0]["sessions"] == [session_record]
    assert data["championship_titles"]["drivers"]["meeting_key"] == 1250
    assert data["championship_titles"]["constructors"]["winner"] == "McLaren"
    assert api.get("/api/v1/seasons/2022").status_code == 422
    assert api.get("/api/v1/seasons/9999").status_code == 422
    assert api.get("/api/v1/seasons/9999/championship/drivers/progression").status_code == 422
    assert api.get("/api/v1/sessions/99/overview").status_code == 404


def test_circuit_order(client):
    api, _, calls = client
    data = api.get("/api/v1/sessions/42/circuit").json()
    assert data["points"][:2] == [[0, 0], [1, 1]]
    assert calls[-1].url.params["driver_number"] == "44"
    assert "date>" in calls[-1].url.params


def test_partial_results(client):
    api, failures, _ = client
    failures["weather"] = 502
    data = api.get("/api/v1/sessions/42/overview").json()
    assert data["weather"] is None
    assert data["classification"]
    assert data["warnings"] == ["Weather could not be loaded from OpenF1."]
