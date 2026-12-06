// Refuse to run inside another site's frame (clickjacking protection).
if (window.top !== window.self) { document.documentElement.style.display = "none"; throw new Error("Framed"); }
(function () {
  const API_BASE = "https://kb-computers-api.nramsingh93.workers.dev";
  let adminPassword = ""; // kept in memory only
  let orders = [];
  let timer = null;

  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const rupees = paise => "₹" + Math.round(Number(paise || 0) / 100).toLocaleString("en-IN");
  const LABEL = { created: "Payment pending", awaiting_payment: "Awaiting UPI payment", paid: "Paid", paid_stock_issue: "Paid · stock issue", placed: "Placed (cash)", packed: "Packed", shipped: "Shipped", ready: "Ready", delivered: "Delivered", cancelled: "Cancelled" };

  async function api(path, options = {}) {
    const res = await fetch(API_BASE + path, {
      ...options,
      headers: { "Content-Type": "application/json", "X-Admin-Password": adminPassword, ...(options.headers || {}) },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || "Request failed");
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async function signIn() {
    adminPassword = $("adminPass").value;
    $("loginMsg").textContent = "";
    if (!adminPassword) { $("loginMsg").textContent = "Enter the admin password."; return; }
    try {
      await loadOrders();
      $("loginBox").style.display = "none";
      $("ordersBox").style.display = "block";
      $("topBar").style.display = "flex";
      $("adminPass").value = "";
      timer = setInterval(loadOrders, 60000);
    } catch (e) {
      adminPassword = "";
      $("loginMsg").textContent = e.status === 401 ? "Wrong password." : "Could not load orders: " + e.message;
    }
  }

  function signOut() {
    adminPassword = "";
    clearInterval(timer);
    orders = [];
    $("ordersBox").style.display = "none";
    $("topBar").style.display = "none";
    $("loginBox").style.display = "block";
    $("rows").innerHTML = '<tr><td colspan="8" class="empty">Loading…</td></tr>';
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
        ${["placed", "paid", "ready", "packed", "shipped", "delivered"].includes(o.status) ? `<a class="btn btn-outline btn-sm" href="admin-billing.html?order=${encodeURIComponent(o.id)}" target="_blank" rel="noopener">Invoice</a>` : ""}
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
          <td><b>${rupees(o.amount)}</b><br><small>Delivery ${Number(o.delivery_fee) ? "₹" + o.delivery_fee : "free"}</small></td>
          <td><span class="pill s-${esc(o.status)}">${esc(LABEL[o.status] || o.status)}</span>${o.consignment_no ? `<br><small>${esc(o.courier)}<br>${esc(o.consignment_no)}</small>` : ""}</td>
          <td>${actionsFor(o)}</td>
        </tr>`;
    }).join("");
  }

  async function setStatus(id, status, extra = {}) {
    $("actionMsg").textContent = "";
    try {
      await api("/admin/order/status", { method: "POST", body: JSON.stringify({ id, status, ...extra }) });
      await loadOrders();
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
  $("loginBtn").addEventListener("click", signIn);
  $("adminPass").addEventListener("keydown", e => { if (e.key === "Enter") signIn(); });
  $("refreshBtn").addEventListener("click", () => loadOrders().catch(e => { $("actionMsg").textContent = e.message; }));
  $("logoutBtn").addEventListener("click", signOut);
  ["fStatus", "fType", "fSearch"].forEach(id => $(id).addEventListener("input", renderRows));
})();
