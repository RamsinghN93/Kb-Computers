// Homepage banner photos (/manage → Products): upload, change or remove a picture
// for each of the 3 slides of the big banner on the shop's front page.
(function () {
  "use strict";
  const API_BASE = location.hostname.endsWith("github.io") ? "https://kb-computers-api.nramsingh93.workers.dev" : location.origin;
  const SLIDES = ["Slide 1 · Latest technology", "Slide 2 · Repairs & upgrades", "Slide 3 · Genuine parts"];
  const SIZES = [[1800, 0.82], [1600, 0.78], [1400, 0.72], [1200, 0.68], [1000, 0.65]];
  const $ = (id) => document.getElementById(id);
  let current = [];
  let uploadFor = 0;

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function msg(text, kind) {
    const m = $("bannerMsg");
    if (!m) return;
    m.textContent = text;
    m.className = "msg " + (kind || "success");
    if (kind !== "error") setTimeout(() => m.classList.add("hidden"), 4000);
  }

  async function api(path, body) {
    const res = await fetch(API_BASE + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      credentials: "same-origin",
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && window.KBScreen) window.KBScreen.loggedOut();
    if (!res.ok) throw new Error(data.error || "Request failed");
    return data;
  }

  async function load() {
    try {
      const r = await fetch(API_BASE + "/banners", { cache: "no-store" });
      current = r.ok ? await r.json() : [];
    } catch { current = []; }
    render();
  }

  function render() {
    const grid = $("bannerGrid");
    if (!grid) return;
    grid.replaceChildren();
    SLIDES.forEach((label, k) => {
      const slot = k + 1;
      const b = current.find((x) => x.slot === slot);
      const box = el("div", "banner-slot");
      box.append(el("div", "banner-label", label));

      const pic = el("div", "banner-pic" + (b ? "" : " empty"));
      if (b) {
        const img = el("img");
        img.src = API_BASE + b.url;
        img.alt = label;
        pic.append(img);
      } else pic.append(el("span", "", "No photo — showing the drawing"));
      box.append(pic);

      const mode = el("select", "banner-mode");
      mode.setAttribute("aria-label", "How to show the photo on " + label);
      [["full", "Full banner (my picture has its own words)"], ["side", "Photo beside the slide's words"]].forEach(([v, t]) => {
        const o = el("option", "", t);
        o.value = v;
        mode.append(o);
      });
      mode.value = b ? b.mode : "full";
      mode.addEventListener("change", async () => {
        if (!b) return; // used for the next upload
        try { await api("/admin/banner", { slot, mode: mode.value }); msg("Banner updated. It's live now."); await load(); }
        catch (e) { msg(e.message, "error"); }
      });
      box.append(mode);

      const row = el("div", "banner-actions");
      const up = el("button", "", b ? "Change photo" : "⬆ Upload photo");
      up.type = "button";
      up.addEventListener("click", () => { uploadFor = slot; box.dataset.mode = mode.value; $("bannerFile").click(); });
      row.append(up);
      if (b) {
        const rm = el("button", "secondary", "Remove");
        rm.type = "button";
        rm.addEventListener("click", async () => {
          try { await api("/admin/banner/delete", { slot }); msg("Photo removed. That slide shows the drawing again."); await load(); }
          catch (e) { msg(e.message, "error"); }
        });
        row.append(rm);
      }
      box.append(row);
      grid.append(box);
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    if (!$("bannerGrid")) return;
    $("bannerFile").addEventListener("change", async () => {
      const file = $("bannerFile").files[0];
      const slot = uploadFor;
      $("bannerFile").value = "";
      if (!file || !slot) return;
      const box = $("bannerGrid").children[slot - 1];
      const mode = (box && box.querySelector(".banner-mode").value) || "full";
      msg("Preparing photo…");
      try {
        const photo = await window.KBPhoto.prepare(file, { sizes: SIZES });
        msg(`Uploading photo (${Math.round(photo.bytes / 1024)} KB)…`);
        await api("/admin/banner", { slot, mode, image: photo.base64 });
        msg("Banner photo saved. It's live in the shop now.");
        await load();
      } catch (e) { msg(e.message, "error"); }
    });
    load();
  });
})();
