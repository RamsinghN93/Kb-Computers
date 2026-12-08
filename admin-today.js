// Today: daily sales summary, pending work, reorder list and phone alerts (admin only).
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

  // ----- WhatsApp alerts (to the owner's own WhatsApp, via CallMeBot) -----
  async function loadAlerts() {
    const box = $("alertsBody");
    try {
      const a = await api("/admin/alerts/status");
      box.replaceChildren();
      if (a.connected) {
        const p = document.createElement("p");
        p.className = "ok";
        p.textContent = "✓ Alerts go to WhatsApp " + a.phone;
        const row = document.createElement("div");
        row.className = "row alert-btns";
        row.append(button("Send today's summary now", "btn btn-primary btn-sm", async () => {
          await api("/admin/alerts/test", { method: "POST", body: "{}" });
          say("Sent! Check WhatsApp (it can take up to a minute).", true);
        }), button("Turn off", "btn btn-outline btn-sm", async () => {
          if (!confirm("Stop WhatsApp alerts?")) return;
          await api("/admin/alerts/disconnect", { method: "POST", body: "{}" });
          loadAlerts();
        }));
        box.append(p, row);
        return;
      }
      box.innerHTML = `<ol class="steps">
        <li>Open <a href="https://www.callmebot.com/blog/free-api-whatsapp-messages/" target="_blank" rel="noopener">callmebot.com (WhatsApp page)</a> and save the <b>CallMeBot phone number</b> shown there in your contacts.</li>
        <li>From the WhatsApp on <b>your</b> phone, send it exactly: <b>I allow callmebot to send me messages</b></li>
        <li>Within 2 minutes it replies with your <b>API key</b> (a number). Enter it below.</li></ol>
        <div class="wa-form">
          <label>Your WhatsApp number<input id="waPhone" inputmode="numeric" maxlength="14" placeholder="98431 62978" autocomplete="tel"></label>
          <label>API key from CallMeBot<input id="waKey" inputmode="numeric" maxlength="32" autocomplete="off" placeholder="123456"></label>
        </div>`;
      box.append(button("Turn on WhatsApp alerts", "btn btn-primary", async () => {
        await api("/admin/alerts/connect", { method: "POST", body: JSON.stringify({ phone: $("waPhone").value, apikey: $("waKey").value }) });
        say("Done! A confirmation message was sent to your WhatsApp.", true);
        loadAlerts();
      }));
    } catch (e) {
      box.innerHTML = `<p class="note">${esc(e.message)}</p>`;
    }
  }
  function button(text, cls, fn) {
    const b = document.createElement("button");
    b.type = "button"; b.className = cls; b.textContent = text;
    b.addEventListener("click", async () => {
      b.disabled = true;
      try { await fn(b); } catch (e) { say(e.message); } finally { b.disabled = false; }
    });
    return b;
  }

  $("day").addEventListener("change", load);
  $("refreshBtn").addEventListener("click", () => { load(); loadAlerts(); });
  $("printBtn").addEventListener("click", () => window.print());
  load();
  loadAlerts();
})();
