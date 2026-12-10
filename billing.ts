// KB Computers – GST billing (admin only).
// Counter bills, invoices for online orders, and repair bills, with
// financial-year invoice numbers, CGST/SGST or IGST, HSN/SAC codes and stock updates.
// All money is handled in paise (integers) so totals never drift.

// ---------- Types ----------

export interface BillingEnv {
  DB: D1Database;
}

export interface Deps {
  json: (data: unknown, status: number, origin: string | null) => Response;
  cleanText: (v: unknown, max: number) => string;
  cleanPhone: (v: unknown) => string;
  validIndianMobile: (p: string) => boolean;
}

export type LineInput = {
  productId?: string;
  desc: string;
  hsn: string;
  qty: number;
  unitPaise: number; // price per unit as entered (incl. or excl. GST per settings)
  discountPaise: number; // discount on the whole line
  gstRate: number; // percent
};

export type LineOut = LineInput & {
  grossPaise: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
};

export type Totals = {
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  roundOffPaise: number;
  grandPaise: number;
};

// GST rates in use in India (0.25 and 3 are special rates; 12 and 28 kept for older items).
export const GST_RATES = [0, 0.25, 3, 5, 12, 18, 28, 40];

export const STATES: Record<string, string> = {
  "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh",
  "05": "Uttarakhand", "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh",
  "10": "Bihar", "11": "Sikkim", "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur",
  "15": "Mizoram", "16": "Tripura", "17": "Meghalaya", "18": "Assam", "19": "West Bengal",
  "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat",
  "26": "Dadra and Nagar Haveli and Daman and Diu", "27": "Maharashtra", "29": "Karnataka",
  "30": "Goa", "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry",
  "35": "Andaman and Nicobar Islands", "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh",
  "97": "Other Territory",
};

// ---------- GST maths ----------

/** Works out tax for each line and the bill totals. */
export function computeInvoice(
  lines: LineInput[],
  opts: { pricesIncludeGst: boolean; interState: boolean }
): { lines: LineOut[]; totals: Totals } {
  const out: LineOut[] = lines.map((l) => {
    const gross = Math.max(0, l.unitPaise * l.qty - l.discountPaise);
    let taxable: number, tax: number;
    if (opts.pricesIncludeGst) {
      taxable = Math.round((gross * 100) / (100 + l.gstRate));
      tax = gross - taxable;
    } else {
      taxable = gross;
      tax = Math.round((gross * l.gstRate) / 100);
    }
    const cgst = opts.interState ? 0 : Math.floor(tax / 2);
    const sgst = opts.interState ? 0 : tax - cgst;
    const igst = opts.interState ? tax : 0;
    return { ...l, grossPaise: gross, taxablePaise: taxable, cgstPaise: cgst, sgstPaise: sgst, igstPaise: igst, totalPaise: taxable + tax };
  });
  const sum = (k: keyof LineOut) => out.reduce((a, l) => a + (l[k] as number), 0);
  const exact = sum("totalPaise");
  const grand = Math.round(exact / 100) * 100;
  return {
    lines: out,
    totals: {
      taxablePaise: sum("taxablePaise"),
      cgstPaise: sum("cgstPaise"),
      sgstPaise: sum("sgstPaise"),
      igstPaise: sum("igstPaise"),
      roundOffPaise: grand - exact,
      grandPaise: grand,
    },
  };
}

/** Indian financial year label for a date, e.g. 2026-12-06 -> "26-27". */
export function financialYear(d: Date): string {
  // Use India time so bills just after midnight IST land in the right year.
  const ist = new Date(d.getTime() + 330 * 60 * 1000);
  const y = ist.getUTCFullYear();
  const start = ist.getUTCMonth() >= 3 ? y : y - 1; // April = month 3
  return `${String(start % 100).padStart(2, "0")}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** GSTIN format + checksum (the last character). */
export function validGstin(g: string): boolean {
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g)) return false;
  if (!STATES[g.slice(0, 2)]) return false;
  const chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = chars.indexOf(g[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(v / 36) + (v % 36);
  }
  return chars[(36 - (sum % 36)) % 36] === g[14];
}

/** 123456.78 rupees -> "Rupees One Lakh Twenty-Three Thousand Four Hundred Fifty-Six and Seventy-Eight Paise Only" */
export function amountInWords(paise: number): string {
  const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve",
    "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const two = (n: number) => (n < 20 ? ones[n] : tens[Math.floor(n / 10)] + (n % 10 ? "-" + ones[n % 10] : ""));
  const three = (n: number) =>
    (n >= 100 ? ones[Math.floor(n / 100)] + " Hundred" + (n % 100 ? " " : "") : "") + (n % 100 ? two(n % 100) : "");
  const words = (n: number): string => {
    if (n === 0) return "Zero";
    const parts: string[] = [];
    const crore = Math.floor(n / 1e7); n %= 1e7;
    const lakh = Math.floor(n / 1e5); n %= 1e5;
    const thousand = Math.floor(n / 1000); n %= 1000;
    if (crore) parts.push(words(crore) + " Crore");
    if (lakh) parts.push(two(lakh) + " Lakh");
    if (thousand) parts.push(two(thousand) + " Thousand");
    if (n) parts.push(three(n));
    return parts.join(" ");
  };
  const rupees = Math.floor(Math.abs(paise) / 100);
  const p = Math.abs(paise) % 100;
  return "Rupees " + words(rupees) + (p ? " and " + two(p) + " Paise" : "") + " Only";
}

// ---------- Settings ----------

export const SETTING_KEYS = [
  "shop_name", "legal_name", "gstin", "address", "city", "pin", "phone", "email",
  "invoice_prefix", "prices_include_gst", "default_gst_rate", "default_hsn", "service_sac",
  "delivery_sac", "terms", "hours", "whatsapp", "review_link", "maps_link",
] as const;
type Settings = Record<(typeof SETTING_KEYS)[number], string>;

const DEFAULT_SETTINGS: Settings = {
  shop_name: "KB Computers", legal_name: "", gstin: "", address: "", city: "Rajapalayam", pin: "",
  phone: "", email: "", invoice_prefix: "KB", prices_include_gst: "1", default_gst_rate: "18",
  default_hsn: "8473", service_sac: "998713", delivery_sac: "996813",
  terms: "Goods once sold will not be taken back. Warranty as per manufacturer. Subject to Rajapalayam jurisdiction.",
  hours: "Mon–Sat, 9:30 AM – 8:30 PM · Sun by appointment",
  whatsapp: "919843162978",
  review_link: "", maps_link: "",
};

/** Only real Google review / Maps links are accepted for the website buttons. */
function googleLink(raw: string): string | null {
  if (!raw) return "";
  try {
    const u = new URL(raw);
    const host = u.hostname.toLowerCase();
    const okHost = ["g.page", "goo.gl", "maps.app.goo.gl", "g.co", "google.com", "www.google.com", "maps.google.com", "search.google.com"]
      .includes(host) || /^(www\.)?google\.co\.in$/.test(host);
    return u.protocol === "https:" && okHost && !u.username && !u.password ? u.toString() : null;
  } catch {
    return null;
  }
}

async function loadSettings(env: BillingEnv): Promise<Settings> {
  const { results } = await env.DB.prepare("SELECT key, value FROM settings").all<{ key: string; value: string }>();
  const s: Settings = { ...DEFAULT_SETTINGS };
  for (const r of results ?? []) if ((SETTING_KEYS as readonly string[]).includes(r.key)) (s as any)[r.key] = r.value;
  return s;
}

function settingsProblem(s: Settings): string | null {
  if (!validGstin(s.gstin)) return "Add your GSTIN in Shop settings before making GST invoices";
  if (!s.legal_name && !s.shop_name) return "Add your business name in Shop settings";
  if (s.address.length < 5) return "Add your shop address in Shop settings";
  return null;
}

/** Shop details that are safe to show on the public website and job cards. */
export async function publicShopInfo(env: BillingEnv) {
  const s = await loadSettings(env);
  return {
    name: s.shop_name || s.legal_name, legalName: s.legal_name, address: s.address, city: s.city, pin: s.pin,
    phone: s.phone, hours: s.hours, whatsapp: s.whatsapp, gstin: validGstin(s.gstin) ? s.gstin : "",
    reviewLink: googleLink(s.review_link) || "", mapsLink: googleLink(s.maps_link) || "",
    state: STATES[s.gstin.slice(0, 2)] || "Tamil Nadu",
  };
}

/** Everything needed to show / print one bill. */
async function invoicePayload(env: BillingEnv, r: any) {
  const s = await loadSettings(env);
  const totals = JSON.parse(r.totals);
  const paid = await env.DB.prepare("SELECT mode, paid_at FROM invoice_payments WHERE invoice_id = ?")
    .bind(r.id).first<{ mode: string; paid_at: string }>();
  return {
    id: r.id, type: r.type, refId: r.ref_id, created: r.created, status: r.status, cancelReason: r.cancel_reason || "",
    customer: JSON.parse(r.customer), seller: JSON.parse(r.seller), lines: JSON.parse(r.lines), totals,
    interState: !!r.inter_state, pricesIncludeGst: !!r.prices_include_gst, paymentMode: r.payment_mode, notes: r.notes,
    settled: paid ? { mode: paid.mode, at: paid.paid_at } : null,
    words: amountInWords(totals.grandPaise), terms: s.terms, states: STATES,
  };
}

/**
 * A customer's own bill for an online order or a repair. The mobile number must match
 * the one on the order / repair; the caller adds rate limiting and ID lockout.
 */
export async function customerInvoice(env: BillingEnv, type: string, refId: string, phone: string) {
  if (type === "order") {
    const o = await env.DB.prepare("SELECT id FROM orders WHERE id = ? AND customer_phone = ?").bind(refId, phone).first();
    if (!o) return { found: false as const };
  } else if (type === "repair") {
    const r = await env.DB.prepare("SELECT id FROM repairs WHERE id = ? AND phone = ?").bind(refId, phone).first();
    if (!r) return { found: false as const };
  } else return { found: false as const };
  const inv = await env.DB.prepare("SELECT * FROM invoices WHERE type = ? AND ref_id = ? AND status = 'issued'")
    .bind(type, refId).first<any>();
  return { found: true as const, invoice: inv ? await invoicePayload(env, inv) : null };
}

// ---------- Validation of bill lines ----------

const HSN_RE = /^(\d{4}|\d{6}|\d{8})$/;

function parseLines(raw: unknown, deps: Deps, s: Settings): { ok: true; lines: LineInput[] } | { ok: false; error: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, error: "Add at least one item" };
  if (raw.length > 50) return { ok: false, error: "A bill can have at most 50 lines" };
  const lines: LineInput[] = [];
  const seen = new Set<string>();
  for (const [i, r] of raw.entries()) {
    const n = i + 1;
    const desc = deps.cleanText(r?.desc, 100);
    const productId = deps.cleanText(r?.productId, 40) || undefined;
    const hsn = deps.cleanText(r?.hsn, 8) || s.default_hsn;
    const qty = Number(r?.qty);
    const unit = Math.round(Number(r?.unitRupees) * 100);
    const discount = Math.round(Number(r?.discountRupees || 0) * 100);
    const rate = Number(r?.gstRate);
    if (!desc) return { ok: false, error: `Line ${n}: enter a description` };
    if (!HSN_RE.test(hsn)) return { ok: false, error: `Line ${n}: HSN/SAC must be 4, 6 or 8 digits` };
    if (!Number.isInteger(qty) || qty < 1 || qty > 999) return { ok: false, error: `Line ${n}: quantity must be 1–999` };
    if (!Number.isFinite(unit) || unit < 0 || unit > 100000000) return { ok: false, error: `Line ${n}: enter a valid price` };
    if (!Number.isFinite(discount) || discount < 0 || discount > unit * qty)
      return { ok: false, error: `Line ${n}: discount can't be more than the line amount` };
    if (!GST_RATES.includes(rate)) return { ok: false, error: `Line ${n}: choose a valid GST rate` };
    if (productId) {
      if (seen.has(productId)) return { ok: false, error: `Line ${n}: this product is already on the bill` };
      seen.add(productId);
    }
    lines.push({ productId, desc, hsn, qty, unitPaise: unit, discountPaise: discount, gstRate: rate });
  }
  return { ok: true, lines };
}

function parseCustomer(raw: any, deps: Deps, shopState: string) {
  const name = deps.cleanText(raw?.name, 80) || "Cash customer";
  const phoneRaw = deps.cleanText(raw?.phone, 20);
  const phone = phoneRaw ? deps.cleanPhone(phoneRaw) : "";
  if (phoneRaw && !deps.validIndianMobile(phone)) return { error: "Enter a valid 10-digit mobile or leave it empty" };
  const gstin = deps.cleanText(raw?.gstin, 15).toUpperCase();
  if (gstin && !validGstin(gstin)) return { error: "Customer GSTIN is not valid (check for typos)" };
  const address = deps.cleanText(raw?.address, 200);
  let state = deps.cleanText(raw?.stateCode, 2) || shopState;
  if (gstin) state = gstin.slice(0, 2); // place of supply follows the buyer's GSTIN
  if (!STATES[state]) return { error: "Choose a valid state for place of supply" };
  return { c: { name, phone, gstin, address, state } };
}

// ---------- Endpoints ----------

export async function handleBilling(
  request: Request,
  url: URL,
  env: BillingEnv,
  origin: string | null,
  deps: Deps
): Promise<Response | null> {
  const p = url.pathname;
  const json = deps.json;

  // Shop settings
  if (p === "/admin/billing/settings" && request.method === "GET") {
    return json({ settings: await loadSettings(env), states: STATES, rates: GST_RATES }, 200, origin);
  }
  if (p === "/admin/billing/settings" && request.method === "POST") {
    let body: any;
    try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400, origin); }
    const s = await loadSettings(env);
    const limits: Record<string, number> = { address: 200, terms: 300, email: 100, hours: 120, review_link: 200, maps_link: 200 };
    for (const k of SETTING_KEYS) if (k in (body ?? {})) (s as any)[k] = deps.cleanText(body[k], limits[k] ?? 80);
    s.gstin = s.gstin.toUpperCase();
    s.invoice_prefix = s.invoice_prefix.toUpperCase();
    if (s.gstin && !validGstin(s.gstin)) return json({ error: "GSTIN is not valid (check for typos)" }, 400, origin);
    if (!/^[A-Z0-9]{1,6}$/.test(s.invoice_prefix)) return json({ error: "Invoice prefix: 1–6 letters or digits" }, 400, origin);
    if (!["0", "1"].includes(s.prices_include_gst)) s.prices_include_gst = "1";
    if (!GST_RATES.includes(Number(s.default_gst_rate))) return json({ error: "Choose a valid default GST rate" }, 400, origin);
    for (const k of ["default_hsn", "service_sac", "delivery_sac"] as const)
      if (!HSN_RE.test(s[k])) return json({ error: "HSN/SAC codes must be 4, 6 or 8 digits" }, 400, origin);
    if (s.pin && !/^\d{6}$/.test(s.pin)) return json({ error: "PIN code must be 6 digits" }, 400, origin);
    if (s.phone && !/^[0-9+\- ]{8,16}$/.test(s.phone)) return json({ error: "Enter a valid phone number" }, 400, origin);
    s.whatsapp = s.whatsapp.replace(/\D/g, "");
    if (/^\d{10}$/.test(s.whatsapp)) s.whatsapp = "91" + s.whatsapp;
    if (s.whatsapp && !/^\d{11,13}$/.test(s.whatsapp)) return json({ error: "WhatsApp number: 10-digit mobile" }, 400, origin);
    for (const k of ["review_link", "maps_link"] as const) {
      const link = googleLink(s[k].trim());
      if (link === null) return json({ error: k === "review_link"
        ? "Google review link must be the https link copied from your Google Business profile"
        : "Map link must be the https link from Google Maps → Share" }, 400, origin);
      s[k] = link;
    }
    await env.DB.batch(
      SETTING_KEYS.map((k) =>
        env.DB.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(k, s[k])
      )
    );
    return json({ success: true, settings: s }, 200, origin);
  }

  // Products with their remembered HSN / GST rate
  if (p === "/admin/billing/products" && request.method === "GET") {
    const s = await loadSettings(env);
    const { results } = await env.DB.prepare(
      `SELECT p.id, p.name, p.price, p.stock, t.hsn, t.gst_rate
       FROM products p LEFT JOIN product_tax t ON t.product_id = p.id ORDER BY p.name`
    ).all<any>();
    return json(
      (results ?? []).map((r) => ({
        id: r.id, name: r.name, price: r.price, stock: r.stock,
        hsn: r.hsn || s.default_hsn, gstRate: r.gst_rate ?? Number(s.default_gst_rate),
      })),
      200,
      origin
    );
  }

  // What a bill for an order or repair would contain (used to fill the form)
  if (p === "/admin/invoices/source" && request.method === "GET") {
    const type = url.searchParams.get("type");
    const id = deps.cleanText(url.searchParams.get("id"), 40).toUpperCase();
    const s = await loadSettings(env);
    const existing = await env.DB.prepare("SELECT id FROM invoices WHERE type = ? AND ref_id = ? AND status = 'issued'")
      .bind(type, id).first<{ id: string }>();
    if (type === "order") {
      const o = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(id).first<any>();
      if (!o) return json({ error: "Order not found" }, 404, origin);
      return json({ existing: existing?.id || "", ...(await orderSource(env, o, s)) }, 200, origin);
    }
    if (type === "repair") {
      const r = await env.DB.prepare("SELECT id, name, phone, device, problem, status FROM repairs WHERE id = ?").bind(id).first<any>();
      if (!r) return json({ error: "Repair not found" }, 404, origin);
      return json({
        existing: existing?.id || "",
        customer: { name: r.name, phone: r.phone, gstin: "", address: "", stateCode: s.gstin.slice(0, 2) || "33" },
        lines: [{ desc: `Repair service – ${r.device}`, hsn: s.service_sac, qty: 1, unitRupees: 0, discountRupees: 0, gstRate: Number(s.default_gst_rate) }],
        repair: { device: r.device, problem: r.problem, status: r.status },
        paymentMode: "cash",
      }, 200, origin);
    }
    return json({ error: "Unknown source" }, 400, origin);
  }

  // Create a bill
  if (p === "/admin/invoices/create" && request.method === "POST") {
    let body: any;
    try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400, origin); }
    const s = await loadSettings(env);
    const problem = settingsProblem(s);
    if (problem) return json({ error: problem }, 400, origin);
    const shopState = s.gstin.slice(0, 2);
    const type = ["counter", "order", "repair"].includes(body?.type) ? body.type : "";
    if (!type) return json({ error: "Unknown bill type" }, 400, origin);
    const refId = type === "counter" ? "" : deps.cleanText(body?.refId, 40).toUpperCase();
    const mode = deps.cleanText(body?.paymentMode, 20).toLowerCase();
    if (!["cash", "upi", "card", "online", "bank", "credit"].includes(mode))
      return json({ error: "Choose how the customer paid" }, 400, origin);
    const notes = deps.cleanText(body?.notes, 200);

    let lines: LineInput[];
    let cust: any;
    let deductStock = type !== "order"; // online orders already took their stock
    if (type === "order") {
      const o = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(refId).first<any>();
      if (!o) return json({ error: "Order not found" }, 404, origin);
      if (["created", "awaiting_payment", "cancelled", "paid_stock_issue"].includes(o.status))
        return json({ error: "This order isn't confirmed, so it can't be invoiced yet" }, 409, origin);
      const src = await orderSource(env, o, s);
      // Admin may adjust HSN / GST rate per line, nothing else.
      const adj = Array.isArray(body?.lines) ? body.lines : [];
      const merged = src.lines.map((l: any, i: number) => ({ ...l, hsn: adj[i]?.hsn ?? l.hsn, gstRate: adj[i]?.gstRate ?? l.gstRate }));
      const parsed = parseLines(merged, deps, s);
      if (!parsed.ok) return json({ error: parsed.error }, 400, origin);
      lines = parsed.lines;
      const pc = parseCustomer({ ...src.customer, gstin: body?.customer?.gstin || "" }, deps, shopState);
      if ("error" in pc) return json({ error: pc.error }, 400, origin);
      cust = pc.c;
    } else {
      const parsed = parseLines(body?.lines, deps, s);
      if (!parsed.ok) return json({ error: parsed.error }, 400, origin);
      lines = parsed.lines;
      const pc = parseCustomer(body?.customer, deps, shopState);
      if ("error" in pc) return json({ error: pc.error }, 400, origin);
      cust = pc.c;
      if (type === "repair") {
        const r = await env.DB.prepare("SELECT id FROM repairs WHERE id = ?").bind(refId).first();
        if (!r) return json({ error: "Repair not found" }, 404, origin);
      }
      // Lines tied to a product must match a real product with enough stock.
      for (const l of lines) {
        if (!l.productId) continue;
        const prod = await env.DB.prepare("SELECT stock FROM products WHERE id = ?").bind(l.productId).first<{ stock: number }>();
        if (!prod) return json({ error: `Product ${l.productId} not found` }, 404, origin);
        if (prod.stock < l.qty) return json({ error: `Only ${prod.stock} of "${l.desc}" in stock` }, 409, origin);
      }
    }
    if (type !== "counter") {
      const dup = await env.DB.prepare("SELECT id FROM invoices WHERE type = ? AND ref_id = ? AND status = 'issued'")
        .bind(type, refId).first<{ id: string }>();
      if (dup) return json({ error: `Already invoiced as ${dup.id}`, invoiceId: dup.id }, 409, origin);
    }

    const issued = await issueInvoice(env, s, { type, refId, lines, cust, mode, notes, deductStock });
    if (!issued.ok) return json({ error: issued.error }, issued.status, origin);
    return json({ success: true, id: issued.id }, 201, origin);
  }

  // List bills (with totals for the period)
  if (p === "/admin/invoices/list" && request.method === "GET") {
    const from = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("from") || "") ? url.searchParams.get("from")! : "0000-01-01";
    const to = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("to") || "") ? url.searchParams.get("to")! : "9999-12-31";
    // Dates are India dates; created is stored in UTC.
    const fromIso = new Date(Date.parse(from + "T00:00:00+05:30")).toISOString();
    const toIso = new Date(Date.parse(to + "T23:59:59.999+05:30")).toISOString();
    const { results } = await env.DB.prepare(
      `SELECT i.id, i.type, i.ref_id, i.created, i.customer, i.totals, i.payment_mode, i.status,
              ip.mode AS settled_mode, ip.paid_at AS settled_at
       FROM invoices i LEFT JOIN invoice_payments ip ON ip.invoice_id = i.id
       WHERE i.created >= ? AND i.created <= ? ORDER BY i.fy DESC, i.seq DESC LIMIT 1000`
    ).bind(fromIso, toIso).all<any>();
    const rows = (results ?? []).map((r) => {
      const c = JSON.parse(r.customer);
      const t = JSON.parse(r.totals);
      return { id: r.id, type: r.type, refId: r.ref_id, created: r.created, customer: c.name, customerGstin: c.gstin,
        paymentMode: r.payment_mode, status: r.status, settledMode: r.settled_mode || "", settledAt: r.settled_at || "", ...t };
    });
    const issued = rows.filter((r) => r.status === "issued");
    const add = (k: string) => issued.reduce((a, r: any) => a + (r[k] || 0), 0);
    return json({
      invoices: rows,
      summary: { count: issued.length, cancelled: rows.length - issued.length, taxablePaise: add("taxablePaise"),
        cgstPaise: add("cgstPaise"), sgstPaise: add("sgstPaise"), igstPaise: add("igstPaise"), grandPaise: add("grandPaise"),
        creditDuePaise: issued.filter((r) => r.paymentMode === "credit" && !r.settledMode).reduce((a, r: any) => a + r.grandPaise, 0) },
    }, 200, origin);
  }

  // One bill, ready to print
  if (p === "/admin/invoices/get" && request.method === "GET") {
    const id = deps.cleanText(url.searchParams.get("id"), 20);
    const r = await env.DB.prepare("SELECT * FROM invoices WHERE id = ?").bind(id).first<any>();
    if (!r) return json({ error: "Bill not found" }, 404, origin);
    return json(await invoicePayload(env, r), 200, origin);
  }

  // A credit bill has been paid
  if (p === "/admin/invoices/settle" && request.method === "POST") {
    let body: any;
    try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400, origin); }
    const id = deps.cleanText(body?.id, 20);
    const mode = deps.cleanText(body?.mode, 10).toLowerCase();
    if (!["cash", "upi", "card", "bank"].includes(mode)) return json({ error: "Choose how it was paid" }, 400, origin);
    const inv = await env.DB.prepare("SELECT payment_mode, status FROM invoices WHERE id = ?").bind(id).first<any>();
    if (!inv || inv.status !== "issued" || inv.payment_mode !== "credit")
      return json({ error: "Only issued credit bills can be marked paid" }, 409, origin);
    const r = await env.DB.prepare("INSERT OR IGNORE INTO invoice_payments (invoice_id, mode, paid_at) VALUES (?, ?, ?)")
      .bind(id, mode, new Date().toISOString()).run();
    if (r.meta.changes === 0) return json({ error: "This bill is already marked paid" }, 409, origin);
    return json({ success: true }, 200, origin);
  }

  // Cancel a bill (number is kept, as GST requires; stock goes back for counter/repair bills)
  if (p === "/admin/invoices/cancel" && request.method === "POST") {
    let body: any;
    try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400, origin); }
    const id = deps.cleanText(body?.id, 20);
    const reason = deps.cleanText(body?.reason, 150);
    if (reason.length < 3) return json({ error: "Give a short reason for cancelling" }, 400, origin);
    const inv = await env.DB.prepare("SELECT lines, stock_deducted FROM invoices WHERE id = ?").bind(id).first<any>();
    const claim = await env.DB.prepare(
      "UPDATE invoices SET status = 'cancelled', cancel_reason = ?, cancelled_at = ? WHERE id = ? AND status = 'issued'"
    ).bind(reason, new Date().toISOString(), id).run();
    if (!inv || claim.meta.changes === 0) return json({ error: "Bill not found or already cancelled" }, 409, origin);
    if (inv.stock_deducted) {
      const lines: LineOut[] = JSON.parse(inv.lines);
      const back = lines.filter((l) => l.productId);
      if (back.length)
        await env.DB.batch(back.map((l) => env.DB.prepare("UPDATE products SET stock = stock + ? WHERE id = ?").bind(l.qty, l.productId)));
    }
    return json({ success: true }, 200, origin);
  }

  return null;
}

type IssueArgs = { type: string; refId: string; lines: LineInput[]; cust: any; mode: string; notes: string; deductStock: boolean };
type IssueResult = { ok: true; id: string } | { ok: false; status: number; error: string };

/** Number and save one GST bill (shared by the Billing screen and automatic order bills). */
async function issueInvoice(env: BillingEnv, s: Settings, a: IssueArgs): Promise<IssueResult> {
  const { type, refId, lines, cust, mode, notes, deductStock } = a;
  const shopState = s.gstin.slice(0, 2);
    const interState = cust.state !== shopState;
    // An online order's prices are what the customer actually paid, so they always include GST.
    const inclusive = type === "order" ? true : s.prices_include_gst === "1";
    const calc = computeInvoice(lines, { pricesIncludeGst: inclusive, interState });
    if (calc.totals.grandPaise <= 0 && lines.every((l) => l.unitPaise === 0))
      return { ok: false, status: 400, error: "Enter the prices before saving the bill" };

    const now = new Date();
    const fy = financialYear(now);
    const token = crypto.randomUUID();
    const seller = {
      name: s.legal_name || s.shop_name, shopName: s.shop_name, gstin: s.gstin, address: s.address,
      city: s.city, pin: s.pin, phone: s.phone, email: s.email, stateCode: shopState, state: STATES[shopState],
    };
    const stmts: D1PreparedStatement[] = [
      env.DB.prepare(
        "INSERT INTO invoice_counter (fy, last) VALUES (?, 1) ON CONFLICT(fy) DO UPDATE SET last = last + 1"
      ).bind(fy),
    ];
    if (deductStock) {
      for (const l of calc.lines) {
        if (!l.productId) continue;
        // The CHECK (stock >= 0) constraint makes the whole bill fail if stock ran out meanwhile.
        stmts.push(env.DB.prepare("UPDATE products SET stock = stock - ? WHERE id = ?").bind(l.qty, l.productId));
      }
    }
    stmts.push(
      env.DB.prepare(
        `INSERT INTO invoices (id, fy, seq, type, ref_id, created, customer, seller, lines, totals,
           inter_state, prices_include_gst, payment_mode, notes, status, stock_deducted, token)
         VALUES (
           ? || '/' || ? || '/' || printf('%04d', (SELECT last FROM invoice_counter WHERE fy = ?)),
           ?, (SELECT last FROM invoice_counter WHERE fy = ?), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'issued', ?, ?)`
      ).bind(
        s.invoice_prefix, fy, fy, fy, fy, type, refId, now.toISOString(),
        JSON.stringify(cust), JSON.stringify(seller), JSON.stringify(calc.lines), JSON.stringify(calc.totals),
        interState ? 1 : 0, inclusive ? 1 : 0, mode, notes, deductStock ? 1 : 0, token
      )
    );
    // Remember HSN / GST rate per product for next time.
    for (const l of calc.lines) {
      if (!l.productId) continue;
      stmts.push(
        env.DB.prepare(
          `INSERT INTO product_tax (product_id, hsn, gst_rate) VALUES (?, ?, ?)
           ON CONFLICT(product_id) DO UPDATE SET hsn = excluded.hsn, gst_rate = excluded.gst_rate`
        ).bind(l.productId, l.hsn, l.gstRate)
      );
    }
    try {
      await env.DB.batch(stmts);
    } catch (err: any) {
      const msg = String(err?.message || err);
      if (/CHECK|constraint/i.test(msg) && !/UNIQUE/i.test(msg))
        return { ok: false, status: 409, error: "Not enough stock for one of the items. Refresh and try again." };
      if (/UNIQUE/i.test(msg)) return { ok: false, status: 409, error: "This order or repair was just invoiced. Refresh the list." };
      throw err;
    }
    const inv = await env.DB.prepare("SELECT id FROM invoices WHERE token = ?").bind(token).first<{ id: string }>();
    return inv ? { ok: true, id: inv.id } : { ok: false, status: 500, error: "Bill could not be saved" };
}

/**
 * Make the GST bill for an online order automatically: when the payment is confirmed
 * (online / UPI), or when a cash order is packed or made ready. Does nothing if the order
 * already has a bill. Never throws: a problem is returned so the caller can show it.
 */
export async function autoInvoiceOrder(env: BillingEnv, deps: Deps, orderId: string): Promise<{ id?: string; error?: string }> {
  try {
    const existing = await env.DB.prepare("SELECT id FROM invoices WHERE type = 'order' AND ref_id = ? AND status = 'issued'")
      .bind(orderId).first<{ id: string }>();
    if (existing) return { id: existing.id };
    const s = await loadSettings(env);
    const problem = settingsProblem(s);
    if (problem) return { error: problem };
    const o = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(orderId).first<any>();
    if (!o) return { error: "Order not found" };
    if (["created", "awaiting_payment", "cancelled", "paid_stock_issue"].includes(o.status))
      return { error: "This order isn't confirmed yet" };
    const src = await orderSource(env, o, s);
    const parsed = parseLines(src.lines, deps, s);
    if (!parsed.ok) return { error: parsed.error };
    const pc = parseCustomer(src.customer, deps, s.gstin.slice(0, 2));
    if ("error" in pc) return { error: pc.error };
    const r = await issueInvoice(env, s, {
      type: "order", refId: o.id, lines: parsed.lines, cust: pc.c, mode: src.paymentMode, notes: src.notes || "", deductStock: false,
    });
    if (r.ok) return { id: r.id };
    // Someone (or another request) billed it at the same moment: use that bill.
    const again = await env.DB.prepare("SELECT id FROM invoices WHERE type = 'order' AND ref_id = ? AND status = 'issued'")
      .bind(orderId).first<{ id: string }>();
    return again ? { id: again.id } : { error: r.error };
  } catch (err) {
    console.error("Automatic bill failed", orderId, err);
    return { error: "Automatic bill failed. Make it from Billing." };
  }
}

/** Bill lines and customer for an online order. Prices are as charged on the shop. */
async function orderSource(env: BillingEnv, o: any, s: Settings) {
  const items: { id: string; name: string; qty: number; price: number }[] = JSON.parse(o.items || "[]");
  const tax = new Map<string, { hsn: string; gst_rate: number }>();
  for (const it of items) {
    const t = await env.DB.prepare("SELECT hsn, gst_rate FROM product_tax WHERE product_id = ?").bind(it.id).first<any>();
    if (t) tax.set(it.id, t);
  }
  const lines: any[] = items.map((it) => ({
    productId: it.id, desc: it.name, hsn: tax.get(it.id)?.hsn || s.default_hsn, qty: it.qty,
    unitRupees: it.price, discountRupees: 0, gstRate: tax.get(it.id)?.gst_rate ?? Number(s.default_gst_rate),
  }));
  // Offer code discount: shared across the item lines in proportion to their value (to the paisa),
  // so the bill's total matches what the customer paid and GST is on the discounted price.
  const discountPaise = Math.round(Number(o.discount || 0) * 100);
  if (discountPaise > 0 && lines.length) {
    const values = lines.map((l) => Math.round(l.unitRupees * 100) * l.qty);
    const totalValue = values.reduce((a, v) => a + v, 0);
    let left = discountPaise;
    lines.forEach((l, i) => {
      const share = i === lines.length - 1 ? left : Math.min(left, Math.floor((discountPaise * values[i]) / totalValue));
      left -= share;
      l.discountRupees = share / 100;
    });
  }
  if (o.delivery_fee > 0)
    lines.push({ desc: "Delivery charges", hsn: s.delivery_sac, qty: 1, unitRupees: o.delivery_fee, discountRupees: 0, gstRate: 18 });
  const address = [o.address, o.city, o.pin].filter(Boolean).join(", ");
  return {
    customer: { name: o.customer_name, phone: o.customer_phone, gstin: "", address, stateCode: s.gstin.slice(0, 2) || "33" },
    lines,
    paymentMode: o.payment_method === "online" ? "online" : o.payment_method === "upi" ? "upi" : "cash",
    order: { status: o.status, created: o.created },
    notes: o.coupon_code ? `Offer ${o.coupon_code} applied: ₹${Number(o.discount).toLocaleString("en-IN")} off` : "",
  };
}
