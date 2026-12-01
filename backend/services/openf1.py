import asyncio
import json
import logging
from collections import deque
from math import ceil
from time import monotonic, time
from urllib.parse import quote

import httpx

log = logging.getLogger(__name__)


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

    async def reserve(self):
        async with self.rate_lock:
            if self.starts:
                await asyncio.sleep(max(0, self.starts[-1] + .4 - monotonic()))
            now = monotonic()
            while self.starts and self.starts[0] <= now - 60:
                self.starts.popleft()
            if now < self.retry_at:
                raise SourceError("OpenF1 rate limit reached.", ceil(self.retry_at - now))
            if len(self.starts) >= 30:
                raise SourceError("OpenF1 rate limit reached.", ceil(self.starts[0] + 60 - now))
            self.starts.append(now)

    async def get(self, endpoint, *, ttl=604800, window=None, **filters):
        query = "&".join(f"{key}={value}" for key, value in sorted(filters.items()))
        if window:
            start, end = [quote(value, safe="") for value in window]
            query += f"&date%3E={start}&date%3C={end}"
        key = f"{endpoint}?{query}"
        async with self.locks[hash(key) % len(self.locks)]:
            cached = await asyncio.to_thread(self.cache.read, key)
            if cached:
                rows = json.loads(cached[0])
                if time() - cached[1] < (ttl if rows else 300):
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
                if cached:
                    return rows, True
                if isinstance(error, SourceError):
                    raise
                raise SourceError("OpenF1 is currently unavailable. Try again shortly.") from error
            await asyncio.to_thread(self.cache.write, key, response.text)
            return result, False
