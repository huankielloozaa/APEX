import asyncio

from backend import main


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


def test_weather_can_load_after_classification(client):
    api, failures, calls = client
    url = "/api/v1/sessions/42"
    overview = api.get(url + "/overview?include_weather=false").json()
    assert overview["classification"]
    assert overview["weather"] is None
    assert all(not call.url.path.endswith("/weather") for call in calls)
    failures["weather"] = 429
    assert api.get(url + "/weather").status_code == 503


def test_session_weather_matches_default_overview(client, source_data):
    api, _, _ = client
    url = "/api/v1/sessions/42"
    expected = source_data["weather"][0]
    assert api.get(url + "/weather").json() == {"weather": expected, "stale": False}
    assert api.get(url + "/overview").json()["weather"] == expected


def test_warm_latest_race_uses_previous_season_when_needed(monkeypatch, session_record):
    years = []
    overview_calls = []
    session_keys = []
    older = dict(session_record, session_key=17, date_end="2024-05-01T14:00:00Z")
    sprint = dict(session_record, session_key=43, session_name="Sprint", date_end="2024-06-03T14:00:00Z")
    current_year = main.datetime.now(main.UTC).year

    class Source:
        async def get(self, endpoint, *, session_key):
            assert endpoint == "sessions"
            session_keys.append(session_key)

    async def catalogue(source, year):
        years.append(year)
        events = [] if year == current_year else [{"sessions": [older, sprint, session_record]}]
        return {"events": events, "stale": False}

    async def get_overview(source, session, stale, *, include_weather):
        overview_calls.append((session["session_key"], stale, include_weather))

    monkeypatch.setattr(main, "catalogue", catalogue)
    monkeypatch.setattr(main, "get_overview", get_overview)
    asyncio.run(main.warm_latest_race(Source()))

    assert years == [current_year, current_year - 1]
    assert session_keys == [session_record["session_key"]]
    assert overview_calls == [(session_record["session_key"], False, False)]
