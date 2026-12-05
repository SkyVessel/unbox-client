import {gallery} from "./gallery.mjs";
import { verifyPlayerProof } from "../../cloudflare/player-proof.mjs";

const sizes = new Set([0, ...[64, 128, 256, 512].map((w) => w * w * 2)]);
const fail = (status, message) =>
  new Response(message, { status, headers: { "Cache-Control": "no-store" } });
export async function serve(request, env, verify = verifyPlayerProof) {
  const path = new URL(request.url).pathname;
  if (path === "/v1/gallery" || path.startsWith("/v1/gallery/")) return gallery(request, env);
  const uuid = /^\/v1\/capes\/([0-9a-f]{32})$/.exec(path)?.[1];
  if (!uuid) return fail(404, "Unknown route");
  if (request.method === "GET") {
    if (env.FRIENDS) {
      const headers = new Headers();
      const tag = request.headers.get("If-None-Match");
      if (tag) headers.set("If-None-Match",tag);
      const equipped = await env.FRIENDS.fetch(new Request("https://friends.internal/v1/equipped-capes/" + uuid, { headers }));
      if (equipped.status === 204) return fail(404,"No cape equipped");
      if (equipped.status !== 404) return equipped;
    }
    const row = await env.DB.prepare(
      "SELECT digest, length(pixels) AS size FROM capes WHERE uuid=?",
    )
      .bind(uuid)
      .first();
    if (!row?.size)
      return new Response(null, {
        status: 404,
        headers: { "Cache-Control": "public, max-age=30" },
      });
    const tag = '"' + row.digest + '"';
    if (request.headers.get("If-None-Match") === tag)
      return new Response(null, { status: 304, headers: { ETag: tag } });
    const data = await env.DB.prepare(
      "SELECT digest,pixels FROM capes WHERE uuid=?",
    )
      .bind(uuid)
      .first();
    if (!data?.pixels) return fail(404, "No cape");
    return new Response(new Uint8Array(data.pixels), {
      headers: {
        "Content-Type": "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
        ETag: '"' + data.digest + '"',
        "Cache-Control": "public, max-age=30",
      },
    });
  }
  if (request.method !== "PUT") return fail(405, "Use GET or PUT");
  const stamp = Number(request.headers.get("X-Cape-Time"));
  if (!Number.isSafeInteger(stamp) || Math.abs(Date.now() - stamp) > 120000)
    return fail(401, "Time expired");
  const size = request.headers.get("Content-Length") ?? (request.body === null ? "0" : null);
  if (size === null || !sizes.has(Number(size)))
    return fail(413, "Unsupported atlas size");
  const digest = request.headers.get("X-Cape-Digest");
  if (!/^[a-f0-9]{64}$/.test(digest ?? "")) return fail(400, "Invalid digest");
  if (
    env.UPLOAD_LIMIT &&
    !(
      await env.UPLOAD_LIMIT.limit({
        key: request.headers.get("CF-Connecting-IP") || "local",
      })
    ).success
  )
    return fail(429, "Try again in one minute");
  let proof;
  try {
    proof = JSON.parse(request.headers.get("X-Cape-Proof") || "null");
  } catch {
    return fail(401, "Invalid proof");
  }
  // Bind the signature to this operation, account, content, and revision.
  if (
    !(await verify(proof, {
      id: "Unbox Cape Studio equip v1",
      tokenHash: digest,
      nonce: String(stamp),
      uuid,
      now: Date.now(),
    }))
  )
    return fail(401, "Minecraft profile verification failed");
  const pixels = await request.arrayBuffer();
  if (pixels.byteLength !== Number(size))
    return fail(400, "Atlas length mismatch");
  const actual = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", pixels)),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
  if (digest !== actual) return fail(400, "Atlas digest mismatch");
  const result = await env.DB.prepare(
    "INSERT INTO capes(uuid,revision,digest,pixels) VALUES(?,?,?,?) ON CONFLICT(uuid) DO UPDATE SET revision=excluded.revision,digest=excluded.digest,pixels=excluded.pixels WHERE excluded.revision>capes.revision",
  )
    .bind(uuid, stamp, digest, pixels.byteLength ? pixels : null)
    .run();
  return result.meta.changes
    ? new Response(null, { status: 204 })
    : fail(409, "A newer cape is already equipped");
}
export default { fetch: (req, env) => serve(req, env) };
