import asyncio
import json
import logging
from collections import OrderedDict, deque
from math import ceil
from time import monotonic, time
from urllib.parse import quote, urlencode

import httpx

log = logging.getLogger(__name__)

HISTORY_TTL = 7 * 86400
RECENT_TTL = 20 * 60
RECENT_SESSION_AGE = 2 * 86400
SESSION_METADATA_TTL = 6 * 3600
EMPTY_TTL = 5 * 60
MEMORY_CACHE_SIZE = 30
SESSION_CACHE_SIZE = 256
RATE_WAIT = 8


class SourceError(Exception):
    def __init__(self, message, retry_after=None):
        super().__init__(message)
        self.retry_after = retry_after


class OpenF1:
    def __init__(self, http, cache):
        self.http = http
        self.cache = cache
        self.locks = [asyncio.Lock() for _ in range(64)]
        self.rate_lock = asyncio.Lock()
        self.starts = deque()
        self.retry_at = 0
        self.memory_cache = OrderedDict()
        self.session_ends = OrderedDict()

    async def reserve(self):
        deadline = monotonic() + RATE_WAIT
        while True:
            async with self.rate_lock:
                now = monotonic()
                while self.starts and self.starts[0] <= now - 60:
                    self.starts.popleft()
                earliest = max(now, self.retry_at)
                if self.starts:
                    earliest = max(earliest, self.starts[-1] + .4)
                if len(self.starts) >= 30:
                    earliest = max(earliest, self.starts[0] + 60)
                delay = earliest - now
                if delay <= 0:
                    self.starts.append(now)
                    return
                if delay > deadline - now:
                    raise SourceError("OpenF1 rate limit reached.", ceil(delay))
            await asyncio.sleep(delay)

    def remember_session(self, key, date_end):
        self.session_ends[key] = date_end.timestamp()
        self.session_ends.move_to_end(key)
        if len(self.session_ends) > SESSION_CACHE_SIZE:
            self.session_ends.popitem(last=False)

    def session_cache_policy(self, endpoint, session_keys, now):
        keys = session_keys if isinstance(session_keys, (list, tuple)) else (session_keys,)
        settled = [self.session_ends[key] + RECENT_SESSION_AGE for key in keys if key in self.session_ends]
        ttl = SESSION_METADATA_TTL if endpoint == "sessions" and not settled else HISTORY_TTL
        if any(boundary > now for boundary in settled):
            ttl = RECENT_TTL
        # A response fetched before a session settled needs one refresh under the longer TTL.
        refresh_since = max((boundary for boundary in settled if boundary <= now), default=float("-inf"))
        return ttl, refresh_since

    def remember_response(self, key, cached):
        self.memory_cache[key] = cached
        self.memory_cache.move_to_end(key)
        if len(self.memory_cache) > MEMORY_CACHE_SIZE:
            self.memory_cache.popitem(last=False)

    def read_cached_response(self, key):
        stored = self.cache.read(key)
        if stored is None:
            return None
        payload, saved_at = stored
        return json.loads(payload), saved_at

    async def get(self, endpoint, *, ttl=None, window=None, **filters):
        """Return shared, read-only response rows and whether they are stale."""
        query = urlencode(sorted(filters.items()), doseq=True)
        if window:
            start, end = [quote(value, safe="") for value in window]
            query += f"&date%3E={start}&date%3C={end}"
        key = f"{endpoint}?{query}"
        async with self.locks[hash(key) % len(self.locks)]:
            cached = self.memory_cache.get(key)
            if cached is not None:
                self.memory_cache.move_to_end(key)
            else:
                cached = await asyncio.to_thread(self.read_cached_response, key)
                if cached is not None:
                    self.remember_response(key, cached)
            if cached is not None:
                rows, saved_at = cached
                now = time()
                default_ttl, refresh_since = self.session_cache_policy(endpoint, filters.get("session_key"), now)
                max_age = default_ttl if ttl is None else ttl
                if saved_at >= refresh_since and now - saved_at < (max_age if rows else min(max_age, EMPTY_TTL)):
                    return rows, False
            try:
                await self.reserve()
                response = await self.http.get(key)
                if response.status_code == 429:
                    header = response.headers.get("Retry-After", "")
                    delay = max(1, int(header)) if header.isascii() and header.isdecimal() and len(header) < 9 else 30
                    self.retry_at = max(self.retry_at, monotonic() + delay)
                    raise SourceError("OpenF1 rate limit reached.", delay)
                response.raise_for_status()
                result = response.json()
                if not isinstance(result, list) or not all(isinstance(row, dict) for row in result):
                    raise ValueError("Expected an array of OpenF1 records")
            except (SourceError, httpx.HTTPError, ValueError) as error:
                log.warning("OpenF1 request %s failed: %s", key, type(error).__name__)
                if cached is not None:
                    return rows, True
                if isinstance(error, SourceError):
                    raise
                raise SourceError("OpenF1 is currently unavailable. Try again shortly.") from error
            saved_at = await asyncio.to_thread(self.cache.write, key, response.text)
            self.remember_response(key, (result, saved_at))
            return result, False
