import asyncio
from datetime import UTC, datetime, timedelta
from threading import get_ident

import httpx
import pytest

from backend.database import cache as cache_module
from backend.services import openf1


def test_overview_with_cache(client, source_data):
    api, _, calls = client
    url = "/api/v1/sessions/42/overview"
    data = api.get(url).json()
    assert data["classification"][0]["driver"]["name_acronym"] == "TST"
    assert data["fastest_lap"]["lap_duration"] == 82.4
    assert data["comparison_laps"] == [
        {
            "driver_number": 44, "lap_number": 2, "lap_duration": 82.4,
            "driver": source_data["drivers"][0],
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


def test_retry_after(client):
    api, failures, _ = client
    failures["sessions"] = 429
    result = api.get("/api/v1/sessions/42/overview")
    assert result.status_code == 503
    assert result.headers["Retry-After"] == "30"


@pytest.fixture
def wall_clock(monkeypatch):
    class Clock:
        now = datetime(2026, 6, 1, tzinfo=UTC).timestamp()

        def time(self):
            return self.now

    clock = Clock()
    monkeypatch.setattr(cache_module, "time", clock.time)
    monkeypatch.setattr(openf1, "time", clock.time)
    return clock


async def no_rate_wait():
    pass


def test_sqlite_cache_decodes_off_the_event_loop(tmp_path, monkeypatch):
    database = cache_module.Cache(tmp_path / "cache.sqlite3")
    database.write("laps?session_key=42", '[{"revision": 1}]')
    source = openf1.OpenF1(None, database)
    decode_threads = []
    loads = openf1.json.loads

    def record_decode_thread(payload):
        decode_threads.append(get_ident())
        return loads(payload)

    monkeypatch.setattr(openf1.json, "loads", record_decode_thread)

    async def exercise():
        expected = ([{"revision": 1}], False)
        assert await source.get("laps", session_key=42) == expected
        assert await source.get("laps", session_key=42) == expected
        assert len(decode_threads) == 1
        assert decode_threads[0] != get_ident()

    asyncio.run(exercise())


def test_recent_session_expires_before_historical_session(tmp_path, wall_clock, monkeypatch):
    calls = []

    def upstream(request):
        calls.append(request)
        return httpx.Response(200, json=[{"revision": len(calls)}])

    async def exercise():
        async with httpx.AsyncClient(base_url="https://example.test/", transport=httpx.MockTransport(upstream)) as http:
            source = openf1.OpenF1(http, cache_module.Cache(tmp_path / "cache.sqlite3"))
            monkeypatch.setattr(source, "reserve", no_rate_wait)
            now = datetime.fromtimestamp(wall_clock.now, UTC)
            source.remember_session(42, now - timedelta(days=1))
            source.remember_session(43, now - timedelta(days=3))

            recent = await source.get("laps", session_key=42)
            historical = await source.get("laps", session_key=43)
            batch = await source.get("championship_drivers", session_key=(42, 43))
            wall_clock.now += openf1.RECENT_TTL

            assert await source.get("laps", session_key=42) != recent
            assert await source.get("laps", session_key=43) == historical
            assert await source.get("championship_drivers", session_key=(42, 43)) != batch
            assert len(calls) == 5

    asyncio.run(exercise())


@pytest.mark.parametrize("restart", [False, True])
def test_cache_refreshes_responses_saved_before_the_session_settled(tmp_path, wall_clock, monkeypatch, restart):
    database = cache_module.Cache(tmp_path / "cache.sqlite3")
    session_end = datetime.fromtimestamp(wall_clock.now, UTC) - timedelta(minutes=5)
    queries = []

    def upstream(request):
        queries.append(request.url)
        return httpx.Response(200, json=[{"revision": len(queries)}])

    async def exercise():
        async with httpx.AsyncClient(base_url="https://example.test/", transport=httpx.MockTransport(upstream)) as http:
            def new_source():
                source = openf1.OpenF1(http, database)
                monkeypatch.setattr(source, "reserve", no_rate_wait)
                source.remember_session(42, session_end)
                source.remember_session(43, session_end - timedelta(days=3))
                return source

            source = new_source()
            keys = (42, 43)
            assert await source.get("championship_drivers", session_key=keys) == ([{"revision": 1}], False)
            wall_clock.now = session_end.timestamp() + openf1.RECENT_SESSION_AGE
            if restart:
                source = new_source()
            assert await source.get("championship_drivers", session_key=keys) == ([{"revision": 2}], False)
            wall_clock.now += openf1.RECENT_TTL
            assert await source.get("championship_drivers", session_key=keys) == ([{"revision": 2}], False)

    asyncio.run(exercise())


def test_memory_cache_skips_sqlite_until_eviction_and_refreshes_expired_data(tmp_path, wall_clock, monkeypatch):
    database = cache_module.Cache(tmp_path / "cache.sqlite3")
    reads = []
    read = database.read
    revision = 0
    fail = False

    def record_read(key):
        reads.append(key)
        return read(key)

    def upstream(request):
        nonlocal revision
        if fail:
            return httpx.Response(502)
        revision += 1
        return httpx.Response(200, json=[{"revision": revision}])

    monkeypatch.setattr(database, "read", record_read)
    monkeypatch.setattr(openf1, "MEMORY_CACHE_SIZE", 2)

    async def exercise():
        nonlocal fail
        async with httpx.AsyncClient(base_url="https://example.test/", transport=httpx.MockTransport(upstream)) as http:
            source = openf1.OpenF1(http, database)
            monkeypatch.setattr(source, "reserve", no_rate_wait)
            assert await source.get("laps", session_key=1, ttl=20) == ([{"revision": 1}], False)
            await source.get("laps", session_key=2)
            assert await source.get("laps", session_key=1, ttl=20) == ([{"revision": 1}], False)
            assert len(reads) == 2
            await source.get("laps", session_key=3)
            assert list(source.memory_cache) == ["laps?session_key=1", "laps?session_key=3"]

            wall_clock.now += 20
            assert await source.get("laps", session_key=1, ttl=20) == ([{"revision": 4}], False)
            assert len(reads) == 3
            assert await source.get("laps", session_key=2) == ([{"revision": 2}], False)
            assert len(reads) == 4
            wall_clock.now += 20
            fail = True
            assert await source.get("laps", session_key=1, ttl=20) == ([{"revision": 4}], True)

    asyncio.run(exercise())


@pytest.mark.parametrize(
    ("oldest", "retry_at", "slept_for", "retry_after"),
    [(45, 0, [5], None), (50, 0, [], 10), (None, 104, [4], None), (None, 130, [], 30)],
)
def test_rate_limit_only_waits_if_slot_is_within_budget(tmp_path, monkeypatch, oldest, retry_at, slept_for, retry_after):
    now = 100.0
    slept = []

    async def sleep(seconds):
        nonlocal now
        slept.append(seconds)
        now += seconds

    monkeypatch.setattr(openf1, "monotonic", lambda: now)
    monkeypatch.setattr(openf1.asyncio, "sleep", sleep)

    async def exercise():
        source = openf1.OpenF1(None, cache_module.Cache(tmp_path / "cache.sqlite3"))
        if oldest is not None:
            source.starts.extend(range(oldest, oldest + 30))
        source.retry_at = retry_at
        if retry_after is None:
            await source.reserve()
            assert source.starts[-1] == 100 + sum(slept_for)
        else:
            with pytest.raises(openf1.SourceError) as error:
                await source.reserve()
            assert error.value.retry_after == retry_after
        assert slept == slept_for

    asyncio.run(exercise())
