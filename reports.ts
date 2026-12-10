// KB Computers: daily sales summary, pending work and low-stock (reorder) list for the Today screen.

export interface ReportsEnv {
  DB: D1Database;
}

type Json = (data: unknown, status: number, origin: string | null) => Response;

/** Items at or below this stock are shown as "low" and listed for reordering. */
export const LOW_STOCK = 2;

const IST_OFFSET_MS = 5.5 * 3600 * 1000;

/** Today's date in India, as YYYY-MM-DD. */
export function istToday(now = Date.now()): string {
  return new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** The start and end of an Indian calendar day, as UTC ISO strings (how times are stored). */
function istRange(date: string): [string, string] {
  const start = new Date(date + "T00:00:00+05:30").getTime();
  return [new Date(start).toISOString(), new Date(start + 86400000).toISOString()];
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
    // Customers waiting for an item that is now back in stock (the table is created when the shop page first loads).
    stockAlertsReady: await one(
      "SELECT COUNT(*) AS n FROM stock_alerts a JOIN products p ON p.id = a.product_id WHERE a.informed_at = '' AND p.stock > 0"
    ).catch(() => 0),
  };
}

// ---------------------------------------------------------------- Admin endpoints

/** /admin/summary. Returns null for any other path. Caller checks admin login. */
export async function handleReports(request: Request, env: ReportsEnv, url: URL, json: Json, origin: string | null): Promise<Response | null> {
  const p = url.pathname;

  if (request.method === "GET" && p === "/admin/summary") {
    const date = url.searchParams.get("date") || istToday();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(Date.parse(date))) return json({ error: "Invalid date" }, 400, origin);
    return json({ today: istToday(), summary: await dailySummary(env, date), pending: await pendingWork(env), lowStockLimit: LOW_STOCK }, 200, origin);
  }

  return null;
}
