// KB Computers: WhatsApp alerts to the shop owner (CallMeBot), daily sales summary and low-stock list.
//
// WhatsApp alert setup (one time, free, about 2 minutes):
//   1. Open https://www.callmebot.com/blog/free-api-whatsapp-messages/ and save the CallMeBot number shown there.
//   2. From your WhatsApp, send it: I allow callmebot to send me messages
//   3. It replies with your API key. Enter your number + that key in Shop manager → Today → Alerts.
// CallMeBot can only message the phone that asked for the key, so alerts can't go anywhere else.
// Without it, everything else works; alerts are simply skipped.

export interface ReportsEnv {
  DB: D1Database;
}

type Json = (data: unknown, status: number, origin: string | null) => Response;

/** Items at or below this stock are shown as "low" and listed for reordering. */
export const LOW_STOCK = 2;

const IST_OFFSET_MS = 5.5 * 3600 * 1000;
const rupees = (paise: number) => "₹" + (Math.round(paise) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });

/** Today's date in India, as YYYY-MM-DD. */
export function istToday(now = Date.now()): string {
  return new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** The start and end of an Indian calendar day, as UTC ISO strings (how times are stored). */
function istRange(date: string): [string, string] {
  const start = new Date(date + "T00:00:00+05:30").getTime();
  return [new Date(start).toISOString(), new Date(start + 86400000).toISOString()];
}

// ---------------------------------------------------------------- WhatsApp alerts

async function getSetting(env: ReportsEnv, key: string): Promise<string> {
  const r = await env.DB.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first<{ value: string }>();
  return r?.value ?? "";
}

async function setSetting(env: ReportsEnv, key: string, value: string): Promise<void> {
  await env.DB.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(key, value).run();
}

/** Sends one WhatsApp message to the owner. Returns "" when sent, otherwise the reason. */
async function sendWhatsApp(phone: string, apikey: string, text: string): Promise<string> {
  const url = "https://api.callmebot.com/whatsapp.php?phone=%2B" + phone +
    "&apikey=" + encodeURIComponent(apikey) + "&text=" + encodeURIComponent(text.slice(0, 1500));
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  const body = (await res.text().catch(() => "")).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  if (res.ok && !/error|invalid|not (allowed|activated)|wrong/i.test(body)) return "";
  return body.slice(0, 160) || "WhatsApp service didn't answer (HTTP " + res.status + ")";
}

/** Sends an alert to the shop owner's WhatsApp. Never throws; does nothing if not set up. */
export async function notify(env: ReportsEnv, text: string): Promise<boolean> {
  try {
    const phone = await getSetting(env, "alert_wa_phone");
    const apikey = await getSetting(env, "alert_wa_apikey");
    if (!phone || !apikey) return false;
    const problem = await sendWhatsApp(phone, apikey, text);
    if (problem) console.error("WhatsApp alert failed:", problem);
    return !problem;
  } catch (err) {
    console.error("WhatsApp alert failed", err);
    return false;
  }
}

/** Short item list for alerts: "RAM 8GB ×1, SSD ×2". */
export function itemsText(itemsJson: string): string {
  try {
    const items = JSON.parse(itemsJson) as { name?: string; qty?: number }[];
    const list = items.map((i) => `${i.name || "item"} ×${i.qty || 1}`).join(", ");
    return list.length > 300 ? list.slice(0, 297) + "…" : list;
  } catch {
    return "";
  }
}

// ---------------------------------------------------------------- Daily summary

export async function dailySummary(env: ReportsEnv, date: string) {
  const [from, to] = istRange(date);

  // Bills made that day (cancelled ones are counted separately).
  const { results: bills } = await env.DB.prepare(
    "SELECT type, payment_mode, totals FROM invoices WHERE status = 'issued' AND created >= ? AND created < ?"
  ).bind(from, to).all<{ type: string; payment_mode: string; totals: string }>();
  const byType: { counter: { count: number; paise: number }; order: { count: number; paise: number }; repair: { count: number; paise: number }; [k: string]: { count: number; paise: number } } = {
    counter: { count: 0, paise: 0 }, order: { count: 0, paise: 0 }, repair: { count: 0, paise: 0 },
  };
  const byMode: Record<string, number> = {};
  const gst = { taxablePaise: 0, cgstPaise: 0, sgstPaise: 0, igstPaise: 0, grandPaise: 0 };
  for (const b of bills ?? []) {
    const t = JSON.parse(b.totals);
    const slot = byType[b.type] ?? (byType[b.type] = { count: 0, paise: 0 });
    slot.count++;
    slot.paise += t.grandPaise;
    byMode[b.payment_mode] = (byMode[b.payment_mode] || 0) + t.grandPaise;
    for (const k of Object.keys(gst) as (keyof typeof gst)[]) gst[k] += t[k] || 0;
  }
  const cancelled = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM invoices WHERE status = 'cancelled' AND cancelled_at >= ? AND cancelled_at < ?"
  ).bind(from, to).first<{ n: number }>();

  // Credit bills paid that day (money received for older bills).
  const { results: settled } = await env.DB.prepare(
    `SELECT p.mode, i.totals FROM invoice_payments p JOIN invoices i ON i.id = p.invoice_id
     WHERE i.status = 'issued' AND p.paid_at >= ? AND p.paid_at < ?`
  ).bind(from, to).all<{ mode: string; totals: string }>();
  const creditSettled: Record<string, number> = {};
  for (const s of settled ?? []) creditSettled[s.mode] = (creditSettled[s.mode] || 0) + JSON.parse(s.totals).grandPaise;

  // Website orders placed that day.
  const { results: orders } = await env.DB.prepare(
    "SELECT status, payment_method, amount FROM orders WHERE created >= ? AND created < ?"
  ).bind(from, to).all<{ status: string; payment_method: string; amount: number }>();
  const confirmed = (orders ?? []).filter((o) => !["created", "awaiting_payment", "cancelled"].includes(o.status));
  const webOrders = {
    count: confirmed.length,
    paise: confirmed.reduce((a, o) => a + o.amount, 0),
    online: confirmed.filter((o) => o.payment_method === "online").length,
    upi: confirmed.filter((o) => o.payment_method === "upi").length,
    cash: confirmed.filter((o) => o.payment_method === "cash").length,
    cancelled: (orders ?? []).filter((o) => o.status === "cancelled").length,
  };

  // Repairs.
  const newRepairs = await env.DB.prepare("SELECT COUNT(*) AS n FROM repairs WHERE created >= ? AND created < ?")
    .bind(from, to).first<{ n: number }>();
  const doneRepairs = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM repairs WHERE status = 'Completed' AND updated_at >= ? AND updated_at < ?"
  ).bind(from, to).first<{ n: number }>();

  return {
    date,
    bills: { ...byType, cancelled: cancelled?.n || 0 },
    byMode,
    creditSettled,
    gst,
    webOrders,
    repairs: { new: newRepairs?.n || 0, completed: doneRepairs?.n || 0 },
  };
}

/** Things waiting for the shop right now (not tied to a date). */
export async function pendingWork(env: ReportsEnv) {
  const one = async (sql: string) => (await env.DB.prepare(sql).first<{ n: number }>())?.n || 0;
  const { results: low } = await env.DB.prepare(
    "SELECT id, name, stock FROM products WHERE stock <= ? ORDER BY stock, name LIMIT 100"
  ).bind(LOW_STOCK).all<{ id: string; name: string; stock: number }>();
  return {
    toPack: await one("SELECT COUNT(*) AS n FROM orders WHERE status IN ('placed', 'paid')"),
    toShip: await one("SELECT COUNT(*) AS n FROM orders WHERE status = 'packed' AND delivery_type = 'delivery'"),
    upiToCheck: await one("SELECT COUNT(*) AS n FROM orders WHERE status = 'awaiting_payment' AND payment_id != ''"),
    repairsReady: await one("SELECT COUNT(*) AS n FROM repairs WHERE status = 'Ready for Pickup'"),
    repairsOpen: await one("SELECT COUNT(*) AS n FROM repairs WHERE status IN ('Awaiting Accessories', 'In Progress')"),
    creditDuePaise: await (async () => {
      const { results } = await env.DB.prepare(
        `SELECT i.totals FROM invoices i LEFT JOIN invoice_payments p ON p.invoice_id = i.id
         WHERE i.status = 'issued' AND i.payment_mode = 'credit' AND p.invoice_id IS NULL`
      ).all<{ totals: string }>();
      return (results ?? []).reduce((a, r) => a + JSON.parse(r.totals).grandPaise, 0);
    })(),
    lowStock: low ?? [],
  };
}

const MODE_LABEL: Record<string, string> = {
  cash: "Cash", upi: "UPI", card: "Card", online: "Online", bank: "Bank transfer", credit: "Credit (to collect)",
};

/** The evening message: today's sales, what's pending and what to reorder. */
export async function digestText(env: ReportsEnv, date = istToday()): Promise<string> {
  const s = await dailySummary(env, date);
  const p = await pendingWork(env);
  const total = s.bills.counter.paise + s.bills.order.paise + s.bills.repair.paise;
  const lines = [
    `📊 KB Computers · ${new Date(date + "T12:00:00+05:30").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}`,
    ``,
    `Total billed: ${rupees(total)}`,
    `• Counter: ${s.bills.counter.count} bill(s) · ${rupees(s.bills.counter.paise)}`,
    `• Online orders: ${s.bills.order.count} bill(s) · ${rupees(s.bills.order.paise)}`,
    `• Repairs: ${s.bills.repair.count} bill(s) · ${rupees(s.bills.repair.paise)}`,
    ...Object.entries(s.byMode).map(([m, v]) => `   ${MODE_LABEL[m] || m}: ${rupees(v)}`),
    `GST: ${rupees(s.gst.cgstPaise + s.gst.sgstPaise + s.gst.igstPaise)} (on ${rupees(s.gst.taxablePaise)} taxable)`,
    ``,
    `🛒 New website orders: ${s.webOrders.count}` + (s.webOrders.cancelled ? ` · cancelled ${s.webOrders.cancelled}` : ""),
    `🔧 Repairs: ${s.repairs.new} new · ${s.repairs.completed} completed`,
  ];
  const todo = [
    p.toPack && `${p.toPack} order(s) to pack`,
    p.toShip && `${p.toShip} to ship`,
    p.upiToCheck && `${p.upiToCheck} UPI payment(s) to check`,
    p.repairsReady && `${p.repairsReady} repair(s) waiting for pickup`,
  ].filter(Boolean);
  if (todo.length) lines.push(``, `⏳ Pending: ${todo.join(", ")}`);
  if (p.lowStock.length) {
    lines.push(``, `📦 Reorder (${LOW_STOCK} or fewer left):`);
    for (const i of p.lowStock.slice(0, 30)) lines.push(`• ${i.name}: ${i.stock === 0 ? "OUT OF STOCK" : i.stock + " left"}`);
    if (p.lowStock.length > 30) lines.push(`…and ${p.lowStock.length - 30} more`);
  }
  return lines.join("\n");
}

/** Hourly cron: send the evening summary once, in the 8–9 PM hour (India time). */
export async function eveningDigest(env: ReportsEnv, now = Date.now()): Promise<boolean> {
  const istHour = new Date(now + IST_OFFSET_MS).getUTCHours();
  if (istHour !== 20) return false;
  const today = istToday(now);
  if ((await getSetting(env, "digest_sent_on")) === today) return false;
  if (!(await getSetting(env, "alert_wa_apikey"))) return false;
  await setSetting(env, "digest_sent_on", today);
  return notify(env, await digestText(env, today));
}

// ---------------------------------------------------------------- Admin endpoints

/** /admin/summary and /admin/alerts/*. Returns null if the path isn't one of these. Caller checks admin login. */
export async function handleReports(request: Request, env: ReportsEnv, url: URL, json: Json, origin: string | null): Promise<Response | null> {
  const p = url.pathname;

  if (request.method === "GET" && p === "/admin/summary") {
    const date = url.searchParams.get("date") || istToday();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(Date.parse(date))) return json({ error: "Invalid date" }, 400, origin);
    return json({ today: istToday(), summary: await dailySummary(env, date), pending: await pendingWork(env), lowStockLimit: LOW_STOCK }, 200, origin);
  }

  if (request.method === "GET" && p === "/admin/alerts/status") {
    const phone = await getSetting(env, "alert_wa_phone");
    const connected = !!phone && !!(await getSetting(env, "alert_wa_apikey"));
    // The API key is never sent back to the browser.
    return json({ connected, phone: connected ? "+" + phone.slice(0, 2) + " " + phone.slice(2, 7) + " " + phone.slice(7) : "" }, 200, origin);
  }

  if (request.method === "POST" && p === "/admin/alerts/connect") {
    let body: any;
    try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400, origin); }
    let phone = String(body?.phone ?? "").replace(/\D/g, "");
    if (/^[6-9]\d{9}$/.test(phone)) phone = "91" + phone;
    if (!/^91[6-9]\d{9}$/.test(phone)) return json({ error: "Enter your 10-digit WhatsApp number" }, 400, origin);
    const apikey = String(body?.apikey ?? "").trim();
    if (!/^[A-Za-z0-9]{4,32}$/.test(apikey)) return json({ error: "Enter the API key exactly as CallMeBot sent it (numbers)" }, 400, origin);
    const problem = await sendWhatsApp(phone, apikey,
      "✅ KB Computers alerts are on. You'll get a WhatsApp here for every new order, payment and repair, plus a summary every evening.")
      .catch(() => "Couldn't reach the WhatsApp service. Try again in a minute.");
    if (problem) return json({ error: "WhatsApp didn't accept it: " + problem + ". Check the number and API key." }, 400, origin);
    await setSetting(env, "alert_wa_phone", phone);
    await setSetting(env, "alert_wa_apikey", apikey);
    return json({ success: true }, 200, origin);
  }

  if (request.method === "POST" && p === "/admin/alerts/test") {
    const ok = await notify(env, await digestText(env));
    return ok ? json({ success: true }, 200, origin) : json({ error: "Couldn't send. Check the WhatsApp alert setup." }, 400, origin);
  }

  if (request.method === "POST" && p === "/admin/alerts/disconnect") {
    await env.DB.prepare("DELETE FROM settings WHERE key IN ('alert_wa_phone', 'alert_wa_apikey')").run();
    return json({ success: true }, 200, origin);
  }

  return null;
}
