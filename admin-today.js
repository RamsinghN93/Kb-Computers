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

  $("day").addEventListener("change", load);
  $("refreshBtn").addEventListener("click", load);
  $("printBtn").addEventListener("click", () => window.print());
  load();
})();
