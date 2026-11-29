CREATE TABLE IF NOT EXISTS launcher_parties (
 code TEXT PRIMARY KEY, host TEXT NOT NULL UNIQUE, touched INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS launcher_party_peers (
 code TEXT NOT NULL, guest TEXT NOT NULL, offer TEXT NOT NULL, answer TEXT,
 touched INTEGER NOT NULL, PRIMARY KEY(code, guest)
);
CREATE INDEX IF NOT EXISTS launcher_party_expiry ON launcher_party_peers(touched);
