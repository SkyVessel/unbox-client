CREATE TABLE IF NOT EXISTS shared_worlds (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL, owner_uuid TEXT NOT NULL, name TEXT NOT NULL, environment TEXT NOT NULL,
 head TEXT, saved INTEGER, epoch INTEGER NOT NULL DEFAULT 0, phase TEXT NOT NULL DEFAULT 'draft',
 host TEXT, device TEXT, until_ms INTEGER NOT NULL DEFAULT 0, opened INTEGER, route TEXT, pack TEXT
);
CREATE TABLE IF NOT EXISTS shared_world_members (
 world TEXT NOT NULL, person TEXT NOT NULL, can_host INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(world, person)
);
CREATE INDEX IF NOT EXISTS shared_world_person ON shared_world_members(person);
CREATE TABLE IF NOT EXISTS shared_world_presence (
 world TEXT NOT NULL, person TEXT NOT NULL, device TEXT NOT NULL, willing INTEGER NOT NULL,
 cached TEXT, seen INTEGER NOT NULL, PRIMARY KEY(world,person,device)
);
CREATE TABLE IF NOT EXISTS shared_world_revisions (
 world TEXT NOT NULL, id TEXT NOT NULL, manifest TEXT NOT NULL, parent TEXT, epoch INTEGER NOT NULL,
 device TEXT NOT NULL, final INTEGER NOT NULL, saved INTEGER NOT NULL, PRIMARY KEY(world,id)
);
CREATE TABLE IF NOT EXISTS shared_world_blocks (
 world TEXT NOT NULL, hash TEXT NOT NULL, size INTEGER NOT NULL, PRIMARY KEY(world,hash)
);
CREATE TABLE IF NOT EXISTS shared_world_checks (
 world TEXT NOT NULL, revision TEXT NOT NULL, manifest TEXT NOT NULL, pos INTEGER NOT NULL,
 PRIMARY KEY(world,revision)
);
CREATE TABLE IF NOT EXISTS shared_world_links (
 world TEXT NOT NULL, device TEXT NOT NULL, epoch INTEGER NOT NULL, PRIMARY KEY(world,device)
);
CREATE TABLE IF NOT EXISTS coreless_worlds (
 world TEXT PRIMARY KEY REFERENCES shared_worlds(id)
);
CREATE TABLE IF NOT EXISTS coreless_addresses (
 number INTEGER PRIMARY KEY AUTOINCREMENT, world TEXT NOT NULL UNIQUE REFERENCES coreless_worlds(world)
);
INSERT OR IGNORE INTO coreless_addresses(world) SELECT world FROM coreless_worlds ORDER BY world;
