// Photo manager for one product: a main photo (shown on the shop card) plus up to 3 extra
// photos for the product page. Used by the admin and staff screens.
// KBPhotoSlots.open({ product, base, api, uploadPath, deletePath, extraBody, onChange })
(function () {
  "use strict";
  const SLOTS = 4;
  let dlg, state;

  function build() {
    dlg = document.createElement("dialog");
    dlg.className = "ps-dlg";
    dlg.setAttribute("aria-labelledby", "psTitle");
    dlg.innerHTML = `
      <div class="ps-head"><h2 id="psTitle">Photos</h2><button type="button" class="ps-x" aria-label="Close">✕</button></div>
      <p class="ps-note">Photo 1 is shown in the shop list. Photos 2–4 appear on the product page. Photos are shrunk automatically before upload.</p>
      <div class="ps-grid"></div>
      <p class="ps-msg" role="status"></p>
      <input type="file" accept="image/*" class="ps-file" hidden>`;
    document.body.appendChild(dlg);
    dlg.querySelector(".ps-x").addEventListener("click", () => dlg.close());
    dlg.addEventListener("close", () => { if (state && state.changed && state.onChange) state.onChange(); });
    dlg.querySelector(".ps-grid").addEventListener("click", onClick);
    dlg.querySelector(".ps-file").addEventListener("change", onFile);
  }

  const say = (t, bad) => { const m = dlg.querySelector(".ps-msg"); m.textContent = t; m.classList.toggle("bad", !!bad); };

  function render() {
    const p = state.product;
    dlg.querySelector("#psTitle").textContent = "Photos · " + p.name;
    const bySlot = {};
    (p.photos || (p.image ? [{ slot: 1, url: p.image }] : [])).forEach(ph => { bySlot[ph.slot] = ph.url; });
    const grid = dlg.querySelector(".ps-grid");
    grid.replaceChildren();
    for (let s = 1; s <= SLOTS; s++) {
      const tile = document.createElement("div");
      tile.className = "ps-tile" + (s === 1 ? " main" : "");
      const pic = document.createElement("div");
      pic.className = "ps-pic";
      if (bySlot[s]) {
        const img = document.createElement("img");
        img.src = state.base + bySlot[s]; img.alt = ""; img.loading = "lazy";
        pic.appendChild(img);
      } else pic.textContent = s === 1 ? (p.icon || "📦") : "＋";
      const label = document.createElement("div");
      label.className = "ps-label";
      label.textContent = s === 1 ? "1 · Main photo" : `${s} · Extra photo`;
      const row = document.createElement("div");
      row.className = "ps-btns";
      const add = document.createElement("button");
      add.type = "button"; add.className = "small"; add.dataset.add = s;
      add.textContent = bySlot[s] ? "Change" : "Add";
      row.appendChild(add);
      if (bySlot[s]) {
        const del = document.createElement("button");
        del.type = "button"; del.className = "small secondary"; del.dataset.del = s; del.textContent = "Remove";
        row.appendChild(del);
      }
      tile.append(pic, label, row);
      grid.appendChild(tile);
    }
  }

  async function refresh() {
    const list = await state.api(state.listPath);
    const fresh = list.find(x => x.id === state.product.id);
    if (fresh) state.product = fresh;
    render();
  }

  let pendingSlot = 0;
  async function onClick(e) {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.add) {
      const problem = state.check && state.check();
      if (problem) return say(problem, true);
      pendingSlot = Number(b.dataset.add);
      const f = dlg.querySelector(".ps-file"); f.value = ""; f.click();
    } else if (b.dataset.del) {
      if (!confirm("Remove this photo?")) return;
      b.disabled = true;
      try {
        await state.api(state.deletePath, { method: "POST", body: JSON.stringify({ id: state.product.id, slot: Number(b.dataset.del), ...state.extraBody() }) });
        state.changed = true; say("Photo removed.");
        await refresh();
      } catch (err) { say(err.message, true); b.disabled = false; }
    }
  }

  async function onFile() {
    const file = dlg.querySelector(".ps-file").files[0];
    if (!file || !pendingSlot) return;
    say("Preparing photo…");
    try {
      const photo = await window.KBPhoto.prepare(file);
      say(`Uploading (${Math.round(photo.bytes / 1024)} KB)…`);
      await state.api(state.uploadPath, { method: "POST", body: JSON.stringify({ id: state.product.id, slot: pendingSlot, image: photo.base64, ...state.extraBody() }) });
      state.changed = true; say("Photo saved. It's live in the shop now.");
      await refresh();
    } catch (err) { say(err.message, true); }
  }

  window.KBPhotoSlots = {
    open(opts) {
      if (!dlg) build();
      state = { extraBody: () => ({}), changed: false, ...opts };
      say("");
      render();
      dlg.showModal();
    },
  };
})();
