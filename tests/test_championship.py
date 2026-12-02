def test_title_milestones_keep_sprint_context_and_do_not_guess_unknown_years(client):
    api, _, _ = client
    milestones = api.app.state.title_milestones
    assert milestones["2023"]["drivers"]["session_name"] == "Sprint"
    assert milestones["2026"]["drivers"]["winner"] == 12
    assert milestones["2026"]["constructors"]["meeting_key"] == 1299
    assert "2099" not in milestones


def test_championship_uses_post_race_points_and_source_order(client, monkeypatch, source_data):
    api, _, _ = client
    monkeypatch.setitem(source_data, "drivers", [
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


def test_championship_identifies_absent_drivers_using_only_earlier_races_and_sprints(client, monkeypatch, source_data, session_record):
    api, _, calls = client
    earlier = dict(session_record, session_key=41, meeting_key=6,
                   date_start="2024-05-26T13:00:00Z", date_end="2024-05-26T15:00:00Z")
    sprint = dict(session_record, session_key=39, session_name="Sprint",
                  date_start="2024-06-01T13:00:00Z", date_end="2024-06-01T14:00:00Z")
    practice = dict(sprint, session_key=38, session_name="Practice 1")
    later = dict(session_record, session_key=43, meeting_key=8,
                 date_start="2024-06-09T13:00:00Z", date_end="2024-06-09T15:00:00Z")
    monkeypatch.setitem(source_data, "sessions", [session_record, sprint, earlier, practice, later])
    monkeypatch.setitem(source_data, "meetings", [
        {"meeting_key": row["meeting_key"], "date_start": row["date_start"]}
        for row in (earlier, session_record, later)
    ])
    monkeypatch.setitem(source_data, "drivers", [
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


def test_championship_does_not_use_sprint_only_standings(client, monkeypatch, source_data, session_record):
    api, _, calls = client
    monkeypatch.setitem(source_data, "sessions", [dict(session_record, session_name="Sprint")])
    assert api.get("/api/v1/sessions/42/championship").status_code == 422
    assert all("championship" not in call.url.path for call in calls)


def test_championship_progression_batches_only_races_and_keeps_missing_rounds(client, monkeypatch, source_data, session_record):
    api, _, calls = client
    second = dict(session_record, session_key=43, meeting_key=8,
                  date_start="2024-06-09T13:00:00Z", date_end="2024-06-09T15:00:00Z")
    sprint = dict(session_record, session_key=44, session_name="Sprint")
    monkeypatch.setitem(source_data, "sessions", [second, sprint, session_record])
    monkeypatch.setitem(source_data, "meetings", [
        {"meeting_key": 8, "meeting_name": "Second GP", "date_start": second["date_start"]},
        {"meeting_key": 7, "meeting_name": "First GP", "date_start": session_record["date_start"]},
    ])
    monkeypatch.setitem(source_data, "championship_drivers", [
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


def test_constructor_progression_preserves_provider_names(client, monkeypatch, source_data):
    api, _, _ = client
    monkeypatch.setitem(source_data, "championship_teams", [
        {"session_key": 42, "team_name": "First team", "points_current": 191.5},
    ])
    response = api.get("/api/v1/seasons/2024/championship/constructors/progression")
    assert response.status_code == 200
    assert response.json()["rounds"] == [
        {"session_key": 42, "points": {"First team": 191.5}, "leader_points": None},
    ]
