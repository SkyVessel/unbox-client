CREATE TABLE IF NOT EXISTS gallery_art (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  width INTEGER NOT NULL,
  thumbnail TEXT NOT NULL,
  compressed BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS gallery_cooldown (
  visitor TEXT PRIMARY KEY,
  available_at INTEGER NOT NULL,
  nonce TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS gallery_cooldown_expiry ON gallery_cooldown(available_at);
