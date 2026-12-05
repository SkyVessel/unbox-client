const $ = (id) => document.getElementById(id);
const endpoint =
  "https://unbox-cape-sync.printoria-studio.workers.dev/v1/gallery";
async function api(url, options) {
  const r = await fetch(url, options);
  if (!r.ok) {
    const body = await r.json().catch(() => ({}));
    throw Error(body.error || "Gallery request failed (" + r.status + ").");
  }
  return r;
}
export function setupGallery(editor) {
  let next = null,
    epoch = 0,
    loading = false,
    opening = false,
    saving = false;
  function showGallery(show) {
    epoch++;
    opening = false;
    $("editor").hidden = show;
    $("gallery").hidden = !show;
    for (const id of ["save", "wardrobe-save", "export", "import", "gallery-toggle"])
      $(id).hidden = show;
    $("gallery-toggle").setAttribute("aria-expanded", show);
    if (show) {
      $("gallery-items").replaceChildren();
      next = null;
      loading = false;
      list();
    } else {
      editor.resize();
      $("gallery-toggle").focus();
    }
  }
  $("gallery-toggle").onclick = () => showGallery(true);
  $("back-editor").onclick = () => showGallery(false);
  $("save").onclick = async () => {
    if (saving) return;
    saving = true;
    $("save").disabled = true;
    const started = Date.now();
    try {
      const { title, pixels } = editor.snapshot();
      await api(endpoint + "?" + new URLSearchParams({ title }), {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: pixels,
      });
      $("draft").textContent = "Saved to the public gallery";
    } catch (e) {
      $("draft").textContent = e.message;
    } finally {
      setTimeout(
        () => {
          saving = false;
          $("save").disabled = false;
        },
        Math.max(0, 1000 - (Date.now() - started)),
      );
    }
  };
  function card(item) {
    const el = document.createElement("article");
    el.className = "gallery-card";
    const open = document.createElement("button");
    open.className = "open-art";
    open.setAttribute("aria-label", "Open " + item.title);
    const preview = document.createElement("canvas");
    preview.width = 20;
    preview.height = 32;
    const rgba = Uint8ClampedArray.from(atob(item.thumbnail), (c) =>
      c.charCodeAt(0),
    );
    preview.getContext("2d").putImageData(new ImageData(rgba, 20, 32), 0, 0);
    open.append(preview);
    open.onclick = async () => {
      if (opening) return;
      const version = epoch;
      opening = true;
      try {
        const bytes = await (await api(endpoint + "/" + item.id)).arrayBuffer();
        if (version !== epoch) return;
        if (bytes.byteLength !== item.width * item.width * 2)
          throw Error("Incomplete cape texture.");
        showGallery(false);
        editor.open(item.title, item.width, bytes);
      } catch (e) {
        if (version === epoch) $("gallery-status").textContent = e.message;
      } finally {
        if (version === epoch) opening = false;
      }
    };
    const footer = document.createElement("footer"),
      name = document.createElement("strong"),
      del = document.createElement("button");
    name.textContent = item.title;
    del.textContent = "Delete";
    del.setAttribute("aria-label", "Delete " + item.title);
    del.onclick = async () => {
      if (
        !window.confirm("Delete “" + item.title + "” from the public gallery?")
      )
        return;
      del.disabled = true;
      const version = epoch;
      try {
        const r = await fetch(endpoint + "/" + item.id, { method: "DELETE" });
        if (!r.ok && r.status !== 404)
          throw Error("Could not delete this cape.");
        if (version === epoch) {
          el.remove();
          $("gallery-status").textContent = $("gallery-items").childElementCount
            ? "Cape deleted."
            : "No capes on this page.";
        }
      } catch (e) {
        if (version === epoch) $("gallery-status").textContent = e.message;
        del.disabled = false;
      }
    };
    footer.append(name, del);
    el.append(open, footer);
    return el;
  }
  async function list() {
    if (loading) return;
    const version = epoch;
    loading = true;
    $("more").hidden = true;
    $("gallery-status").textContent = "Loading capes…";
    try {
      const data = await (
        await api(endpoint + (next ? "?before=" + next : ""))
      ).json();
      if (version !== epoch) return;
      for (const item of data.items) $("gallery-items").append(card(item));
      next = data.next;
      $("gallery-status").textContent = $("gallery-items").childElementCount
        ? ""
        : "No capes yet. Save a cape from the editor to add it here.";
      $("more").textContent = "Load more";
      $("more").hidden = !next;
    } catch (e) {
      if (version === epoch) {
        $("gallery-status").textContent = e.message;
        $("more").textContent = "Retry";
        $("more").hidden = false;
      }
    } finally {
      if (version === epoch) loading = false;
    }
  }
  $("more").onclick = list;
}
