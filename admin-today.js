// Today: daily sales summary, pending work and reorder list (admin only).
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = paise => "₹" + (Math.round(paise || 0) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const MODE = { cash: "Cash", upi: "UPI", card: "Card", online: "Online (Razorpay)", bank: "Bank transfer", credit: "Credit (to collect)" };

  async function api(path, opts = {}) {
    const res = await fetch(path, { ...opts, credentials: "same-origin", headers: { "Content-Type": "application/json" } });
    if (res.status === 401) { window.KBScreen && window.KBScreen.loggedOut(); throw new Error("Please log in again"); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Something went wrong");
    return data;
  }
  function say(text, good) { $("msg").textContent = text; $("msg").classList.toggle("good", !!good); }

  function kv(rows) {
    return rows.map(([k, v, cls]) => `<tr class="${cls || ""}"><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join("");
  }

  async function load() {
    say("");
    try {
      const d = await api("/admin/summary?date=" + encodeURIComponent($("day").value || ""));
      if (!$("day").value) $("day").value = d.today;
      $("day").max = d.today;
      const s = d.summary, p = d.pending;
      const label = new Date(s.date + "T12:00:00+05:30").toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
      $("dayLabel").textContent = (s.date === d.today ? "Today · " : "") + label;

      const total = s.bills.counter.paise + s.bills.order.paise + s.bills.repair.paise;
      const gstAmt = s.gst.cgstPaise + s.gst.sgstPaise + s.gst.igstPaise;
      $("total").textContent = money(total);
      $("gstTotal").textContent = money(gstAmt);
      $("counterAmt").textContent = money(s.bills.counter.paise);
      $("counterCnt").textContent = s.bills.counter.count + " bill(s)";
      $("orderAmt").textContent = money(s.bills.order.paise);
      $("orderCnt").textContent = s.bills.order.count + " bill(s)";
      $("repairAmt").textContent = money(s.bills.repair.paise);
      $("repairCnt").textContent = s.bills.repair.count + " bill(s)";
      const w = s.webOrders;
      $("webCnt").textContent = w.count;
      $("webDetail").textContent = `Online ${w.online} · UPI ${w.upi} · Cash ${w.cash}` + (w.cancelled ? ` · ${w.cancelled} cancelled` : "");
      $("repNew").textContent = s.repairs.new + " new";
      $("repDetail").textContent = s.repairs.completed + " completed";

      const modes = Object.entries(s.byMode).sort((a, b) => b[1] - a[1]);
      $("modeTable").innerHTML = modes.length
        ? kv([...modes.map(([m, v]) => [MODE[m] || m, money(v)]), ["Total", money(total), "total"]])
        : kv([["No bills on this day", "–"]]);
      const settled = Object.entries(s.creditSettled);
      $("settledNote").textContent = settled.length
        ? "Old credit bills paid on this day: " + settled.map(([m, v]) => `${MODE[m] || m} ${money(v)}`).join(", ")
        : "";

      $("gstTable").innerHTML = kv([
        ["Taxable value", money(s.gst.taxablePaise)],
        ["CGST", money(s.gst.cgstPaise)],
        ["SGST", money(s.gst.sgstPaise)],
        ...(s.gst.igstPaise ? [["IGST", money(s.gst.igstPaise)]] : []),
        ["Total GST", money(gstAmt), "total"],
      ]);
      $("cancelNote").textContent = s.bills.cancelled ? `${s.bills.cancelled} bill(s) cancelled on this day (not counted above).` : "";

      const todo = [
        [p.toPack, "orders to pack", "orders"],
        [p.toShip, "orders to ship", "orders"],
        [p.upiToCheck, "UPI payments to check", "orders"],
        [p.repairsReady, "repairs waiting for pickup", "products"],
        [p.repairsOpen, "repairs in progress", "products"],
        [p.stockAlertsReady || 0, "customers to tell: item is back", "today"],
      ];
      $("todo").innerHTML = todo.map(([n, text, tab]) =>
        `<a class="${n ? "hot" : ""}" href="/manage?tab=${tab}" target="_top"><b>${n}</b><span>${esc(text)}</span></a>`).join("") +
        `<a class="${p.creditDuePaise ? "hot" : ""}" href="/manage?tab=billing" target="_top"><b>${money(p.creditDuePaise)}</b><span>credit to collect</span></a>`;

      $("lowStock").innerHTML = p.lowStock.length
        ? `<table class="low">${p.lowStock.map(i => `<tr><td>${esc(i.name)}<br><small class="note">${esc(i.id)}</small></td><td>${
            i.stock <= 0 ? '<span class="badge out">Out of stock</span>' : `<span class="badge low">${i.stock} left</span>`}</td></tr>`).join("")}</table>`
        : `<p class="ok">✓ Everything has more than ${d.lowStockLimit} in stock.</p>`;
    } catch (e) {
      say(e.message);
    }
  }

  // ----- Customers waiting for out-of-stock items -----
  const shopLink = id => location.origin + "/?p=" + encodeURIComponent(id);
  async function loadWaiting() {
    const box = $("waiting");
    try {
      const list = await api("/admin/stock-alerts");
      if (!list.length) { box.innerHTML = '<p class="note">Nobody is waiting right now.</p>'; return; }
      box.innerHTML = `<table class="low">${list.map(a => {
        const back = a.stock > 0;
        const msg = `Hello ${a.name}, good news from KB Computers! ${a.product || "The item you asked about"} is back in stock.` +
          ` Order here: ${shopLink(a.product_id)}`;
        const wa = "https://wa.me/91" + String(a.phone).slice(-10) + "?text=" + encodeURIComponent(msg);
        return `<tr><td><b>${esc(a.product || a.product_id)}</b><br><small class="note">${esc(a.name)} · asked ${esc(new Date(a.created).toLocaleDateString("en-IN", { day: "numeric", month: "short" }))}</small></td>
          <td>${back ? '<span class="badge in">Back in stock</span>' : '<span class="badge out">Still out</span>'}<br>
          ${back ? `<a class="btn btn-wa btn-sm" href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp</a>` : ""}
          <button class="btn btn-outline btn-sm" type="button" data-done="${esc(a.id)}">Informed</button></td></tr>`;
      }).join("")}</table>`;
    } catch (e) {
      box.innerHTML = `<p class="note">${esc(e.message)}</p>`;
    }
  }
  $("waiting").addEventListener("click", async e => {
    const b = e.target.closest("[data-done]");
    if (!b) return;
    b.disabled = true;
    try { await api("/admin/stock-alerts/done", { method: "POST", body: JSON.stringify({ id: Number(b.dataset.done) }) }); loadWaiting(); load(); }
    catch (err) { say(err.message); b.disabled = false; }
  });

  $("day").addEventListener("change", load);
  $("refreshBtn").addEventListener("click", () => { load(); loadWaiting(); });
  $("printBtn").addEventListener("click", () => window.print());
  // Download all shop data (products, orders, repairs, bills, settings) as one file to keep safe.
  $("backupBtn").addEventListener("click", async () => {
    const b = $("backupBtn");
    b.disabled = true;
    try {
      const res = await fetch("/admin/backup", { credentials: "same-origin" });
      if (res.status === 401) { window.KBScreen && window.KBScreen.loggedOut(); return; }
      if (!res.ok) throw new Error("Backup failed");
      const name = (res.headers.get("Content-Disposition") || "").match(/filename="([^"]+)"/)?.[1] || "KB-Computers-backup.json";
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await res.blob());
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
      say("Backup downloaded. Keep the file somewhere safe (Google Drive, email to yourself).", true);
    } catch (e) { say(e.message); } finally { b.disabled = false; }
  });
  load();
  loadWaiting();
})();
