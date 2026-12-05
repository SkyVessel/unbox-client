const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};
const json = (value, status = 200, extra = {}) =>
  Response.json(value, { status, headers: { ...headers, ...extra } });
const fail = (message, status) => json({ error: message }, status);
function thumbnail(bytes, w) {
  const scale = w / 64,
    out = new Uint8Array(20 * 32 * 4);
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 20; x++) {
      const i =
        ((scale + Math.floor((y * scale) / 2)) * w +
          scale +
          Math.floor((x * scale) / 2)) *
        4;
      out.set(bytes.subarray(i, i + 4), (y * 20 + x) * 4);
    }
  return btoa(String.fromCharCode(...out));
}
async function add(request, db, url) {
  if (
    request.headers.get("Content-Type")?.split(";")[0] !==
    "application/octet-stream"
  )
    return fail("Use an RGBA atlas.", 415);
  const length = Number(request.headers.get("Content-Length")),
    width = Math.sqrt(length / 2);
  if (![64, 128, 256, 512].includes(width))
    return fail("Unsupported atlas dimensions.", 413);
  const title =
    (url.searchParams.get("title") || "Untitled cape").trim() ||
    "Untitled cape";
  if (title.length > 60) return fail("Use a name of up to 60 characters.", 400);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length !== length) return fail("Incomplete atlas.", 400);
  const compressed = await new Response(
    new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip")),
  ).arrayBuffer();
  const key = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(
      request.headers.get("CF-Connecting-IP") || "local",
    ),
  );
  const visitor = btoa(String.fromCharCode(...new Uint8Array(key))),
    nonce = crypto.randomUUID();
  const now = "CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)";
  // D1 executes the batch atomically. Only the request that acquired the slot can insert.
  const result = await db.batch([
    db.prepare("DELETE FROM gallery_cooldown WHERE available_at <= " + now),
    db
      .prepare(
        "INSERT OR IGNORE INTO gallery_cooldown(visitor, available_at, nonce) VALUES(?, " +
          now +
          "+1000, ?)",
      )
      .bind(visitor, nonce),
    db
      .prepare(
        "INSERT INTO gallery_art(title,width,thumbnail,compressed) SELECT ?,?,?,? FROM gallery_cooldown WHERE visitor=? AND nonce=?",
      )
      .bind(title, width, thumbnail(bytes, width), compressed, visitor, nonce),
  ]);
  if (result[2].meta.changes !== 1)
    return json({ error: "Wait one second before saving again." }, 429, {
      "Retry-After": "1",
    });
  return json({ id: result[2].meta.last_row_id }, 201);
}
export async function gallery(request, env) {
  const url = new URL(request.url),
    match = /^\/v1\/gallery(?:\/([1-9]\d{0,14}))?$/.exec(url.pathname);
  if (!match) return fail("Unknown gallery route.", 404);
  if (request.method === "OPTIONS")
    return new Response(null, { status: 204, headers });
  const id = Number(match[1]);
  if (!id && request.method === "POST") return add(request, env.DB, url);
  if (!id && request.method === "GET") {
    const before =
      url.searchParams.get("before") ?? String(Number.MAX_SAFE_INTEGER);
    if (!/^\d+$/.test(before) || !Number.isSafeInteger(Number(before)))
      return fail("Invalid page.", 400);
    const { results } = await env.DB.prepare(
      "SELECT id,title,width,thumbnail FROM gallery_art WHERE id < ? ORDER BY id DESC LIMIT 25",
    )
      .bind(Number(before))
      .all();
    const items = results.slice(0, 24);
    return json({ items, next: results.length > 24 ? items.at(-1).id : null });
  }
  if (id && request.method === "DELETE") {
    const result = await env.DB.prepare("DELETE FROM gallery_art WHERE id=?")
      .bind(id)
      .run();
    return result.meta.changes
      ? new Response(null, { status: 204, headers })
      : fail("This cape has already been deleted.", 404);
  }
  if (id && request.method === "GET") {
    const row = await env.DB.prepare(
      "SELECT compressed FROM gallery_art WHERE id=?",
    )
      .bind(id)
      .first();
    if (!row) return fail("This cape has been deleted.", 404);
    const stream = new Blob([new Uint8Array(row.compressed)])
      .stream()
      .pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream, {
      headers: { ...headers, "Content-Type": "application/octet-stream" },
    });
  }
  return fail("Unsupported gallery action.", 405);
}
