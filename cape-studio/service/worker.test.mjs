import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { serve } from "./worker.mjs";
import {
  verifyPlayerProof,
  proofMessage,
} from "../../cloudflare/player-proof.mjs";

test("verified equip, independent reads, conditional refresh, revision ordering and removal", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));
  const env = {
    DB: {
      prepare: (sql) => ({
        bind: (...args) => {
          const stmt = db.prepare(sql),
            values = args.map((v) =>
              v instanceof ArrayBuffer ? new Uint8Array(v) : v,
            );
          return {
            first: () => stmt.get(...values),
            run: () => ({ meta: stmt.run(...values) }),
          };
        },
      }),
    },
  };
  const makeKey = () => generateKeyPairSync("rsa", { modulusLength: 2048 });
  const root = makeKey(),
    user = makeKey();
  const exportKey = (k) => k.publicKey.export({ type: "spki", format: "der" });
  const roots = [exportKey(root).toString("base64")];
  const verifier = (proof, ctx) => verifyPlayerProof(proof, ctx, roots);
  const uuid = "0123456789abcdef0123456789abcdef",
    url = "https://test.invalid/v1/capes/" + uuid;
  const expiry = Date.now() + 3600000,
    exp = Buffer.alloc(8);
  exp.writeBigInt64BE(BigInt(expiry));
  const cert = sign(
    "sha1",
    Buffer.concat([Buffer.from(uuid, "hex"), exp, exportKey(user)]),
    root.privateKey,
  );
  const pixels = Buffer.alloc(64 * 32 * 4, 0x71),
    time = Date.now();
  const make = (bytes, stamp) => {
    const digest = createHash("sha256").update(bytes).digest("hex");
    const ctx = {
      id: "Unbox Cape Studio equip v1",
      tokenHash: digest,
      nonce: String(stamp),
      uuid,
    };
    const proof = {
      version: 1,
      publicKey: exportKey(user).toString("base64"),
      certificateSignature: cert.toString("base64"),
      expiresAt: new Date(expiry).toISOString(),
      signature: sign("sha256", proofMessage(ctx), user.privateKey).toString(
        "base64",
      ),
    };
    return new Request(url, {
      method: "PUT",
      body: bytes,
      headers: {
        "Content-Length": String(bytes.length),
        "X-Cape-Proof": JSON.stringify(proof),
        "X-Cape-Time": String(stamp),
        "X-Cape-Digest": digest,
      },
    });
  };
  const run = (request) => serve(request, env, verifier),
    read = () => run(new Request(url));
  assert.equal((await read()).status, 404);
  assert.equal((await run(make(pixels, time))).status, 204);
  const result = await read();
  assert.deepEqual(Buffer.from(await result.arrayBuffer()), pixels);
  assert.equal(
    (
      await run(
        new Request(url, {
          headers: { "If-None-Match": result.headers.get("ETag") },
        }),
      )
    ).status,
    304,
  );
  const edited = make(pixels, time + 1);
  assert.equal(
    (await run(new Request(edited.url.replace(uuid, "f".repeat(32)), edited)))
      .status,
    401,
  );
  const changed = make(pixels, time + 1);
  assert.equal(
    (await run(new Request(changed, { body: Buffer.alloc(pixels.length, 1) })))
      .status,
    400,
  );
  assert.equal((await run(make(pixels, time))).status, 409);
  assert.equal((await run(make(pixels, time - 300000))).status, 401);
  assert.equal((await run(make(Buffer.alloc(3), time + 2))).status, 413);
  assert.equal((await run(make(Buffer.alloc(0), time + 2))).status, 204);
  assert.equal((await read()).status, 404);
  assert.equal((await run(make(pixels, time + 1))).status, 409);
  db.close();
});
