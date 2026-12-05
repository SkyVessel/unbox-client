CREATE TABLE IF NOT EXISTS wardrobe_items(
 owner TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('cape','skin')),
 name TEXT NOT NULL, model TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL,
 preview TEXT NOT NULL, atlas BLOB NOT NULL, created INTEGER NOT NULL,
 PRIMARY KEY(owner,id)
);
CREATE TABLE IF NOT EXISTS wardrobe_equipment(owner TEXT PRIMARY KEY, cape TEXT);
