// Printable repair job card (intake slip) for the admin and staff panels.
// A4: customer copy + shop copy with a cut line. 80 mm: customer copy only.
// The QR code opens the shop's repair tracking with the repair ID filled in.
(function () {
  "use strict";
  // Works on any address the Worker serves (workers.dev now, your own domain later).
  // Only the GitHub Pages copy needs to call the Worker by its full address.
  const API_BASE = location.hostname.endsWith("github.io") ? "https://kb-computers-api.nramsingh93.workers.dev" : location.origin;
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const when = iso => new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  let shop = null;

  async function shopInfo() {
    if (shop) return shop;
    try {
      const res = await fetch(API_BASE + "/shop-info");
      shop = res.ok ? await res.json() : {};
    } catch (e) { shop = {}; }
    return shop;
  }

  const TERMS = [
    "Please take a backup of your data. We are not responsible for loss of data or software.",
    "The estimate may change after checking the device. We will call you before doing extra work.",
    "Devices not collected within 60 days of the 'Ready' message may be disposed of.",
    "Bring this slip when you collect the device.",
  ];
  const ACCESSORIES = ["Charger / adapter", "Power cable", "Battery", "Bag / case", "Mouse / keyboard", "Other: ________"];

  function header(s, r, copy) {
    const place = [s.address, s.city, s.pin].filter(Boolean).map(esc).join(", ");
    return `<div class="head">
      ${window.KBLogo ? `<div class="job-logo">${window.KBLogo.mark}</div>` : ""}
      <div class="job-shop"><div class="shop">${esc(s.name || "KB Computers")}</div>
        ${place ? `<div>${place}</div>` : ""}
        ${s.phone ? `<div>Phone: ${esc(s.phone)}</div>` : ""}
        ${s.gstin ? `<div>GSTIN: ${esc(s.gstin)}</div>` : ""}</div>
      <div class="title"><b>REPAIR JOB CARD</b>${esc(copy)}<br><b>${esc(r.id)}</b>Received: ${esc(when(r.created))}</div>
    </div>`;
  }

  function customerCopy(s, r) {
    return `<div class="job">
      ${header(s, r, "Customer copy")}
      <div class="grid2">
        <div><span class="lbl">Customer</span>${esc(r.name)}</div>
        <div><span class="lbl">Mobile</span>${esc(r.phone)}</div>
        <div><span class="lbl">Device</span>${esc(r.device)}</div>
        <div><span class="lbl">Priority</span>${esc(r.priority || "Normal")}</div>
      </div>
      <span class="lbl">Problem reported</span>
      <div class="problem">${esc(r.problem || "")}</div>
      <span class="lbl gap">Received with (tick)</span>
      <div class="check">${ACCESSORIES.map(a => `<span>☐ ${esc(a)}</span>`).join("")}</div>
      <div class="grid2">
        <div><span class="lbl">Estimate</span>₹ ____________</div>
        <div><span class="lbl">Expected ready by</span>____ / ____ / ________</div>
      </div>
      <div class="qr"><span class="qr-slot"></span>
        <div><b>Track your repair</b><br>Scan the QR code, or visit our website → Repairs → Track, and enter
          <b>${esc(r.id)}</b> with your mobile number.</div></div>
      <ol class="terms">${TERMS.map(t => `<li>${esc(t)}</li>`).join("")}</ol>
      <div class="signs"><div>Customer signature</div><div>For ${esc(s.name || "KB Computers")}</div></div>
    </div>`;
  }

  function shopCopy(s, r) {
    return `<div class="cut">✂ - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -</div>
    <div class="job">
      ${header(s, r, "Shop copy")}
      <div class="grid2">
        <div><span class="lbl">Customer</span>${esc(r.name)} · ${esc(r.phone)}</div>
        <div><span class="lbl">Device</span>${esc(r.device)} (${esc(r.priority || "Normal")})</div>
      </div>
      <div class="problem">${esc(r.problem || "")}</div>
      <div class="signs"><div>Customer signature</div><div>Received by</div></div>
    </div>`;
  }

  async function print(repair, paper) {
    const s = await shopInfo();
    const area = document.getElementById("printArea");
    area.className = paper === "t80" ? "t80" : "a4";
    area.innerHTML = customerCopy(s, repair) + (paper === "t80" ? "" : shopCopy(s, repair));
    const slot = area.querySelector(".qr-slot");
    try {
      const link = (location.hostname.endsWith("github.io") ? location.origin + "/Kb-Computers" : location.origin) + "/?track=" + encodeURIComponent(repair.id) + "#repairs";
      slot.replaceWith(window.KBQR.svg(link, 110));
    } catch (e) { slot.remove(); }
    document.body.classList.add("print-mode");
    window.print();
  }

  window.addEventListener("afterprint", () => {
    const area = document.getElementById("printArea");
    if (!area) return;
    document.body.classList.remove("print-mode");
    area.innerHTML = "";
    area.className = "screen-hidden";
  });

  window.KBJobCard = { print };
})();
