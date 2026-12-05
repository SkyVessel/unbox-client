import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { gallery } from "./gallery.mjs";

test("public gallery preserves the atlas and enforces one save per IP across tabs and deletions", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("./gallery.sql", import.meta.url), "utf8"));
  function statement(sql, args = []) {
    const stmt = db.prepare(sql);
    return {
      bind: (...values) =>
        statement(
          sql,
          values.map((v) => (v instanceof ArrayBuffer ? new Uint8Array(v) : v)),
        ),
      run: () => {
        const r = stmt.run(...args);
        return { meta: { changes: r.changes, last_row_id: r.lastInsertRowid } };
      },
      all: () => ({ results: stmt.all(...args) }),
      first: () => stmt.get(...args),
    };
  }
  const env = {
    DB: {
      prepare: statement,
      batch: (stmts) => {
        db.exec("BEGIN");
        try {
          const results = stmts.map((s) => s.run());
          db.exec("COMMIT");
          return results;
        } catch (e) {
          db.exec("ROLLBACK");
          throw e;
        }
      },
    },
  };
  const url = "https://example.com/v1/gallery",
    bytes = new Uint8Array(64 * 32 * 4).fill(42);
  const req = (path, options) => gallery(new Request(url + path, options), env);
  const post = (ip = "192.0.2.1", body = bytes) =>
    req("?title=Test", {
      method: "POST",
      body,
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(body.length),
        "CF-Connecting-IP": ip,
      },
    });
  const results = await Promise.all([post(), post()]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 429]);
  const id = (await results.find((r) => r.status === 201).json()).id;
  const list = await (await req("")).json();
  assert.equal(list.items[0].id, id);
  assert.equal(list.items[0].width, 64);
  assert.deepEqual(
    new Uint8Array(await (await req("/" + id)).arrayBuffer()),
    bytes,
  );
  assert.equal((await post("192.0.2.2")).status, 201);
  assert.equal(
    (
      await req("/" + id, {
        method: "DELETE",
        headers: { "CF-Connecting-IP": "192.0.2.9" },
      })
    ).status,
    204,
  );
  assert.equal((await req("/" + id)).status, 404);
  assert.equal((await post()).status, 429);
  db.exec("UPDATE gallery_cooldown SET available_at=0");
  assert.equal((await post()).status, 201);
  assert.equal((await post("192.0.2.3", new Uint8Array(16))).status, 413);
  assert.equal((await req("?before=no")).status, 400);
  db.close();
});
