import sqlite3
from contextlib import closing
from time import time


class Cache:
    def __init__(self, path):
        self.path = path
        path.parent.mkdir(parents=True, exist_ok=True)
        with closing(sqlite3.connect(path)) as db, db:
            db.execute("CREATE TABLE IF NOT EXISTS responses (query TEXT PRIMARY KEY, payload TEXT, saved_at REAL)")

    def read(self, key):
        with closing(sqlite3.connect(self.path)) as db:
            return db.execute("SELECT payload, saved_at FROM responses WHERE query = ?", (key,)).fetchone()

    def write(self, key, payload):
        saved_at = time()
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute("INSERT OR REPLACE INTO responses VALUES (?, ?, ?)", (key, payload, saved_at))
        return saved_at
