CREATE TABLE IF NOT EXISTS capes (
  uuid TEXT PRIMARY KEY,
  revision INTEGER NOT NULL,
  digest TEXT NOT NULL,
  pixels BLOB
);
