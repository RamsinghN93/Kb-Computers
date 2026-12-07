// Shared GST bill layout (A4 and thermal) used by the admin billing page and the
// customer's "View bill" on the shop. Everything shown is escaped.
(function () {
  "use strict";
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = paise => (Number(paise || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dateIN = iso => new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "2-digit", year: "numeric" });
  const timeIN = iso => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
  const PAY = { cash: "Cash", upi: "UPI", card: "Card", bank: "Bank transfer", online: "Online", credit: "Credit" };
  const TYPE = { counter: "Counter", order: "Online order", repair: "Repair" };
  function payText(v) {
    if (v.paymentMode !== "credit") return esc(PAY[v.paymentMode] || v.paymentMode);
    return v.settled ? `Credit · paid ${esc(dateIN(v.settled.at))} by ${esc(PAY[v.settled.mode] || v.settled.mode)}` : "Credit · payment due";
  }
  function a4(v) {
    const s = v.seller, c = v.customer, t = v.totals;
    const state = code => `${esc(v.states[code] || "")} (${esc(code)})`;
    const taxCols = v.interState ? "<th class=\"num\">IGST ₹</th>" : "<th class=\"num\">CGST ₹</th><th class=\"num\">SGST ₹</th>";
    const hsn = {};
    v.lines.forEach(l => {
      const k = l.hsn + "|" + l.gstRate;
      hsn[k] = hsn[k] || { hsn: l.hsn, rate: l.gstRate, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
      hsn[k].taxable += l.taxablePaise; hsn[k].cgst += l.cgstPaise; hsn[k].sgst += l.sgstPaise; hsn[k].igst += l.igstPaise;
    });
    return `<div class="inv">
      ${v.status === "cancelled" ? `<div class="cancelled-mark">CANCELLED</div>` : ""}
      <h1>TAX INVOICE</h1>
      <div class="two">
        <div class="box">
          ${window.KBLogo ? `<div class="inv-logo">${window.KBLogo.mark}</div>` : ""}
          <div class="seller-name">${esc(s.shopName || s.name)}</div>
          ${s.name && s.name !== s.shopName ? `<div>${esc(s.name)}</div>` : ""}
          <div>${esc(s.address)}${s.city ? ", " + esc(s.city) : ""}${s.pin ? " – " + esc(s.pin) : ""}</div>
          ${s.phone ? `<div>Phone: ${esc(s.phone)}</div>` : ""}${s.email ? `<div>${esc(s.email)}</div>` : ""}
          <div><b>GSTIN: ${esc(s.gstin)}</b></div>
          <div>State: ${state(s.stateCode)}</div>
        </div>
        <div class="box">
          <div><span class="lbl">Invoice no.</span><br><b>${esc(v.id)}</b></div>
          <div><span class="lbl">Date</span><br>${esc(dateIN(v.created))} ${esc(timeIN(v.created))}</div>
          <div><span class="lbl">Place of supply</span><br>${state(c.state)}</div>
          <div><span class="lbl">Payment</span><br>${payText(v)}${v.refId ? ` · ${esc(TYPE[v.type])} ${esc(v.refId)}` : ""}</div>
        </div>
      </div>
      <div class="box mt">
        <span class="lbl">Bill to</span><br><b>${esc(c.name)}</b>
        ${c.address ? `<br>${esc(c.address)}` : ""}${c.phone ? `<br>Phone: ${esc(c.phone)}` : ""}
        ${c.gstin ? `<br><b>GSTIN: ${esc(c.gstin)}</b>` : ""}
      </div>
      <table>
        <thead><tr><th>#</th><th>Description</th><th>HSN/SAC</th><th class="num">Qty</th><th class="num">Rate ₹</th><th class="num">Disc ₹</th><th class="num">Taxable ₹</th><th class="num">GST</th>${taxCols}<th class="num">Amount ₹</th></tr></thead>
        <tbody>${v.lines.map((l, i) => `<tr>
          <td>${i + 1}</td><td>${esc(l.desc)}</td><td>${esc(l.hsn)}</td><td class="num">${esc(l.qty)}</td>
          <td class="num">${money(l.unitPaise)}</td><td class="num">${l.discountPaise ? money(l.discountPaise) : "–"}</td>
          <td class="num">${money(l.taxablePaise)}</td><td class="num">${esc(l.gstRate)}%</td>
          ${v.interState ? `<td class="num">${money(l.igstPaise)}</td>` : `<td class="num">${money(l.cgstPaise)}</td><td class="num">${money(l.sgstPaise)}</td>`}
          <td class="num">${money(l.totalPaise)}</td></tr>`).join("")}</tbody>
      </table>
      <table class="sum"><tbody>
        <tr><td>Taxable value</td><td class="num">₹${money(t.taxablePaise)}</td></tr>
        ${v.interState ? `<tr><td>IGST</td><td class="num">₹${money(t.igstPaise)}</td></tr>`
          : `<tr><td>CGST</td><td class="num">₹${money(t.cgstPaise)}</td></tr><tr><td>SGST</td><td class="num">₹${money(t.sgstPaise)}</td></tr>`}
        ${t.roundOffPaise ? `<tr><td>Round off</td><td class="num">₹${money(t.roundOffPaise)}</td></tr>` : ""}
        <tr class="grand"><td>Total</td><td class="num">₹${money(t.grandPaise)}</td></tr>
      </tbody></table>
      <div class="words">${esc(v.words)}</div>
      <table>
        <thead><tr><th>HSN/SAC</th><th class="num">Taxable ₹</th><th class="num">Rate</th>${v.interState ? "<th class=\"num\">IGST ₹</th>" : "<th class=\"num\">CGST ₹</th><th class=\"num\">SGST ₹</th>"}<th class="num">Total tax ₹</th></tr></thead>
        <tbody>${Object.values(hsn).map(h => `<tr><td>${esc(h.hsn)}</td><td class="num">${money(h.taxable)}</td><td class="num">${esc(h.rate)}%</td>
          ${v.interState ? `<td class="num">${money(h.igst)}</td>` : `<td class="num">${money(h.cgst)}</td><td class="num">${money(h.sgst)}</td>`}
          <td class="num">${money(h.cgst + h.sgst + h.igst)}</td></tr>`).join("")}</tbody>
      </table>
      ${v.notes ? `<p class="mt"><b>Note:</b> ${esc(v.notes)}</p>` : ""}
      ${v.status === "cancelled" ? `<p class="mt"><b>Cancelled:</b> ${esc(v.cancelReason)}</p>` : ""}
      <div class="foot">
        <div class="tiny">${esc(v.terms)}<br>${v.pricesIncludeGst ? "Prices are inclusive of GST." : ""}<br>This is a computer-generated invoice.</div>
        <div class="sign">For <b>${esc(s.shopName || s.name)}</b><div class="space"></div>Authorised signatory</div>
      </div>
    </div>`;
  }
  function thermal(v) {
    const s = v.seller, c = v.customer, t = v.totals;
    const r = (a, b, cls) => `<div class="r ${cls || ""}"><span>${a}</span><span>${b}</span></div>`;
    return `<div class="rcpt">
      ${window.KBLogo ? `<div class="c rcpt-logo">${window.KBLogo.full}</div>` : ""}
      <div class="c big">${esc(s.shopName || s.name)}</div>
      <div class="c">${esc(s.address)}${s.city ? ", " + esc(s.city) : ""}${s.pin ? " " + esc(s.pin) : ""}</div>
      ${s.phone ? `<div class="c">Ph: ${esc(s.phone)}</div>` : ""}
      <div class="c b">GSTIN: ${esc(s.gstin)}</div>
      <hr><div class="c b">TAX INVOICE</div>
      ${v.status === "cancelled" ? `<div class="cancelled-mark">CANCELLED</div>` : ""}
      ${r("Bill: " + esc(v.id), "")}${r(esc(dateIN(v.created)), esc(timeIN(v.created)))}
      ${r("To: " + esc(c.name), "")}${c.gstin ? r("GSTIN: " + esc(c.gstin), "") : ""}${c.phone ? r("Ph: " + esc(c.phone), "") : ""}
      ${v.refId ? r(esc(TYPE[v.type]) + ": " + esc(v.refId), "") : ""}
      <hr>
      ${v.lines.map(l => `<div class="item"><div class="b">${esc(l.desc)}</div>
        ${r(`${esc(l.qty)} × ${money(l.unitPaise)}${l.discountPaise ? " − " + money(l.discountPaise) : ""}`, money(l.totalPaise))}
        <div class="sub">HSN ${esc(l.hsn)} · GST ${esc(l.gstRate)}%</div></div>`).join("")}
      <hr>
      ${r("Taxable", money(t.taxablePaise))}
      ${v.interState ? r("IGST", money(t.igstPaise)) : r("CGST", money(t.cgstPaise)) + r("SGST", money(t.sgstPaise))}
      ${t.roundOffPaise ? r("Round off", money(t.roundOffPaise)) : ""}
      ${r("TOTAL ₹", money(t.grandPaise), "big")}
      ${r("Payment", payText(v))}
      <hr><div class="sub">${esc(v.words)}</div>
      ${v.notes ? `<div class="sub">Note: ${esc(v.notes)}</div>` : ""}
      <hr><div class="c sub">${esc(v.terms)}</div>
      <div class="c b">Thank you! Visit again.</div>
    </div>`;
  }

  window.KBInvoice = { a4, thermal, money, esc, dateIN, PAY, TYPE };
})();
