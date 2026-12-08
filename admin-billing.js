// Runs only as a tab inside /manage (see screen-guard.js); login is the shared session.
if (!window.KBScreen) throw new Error("Open this screen from /manage");
(function () {
  "use strict";
  // Works on any address the Worker serves (workers.dev now, your own domain later).
  // Only the GitHub Pages copy needs to call the Worker by its full address.
  const API_BASE = location.hostname.endsWith("github.io") ? "https://kb-computers-api.nramsingh93.workers.dev" : location.origin;
  let settings = null, states = {}, rates = [], products = [];
  let lines = []; // bill lines being edited
  let source = { type: "counter", refId: "" };
  let lastList = [];
  let currentInvoice = null;

  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = paise => (Number(paise || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rupeesNum = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const dateIN = iso => new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "2-digit", year: "numeric" });
  const timeIN = iso => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
  const PAY = { cash: "Cash", upi: "UPI", card: "Card", bank: "Bank transfer", online: "Online", credit: "Credit" };
  const TYPE = { counter: "Counter", order: "Online order", repair: "Repair" };

  async function api(path, options = {}) {
    const res = await fetch(API_BASE + path, {
      ...options,
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      credentials: "same-origin",
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) window.KBScreen.loggedOut();
    if (!res.ok) { const e = new Error(data.error || "Request failed"); e.status = res.status; e.data = data; throw e; }
    return data;
  }
  function say(el, text, ok) { el.textContent = text || ""; el.classList.toggle("ok", !!ok); }

  // ===== Sign in / tabs =====
  // Logged in through /manage: open straight away.
  async function start() {
    $("loginBox").remove();
    $("logoutBtn").remove();
    try {
      await loadSettings();
      $("tabs").classList.remove("hidden");
      await loadProducts();
      await startFromUrl();
    } catch (e) {
      $("newBill").classList.remove("hidden");
      say($("billMsg"), "Could not open billing: " + e.message);
    }
  }

  function showTab(id) {
    ["newBill", "billsBox", "settingsBox", "viewBox"].forEach(t => $(t).classList.toggle("hidden", t !== id));
    $("printArea").classList.toggle("hidden", id !== "viewBox");
    document.querySelectorAll(".tab").forEach(b => b.classList.toggle("on", b.dataset.tab === id));
    if (id === "billsBox") loadBills();
    window.scrollTo(0, 0);
  }

  // ===== Settings =====
  const SKEYS = ["shop_name", "legal_name", "gstin", "address", "city", "pin", "phone", "email", "invoice_prefix",
    "prices_include_gst", "default_gst_rate", "default_hsn", "service_sac", "delivery_sac", "terms", "hours", "whatsapp", "review_link", "maps_link"];
  async function loadSettings() {
    const d = await api("/admin/billing/settings");
    settings = d.settings; states = d.states; rates = d.rates;
    $("s_default_gst_rate").innerHTML = rates.map(r => `<option value="${r}">${r}%</option>`).join("");
    SKEYS.forEach(k => { $("s_" + k).value = settings[k] ?? ""; });
    $("cState").innerHTML = Object.entries(states).map(([c, n]) => `<option value="${esc(c)}">${esc(c)} – ${esc(n)}</option>`).join("");
    $("cState").value = shopState();
    $("settingsWarn").classList.toggle("hidden", !!(settings.gstin && settings.address));
    $("priceNote").textContent = settings.prices_include_gst === "1"
      ? "Prices you enter include GST. The bill shows the tax inside them."
      : "Prices you enter exclude GST. GST is added on top.";
  }
  async function saveSettings() {
    const body = {};
    SKEYS.forEach(k => { body[k] = $("s_" + k).value.trim(); });
    try {
      await api("/admin/billing/settings", { method: "POST", body: JSON.stringify(body) });
      await loadSettings();
      say($("settingsMsg"), "Settings saved.", true);
      renderLines();
    } catch (e) { say($("settingsMsg"), e.message); }
  }
  const shopState = () => (settings && /^\d{2}/.test(settings.gstin) ? settings.gstin.slice(0, 2) : "33");

  // ===== Products =====
  async function loadProducts() {
    products = await api("/admin/billing/products");
    $("productList").innerHTML = products.map(p => `<option value="${esc(p.name)} [${esc(p.id)}]"></option>`).join("");
  }
  function findProduct(text) {
    const m = /\[([^\]]+)\]\s*$/.exec(text.trim());
    if (m) return products.find(p => p.id === m[1]);
    const t = text.trim().toLowerCase();
    return products.find(p => p.name.toLowerCase() === t) || null;
  }

  // ===== Bill lines =====
  function newLine(extra) {
    return { productId: "", desc: "", hsn: settings.default_hsn, qty: 1, unitRupees: 0, discountRupees: 0,
      gstRate: Number(settings.default_gst_rate), stock: null, ...extra };
  }
  function addProduct() {
    const p = findProduct($("productSearch").value);
    if (!p) { say($("billMsg"), "Pick a product from the list."); return; }
    if (lines.some(l => l.productId === p.id)) { say($("billMsg"), "That product is already on the bill. Change its quantity instead."); return; }
    if (p.stock < 1) { say($("billMsg"), `"${p.name}" is out of stock.`); return; }
    lines.push(newLine({ productId: p.id, desc: p.name, hsn: p.hsn, unitRupees: p.price, gstRate: p.gstRate, stock: p.stock }));
    $("productSearch").value = "";
    say($("billMsg"), "");
    renderLines();
  }
  function addService() { lines.push(newLine({ desc: "Service charge", hsn: settings.service_sac })); renderLines(true); }
  function addOther() { lines.push(newLine()); renderLines(true); }

  const editable = () => source.type !== "order";
  function renderLines(focusLast) {
    const lock = !editable();
    $("noLines").classList.toggle("hidden", lines.length > 0);
    $("lineRows").innerHTML = lines.map((l, i) => `
      <tr>
        <td class="c-desc"><input data-i="${i}" data-k="desc" value="${esc(l.desc)}" maxlength="100" ${lock || l.productId ? "readonly" : ""}>
          ${l.stock !== null && l.stock !== undefined ? `<span class="stock">In stock: ${esc(l.stock)}</span>` : ""}</td>
        <td class="c-hsn"><input data-i="${i}" data-k="hsn" value="${esc(l.hsn)}" maxlength="8" inputmode="numeric"></td>
        <td class="c-qty"><input data-i="${i}" data-k="qty" type="number" min="1" max="999" value="${esc(l.qty)}" ${lock ? "readonly" : ""}></td>
        <td class="c-price"><input data-i="${i}" data-k="unitRupees" type="number" min="0" step="0.01" value="${esc(l.unitRupees)}" ${lock ? "readonly" : ""}></td>
        <td class="c-disc"><input data-i="${i}" data-k="discountRupees" type="number" min="0" step="0.01" value="${esc(l.discountRupees)}" ${lock ? "readonly" : ""}></td>
        <td class="c-gst"><select data-i="${i}" data-k="gstRate">${rates.map(r => `<option value="${r}" ${Number(l.gstRate) === r ? "selected" : ""}>${r}%</option>`).join("")}</select></td>
        <td class="num" id="lt${i}"></td>
        <td>${lock ? "" : `<button class="btn btn-outline btn-sm" data-del="${i}" type="button" aria-label="Remove line">✕</button>`}</td>
      </tr>`).join("");
    if (focusLast) { const inp = $("lineRows").querySelector(`[data-i="${lines.length - 1}"][data-k="desc"]`); if (inp) { inp.focus(); inp.select(); } }
    updateTotals();
  }
  function onLineInput(e) {
    const t = e.target, i = Number(t.dataset.i), k = t.dataset.k;
    if (!k || !lines[i]) return;
    lines[i][k] = k === "desc" || k === "hsn" ? t.value : rupeesNum(t.value);
    updateTotals();
  }

  // Same maths as the server (billing.ts computeInvoice), for the live preview.
  function calc() {
    const inclusive = source.type === "order" || settings.prices_include_gst === "1";
    const inter = (($("cGstin").value.trim().toUpperCase().slice(0, 2)) || $("cState").value) !== shopState();
    let taxable = 0, cgst = 0, sgst = 0, igst = 0, exact = 0;
    const per = lines.map(l => {
      const gross = Math.max(0, Math.round(rupeesNum(l.unitRupees) * 100) * Math.floor(rupeesNum(l.qty)) - Math.round(rupeesNum(l.discountRupees) * 100));
      const r = Number(l.gstRate);
      let tx, tax;
      if (inclusive) { tx = Math.round(gross * 100 / (100 + r)); tax = gross - tx; } else { tx = gross; tax = Math.round(gross * r / 100); }
      const c = inter ? 0 : Math.floor(tax / 2), s = inter ? 0 : tax - c, ig = inter ? tax : 0;
      taxable += tx; cgst += c; sgst += s; igst += ig; exact += tx + tax;
      return tx + tax;
    });
    const grand = Math.round(exact / 100) * 100;
    return { per, taxable, cgst, sgst, igst, round: grand - exact, grand, inter };
  }
  function updateTotals() {
    const t = calc();
    t.per.forEach((v, i) => { const c = $("lt" + i); if (c) c.textContent = money(v); });
    $("liveTotals").innerHTML = `
      <dt>Taxable value</dt><dd>₹${money(t.taxable)}</dd>
      ${t.inter ? `<dt>IGST</dt><dd>₹${money(t.igst)}</dd>` : `<dt>CGST</dt><dd>₹${money(t.cgst)}</dd><dt>SGST</dt><dd>₹${money(t.sgst)}</dd>`}
      <dt>Round off</dt><dd>₹${money(t.round)}</dd>
      <dt class="grand">Total</dt><dd class="grand">₹${money(t.grand)}</dd>`;
  }

  function resetBill() {
    source = { type: "counter", refId: "" };
    lines = [];
    ["cName", "cPhone", "cGstin", "cAddress", "billNotes"].forEach(id => { $(id).value = ""; $(id).readOnly = false; });
    $("cState").value = shopState();
    $("payMode").value = "cash";
    $("billTitle").textContent = "New counter bill";
    $("billSource").textContent = "";
    $("newCounterBtn").classList.add("hidden");
    $("addRow").classList.remove("hidden");
    say($("billMsg"), "");
    renderLines();
  }

  async function startFromUrl() {
    const q = new URLSearchParams(location.search);
    const type = q.get("order") ? "order" : q.get("repair") ? "repair" : "";
    const id = (q.get("order") || q.get("repair") || "").toUpperCase();
    resetBill();
    showTab("newBill");
    if (!type) return;
    if (!/^[A-Z0-9-]{4,32}$/.test(id)) { say($("billMsg"), "That link has an invalid ID."); return; }
    try {
      const d = await api(`/admin/invoices/source?type=${type}&id=${encodeURIComponent(id)}`);
      if (d.existing) { await openInvoice(d.existing); return; }
      source = { type, refId: id };
      lines = d.lines.map(l => ({ ...l, stock: null }));
      $("cName").value = d.customer.name || "";
      $("cPhone").value = d.customer.phone || "";
      $("cAddress").value = d.customer.address || "";
      $("cState").value = d.customer.stateCode || shopState();
      $("payMode").value = d.paymentMode || "cash";
      $("newCounterBtn").classList.remove("hidden");
      if (type === "order") {
        $("billTitle").textContent = "Invoice for online order " + id;
        $("billSource").textContent = "Items and prices come from the order and can't be changed. You can set HSN, GST rate and the buyer's GSTIN.";
        ["cName", "cPhone", "cAddress"].forEach(f => { $(f).readOnly = true; });
        $("addRow").classList.add("hidden");
      } else {
        $("billTitle").textContent = "Bill for repair " + id;
        $("billSource").textContent = `${d.repair.device} · ${d.repair.status}. Enter the service charge and add any parts used (stock goes down).`;
      }
      renderLines();
    } catch (e) { say($("billMsg"), e.message); }
  }

  async function saveBill() {
    say($("billMsg"), "");
    if (!lines.length) { say($("billMsg"), "Add at least one item."); return; }
    const btn = $("saveBillBtn");
    btn.disabled = true;
    try {
      const body = {
        type: source.type, refId: source.refId, paymentMode: $("payMode").value, notes: $("billNotes").value.trim(),
        customer: { name: $("cName").value.trim(), phone: $("cPhone").value.trim(), gstin: $("cGstin").value.trim().toUpperCase(),
          address: $("cAddress").value.trim(), stateCode: $("cState").value },
        lines: lines.map(l => ({ productId: l.productId || undefined, desc: String(l.desc).trim(), hsn: String(l.hsn).trim(),
          qty: Math.floor(rupeesNum(l.qty)), unitRupees: rupeesNum(l.unitRupees), discountRupees: rupeesNum(l.discountRupees), gstRate: Number(l.gstRate) })),
      };
      const d = await api("/admin/invoices/create", { method: "POST", body: JSON.stringify(body) });
      history.replaceState(null, "", location.pathname);
      await loadProducts();
      await openInvoice(d.id, true);
      resetBill();
    } catch (e) {
      say($("billMsg"), e.message);
      if (e.data && e.data.invoiceId) await openInvoice(e.data.invoiceId);
    } finally { btn.disabled = false; }
  }

  // ===== Bills list =====
  function monthStart() { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); }
  const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  async function loadBills() {
    if (!$("fFrom").value) $("fFrom").value = ymd(monthStart());
    if (!$("fTo").value) $("fTo").value = ymd(new Date());
    say($("listMsg"), "");
    try {
      const d = await api(`/admin/invoices/list?from=${$("fFrom").value}&to=${$("fTo").value}`);
      lastList = d.invoices;
      const s = d.summary;
      $("billStats").innerHTML = `
        <div class="stat"><b>${esc(s.count)}</b><span>Bills${s.cancelled ? ` (+${esc(s.cancelled)} cancelled)` : ""}</span></div>
        <div class="stat"><b>₹${money(s.taxablePaise)}</b><span>Taxable value</span></div>
        <div class="stat"><b>₹${money(s.cgstPaise)}</b><span>CGST</span></div>
        <div class="stat"><b>₹${money(s.sgstPaise)}</b><span>SGST</span></div>
        <div class="stat"><b>₹${money(s.igstPaise)}</b><span>IGST</span></div>
        <div class="stat"><b>₹${money(s.grandPaise)}</b><span>Total billed</span></div>
        <div class="stat"><b>₹${money(s.creditDuePaise)}</b><span>Credit not yet paid</span></div>`;
      renderBills();
    } catch (e) { say($("listMsg"), e.message); }
  }
  function renderBills() {
    const q = $("fSearch").value.trim().toLowerCase();
    const rows = lastList.filter(b => !q || [b.id, b.customer, b.customerGstin, b.refId].join(" ").toLowerCase().includes(q));
    $("billRows").innerHTML = rows.length ? rows.map(b => `
      <tr>
        <td><b>${esc(b.id)}</b></td>
        <td>${esc(dateIN(b.created))}<br><small class="muted">${esc(timeIN(b.created))}</small></td>
        <td>${esc(b.customer)}${b.customerGstin ? `<br><small class="muted">${esc(b.customerGstin)}</small>` : ""}</td>
        <td>${esc(TYPE[b.type] || b.type)}${b.refId ? `<br><small class="muted">${esc(b.refId)}</small>` : ""}</td>
        <td>${esc(PAY[b.paymentMode] || b.paymentMode)}${b.paymentMode === "credit" ? (b.settledMode ? `<br><small class="muted">Paid ${esc(dateIN(b.settledAt))} · ${esc(PAY[b.settledMode] || b.settledMode)}</small>` : `<br><span class="pill due">Due</span>`) : ""}</td>
        <td class="num">${money(b.taxablePaise)}</td>
        <td class="num">${money(b.cgstPaise + b.sgstPaise + b.igstPaise)}</td>
        <td class="num"><b>${money(b.grandPaise)}</b></td>
        <td><span class="pill ${esc(b.status)}">${b.status === "issued" ? "Issued" : "Cancelled"}</span></td>
        <td class="actions"><button class="btn btn-outline btn-sm" data-view="${esc(b.id)}" type="button">View / print</button>
          ${b.status === "issued" && b.paymentMode === "credit" && !b.settledMode ? `<button class="btn btn-primary btn-sm" data-settle="${esc(b.id)}" type="button">Mark paid</button>` : ""}
          ${b.status === "issued" ? `<button class="btn btn-danger btn-sm" data-cancel="${esc(b.id)}" type="button">Cancel</button>` : ""}</td>
      </tr>`).join("") : `<tr><td colspan="10" class="empty">No bills in this period.</td></tr>`;
  }
  async function cancelBill(id) {
    const reason = prompt(`Cancel bill ${id}?\nThe bill number stays used (GST rules) and any stock on it goes back.\n\nReason:`);
    if (reason === null) return;
    try {
      await api("/admin/invoices/cancel", { method: "POST", body: JSON.stringify({ id, reason }) });
      await loadProducts();
      loadBills();
    } catch (e) { say($("listMsg"), e.message); }
  }
  async function settleBill(id) {
    const ans = prompt(`Bill ${id} has been paid?\nType how: cash, upi, card or bank`, "cash");
    if (ans === null) return;
    try {
      await api("/admin/invoices/settle", { method: "POST", body: JSON.stringify({ id, mode: ans.trim().toLowerCase() }) });
      loadBills();
    } catch (e) { say($("listMsg"), e.message); }
  }
  function csvCell(v) { let t = String(v ?? ""); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; }
  function downloadCsv() {
    const head = ["Bill no", "Date", "Customer", "Customer GSTIN", "Type", "Order/Repair", "Paid by", "Status", "Taxable", "CGST", "SGST", "IGST", "Round off", "Total"];
    const rows = lastList.map(b => [b.id, dateIN(b.created), b.customer, b.customerGstin, TYPE[b.type] || b.type, b.refId, PAY[b.paymentMode] || b.paymentMode,
      b.status, (b.taxablePaise / 100).toFixed(2), (b.cgstPaise / 100).toFixed(2), (b.sgstPaise / 100).toFixed(2), (b.igstPaise / 100).toFixed(2),
      (b.roundOffPaise / 100).toFixed(2), (b.grandPaise / 100).toFixed(2)]);
    const csv = [head, ...rows].map(r => r.map(csvCell).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" }));
    a.download = `KB-bills-${$("fFrom").value}-to-${$("fTo").value}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ===== View & print =====
  function paper() { return $("paper").value; }
  async function openInvoice(id, autoPrint) {
    try {
      currentInvoice = await api("/admin/invoices/get?id=" + encodeURIComponent(id));
      renderInvoice();
      showTab("viewBox");
      if (autoPrint) setTimeout(() => window.print(), 300);
    } catch (e) { say($("billMsg"), e.message); say($("listMsg"), e.message); }
  }
  function renderInvoice() {
    const area = $("printArea");
    area.className = paper();
    area.innerHTML = paper() === "a4" ? a4(currentInvoice) : thermal(currentInvoice);
  }
  const a4 = v => window.KBInvoice.a4(v);
  const thermal = v => window.KBInvoice.thermal(v);

  // ===== Events =====
  document.querySelectorAll(".tab").forEach(b => b.addEventListener("click", () => showTab(b.dataset.tab)));
  $("addProductBtn").addEventListener("click", addProduct);
  $("productSearch").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); addProduct(); } });
  $("addServiceBtn").addEventListener("click", addService);
  $("addOtherBtn").addEventListener("click", addOther);
  $("lineRows").addEventListener("input", onLineInput);
  $("lineRows").addEventListener("change", onLineInput);
  $("lineRows").addEventListener("click", e => {
    const i = e.target.dataset && e.target.dataset.del;
    if (i !== undefined) { lines.splice(Number(i), 1); renderLines(); }
  });
  ["cGstin", "cState"].forEach(id => $(id).addEventListener("input", updateTotals));
  $("cState").addEventListener("change", updateTotals);
  $("saveBillBtn").addEventListener("click", saveBill);
  $("newCounterBtn").addEventListener("click", () => { history.replaceState(null, "", location.pathname); resetBill(); });
  $("saveSettingsBtn").addEventListener("click", saveSettings);
  $("loadBillsBtn").addEventListener("click", loadBills);
  $("fSearch").addEventListener("input", renderBills);
  $("csvBtn").addEventListener("click", downloadCsv);
  $("billRows").addEventListener("click", e => {
    const d = e.target.dataset || {};
    if (d.view) openInvoice(d.view);
    else if (d.cancel) cancelBill(d.cancel);
    else if (d.settle) settleBill(d.settle);
  });
  $("backBtn").addEventListener("click", () => showTab("billsBox"));
  try { const p = localStorage.getItem("kbPaper"); if (p) $("paper").value = p; } catch (e) { /* ignore */ }
  $("paper").addEventListener("change", () => { try { localStorage.setItem("kbPaper", paper()); } catch (e) { /* ignore */ } renderInvoice(); });
  $("printBtn").addEventListener("click", () => window.print());
  start();
})();
