// Runs only as a tab inside /manage (see screen-guard.js); login is the shared session.
if (!window.KBScreen) throw new Error("Open this screen from /manage");
(function () {
  // Works on any address the Worker serves (workers.dev now, your own domain later).
  // Only the GitHub Pages copy needs to call the Worker by its full address.
  const API_BASE = location.hostname.endsWith("github.io") ? "https://kb-computers-api.nramsingh93.workers.dev" : location.origin;
  let orders = [];
  let timer = null;

  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const rupees = paise => "₹" + Math.round(Number(paise || 0) / 100).toLocaleString("en-IN");
  const LABEL = { created: "Payment pending", awaiting_payment: "Awaiting UPI payment", paid: "Paid", paid_stock_issue: "Paid · stock issue", placed: "Placed (cash)", packed: "Packed", shipped: "Shipped", ready: "Ready", delivered: "Delivered", cancelled: "Cancelled" };

  async function api(path, options = {}) {
    const res = await fetch(API_BASE + path, {
      ...options,
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      credentials: "same-origin",
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) window.KBScreen.loggedOut();
    if (!res.ok) {
      const err = new Error(data.error || "Request failed");
      err.status = res.status;
      throw err;
    }
    return data;
  }

  // Logged in through /manage: load straight away and refresh every minute.
  async function start() {
    $("loginBox").remove();
    $("logoutBtn").remove();
    $("ordersBox").style.display = "block";
    $("topBar").style.display = "flex";
    try { await loadOrders(); } catch (e) { $("actionMsg").textContent = "Could not load orders: " + e.message; }
    loadOffers();
    timer = setInterval(() => loadOrders().catch(() => {}), 60000);
  }

  async function loadOrders() {
    orders = await api("/admin/orders");
    renderStats();
    renderRows();
  }

  function renderStats() {
    const paid = orders.filter(o => o.status === "paid" || o.status === "paid_stock_issue");
    $("sTotal").textContent = orders.length;
    $("sPaid").textContent = orders.filter(o => (o.payment_method === "online" && o.status !== "created") || (o.payment_method === "upi" && !["awaiting_payment", "cancelled"].includes(o.status))).length;
    $("sCash").textContent = orders.filter(o => o.payment_method === "cash").length;
    $("sOpen").textContent = orders.filter(o => !["delivered", "created", "cancelled"].includes(o.status)).length;
    $("sRevenue").textContent = rupees(paid.reduce((s, o) => s + Number(o.amount || 0), 0));
  }

  function filtered() {
    const st = $("fStatus").value, ty = $("fType").value, q = $("fSearch").value.trim().toLowerCase();
    return orders.filter(o => {
      if (st && o.status !== st) return false;
      if (ty && o.delivery_type !== ty) return false;
      if (q) {
        const text = [o.id, o.customer_name, o.customer_phone].join(" ").toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }

  function actionsFor(o) {
    const open = ["placed", "paid", "ready", "packed", "shipped"].includes(o.status);
    const canPack = o.status === "placed" || o.status === "paid" || o.status === "ready";
    const awaitingUpi = o.payment_method === "upi" && o.status === "awaiting_payment";
    const canShip = o.status === "placed" || o.status === "paid" || o.status === "ready" || o.status === "packed";
    return `
      <div class="actions">
        ${awaitingUpi ? `<button class="btn btn-primary btn-sm" data-upipaid="${esc(o.id)}">Mark UPI paid</button>` : ""}
        <button class="btn btn-outline btn-sm" data-ready="${esc(o.id)}" ${canPack ? "" : "disabled"}>Mark ready</button>
        <button class="btn btn-outline btn-sm" data-pack="${esc(o.id)}" ${canPack ? "" : "disabled"}>Mark packed</button>
        <button class="btn btn-outline btn-sm" data-ship="${esc(o.id)}" ${canShip ? "" : "disabled"}>Add courier &amp; ship</button>
        <button class="btn btn-outline btn-sm" data-deliver="${esc(o.id)}" ${open ? "" : "disabled"}>Mark delivered</button>
        ${["placed", "paid", "ready", "packed", "shipped", "delivered"].includes(o.status) ? `<a class="btn btn-outline btn-sm" href="/manage?tab=billing&amp;order=${encodeURIComponent(o.id)}" target="_top">Invoice</a>` : ""}
        <button class="btn btn-outline btn-sm" data-cancel="${esc(o.id)}" ${canPack || awaitingUpi ? "" : "disabled"}>Cancel &amp; restock</button>
      </div>`;
  }

  function renderRows() {
    const list = filtered();
    if (!list.length) { $("rows").innerHTML = '<tr><td colspan="8" class="empty">No orders match.</td></tr>'; return; }
    $("rows").innerHTML = list.map(o => {
      const type = o.delivery_type === "delivery"
        ? `Delivery<br><small>${esc(o.address)}<br>${esc(o.city)} ${esc(o.pin)}</small>`
        : "Pickup at shop";
      const pay = o.payment_method === "online"
        ? `Online<br><small>${esc(o.payment_id || "–")}</small>`
        : o.payment_method === "upi"
          ? `UPI<br><small>${o.payment_id ? "UTR " + esc(o.payment_id) : "No UTR yet"}</small>`
          : "Cash";
      return `
        <tr>
          <td><b>${esc(o.id)}</b></td>
          <td>${esc(new Date(o.created).toLocaleString("en-IN"))}</td>
          <td>${esc(o.customer_name)}<br><small>${esc(o.customer_phone)}</small></td>
          <td>${type}</td>
          <td>${pay}</td>
          <td><b>${rupees(o.amount)}</b><br><small>Delivery ${Number(o.delivery_fee) ? "₹" + o.delivery_fee : "free"}</small>${Number(o.discount) ? `<br><small class="offer-used">Offer ${esc(o.coupon_code)} −₹${esc(Number(o.discount).toLocaleString("en-IN"))}</small>` : ""}</td>
          <td><span class="pill s-${esc(o.status)}">${esc(LABEL[o.status] || o.status)}</span>${o.consignment_no ? `<br><small>${esc(o.courier)}<br>${esc(o.consignment_no)}</small>` : ""}</td>
          <td>${actionsFor(o)}</td>
        </tr>`;
    }).join("");
  }

  function showMsg(text, good) {
    $("actionMsg").textContent = text;
    $("actionMsg").classList.toggle("good", !!good);
  }

  async function setStatus(id, status, extra = {}) {
    showMsg("", false);
    try {
      const r = await api("/admin/order/status", { method: "POST", body: JSON.stringify({ id, status, ...extra }) });
      await loadOrders();
      if (r.invoiceId && (status === "paid" || status === "packed" || status === "ready"))
        showMsg(`${id}: bill ${r.invoiceId} is ready. Tap "Invoice" to print it and put it in the box.`, true);
      else if (r.invoiceError && status !== "cancelled")
        showMsg(`${id}: updated, but no bill was made automatically: ${r.invoiceError}`, false);
    } catch (e) {
      $("actionMsg").textContent = "Could not update " + id + ": " + e.message;
    }
  }

  document.addEventListener("click", e => {
    const t = e.target;
    if (t.dataset.upipaid) {
      const o = orders.find(x => x.id === t.dataset.upipaid);
      const utr = o && o.payment_id ? "\nCustomer's UTR: " + o.payment_id : "\nThe customer hasn't sent a UTR.";
      if (confirm("Mark order " + t.dataset.upipaid + " as paid?" + utr + "\n\nOnly do this after you see " + rupees(o ? o.amount : 0) + " in your bank / UPI app.")) setStatus(t.dataset.upipaid, "paid");
    }
    else if (t.dataset.ready) setStatus(t.dataset.ready, "ready");
    else if (t.dataset.pack) setStatus(t.dataset.pack, "packed");
    else if (t.dataset.deliver) setStatus(t.dataset.deliver, "delivered");
    else if (t.dataset.cancel) {
      const o = orders.find(x => x.id === t.dataset.cancel);
      const note = o && o.payment_method === "online" ? "\n\nThis was paid online: refund it in your Razorpay dashboard." : "";
      if (confirm("Cancel order " + t.dataset.cancel + " and put its items back in stock?" + note)) setStatus(t.dataset.cancel, "cancelled");
    }
    else if (t.dataset.ship) {
      const courier = (prompt("Courier name (e.g. DTDC, Blue Dart, India Post):") || "").trim();
      if (!courier) return;
      const consignmentNo = (prompt("Courier consignment / tracking number:") || "").trim();
      if (!consignmentNo) return;
      setStatus(t.dataset.ship, "shipped", { courier, consignmentNo });
    }
  });
  $("refreshBtn").addEventListener("click", () => loadOrders().catch(e => { $("actionMsg").textContent = e.message; }));

  // ===== Offer codes =====
  let offerList = [], offerToday = "";
  async function loadOffers() {
    try {
      const d = await api("/admin/offers");
      offerList = d.offers; offerToday = d.today;
      const live = offerList.filter(o => o.active && (!o.expires || o.expires >= offerToday) && (!o.max_uses || o.used < o.max_uses));
      $("offerCount").textContent = live.length ? `(${live.length} live)` : "";
      $("ofRows").innerHTML = offerList.length ? offerList.map(o => {
        const ended = o.expires && o.expires < offerToday, full = o.max_uses && o.used >= o.max_uses;
        const state = !o.active ? "Off" : ended ? "Ended" : full ? "Used up" : "Live";
        const rules = [o.min_order ? `min ₹${o.min_order}` : "", o.max_off ? `max ₹${o.max_off} off` : "", o.expires ? `till ${o.expires}` : ""].filter(Boolean).join(" · ") || "—";
        return `<tr><td><b>${esc(o.code)}</b></td><td>${esc(o.percent)}% off</td><td><small>${esc(rules)}</small></td>
          <td>${esc(o.used)}${o.max_uses ? " / " + esc(o.max_uses) : ""}</td>
          <td><span class="pill ${state === "Live" ? "s-paid" : "s-cancelled"}">${state}</span></td>
          <td class="actions"><button class="btn btn-outline btn-sm" data-oedit="${esc(o.code)}">Edit</button>
            <button class="btn btn-outline btn-sm" data-otoggle="${esc(o.code)}">${o.active ? "Turn off" : "Turn on"}</button>
            <button class="btn btn-outline btn-sm" data-odel="${esc(o.code)}">Delete</button></td></tr>`;
      }).join("") : `<tr><td colspan="6" class="empty">No offer codes yet.</td></tr>`;
    } catch (e) { $("ofMsg").textContent = e.message; }
  }
  const offerBody = o => ({ code: o.code, percent: o.percent, maxOff: o.max_off, minOrder: o.min_order, maxUses: o.max_uses, expires: o.expires, active: !!o.active });
  $("ofSave").addEventListener("click", async () => {
    $("ofMsg").textContent = "";
    $("ofMsg").classList.remove("good");
    try {
      const code = $("ofCode").value.trim().toUpperCase();
      const existing = offerList.find(o => o.code === code);
      await api("/admin/offers/save", { method: "POST", body: JSON.stringify({
        code, percent: Number($("ofPct").value), maxOff: Number($("ofMax").value) || 0, minOrder: Number($("ofMin").value) || 0,
        maxUses: Number($("ofUses").value) || 0, expires: $("ofEnd").value, active: existing ? !!existing.active : true }) });
      $("ofMsg").textContent = `Saved. Customers can use ${code} now.`;
      $("ofMsg").classList.add("good");
      ["ofCode", "ofPct", "ofMax", "ofMin", "ofUses", "ofEnd"].forEach(id => { $(id).value = ""; });
      loadOffers();
    } catch (e) { $("ofMsg").textContent = e.message; }
  });
  $("ofRows").addEventListener("click", async e => {
    const b = e.target.closest("button");
    if (!b) return;
    const o = offerList.find(x => x.code === (b.dataset.oedit || b.dataset.otoggle || b.dataset.odel));
    if (!o) return;
    try {
      if (b.dataset.oedit) {
        $("ofCode").value = o.code; $("ofPct").value = o.percent; $("ofMax").value = o.max_off || ""; $("ofMin").value = o.min_order || "";
        $("ofUses").value = o.max_uses || ""; $("ofEnd").value = o.expires || ""; $("ofCode").focus(); return;
      }
      if (b.dataset.otoggle) await api("/admin/offers/save", { method: "POST", body: JSON.stringify({ ...offerBody(o), active: !o.active }) });
      if (b.dataset.odel) { if (!confirm(`Delete offer ${o.code}?`)) return; await api("/admin/offers/delete", { method: "POST", body: JSON.stringify({ code: o.code }) }); }
      loadOffers();
    } catch (err) { $("ofMsg").textContent = err.message; }
  });
  start();
  ["fStatus", "fType", "fSearch"].forEach(id => $(id).addEventListener("input", renderRows));
})();
