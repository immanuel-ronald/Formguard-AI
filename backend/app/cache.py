"""Tiny SQLite cache keyed by a hash of *sanitised metadata*. Stores only the analysis result – no hostnames, no values."""
import hashlib, json, sqlite3, time, threading
from typing import Optional


class Cache:
    def __init__(self, path: str, enabled: bool = True, ttl: int = 86400):
        self.enabled, self.ttl, self._lock = enabled, ttl, threading.Lock()
        self._db = None
        if enabled:
            self._db = sqlite3.connect(path, check_same_thread=False)
            self._db.execute("CREATE TABLE IF NOT EXISTS cache (k TEXT PRIMARY KEY, v TEXT NOT NULL, ts INTEGER NOT NULL)")
            self._db.commit()

    @staticmethod
    def key(obj) -> str:
        return hashlib.sha256(json.dumps(obj, sort_keys=True, separators=(",", ":")).encode()).hexdigest()

    def get(self, k: str) -> Optional[dict]:
        if not self._db:
            return None
        with self._lock:
            r = self._db.execute("SELECT v, ts FROM cache WHERE k=?", (k,)).fetchone()
        if not r or time.time() - r[1] > self.ttl:
            return None
        return json.loads(r[0])

    def set(self, k: str, v: dict) -> None:
        if not self._db:
            return
        with self._lock:
            self._db.execute("INSERT OR REPLACE INTO cache VALUES (?,?,?)", (k, json.dumps(v), int(time.time())))
            self._db.commit()
