// Refuse to run inside another site's frame (clickjacking protection).
if (window.top !== window.self) { document.documentElement.style.display = "none"; throw new Error("Framed"); }
(function () {
  // ===== CONFIG =====
  // Works on any address the Worker serves (workers.dev now, your own domain later).
  // Only the GitHub Pages copy needs to call the Worker by its full address.
  const API_BASE = location.hostname.endsWith("github.io") ? "https://kb-computers-api.nramsingh93.workers.dev" : location.origin;
  let WA_NUMBER = "919843162978"; // replaced by the number in Shop settings
  const CART_KEY = "kb_visit_list_v2";
  const OLD_CART_KEY = "kb_cart_local_v1";
  const MAX_QTY = 99;
  const LOW_STOCK = 3;
  const DELIVERY_FEE = 100;
  const FREE_DELIVERY_ABOVE = 5000;
  // Home delivery anywhere in Tamil Nadu (PIN 600000–643999).
  const TN_PIN = /^6(0\d|1\d|2\d|3\d|4[0-3])\d{3}$/;
  const STATUS_TEXT = {
    created: "Payment pending",
    awaiting_payment: "Awaiting UPI payment",
    paid: "Paid · being prepared",
    paid_stock_issue: "Paid · our team will contact you",
    placed: "Order placed",
    packed: "Packed · ready to ship",
    shipped: "Shipped with courier",
    ready: "Ready for pickup / out for delivery",
    delivered: "Delivered",
    cancelled: "Cancelled",
  };
  const STEP_LABELS = ["Order placed", "Packed", "Shipped / Ready", "Delivered"];
  const STEP_INDEX = { created: -1, awaiting_payment: -1, paid: 0, paid_stock_issue: 0, placed: 0, packed: 1, shipped: 2, ready: 2, delivered: 3, cancelled: -1 };

  // ===== Helpers =====
  const $ = id => document.getElementById(id);
  const money = n => "₹" + Number(n || 0).toLocaleString("en-IN");
  const cleanText = (v, max = 1000) => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max);
  const cleanPhone = v => String(v ?? "").replace(/\D/g, "").slice(-10);
  const validMobile = p => /^[6-9]\d{9}$/.test(p);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let toastTimer;
  function toast(msg) {
    const t = $("toast");
    t.textContent = msg; t.classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("on"), 2200);
  }
  const ICONS = ["💻", "🖥️", "🖨️", "💾", "🧠", "⚙️", "🎮", "📡", "🔋", "🔌", "⌨️", "🖱️"];
  const iconFor = p => (p.icon && /\p{Extended_Pictographic}/u.test(p.icon)) ? p.icon : ICONS[Math.abs(hash(p.id)) % ICONS.length];
  function hash(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return h; }

  // ===== Cart (private, browser only) =====
  function readCart() {
    try {
      let raw = localStorage.getItem(CART_KEY);
      if (!raw) {
        const old = localStorage.getItem(OLD_CART_KEY);
        if (old) { localStorage.setItem(CART_KEY, old); localStorage.removeItem(OLD_CART_KEY); raw = old; }
      }
      const list = JSON.parse(raw || "[]");
      if (!Array.isArray(list)) return [];
      // Only keep well-formed lines; quantities and prices must be plain numbers.
      return list
        .filter(l => l && typeof l.id === "string" && typeof l.name === "string")
        .map(l => ({ id: l.id.slice(0, 40), name: l.name.slice(0, 100), price: Math.max(0, Number(l.price) || 0), qty: Math.min(MAX_QTY, Math.max(1, Math.floor(Number(l.qty) || 1))) }));
    } catch (e) { return []; }
  }
  let cart = readCart();
  function saveCart() {
    try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch (e) { /* storage blocked */ }
    renderCartCount();
    renderDrawer();
    renderProducts();
  }

  // ===== Products =====
  let products = [];
  let stockFilter = "all";
  let catFilter = "";
  async function loadProducts() {
    $("productStatus").innerHTML = "";
    try {
      const res = await fetch(API_BASE + "/products");
      if (!res.ok) throw new Error("HTTP " + res.status);
      products = await res.json();
      renderCategories();
      renderProducts();
      renderStats();
      openProductFromLink();
    } catch (e) {
      $("productGrid").innerHTML = "";
      $("productStatus").innerHTML = '<div class="notice">Live stock could not be loaded right now. Please WhatsApp us for availability.</div>';
    }
    renderDrawer();
  }
  const stockClass = n => n <= 0 ? "out" : n <= LOW_STOCK ? "low" : "in";
  const stockText = n => n <= 0 ? "Out of stock" : n <= LOW_STOCK ? `Only ${n} left` : `In stock (${n})`;

  // Home page "Top deals": biggest discounts first, then popular in-stock items.
  function renderStats() {
    const box = $("dealsGrid");
    if (!box) return;
    const inStock = products.filter(p => p.stock > 0);
    const deals = inStock.filter(p => offPct(p) >= 1).sort((a, b) => offPct(b) - offPct(a));
    const rest = inStock.filter(p => offPct(p) < 1).sort((a, b) => (b.tag ? 1 : 0) - (a.tag ? 1 : 0));
    const pick = [...deals, ...rest].slice(0, 4);
    $("dealsTitle").textContent = deals.length ? "Top deals" : "Popular picks";
    box.innerHTML = pick.length ? pick.map(p => `
      <article class="deal">
        ${offPct(p) >= 1 ? `<span class="deal-off">${offPct(p)}% off</span>` : ""}
        <button class="view-btn" type="button" data-view="${esc(p.id)}" aria-label="View details of ${esc(p.name)}">
          <div class="deal-art">${p.image ? `<img src="${esc(API_BASE + p.image)}" alt="" loading="lazy" decoding="async">` : `<span>${esc(iconFor(p))}</span>`}</div>
          <div class="deal-name">${esc(p.name)}</div>
        </button>
        <div class="deal-price">${money(p.price)}${p.mrp > p.price ? ` <s class="mrp">${money(p.mrp)}</s>` : ""}</div>
        <button class="btn btn-primary btn-sm btn-block" type="button" data-add="${esc(p.id)}">Add to cart</button>
      </article>`).join("") : `<p class="muted">New stock coming soon.</p>`;
  }

  // ===== Category groups (menu bar, banner and "Shop by category") =====
  // A product belongs to a group by its category, or, until categories are set, by words in its name.
  const GROUPS = {
    laptops: { label: "Laptops", cats: ["Laptops"], words: ["laptop", "notebook", "macbook", "chromebook"] },
    desktops: { label: "Desktops", cats: ["Desktops"], words: ["desktop", "all-in-one", "all in one", "mini pc", "pc"] },
    monitors: { label: "Monitors", cats: ["Monitors"], words: ["monitor", "display"] },
    components: { label: "Components", cats: ["Processors", "Motherboards", "RAM", "Graphics Cards", "Power Supply", "Cabinets"],
      words: ["ram", "ddr4", "ddr5", "ddr3", "processor", "cpu", "ryzen", "intel", "motherboard", "graphics", "gpu", "rtx", "power supply", "smps", "psu", "cabinet"] },
    storage: { label: "Storage", cats: ["Storage"], words: ["ssd", "hdd", "hard disk", "harddisk", "nvme", "pendrive", "pen drive", "memory card", "sd card"] },
    accessories: { label: "Accessories", cats: ["Keyboards & Mice", "Audio", "Accessories", "Printers", "Software"],
      words: ["keyboard", "mouse", "headphone", "headset", "speaker", "webcam", "cable", "adapter", "charger", "earphone",
        "printer", "ink", "toner", "cartridge", "scanner", "ups", "pendrive"] },
    networking: { label: "Networking", cats: ["Networking"], words: ["router", "wifi", "wi-fi", "switch", "lan", "modem", "access point"] },
  };
  let groupFilter = "";
  const inGroup = (p, g) => {
    const def = GROUPS[g];
    if (!def) return true;
    if (p.category && p.category !== "Other") return def.cats.includes(p.category);
    const name = " " + String(p.name || "").toLowerCase() + " ";
    return def.words.some(w => new RegExp("[^a-z0-9]" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "[^a-z0-9]").test(name));
  };
  function setGroup(g) {
    groupFilter = GROUPS[g] ? g : "";
    catFilter = "";
    document.querySelectorAll("#catChips .cat-chip").forEach(x => x.classList.toggle("on", x.dataset.cat === ""));
    $("groupPill").classList.toggle("hidden", !groupFilter);
    $("groupName").textContent = groupFilter ? GROUPS[groupFilter].label : "";
    document.querySelectorAll(".catbar [data-group]").forEach(a => a.classList.toggle("on", a.dataset.group === groupFilter && !!groupFilter));
    resetPaging();
  }

  const PAGE_SIZE = 24;
  let visibleCount = PAGE_SIZE;
  function resetPaging() { visibleCount = PAGE_SIZE; renderProducts(); }

  function renderProducts() {
    if (!products.length) return;
    const q = $("searchBox").value.trim().toLowerCase();
    const list = products.filter(p => {
      const text = [p.name, p.id, p.tag, p.brand, p.category, p.description].map(v => String(v || "").toLowerCase()).join(" ");
      if (q && !q.split(/\s+/).every(w => text.includes(w))) return false;
      if (catFilter && (p.category || "Other") !== catFilter) return false;
      if (groupFilter && !inGroup(p, groupFilter)) return false;
      if (stockFilter === "in" && p.stock <= 0) return false;
      if (stockFilter === "low" && (p.stock <= 0 || p.stock > LOW_STOCK)) return false;
      return true;
    });
    const sort = $("sortBy").value;
    const cmp = {
      rec: (a, b) => (b.stock > 0) - (a.stock > 0),
      low: (a, b) => a.price - b.price,
      high: (a, b) => b.price - a.price,
      off: (a, b) => offPct(b) - offPct(a),
      name: (a, b) => a.name.localeCompare(b.name),
    }[sort];
    if (cmp) list.sort(cmp);
    if (!list.length) {
      $("productStatus").innerHTML = "";
      $("productGrid").innerHTML = '<div class="empty">No products match your search.</div>';
      return;
    }
    const shown = list.slice(0, visibleCount);
    const remaining = list.length - shown.length;
    $("productStatus").innerHTML = `<div class="grid-count">Showing ${shown.length} of ${list.length} products</div>`;
    const more = remaining > 0
      ? `<div class="more-wrap"><button class="btn btn-outline" data-more="1">Show ${Math.min(PAGE_SIZE, remaining)} more (${remaining} left)</button></div>`
      : "";
    $("productGrid").innerHTML = shown.map(p => {
      const inCart = cart.find(l => l.id === p.id);
      const canAdd = p.stock > 0 && (!inCart || inCart.qty < p.stock);
      const btn = p.stock <= 0
        ? `<button class="btn btn-outline" data-notify="${esc(p.id)}">🔔 Notify me</button>`
        : `<button class="btn btn-primary" data-add="${esc(p.id)}" ${canAdd ? "" : "disabled"}>${inCart ? "Add one more" : "Add to cart"}</button>`;
      return `
        <div class="product">
          ${p.tag ? `<span class="badge-tag">${esc(p.tag)}</span>` : ""}
          ${offPct(p) >= 1 ? `<span class="badge-off">${offPct(p)}% off</span>` : ""}
          <button class="view-btn" type="button" data-view="${esc(p.id)}" aria-label="View details of ${esc(p.name)}">
          ${p.image
            ? `<div class="art has-photo"><img src="${esc(API_BASE + p.image)}" alt="${esc(p.name)}" loading="lazy" decoding="async"></div>`
            : `<div class="art">${esc(iconFor(p))}</div>`}
          ${p.brand ? `<div class="pbrand">${esc(p.brand)}</div>` : ""}
          <div class="pname">${esc(p.name)}</div>
          </button>
          <div class="price-row"><span class="price">${money(p.price)}${p.mrp > p.price ? ` <s class="mrp">${money(p.mrp)}</s>` : ""}</span><span class="stock ${stockClass(p.stock)}">${stockText(p.stock)}</span></div>
          ${btn}
        </div>`;
    }).join("") + more;
  }

  const offPct = p => (p.mrp > p.price && p.price > 0 ? Math.round(((p.mrp - p.price) / p.mrp) * 100) : 0);

  // ===== Categories =====
  function renderCategories() {
    const counts = {};
    for (const p of products) { const c = p.category || "Other"; counts[c] = (counts[c] || 0) + 1; }
    const cats = Object.keys(counts);
    // Only worth showing once products are sorted into at least two categories.
    if (cats.length < 2) { $("catChips").classList.add("hidden"); catFilter = ""; return; }
    cats.sort((a, b) => (a === "Other") - (b === "Other") || counts[b] - counts[a] || a.localeCompare(b));
    if (catFilter && !counts[catFilter]) catFilter = "";
    $("catChips").innerHTML = [["", "All", products.length], ...cats.map(c => [c, c, counts[c]])]
      .map(([v, label, n]) => `<button type="button" class="cat-chip${v === catFilter ? " on" : ""}" data-cat="${esc(v)}">${esc(label)} <span>${n}</span></button>`)
      .join("");
    $("catChips").classList.remove("hidden");
  }

  // ===== Product details =====
  const productLink = id => location.origin + location.pathname + "?p=" + encodeURIComponent(id);
  let viewing = "";
  function openProduct(id) {
    const p = products.find(x => x.id === id);
    if (!p) return;
    viewing = id;
    const inCart = cart.find(l => l.id === p.id);
    const canAdd = p.stock > 0 && (!inCart || inCart.qty < p.stock);
    const specs = String(p.specs || "").split("\n").filter(Boolean).map(line => {
      const i = line.indexOf(":");
      return i > 0 ? [line.slice(0, i).trim(), line.slice(i + 1).trim()] : ["", line.trim()];
    });
    $("pdBody").innerHTML = `
      <div class="pd-top">
        <div class="pd-gallery">
          <div class="pd-art">${p.image
            ? `<img id="pdMain" src="${esc(API_BASE + p.image)}" alt="${esc(p.name)}">`
            : (p.photos && p.photos.length ? `<img id="pdMain" src="${esc(API_BASE + p.photos[0].url)}" alt="${esc(p.name)}">` : `<span>${esc(iconFor(p))}</span>`)}</div>
          ${p.photos && p.photos.length > 1 ? `<div class="pd-thumbs">${p.photos.map((ph, i) =>
            `<button type="button" class="pd-thumb${i === 0 ? " on" : ""}" data-thumb="${esc(API_BASE + ph.url)}" aria-label="Photo ${i + 1}"><img src="${esc(API_BASE + ph.url)}" alt="" loading="lazy"></button>`).join("")}</div>` : ""}
        </div>
        <div class="pd-info">
          <div class="pd-meta">${[p.brand, p.category].filter(Boolean).map(esc).join(" · ")}</div>
          <h3 id="pdName">${esc(p.name)}</h3>
          <div class="pd-price">${money(p.price)}
            ${p.mrp > p.price ? `<s class="mrp">MRP ${money(p.mrp)}</s> <span class="save">Save ${money(p.mrp - p.price)} (${offPct(p)}% off)</span>` : ""}</div>
          <div class="muted pd-gst">Price includes GST · GST bill provided</div>
          <div class="stock ${stockClass(p.stock)}">${stockText(p.stock)}</div>
          ${p.warranty ? `<div class="pd-warranty">🛡️ ${esc(p.warranty)}</div>` : ""}
          <div class="pd-actions">
            ${p.stock > 0
              ? `<button class="btn btn-primary" type="button" data-add="${esc(p.id)}" ${canAdd ? "" : "disabled"}>${inCart ? "Add one more" : "Add to cart"}</button>`
              : `<button class="btn btn-primary" type="button" data-notify="${esc(p.id)}">🔔 Notify me when available</button>`}
            <button class="btn btn-outline" type="button" id="pdShare">Share</button>
          </div>
        </div>
      </div>
      ${p.description ? `<div class="pd-sec"><h4>About this product</h4>${String(p.description).split("\n").map(l => `<p>${esc(l)}</p>`).join("")}</div>` : ""}
      ${specs.length ? `<div class="pd-sec"><h4>Specifications</h4><table class="pd-specs">${specs.map(([k, v]) => `<tr>${k ? `<th>${esc(k)}</th><td>${esc(v)}</td>` : `<td colspan="2">${esc(v)}</td>`}</tr>`).join("")}</table></div>` : ""}
      <div class="pd-sec muted pd-help">Questions about this item? <a class="wa-link" href="https://wa.me/${esc(WA_NUMBER)}?text=${encodeURIComponent("Hi, I have a question about " + p.name + " (" + p.id + ")")}" target="_blank" rel="noopener">Ask us on WhatsApp</a></div>`;
    $("pdShare").addEventListener("click", () => shareProduct(p));
    $("pdBody").querySelectorAll("[data-thumb]").forEach(b => b.addEventListener("click", () => {
      $("pdMain").src = b.dataset.thumb;
      $("pdBody").querySelectorAll(".pd-thumb").forEach(x => x.classList.toggle("on", x === b));
    }));
    try { history.replaceState(null, "", "?p=" + encodeURIComponent(id) + location.hash); } catch (e) { /* ignore */ }
    openModal("productModal");
  }
  function closeProduct() {
    viewing = "";
    closeModal("productModal");
    if (new URLSearchParams(location.search).has("p")) {
      try { history.replaceState(null, "", location.pathname + location.hash); } catch (e) { /* ignore */ }
    }
  }
  async function shareProduct(p) {
    const url = productLink(p.id);
    const text = `${p.name} – ${money(p.price)} at KB Computers`;
    if (navigator.share) {
      try { await navigator.share({ title: p.name, text, url }); return; } catch (e) { if (e && e.name === "AbortError") return; }
    }
    window.open("https://wa.me/?text=" + encodeURIComponent(text + "\n" + url), "_blank", "noopener,noreferrer");
  }
  function openProductFromLink() {
    const id = new URLSearchParams(location.search).get("p");
    if (id && !viewing && products.some(x => x.id === id)) {
      $("products").scrollIntoView();
      openProduct(id);
    }
  }

  // ===== Notify me when back in stock =====
  let notifyFor = "";
  function openNotify(id) {
    const p = products.find(x => x.id === id);
    if (!p) return;
    notifyFor = id;
    if (viewing) closeProduct();
    $("nfProduct").textContent = p.name;
    $("nfMsg").textContent = "";
    $("nfMsg").classList.remove("ok-text");
    $("nfSend").disabled = false;
    try { const saved = JSON.parse(localStorage.getItem("kb_notify_me") || "{}"); $("nfName").value = $("nfName").value || saved.name || ""; $("nfPhone").value = $("nfPhone").value || saved.phone || ""; } catch (e) { /* ignore */ }
    openModal("notifyModal");
    ($("nfName").value ? $("nfPhone") : $("nfName")).focus();
  }
  async function sendNotify() {
    const name = $("nfName").value.trim(), phone = $("nfPhone").value.replace(/\D/g, "").slice(-10);
    if (name.length < 2) return ($("nfMsg").textContent = "Please enter your name.");
    if (!/^[6-9]\d{9}$/.test(phone)) return ($("nfMsg").textContent = "Enter a valid 10-digit mobile number.");
    $("nfSend").disabled = true;
    try {
      const r = await fetch(API_BASE + "/stock/notify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ productId: notifyFor, name, phone }) });
      const d = await r.json().catch(() => ({}));
      $("nfMsg").textContent = d.message || d.error || (r.ok ? "Done!" : "Could not save. Please try again.");
      $("nfMsg").classList.toggle("ok-text", r.ok);
      if (r.ok) { try { localStorage.setItem("kb_notify_me", JSON.stringify({ name, phone })); } catch (e) { /* ignore */ } }
      else $("nfSend").disabled = false;
      if (r.status === 409) loadProducts();
    } catch (e) {
      $("nfMsg").textContent = "Network error. Please try again.";
      $("nfSend").disabled = false;
    }
  }

  // ===== Order confirmation on WhatsApp =====
  let lastOrder = null; // { id, total, lines, name, method }
  function rememberOrder(orderId, total, payload) {
    saveDetails(payload);
    lastOrder = {
      id: orderId, total, name: payload ? payload.customer.name : "",
      method: payload ? payload.paymentMethod : "",
      delivery: payload ? payload.delivery : null,
      lines: cart.map(l => `${l.name} × ${l.qty}`),
    };
  }
  function sendOrderOnWhatsApp() {
    if (!lastOrder) return;
    const o = lastOrder;
    const pay = { online: "Paid online", upi: "UPI", cash: "Cash" }[o.method] || "";
    const where = o.delivery && o.delivery.type === "delivery" ? `Delivery to ${o.delivery.city} ${o.delivery.pin}` : "Pickup at shop";
    const text = [`Hi KB Computers, I placed order *${o.id}*.`, ...o.lines.map(l => "• " + l),
      o.total ? `Total: ${money(o.total)}${pay ? " (" + pay + ")" : ""}` : "", where, o.name ? `Name: ${o.name}` : ""].filter(Boolean).join("\n");
    window.open("https://wa.me/" + WA_NUMBER + "?text=" + encodeURIComponent(text), "_blank", "noopener,noreferrer");
  }

  // ===== Cart actions =====
  function addToCart(id) {
    const p = products.find(x => x.id === id);
    if (!p || p.stock <= 0) return;
    const line = cart.find(l => l.id === id);
    if (line) {
      if (line.qty >= p.stock) return toast("No more stock available");
      line.qty = Math.min(MAX_QTY, line.qty + 1);
    } else {
      cart.push({ id, name: p.name, price: p.price, qty: 1 });
    }
    saveCart();
    toast(`${p.name} added to cart`);
  }
  function changeQty(id, d) {
    const line = cart.find(l => l.id === id);
    const p = products.find(x => x.id === id);
    if (!line) return;
    const max = p ? Math.min(MAX_QTY, p.stock) : MAX_QTY;
    line.qty = Math.max(1, Math.min(max, line.qty + d));
    saveCart();
  }
  function removeLine(id) { cart = cart.filter(l => l.id !== id); saveCart(); }
  function clearCart() { cart = []; saveCart(); }
  const cartSubtotal = () => cart.reduce((s, l) => s + l.price * l.qty, 0);
  const cartCount = () => cart.reduce((s, l) => s + l.qty, 0);
  function renderCartCount() { $("cartCount").textContent = cartCount(); }

  function renderDrawer() {
    renderCartCount();
    const body = $("cartBody"), foot = $("cartFoot");
    if (!cart.length) {
      body.innerHTML = '<div class="empty-drawer"><div class="u23">🛒</div><p class="u24">Your cart is empty.</p><button class="btn btn-outline btn-sm" id="drawerBrowse">Browse the shop</button></div>';
      foot.innerHTML = "";
      return;
    }
    body.innerHTML = cart.map(l => `
      <div class="line">
        <div class="mini">${esc(iconFor(l))}</div>
        <div><b>${esc(l.name)}</b><div class="muted u25">${money(l.price)} each</div>
          <button class="btn btn-danger btn-sm u26" data-remove="${esc(l.id)}">Remove</button></div>
        <div class="qty"><button data-dec="${esc(l.id)}">−</button><span>${l.qty}</span><button data-inc="${esc(l.id)}">+</button></div>
      </div>`).join("");
    foot.innerHTML = `
      <div class="sum"><span>Items</span><span>${cartCount()}</span></div>
      <div class="sum"><span>Subtotal</span><span>${money(cartSubtotal())}</span></div>
      <p class="sec-note u27">Delivery fee is added at checkout.</p>
      <button class="btn btn-primary btn-block" id="checkoutBtn">Checkout</button>
      <button class="btn btn-wa btn-block" id="waBtn">Reserve on WhatsApp · pay at shop</button>`;
  }

  function openDrawer() { $("drawer").classList.add("on"); $("overlay").classList.add("on"); renderDrawer(); }
  function closeDrawer() { $("drawer").classList.remove("on"); $("overlay").classList.remove("on"); }
  function openModal(id) { $(id).classList.add("on"); $("overlay").classList.add("on"); }
  function closeModal(id) { $(id).classList.remove("on"); if (!$("drawer").classList.contains("on")) $("overlay").classList.remove("on"); }

  // ===== Checkout =====
  const selectedDelivery = () => document.querySelector('input[name="deliv"]:checked').value;
  const selectedPayment = () => document.querySelector('input[name="pay"]:checked').value;

  function feeFor(type, subtotal) {
    if (type !== "delivery") return 0;
    return subtotal >= FREE_DELIVERY_ABOVE ? 0 : DELIVERY_FEE;
  }

  function refreshCheckout() {
    const type = selectedDelivery();
    const sub = cartSubtotal();
    const fee = feeFor(type, sub);
    $("addrBlock").classList.toggle("on", type === "delivery");
    $("cashLabel").textContent = type === "delivery" ? "Cash on delivery" : "Pay at shop";
    $("cashNote").textContent = type === "delivery" ? "Pay the delivery person" : "Pay when you collect";
    $("delivNote").textContent = sub >= FREE_DELIVERY_ABOVE ? "Free on this order" : `₹${DELIVERY_FEE} · free above ${money(FREE_DELIVERY_ABOVE)}`;
    $("sumItems").textContent = cartCount();
    $("sumSub").textContent = money(sub);
    $("sumFee").textContent = fee === 0 ? "Free" : money(fee);
    // An applied offer is re-checked by the shop when the order is placed.
    const off = offer && offer.subtotal === sub ? offer.discount : 0;
    if (offer && offer.subtotal !== sub) recheckOffer();
    $("sumOfferRow").classList.toggle("hidden", !off);
    $("sumOfferLabel").textContent = off ? `Offer ${offer.code}` : "Offer";
    $("sumOffer").textContent = "−" + money(off);
    $("sumTotal").textContent = money(sub - off + fee);
  }

  // ===== Offer code =====
  let offer = null; // { code, discount, subtotal }
  function offerMsg(text, good) {
    $("coOfferMsg").textContent = text;
    $("coOfferMsg").classList.toggle("good", !!good);
  }
  async function applyOffer(codeArg) {
    const code = String(codeArg ?? $("coOffer").value).trim().toUpperCase();
    if (!code) { offer = null; offerMsg(""); refreshCheckout(); return; }
    $("coOfferBtn").disabled = true;
    try {
      const r = await fetch(API_BASE + "/offers/check", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, items: cart.map(l => ({ id: l.id, qty: l.qty })) }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { offer = null; offerMsg(d.error || "This offer code isn't valid"); }
      else { offer = { code: d.code, discount: d.discount, subtotal: d.subtotal }; $("coOffer").value = d.code; offerMsg(`Offer ${d.code} applied: you save ${money(d.discount)}`, true); }
    } catch (e) {
      offer = null; offerMsg("Network error. Please try again.");
    } finally {
      $("coOfferBtn").disabled = false;
      refreshCheckout();
    }
  }
  let recheckTimer;
  function recheckOffer() {
    const code = offer.code;
    offer = null;
    clearTimeout(recheckTimer);
    recheckTimer = setTimeout(() => applyOffer(code), 50);
  }

  // ===== Saved details (kept only on the customer's own phone/computer) =====
  const SAVED_KEY = "kb_checkout_details";
  const MAX_ADDR = 3;
  function loadSaved() {
    try {
      const d = JSON.parse(localStorage.getItem(SAVED_KEY) || "null");
      if (!d || typeof d !== "object") return null;
      return {
        name: cleanText(d.name, 80), phone: cleanText(d.phone, 14), email: cleanText(d.email, 120),
        addresses: (Array.isArray(d.addresses) ? d.addresses : []).slice(0, MAX_ADDR)
          .map(a => ({ address: cleanText(a && a.address, 300), city: cleanText(a && a.city, 40), pin: String((a && a.pin) || "").replace(/\D/g, "").slice(0, 6) }))
          .filter(a => a.address && a.city && a.pin),
      };
    } catch (e) { return null; }
  }
  function storeSaved(d) {
    try {
      if (d && (d.name || d.addresses.length)) localStorage.setItem(SAVED_KEY, JSON.stringify(d));
      else localStorage.removeItem(SAVED_KEY);
    } catch (e) { /* storage blocked */ }
  }
  function saveDetails(payload) {
    if (!$("coRemember").checked) { storeSaved(null); return; }
    const old = loadSaved() || { addresses: [] };
    const c = payload.customer, dv = payload.delivery;
    let addresses = old.addresses;
    if (dv && dv.type === "delivery") {
      const same = a => a.address.toLowerCase() === dv.address.toLowerCase() && a.pin === dv.pin;
      addresses = [{ address: dv.address, city: dv.city, pin: dv.pin }, ...addresses.filter(a => !same(a))].slice(0, MAX_ADDR);
    }
    storeSaved({ name: c.name, phone: c.phone, email: c.email || "", addresses });
  }
  function fillAddress(a) {
    $("coAddress").value = a ? a.address : "";
    $("coCity").value = a ? a.city : "";
    $("coPin").value = a ? a.pin : "";
  }
  function renderSaved(pick) {
    const d = loadSaved();
    const box = $("savedAddr");
    box.replaceChildren();
    $("coForget").classList.toggle("hidden", !d);
    const list = d ? d.addresses : [];
    box.classList.toggle("hidden", !list.length);
    if (!list.length) return;
    const title = document.createElement("div");
    title.className = "saved-title";
    title.textContent = "Deliver to a saved address";
    box.append(title);
    const choose = (k) => {
      box.querySelectorAll(".saved-card").forEach((c, j) => { c.classList.toggle("on", j === k); c.setAttribute("aria-checked", j === k ? "true" : "false"); });
      fillAddress(k < list.length ? list[k] : null);
      if (k === list.length) setTimeout(() => $("coAddress").focus(), 30);
    };
    list.forEach((a, k) => {
      const card = document.createElement("div");
      card.className = "saved-card";
      card.setAttribute("role", "radio");
      card.tabIndex = 0;
      const txt = document.createElement("span");
      txt.className = "saved-text";
      txt.textContent = `${a.address}, ${a.city} - ${a.pin}`;
      const del = document.createElement("button");
      del.type = "button";
      del.className = "saved-del";
      del.setAttribute("aria-label", "Remove this address");
      del.textContent = "✕";
      del.addEventListener("click", (e) => {
        e.stopPropagation();
        const cur = loadSaved();
        if (!cur) return;
        cur.addresses = cur.addresses.filter((_, j) => j !== k);
        storeSaved(cur);
        fillAddress(null);
        renderSaved(0);
      });
      card.append(txt, del);
      card.addEventListener("click", () => choose(k));
      card.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(k); } });
      box.append(card);
    });
    const add = document.createElement("div");
    add.className = "saved-card saved-new";
    add.setAttribute("role", "radio");
    add.tabIndex = 0;
    add.textContent = "+ Use a new address";
    add.addEventListener("click", () => choose(list.length));
    add.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(list.length); } });
    box.append(add);
    if (pick !== undefined) choose(Math.min(pick, list.length));
  }
  function prefillCheckout() {
    const d = loadSaved();
    if (!d) { renderSaved(); return; }
    if (!$("coName").value) $("coName").value = d.name;
    if (!$("coPhone").value) $("coPhone").value = d.phone;
    if (!$("coEmail").value) $("coEmail").value = d.email;
    // Pick the most recent address unless the customer already typed one.
    renderSaved($("coAddress").value ? undefined : 0);
    if (d.addresses.length) {
      const dl = document.querySelector('input[name="deliv"][value="delivery"]');
      if (dl && !dl.disabled) dl.checked = true;
    }
  }

  function openCheckout() {
    if (!cart.length) return;
    $("coError").textContent = "";
    prefillCheckout();
    refreshCheckout();
    closeDrawer();
    openModal("checkoutModal");
    setTimeout(() => { if (!$("coName").value) $("coName").focus(); }, 60);
  }

  // Validates the form and builds the payload. Returns null if invalid.
  function readCheckout() {
    const name = cleanText($("coName").value, 80);
    const phone = cleanPhone($("coPhone").value);
    const email = cleanText($("coEmail").value, 120);
    const type = selectedDelivery();
    const err = msg => { $("coError").textContent = msg; return null; };

    if (name.length < 2) return err("Please enter your name.");
    if (!validMobile(phone)) return err("Please enter a valid 10-digit mobile number starting with 6-9.");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return err("Please enter a valid email, or leave it empty.");

    let delivery = { type: "pickup" };
    if (type === "delivery") {
      const address = cleanText($("coAddress").value, 300);
      const city = cleanText($("coCity").value, 40);
      const pin = String($("coPin").value).replace(/\D/g, "");
      if (address.length < 10) return err("Please enter the full delivery address.");
      if (!/^[A-Za-z][A-Za-z .'-]{1,39}$/.test(city)) return err("Please enter your town or city.");
      if (!/^\d{6}$/.test(pin)) return err("Please enter a valid 6-digit PIN code.");
      if (!TN_PIN.test(pin)) return err("We deliver within Tamil Nadu only. Please check the PIN code.");
      delivery = { type: "delivery", address, city, pin };
    }

    $("coError").textContent = "";
    return {
      items: cart.map(l => ({ id: l.id, qty: l.qty })),
      customer: { name, phone, email },
      delivery,
      paymentMethod: ["online", "upi"].includes(selectedPayment()) ? selectedPayment() : "cash",
      ...(offer ? { couponCode: offer.code } : {}),
    };
  }

  async function placeOrder() {
    const payload = readCheckout();
    if (!payload) return;
    const btn = $("coPlace");
    btn.disabled = true;
    btn.textContent = "Placing order…";
    try {
      if (payload.paymentMethod === "online") await placeOnlineOrder(payload);
      else await placeCashOrder(payload);
    } catch (e) {
      $("coError").textContent = "Network error. Please check your connection and try again.";
    } finally {
      btn.disabled = false;
      btn.textContent = "Place order";
    }
  }

  async function placeCashOrder(payload) {
    const res = await fetch(API_BASE + "/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      $("coError").textContent = data.error || "Could not place the order.";
      await loadProducts();
      return;
    }
    rememberOrder(data.orderId, data.total, payload);
    if (payload.paymentMethod === "upi" && data.upi) {
      resetOffer();
      clearCart();
      closeModal("checkoutModal");
      loadProducts();
      showUpiPayment({ orderId: data.orderId, phone: payload.customer.phone, total: data.total, upi: data.upi });
      return;
    }
    finishOrder(data.orderId, data.message || "Your order is placed.");
  }

  // ===== Pay by UPI =====
  let upiCurrent = null; // { orderId, phone }

  function showUpiPayment({ orderId, phone, total, upi }) {
    // Only ever open a upi:// payment link that came from our own server.
    if (!/^upi:\/\/pay\?/.test(upi.link)) return;
    upiCurrent = { orderId, phone };
    $("upiAmount").textContent = money(total);
    $("upiOrderId").textContent = orderId;
    $("upiName").textContent = upi.name;
    $("upiId").textContent = upi.id;
    $("upiOpen").href = upi.link;
    $("upiUtr").value = "";
    $("upiMsg").textContent = "";
    $("upiMsg").className = "upi-msg";
    const box = $("upiQr");
    box.textContent = "";
    try { box.appendChild(window.KBQR.svg(upi.link, 220)); }
    catch (e) { box.textContent = "QR code unavailable. Use the button or UPI ID below."; }
    $("toPhone").value = "";
    $("toId").value = orderId;
    openModal("upiModal");
  }

  async function sendUtr() {
    if (!upiCurrent) return;
    const utr = String($("upiUtr").value).replace(/\s/g, "");
    const msg = $("upiMsg");
    if (!/^\d{12}$/.test(utr)) {
      msg.className = "upi-msg err";
      msg.textContent = "The UTR is the 12-digit number shown in your UPI app's payment details.";
      return;
    }
    const btn = $("upiUtrSend");
    btn.disabled = true;
    try {
      const res = await fetch(API_BASE + "/orders/upi-ref", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: upiCurrent.orderId, phone: upiCurrent.phone, utr }),
      });
      const data = await res.json().catch(() => ({}));
      msg.className = "upi-msg " + (res.ok ? "ok" : "err");
      msg.textContent = res.ok ? (data.message || "Thanks! We'll confirm your payment shortly.") : (data.error || "Could not save the reference. Please try again.");
    } catch (e) {
      msg.className = "upi-msg err";
      msg.textContent = "Network error. Please try again.";
    } finally {
      btn.disabled = false;
    }
  }

  async function copyUpiId() {
    const id = $("upiId").textContent;
    try { await navigator.clipboard.writeText(id); toast("UPI ID copied"); }
    catch (e) { toast("UPI ID: " + id); }
  }

  // Show only the payment options that are switched on.
  async function loadPaymentOptions() {
    try {
      const res = await fetch(API_BASE + "/payments/config");
      if (!res.ok) return;
      const cfg = await res.json();
      const onlineOpt = document.querySelector('input[name="pay"][value="online"]');
      $("upiOpt").classList.toggle("hidden", !cfg.upi);
      if (!cfg.online && onlineOpt) {
        onlineOpt.closest(".opt").classList.add("hidden");
        const fallback = document.querySelector(`input[name="pay"][value="${cfg.upi ? "upi" : "cash"}"]`);
        if (onlineOpt.checked && fallback) fallback.checked = true;
      }
    } catch (e) { /* keep the defaults */ }
  }

  let razorpayReady = null;
  function loadRazorpay() {
    if (window.Razorpay) return Promise.resolve();
    if (!razorpayReady) {
      razorpayReady = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = "https://checkout.razorpay.com/v1/checkout.js";
        s.onload = resolve;
        s.onerror = () => { razorpayReady = null; reject(new Error("checkout")); };
        document.head.appendChild(s);
      });
    }
    return razorpayReady;
  }

  async function placeOnlineOrder(payload) {
    const res = await fetch(API_BASE + "/payments/order", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      $("coError").textContent = data.error || "Could not start payment.";
      await loadProducts();
      return;
    }
    try {
      await loadRazorpay();
    } catch (e) {
      $("coError").textContent = "Could not load the payment window. Check your connection, or choose cash.";
      return;
    }
    rememberOrder(data.orderId, Number(data.amount) / 100, payload);
    const rzp = new window.Razorpay({
      key: data.keyId,
      amount: data.amount,
      currency: data.currency,
      name: "KB Computers",
      description: "Order " + data.orderId,
      order_id: data.rzpOrderId,
      prefill: { name: payload.customer.name, contact: payload.customer.phone, email: payload.customer.email || undefined },
      theme: { color: "#1d4ed8" },
      handler: resp => verifyPayment(resp, data.orderId),
      modal: { ondismiss: () => toast("Payment cancelled. Your cart is saved.") },
    });
    rzp.on("payment.failed", r => { $("coError").textContent = "Payment failed: " + (r?.error?.description || "please try again"); });
    closeModal("checkoutModal");
    rzp.open();
  }

  async function verifyPayment(resp, orderId) {
    try {
      const res = await fetch(API_BASE + "/payments/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ razorpay_order_id: resp.razorpay_order_id, razorpay_payment_id: resp.razorpay_payment_id, razorpay_signature: resp.razorpay_signature }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        clearCart();
        finishOrder(data.orderId || orderId, data.message || "Payment successful.");
      } else {
        alert((data.error || "We could not confirm the payment.") + `\n\nOrder ID: ${orderId}\nPayment ID: ${resp.razorpay_payment_id}\nPlease WhatsApp us with these IDs.`);
        await loadProducts();
      }
    } catch (e) {
      alert(`Network error while confirming payment.\nOrder ID: ${orderId}\nPayment ID: ${resp.razorpay_payment_id}\nPlease WhatsApp us with these IDs.`);
    }
  }

  function resetOffer() { offer = null; $("coOffer").value = ""; offerMsg(""); }
  function finishOrder(orderId, message) {
    resetOffer();
    clearCart();
    closeModal("checkoutModal");
    $("okText").textContent = message;
    $("okId").textContent = "Order ID: " + orderId;
    openModal("successModal");
    $("toPhone").value = "";
    $("toId").value = orderId;
    loadProducts();
  }

  // Reserve on WhatsApp (pay at shop) – reserves stock and opens WhatsApp.
  async function reserveOnWhatsApp() {
    if (!cart.length) return;
    const btn = $("waBtn");
    btn.disabled = true; btn.textContent = "Checking stock…";
    try {
      const res = await fetch(API_BASE + "/stock/reserve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: cart.map(l => ({ id: l.id, qty: l.qty })) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { alert(data.error || "Could not check stock. Please try again."); await loadProducts(); return; }
      const lines = ["KB Computers - Shop Visit Request", "", ...cart.map(l => `${l.name} x ${l.qty} = ${money(l.price * l.qty)}`), "", "Payment will be made at the shop."];
      const popup = window.open("https://wa.me/" + WA_NUMBER + "?text=" + encodeURIComponent(lines.join("\n")), "_blank", "noopener,noreferrer");
      if (popup) { clearCart(); toast("Items available · WhatsApp opened"); }
      else alert("WhatsApp could not open, so your cart was kept. Please allow pop-ups or contact us on WhatsApp.");
      await loadProducts();
    } catch (e) {
      alert("Network error. Please check your connection and try again.");
    } finally {
      const b = $("waBtn");
      if (b) { b.disabled = false; b.textContent = "Reserve on WhatsApp · pay at shop"; }
    }
  }

  // ===== Track order =====
  async function trackOrder(e) {
    e.preventDefault();
    const id = cleanText($("toId").value, 32).toUpperCase();
    const phone = cleanPhone($("toPhone").value);
    if (!id || !validMobile(phone)) return alert("Enter a valid order ID and 10-digit mobile number.");
    const out = $("toResult");
    out.style.display = "block";
    out.innerHTML = "Checking…";
    try {
      const res = await fetch(API_BASE + "/orders/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, phone }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { out.innerHTML = `<span class="u28">${esc(data.error || "No matching order found")}</span>`; return; }
      const items = (data.items || []).map(i => `<div class="sum"><span>${esc(i.name)} × ${i.qty}</span><span>${money(i.price * i.qty)}</span></div>`).join("");
      out.innerHTML = `
        <div><b>${esc(data.id)}</b> · ${data.deliveryType === "delivery" ? "Home delivery · " + esc(data.city) : "Pick up at shop"}</div>
        <div class="u24"><span class="status ${["paid", "placed", "packed", "shipped", "ready", "delivered"].includes(data.status) ? (data.status === "delivered" ? "st-C" : "st-R") : data.status === "created" ? "st-A" : "st-O"}">${esc(STATUS_TEXT[data.status] || data.status)}</span></div>
        ${!["created", "paid_stock_issue", "cancelled"].includes(data.status) ? `
        <div class="track-steps">
          ${STEP_LABELS.map((label, i) => {
            const done = i <= (STEP_INDEX[data.status] ?? -1);
            return `<div class="track-step${done ? " done" : ""}">
              <div class="track-bar"></div>${label}</div>`;
          }).join("")}
        </div>` : ""}
        ${data.consignmentNo ? `
        <div class="u29">
          <div><b>Courier:</b> ${esc(data.courier || "-")}</div>
          <div><b>Consignment no:</b> <span class="u30">${esc(data.consignmentNo)}</span></div>
        </div>` : ""}
        ${items}
        ${data.discount ? `<div class="sum offer-line"><span>Offer ${esc(data.couponCode)}</span><span>−${money(data.discount)}</span></div>` : ""}
        <div class="sum"><span>Delivery</span><span>${data.deliveryFee ? money(data.deliveryFee) : "Free"}</span></div>
        <div class="sum u31"><span>Total</span><span>${money(data.total)}</span></div>
        <div class="muted u32">${data.paymentMethod === "upi" ? (data.status === "awaiting_payment" ? "Paying by UPI" : "Paid by UPI") : data.paymentMethod === "online" ? "Paid online" : "Paid in cash"} · placed ${esc(new Date(data.created).toLocaleString("en-IN"))}</div>
        ${data.upi ? `<button class="btn btn-primary btn-block track-pay" id="trackPayUpi" type="button">Pay ${money(data.total)} by UPI</button>` : ""}`;
      if (data.hasBill) {
        out.insertAdjacentHTML("beforeend", `<button class="btn btn-outline btn-block track-bill" id="orderBillBtn" type="button">View / print GST bill</button>`);
        $("orderBillBtn").addEventListener("click", () => showBill("order", data.id, phone));
      }
      if (data.upi) {
        $("trackPayUpi").addEventListener("click", () =>
          showUpiPayment({ orderId: data.id, phone, total: data.total, upi: data.upi }));
      }
    } catch (err) {
      out.innerHTML = '<span class="u28">Network error. Please try again.</span>';
    }
  }

  // ===== Repairs =====
  async function createRepair(e) {
    e.preventDefault();
    const name = cleanText($("rName").value, 80);
    const phone = cleanPhone($("rPhone").value);
    const device = cleanText($("rDevice").value, 120);
    const problem = cleanText($("rProblem").value, 1000);
    const priority = $("rPriority").value === "Urgent" ? "Urgent" : "Normal";
    if (name.length < 2) return alert("Please enter your name.");
    if (!validMobile(phone)) return alert("Please enter a valid 10-digit mobile number starting with 6-9.");
    if (device.length < 2) return alert("Please enter the device.");
    if (problem.length < 3) return alert("Please describe the problem.");

    const btn = e.target.querySelector('button[type="submit"]');
    btn.disabled = true; btn.textContent = "Creating…";
    try {
      const res = await fetch(API_BASE + "/repairs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, phone, device, problem, priority }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return alert(data.error || "Could not create repair call.");
      const out = $("repairResult");
      out.style.display = "block";
      out.innerHTML = `<b>Repair call created</b><br>Call ID: <b>${esc(data.id)}</b><br><span class="muted">${esc(data.message || "")}</span>`;
      e.target.reset();
    } catch (err) {
      alert("Network error. Please try again.");
    } finally {
      btn.disabled = false; btn.textContent = "Create repair call";
    }
  }

  const STATUS_CLASS = { "Awaiting Accessories": "st-A", "In Progress": "st-P", "Ready for Pickup": "st-R", "Completed": "st-C", "Cancelled": "st-X" };
  async function trackRepair(e) {
    e.preventDefault();
    const id = cleanText($("tId").value, 32).toUpperCase();
    const phone = cleanPhone($("tPhone").value);
    if (!id || !validMobile(phone)) return alert("Enter a valid Call ID and 10-digit mobile number.");
    const out = $("trackResult");
    out.style.display = "block";
    out.innerHTML = "Checking…";
    try {
      const res = await fetch(API_BASE + "/repairs/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, phone }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { out.innerHTML = `<span class="u28">${esc(data.error || "No matching repair call found")}</span>`; return; }
      out.innerHTML = `
        <div><b>${esc(data.device)}</b> · ${esc(data.priority)} priority</div>
        <div class="u24"><span class="status ${STATUS_CLASS[data.status] || ""}">${esc(data.status)}</span></div>
        <div class="muted u32">Created: ${esc(new Date(data.created).toLocaleString("en-IN"))}</div>
        ${data.updated ? `<div class="muted u25">Last updated: ${esc(new Date(data.updated).toLocaleString("en-IN"))}</div>` : ""}
        ${data.hasBill ? `<button class="btn btn-outline btn-block track-bill" id="repairBillBtn" type="button">View / print bill</button>` : ""}`;
      if (data.hasBill) $("repairBillBtn").addEventListener("click", () => showBill("repair", id, phone));
    } catch (err) {
      out.innerHTML = '<span class="u28">Network error. Please try again.</span>';
    }
  }

  // ===== Town suggestions for home delivery (works on every phone browser) =====
  const TN_TOWNS = ["Ambasamudram", "Ambur", "Arakkonam", "Ariyalur", "Aruppukottai", "Attur", "Avadi", "Bodinayakanur", "Chengalpattu", "Chennai", "Cheranmahadevi", "Chidambaram", "Coimbatore", "Coonoor", "Cuddalore", "Cumbum", "Devakottai", "Dharapuram", "Dharmapuri", "Dindigul", "Erode", "Gobichettipalayam", "Gudiyatham", "Hosur", "Ilayangudi", "Kadayanallur", "Kallakurichi", "Kamuthi", "Kanchipuram", "Kanniyakumari", "Karaikal", "Karaikudi", "Karur", "Kodaikanal", "Kovilpatti", "Krishnagiri", "Kumarapalayam", "Kumbakonam", "Madurai", "Manapparai", "Mannargudi", "Mayiladuthurai", "Melur", "Mettupalayam", "Mettur", "Mudukulathur", "Nagapattinam", "Nagercoil", "Namakkal", "Neyveli", "Ooty", "Palani", "Paramakudi", "Perambalur", "Periyakulam", "Pollachi", "Pudukkottai", "Puliyankudi", "Rajapalayam", "Ramanathapuram", "Ranipet", "Salem", "Sankarankovil", "Sathyamangalam", "Sattur", "Sivaganga", "Sivakasi", "Sriperumbudur", "Srivilliputhur", "Tambaram", "Tenkasi", "Thanjavur", "Theni", "Thirumangalam", "Thiruvallur", "Thiruvarur", "Thoothukudi", "Tindivanam", "Tiruchendur", "Tiruchirappalli", "Tirunelveli", "Tiruppur", "Tiruvannamalai", "Udumalaipettai", "Usilampatti", "Valparai", "Vaniyambadi", "Vellore", "Villupuram", "Virudhunagar", "Vriddhachalam", "Watrap"];
  // Shown when the box is empty: towns near the shop first.
  const NEAR_TOWNS = ["Rajapalayam", "Sivakasi", "Srivilliputhur", "Virudhunagar", "Sattur", "Tenkasi", "Madurai", "Tirunelveli"];
  function showTowns() {
    const box = $("cityList"), input = $("coCity");
    const q = input.value.trim().toLowerCase();
    const list = (q ? TN_TOWNS.filter(t => t.toLowerCase().startsWith(q))
                     .concat(TN_TOWNS.filter(t => !t.toLowerCase().startsWith(q) && t.toLowerCase().includes(q)))
                   : NEAR_TOWNS).slice(0, 8);
    box.textContent = "";
    if (!list.length || (list.length === 1 && list[0].toLowerCase() === q)) { hideTowns(); return; }
    for (const t of list) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "city-opt";
      b.setAttribute("role", "option");
      b.textContent = t;
      // mousedown fires before the input loses focus, so the tap always lands
      b.addEventListener("mousedown", e => { e.preventDefault(); pickTown(t); });
      b.addEventListener("click", () => pickTown(t));
      box.appendChild(b);
    }
    box.classList.remove("hidden");
    input.setAttribute("aria-expanded", "true");
  }
  function hideTowns() {
    $("cityList").classList.add("hidden");
    $("coCity").setAttribute("aria-expanded", "false");
  }
  function pickTown(t) {
    $("coCity").value = t;
    hideTowns();
    $("coPin").focus();
  }

  // ===== Shop details (from admin Shop settings) =====
  async function loadShopInfo() {
    try {
      const res = await fetch(API_BASE + "/shop-info");
      if (!res.ok) return;
      const s = await res.json();
      const place = [s.address, s.city, s.pin].filter(Boolean).join(", ");
      if (s.address) {
        $("shopAddr").textContent = place + (s.state ? ", " + s.state : "");
        $("shopMap").href = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent([s.name, place].filter(Boolean).join(", "));
      }
      if (s.mapsLink) $("shopMap").href = s.mapsLink;
      if (s.reviewLink) { $("shopReview").href = s.reviewLink; $("shopReview").classList.remove("hidden"); }
      if (s.hours) $("shopHours").textContent = s.hours;
      if (s.phone) {
        $("shopPhone").textContent = s.phone;
        $("shopPhone").href = "tel:" + s.phone.replace(/[^0-9+]/g, "");
        $("shopPhoneRow").classList.remove("hidden");
      }
      if (s.gstin) { $("shopGst").textContent = s.gstin; $("shopGstRow").classList.remove("hidden"); }
      if (/^\d{11,13}$/.test(s.whatsapp || "")) {
        WA_NUMBER = s.whatsapp;
        document.querySelectorAll("a.wa-link").forEach(a => { a.href = "https://wa.me/" + s.whatsapp; });
        const local = s.whatsapp.slice(-10);
        $("shopWaText").textContent = "+" + s.whatsapp.slice(0, -10) + " " + local.slice(0, 5) + " " + local.slice(5);
      }
    } catch (e) { /* keep the defaults */ }
  }

  // ===== Customer's GST bill =====
  let currentBill = null;
  async function showBill(type, id, phone) {
    try {
      const res = await fetch(API_BASE + "/invoices/mine", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, id, phone }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { toast(data.error || "Couldn't open the bill"); return; }
      currentBill = data;
      $("billTitle").textContent = "Bill " + data.id;
      renderBill();
      openModal("billModal");
    } catch (e) { toast("Network error. Please try again."); }
  }
  function renderBill() {
    if (!currentBill) return;
    const paper = $("billPaper").value;
    $("billView").innerHTML = paper === "a4" ? window.KBInvoice.a4(currentBill) : window.KBInvoice.thermal(currentBill);
  }
  function printBill() {
    if (!currentBill) return;
    const area = $("printArea");
    area.className = $("billPaper").value;
    area.innerHTML = $("billView").innerHTML;
    document.body.classList.add("print-mode");
    window.print();
  }
  window.addEventListener("afterprint", () => {
    document.body.classList.remove("print-mode");
    $("printArea").innerHTML = "";
    $("printArea").className = "screen-hidden";
  });

  // A job card QR opens the shop with ?track=<repair ID>
  function trackFromLink() {
    const id = (new URLSearchParams(location.search).get("track") || "").toUpperCase();
    if (!/^[A-Z0-9-]{4,32}$/.test(id)) return;
    $("tId").value = id;
    const box = $("tPhone");
    box.scrollIntoView({ behavior: "smooth", block: "center" });
    setTimeout(() => box.focus(), 400);
  }

  // ===== Wiring =====
  document.addEventListener("click", e => {
    const t = e.target;
    if (t.dataset.more) { visibleCount += PAGE_SIZE; renderProducts(); }
    else if (t.dataset.add) { addToCart(t.dataset.add); if (viewing) openProduct(viewing); }
    else if (t.closest && t.closest("[data-view]")) openProduct(t.closest("[data-view]").dataset.view);
    else if (t.dataset.notify) openNotify(t.dataset.notify);
    else if (t.closest && t.closest("[data-group]")) {
      e.preventDefault();
      setGroup(t.closest("[data-group]").dataset.group);
      $("products").scrollIntoView({ behavior: "smooth" });
    }
    else if (t.closest && t.closest("[data-cat]")) {
      catFilter = t.closest("[data-cat]").dataset.cat;
      document.querySelectorAll("#catChips .cat-chip").forEach(x => x.classList.toggle("on", x.dataset.cat === catFilter));
      resetPaging();
    }
    else if (t.dataset.inc) changeQty(t.dataset.inc, 1);
    else if (t.dataset.dec) changeQty(t.dataset.dec, -1);
    else if (t.dataset.remove) removeLine(t.dataset.remove);
    else if (t.id === "checkoutBtn") openCheckout();
    else if (t.id === "waBtn") reserveOnWhatsApp();
    else if (t.id === "drawerBrowse") { closeDrawer(); location.hash = "#products"; }
    else if (t.classList.contains("tab")) {
      document.querySelectorAll(".tab").forEach(b => b.classList.remove("on"));
      document.querySelectorAll(".area-panel").forEach(p => p.classList.remove("on"));
      t.classList.add("on");
      $(t.dataset.city).classList.add("on");
    }
  });
  document.querySelectorAll("#stockChips .seg-btn").forEach(b => b.addEventListener("click", () => {
    stockFilter = b.dataset.f;
    document.querySelectorAll("#stockChips .seg-btn").forEach(x => x.classList.toggle("on", x === b));
    resetPaging();
  }));
  document.querySelectorAll('input[name="deliv"], input[name="pay"]').forEach(r => r.addEventListener("change", refreshCheckout));
  $("searchBox").addEventListener("input", resetPaging);
  // Header search: results show in the shop section below.
  $("headSearch").addEventListener("submit", e => {
    e.preventDefault();
    resetPaging();
    $("products").scrollIntoView({ behavior: "smooth" });
    $("searchBox").blur();
  });
  $("groupClear").addEventListener("click", () => setGroup(""));

  // ===== Banner slides =====
  (function heroCarousel() {
    const track = $("heroTrack");
    if (!track) return;
    // Owner's own banner photos (uploaded in /manage) replace the drawings.
    fetch(API_BASE + "/banners").then(r => (r.ok ? r.json() : [])).then(list => {
      (Array.isArray(list) ? list : []).forEach(b => {
        const slide = track.children[b.slot - 1];
        if (!slide || typeof b.url !== "string" || !b.url.startsWith("/banner-img/")) return;
        const img = document.createElement("img");
        img.src = API_BASE + b.url;
        img.alt = (slide.querySelector("h1, h2") || {}).textContent || "KB Computers";
        img.decoding = "async";
        if (b.mode === "side") {
          img.className = "hero3-photo";
          const art = slide.querySelector(".hero3-art");
          if (art) art.replaceChildren(img);
          slide.classList.add("photo-side");
        } else {
          const link = document.createElement("a");
          link.href = "#products";
          link.dataset.group = "";
          link.className = "hero3-full";
          img.className = "hero3-full-img";
          link.append(img);
          slide.append(link);
          slide.classList.add("photo-full");
        }
      });
    }).catch(() => {});
    const slides = [...track.children], dots = [...$("heroDots").children];
    let i = 0, timer = null;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    function show(n) {
      i = (n + slides.length) % slides.length;
      slides.forEach((s, k) => { s.classList.toggle("on", k === i); s.setAttribute("aria-hidden", k === i ? "false" : "true"); });
      dots.forEach((d, k) => d.classList.toggle("on", k === i));
    }
    const start = () => { if (!reduce) { clearInterval(timer); timer = setInterval(() => show(i + 1), 6000); } };
    const stop = () => clearInterval(timer);
    $("heroPrev").addEventListener("click", () => { show(i - 1); start(); });
    $("heroNext").addEventListener("click", () => { show(i + 1); start(); });
    dots.forEach(d => d.addEventListener("click", () => { show(Number(d.dataset.slide)); start(); }));
    const frame = track.parentElement;
    frame.addEventListener("mouseenter", stop);
    frame.addEventListener("mouseleave", start);
    let x0 = null;
    frame.addEventListener("touchstart", e => { x0 = e.touches[0].clientX; stop(); }, { passive: true });
    frame.addEventListener("touchend", e => {
      if (x0 !== null) { const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 40) show(i + (dx < 0 ? 1 : -1)); }
      x0 = null; start();
    });
    document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));
    show(0); start();
  })();
  $("sortBy").addEventListener("change", resetPaging);
  $("pdClose").addEventListener("click", closeProduct);
  $("nfSend").addEventListener("click", sendNotify);
  $("nfClose").addEventListener("click", () => closeModal("notifyModal"));
  $("okWa").addEventListener("click", sendOrderOnWhatsApp);
  $("coOfferBtn").addEventListener("click", () => applyOffer());
  $("coOffer").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); applyOffer(); } });
  $("upiWa").addEventListener("click", sendOrderOnWhatsApp);
  $("openCart").addEventListener("click", openDrawer);
  $("closeCart").addEventListener("click", closeDrawer);
  $("overlay").addEventListener("click", () => { closeDrawer(); closeModal("checkoutModal"); closeModal("successModal"); closeModal("upiModal"); closeModal("billModal"); closeModal("notifyModal"); if (viewing) closeProduct(); });
  $("coForget").addEventListener("click", () => {
    storeSaved(null);
    ["coName", "coPhone", "coEmail"].forEach(id => { $(id).value = ""; });
    fillAddress(null);
    renderSaved();
    $("coRemember").checked = false;
  });
  $("coClose").addEventListener("click", () => { closeModal("checkoutModal"); openDrawer(); });
  $("coPlace").addEventListener("click", placeOrder);
  $("okClose").addEventListener("click", () => closeModal("successModal"));
  $("coCity").addEventListener("input", showTowns);
  $("coCity").addEventListener("focus", showTowns);
  $("coCity").addEventListener("blur", () => setTimeout(hideTowns, 150));
  $("coCity").addEventListener("keydown", e => { if (e.key === "Escape") hideTowns(); });
  $("billClose").addEventListener("click", () => closeModal("billModal"));
  $("billPaper").addEventListener("change", renderBill);
  $("billPrint").addEventListener("click", printBill);
  loadShopInfo();
  trackFromLink();
  $("upiUtrSend").addEventListener("click", sendUtr);
  $("upiCopy").addEventListener("click", copyUpiId);
  $("upiDone").addEventListener("click", () => closeModal("upiModal"));
  loadPaymentOptions();
  $("repairForm").addEventListener("submit", createRepair);
  $("trackForm").addEventListener("submit", trackRepair);
  $("trackOrderForm").addEventListener("submit", trackOrder);
  document.addEventListener("keydown", e => { if (e.key === "Escape") { closeDrawer(); closeModal("checkoutModal"); closeModal("successModal"); closeModal("notifyModal"); if (viewing) closeProduct(); } });
  $("year").textContent = new Date().getFullYear();

  renderCartCount();
  loadProducts();
})();
