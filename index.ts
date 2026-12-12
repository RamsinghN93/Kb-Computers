import { handleBilling, publicShopInfo, customerInvoice, autoInvoiceOrder } from "./billing";
import { handleReports } from "./reports";
﻿/**
 * KB Computers – Cloudflare Worker + D1
 * Hardened: secrets via env, input sanitization, CORS lockdown,
 * atomic-ish stock reserve, server-only auth checks.
 *
 * REQUIRED SECRETS (set with wrangler, never commit real passwords):
 *   wrangler secret put ADMIN_PASSWORD
 *   wrangler secret put STAFF_PASSWORD
 */

export interface Env {
  DB: D1Database;
  ADMIN_PASSWORD: string;
  STAFF_PASSWORD: string;
  RAZORPAY_KEY_ID: string;
  RAZORPAY_KEY_SECRET: string;
  RAZORPAY_WEBHOOK_SECRET: string;
  /** The website files (index.html, admin.html, *.js, *.css), from [assets] in wrangler.toml. */
  ASSETS?: { fetch(request: Request): Promise<Response> };
  /** Direct UPI payments: your UPI ID and the name customers see (wrangler.toml [vars]). */
  UPI_ID?: string;
  UPI_NAME?: string;
  /** Optional extra secret for signing login sessions. */
  SESSION_SECRET?: string;
}

const ALLOWED_ORIGINS = [
  "https://kb-computers-api.nramsingh93.workers.dev", // the website, served by this Worker
  "https://kb-computers.pages.dev", // Cloudflare Pages, if used instead
  "https://ramsinghn93.github.io", // old GitHub Pages site; remove once it's switched off
  "http://localhost:5500",
  "http://127.0.0.1:5500",
];

const MAX_NAME = 80;
const MAX_TEXT = 1000;
const MAX_ID = 32;
const MAX_ITEMS_PER_RESERVE = 30;
const MAX_BODY_BYTES = 32 * 1024; // the largest real request (a full cart) is a few KB
// Product photos are resized on the phone before upload; this is a generous ceiling.
const MAX_IMAGE_BYTES = 600 * 1024;
const MAX_UPLOAD_BODY_BYTES = 900 * 1024; // base64 of MAX_IMAGE_BYTES plus JSON
const PHOTO_UPLOAD_PATHS = ["/admin/product/image", "/staff/product/image"];

function corsHeaders(origin: string | null): HeadersInit {
  const allow =
    origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers":
      "Content-Type",
    "Access-Control-Max-Age": "86400",
    "X-Content-Type-Options": "nosniff",
  };
}

function json(
  data: unknown,
  status = 200,
  origin: string | null = null
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...corsHeaders(origin),
    },
  });
}

/** Strip control chars and limit length – defense against injection / log spam */
function cleanText(value: unknown, max = MAX_TEXT): string {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, max);
}

function cleanPhone(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "").slice(-10);
}

function validIndianMobile(phone: string): boolean {
  return /^[6-9]\d{9}$/.test(phone);
}

function makeId(): string {
  return (
    "KB-" +
    crypto.randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase()
  );
}

/**
 * Constant-time compare. `a` is the value sent by the client, `b` the secret.
 * The loop always runs over the client's length, so the time taken does not
 * reveal how long the secret is (the old version returned early on a length mismatch).
 */
function timingSafeEqual(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const encoder = new TextEncoder();
  const bufA = encoder.encode(a);
  const bufB = encoder.encode(b);
  if (bufA.byteLength === 0 || bufB.byteLength === 0) return false;
  let diff = bufA.byteLength ^ bufB.byteLength;
  for (let i = 0; i < bufA.byteLength; i++) {
    diff |= bufA[i] ^ bufB[i % bufB.byteLength];
  }
  return diff === 0;
}

// ---------- Security headers (added to every API response) ----------

const SECURITY_HEADERS: Record<string, string> = {
  // The API only returns JSON, so nothing should ever render or frame it.
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  // Blocks other sites from embedding responses via <img>/<script>; normal CORS fetches are unaffected.
  "Cross-Origin-Resource-Policy": "same-origin",
};

// ---------- Product photos ----------

/** Works out the real image type from the file's first bytes. Only JPEG, PNG and WebP are allowed (no SVG). */
function sniffImage(b: Uint8Array): string | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a)
    return "image/png";
  if (b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50)
    return "image/webp";
  return null;
}

/** Decodes and checks an uploaded photo. Returns the bytes and type, or an error message. */
function parsePhoto(raw: unknown): { ok: true; b64: string; mime: string; size: number } | { ok: false; error: string } {
  let b64 = String(raw ?? "");
  const comma = b64.indexOf(",");
  if (b64.startsWith("data:") && comma > 0) b64 = b64.slice(comma + 1);
  b64 = b64.replace(/\s/g, "");
  if (!b64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return { ok: false, error: "That file is not a valid image" };
  let bin: string;
  try { bin = atob(b64); } catch { return { ok: false, error: "That file is not a valid image" }; }
  if (bin.length > MAX_IMAGE_BYTES) return { ok: false, error: "Photo is too large. Please use a smaller photo." };
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const mime = sniffImage(bytes);
  if (!mime) return { ok: false, error: "Only JPEG, PNG or WebP photos are allowed" };
  return { ok: true, b64, mime, size: bytes.length };
}

/** Adds an `image` address to each product that has a photo (with a version so browsers refresh it). */
function withImageUrls(rows: any[]): any[] {
  return rows.map(({ img_at, ...p }) => ({
    ...p,
    image: img_at ? `/images/${encodeURIComponent(p.id)}?v=${(Date.parse(img_at) || 0).toString(36)}` : "",
  }));
}

/** Extra photos (slots 2–4) for the product page gallery; the main photo stays in product_images. */
const MAX_PHOTOS = 4;
async function withPhotos(env: Env, rows: any[]): Promise<any[]> {
  const list = withImageUrls(rows);
  const { results } = await env.DB.prepare("SELECT product_id, slot, updated_at FROM product_photos ORDER BY slot")
    .all<{ product_id: string; slot: number; updated_at: string }>();
  const extra = new Map<string, { slot: number; url: string }[]>();
  for (const r of results ?? []) {
    const url = `/images/${encodeURIComponent(r.product_id)}?slot=${r.slot}&v=${(Date.parse(r.updated_at) || 0).toString(36)}`;
    extra.set(r.product_id, [...(extra.get(r.product_id) || []), { slot: r.slot, url }]);
  }
  return list.map((p) => ({
    ...p,
    // photos[i] = { slot, url }; slot 1 is the main photo.
    photos: [...(p.image ? [{ slot: 1, url: p.image }] : []), ...(extra.get(p.id) || [])],
  }));
}

const PRODUCTS_WITH_IMAGES_SQL = `SELECT p.id, p.name, p.price, p.icon, p.tag, p.stock,
     p.category, p.brand, p.mrp, p.description, p.specs, p.warranty, pi.updated_at AS img_at
   FROM products p LEFT JOIN product_images pi ON pi.product_id = p.id ORDER BY p.id`;

/** Shop categories (the admin picks one per product; customers filter by them). */
const CATEGORIES = [
  "Laptops", "Desktops", "Monitors", "Processors", "Motherboards", "RAM", "Storage", "Graphics Cards",
  "Power Supply", "Cabinets", "Keyboards & Mice", "Audio", "Printers", "Networking", "Accessories", "Software", "Other",
];

/**
 * Product detail columns and the "notify me" table were added after launch. They are
 * created automatically the first time they're needed, so nothing has to be run by hand.
 */
/**
 * Banner photos for the big homepage slider (slides 1–3). The owner uploads them in /manage.
 * mode "full": the picture fills the whole slide (it carries its own words);
 * mode "side": the picture replaces the drawing and the slide's words stay.
 */
const BANNER_SLOTS = 3;
let bannersReady = false;
async function ensureBanners(env: Env): Promise<void> {
  if (bannersReady) return;
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS banners (
       slot INTEGER PRIMARY KEY CHECK (slot BETWEEN 1 AND 3),
       mode TEXT NOT NULL DEFAULT 'full',
       mime TEXT NOT NULL,
       data TEXT NOT NULL,
       bytes INTEGER NOT NULL,
       updated_at TEXT NOT NULL
     )`
  ).run();
  bannersReady = true;
}

let catalogReady = false;
async function ensureCatalog(env: Env): Promise<void> {
  if (catalogReady) return;
  const { results } = await env.DB.prepare("PRAGMA table_info(products)").all<{ name: string }>();
  const have = new Set((results ?? []).map((c) => c.name));
  const cols: [string, string][] = [
    ["category", "TEXT DEFAULT ''"], ["brand", "TEXT DEFAULT ''"], ["mrp", "INTEGER DEFAULT 0"],
    ["description", "TEXT DEFAULT ''"], ["specs", "TEXT DEFAULT ''"], ["warranty", "TEXT DEFAULT ''"],
  ];
  for (const [col, type] of cols) {
    if (have.has(col)) continue;
    try {
      await env.DB.prepare(`ALTER TABLE products ADD COLUMN ${col} ${type}`).run();
    } catch (err) {
      if (!/duplicate column/i.test(String((err as any)?.message || err))) throw err;
    }
  }
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS product_photos (
       product_id TEXT NOT NULL,
       slot INTEGER NOT NULL CHECK (slot BETWEEN 2 AND 4),
       mime TEXT NOT NULL,
       data TEXT NOT NULL,
       bytes INTEGER NOT NULL,
       updated_at TEXT NOT NULL,
       updated_by TEXT NOT NULL DEFAULT '',
       PRIMARY KEY (product_id, slot)
     )`
  ).run();
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS stock_alerts (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       product_id TEXT NOT NULL,
       name TEXT NOT NULL,
       phone TEXT NOT NULL,
       created TEXT NOT NULL,
       informed_at TEXT NOT NULL DEFAULT '',
       UNIQUE (product_id, phone)
     )`
  ).run();
  catalogReady = true;
}

// ---------- Direct UPI payments ----------

/** Returns the shop's UPI details if they are set and look valid. */
function upiConfig(env: Env): { id: string; name: string } | null {
  const id = (env.UPI_ID || "").trim();
  if (!/^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/.test(id)) return null;
  const name = cleanText(env.UPI_NAME || "KB Computers", 50) || "KB Computers";
  return { id, name };
}

/** upi:// payment link with the amount filled in. Built on the server so the amount can't be changed. */
function upiLink(upi: { id: string; name: string }, rupees: number, orderId: string): string {
  const q = new URLSearchParams({
    pa: upi.id,
    pn: upi.name,
    am: rupees.toFixed(2),
    cu: "INR",
    tn: `KB Computers order ${orderId}`,
  });
  return "upi://pay?" + q.toString().replace(/\+/g, "%20");
}

// ---------- Website pages (served from [assets]) ----------

// The Worker's workers.dev address. Pages served by the Worker use 'self' for their own
// address (any domain); this extra entry only matters for the GitHub Pages copy.
const API_ORIGIN = "https://kb-computers-api.nramsingh93.workers.dev";

// Strict CSP: nothing inline, nothing from other sites except Razorpay checkout on the shop.
const SHOP_CSP = [
  "default-src 'none'",
  "script-src 'self' https://checkout.razorpay.com",
  "style-src 'self'",
  `img-src 'self' data: ${API_ORIGIN} https://*.razorpay.com`,
  "font-src 'self'",
  `connect-src 'self' ${API_ORIGIN} https://*.razorpay.com`,
  "frame-src https://*.razorpay.com",
  "form-action 'self' https://*.razorpay.com",
  "base-uri 'none'",
  "object-src 'none'",
  "manifest-src 'self'",
  "frame-ancestors 'none'",
  "upgrade-insecure-requests",
].join("; ");

const STAFF_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  `img-src 'self' ${API_ORIGIN}`,
  "font-src 'self'",
  `connect-src 'self' ${API_ORIGIN}`,
  "frame-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "upgrade-insecure-requests",
].join("; ");

const PAGE_HEADERS: Record<string, string> = {
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy":
    'camera=(), microphone=(), geolocation=(), usb=(), serial=(), magnetometer=(), gyroscope=(), accelerometer=(), payment=(self "https://checkout.razorpay.com" "https://api.razorpay.com")',
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
  "Cross-Origin-Resource-Policy": "same-origin",
};

function isWebsitePath(path: string): boolean {
  return path === "/" || /^\/[a-z0-9-]+(\.html|\.js|\.css)?$/.test(path) ||
    /^\/(manifest\.webmanifest|icon-(192|512|maskable)\.png|apple-touch-icon\.png)$/.test(path);
}

function isStaffPage(path: string): boolean {
  return /^\/(admin|staff|manage)/.test(path) && !path.startsWith("/admin/") && !path.startsWith("/staff/");
}

/** Admin/staff screens shown as tabs inside /manage may be framed by this site only. */
function isFramedScreen(path: string): boolean {
  return /^\/(admin|admin-orders|admin-billing|admin-today|staff)(\.html)?$/.test(path);
}

/** Adds the security headers to a website file served from [assets]. */
function withPageHeaders(res: Response, path: string): Response {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(PAGE_HEADERS)) out.headers.set(k, v);
  out.headers.delete("Access-Control-Allow-Origin");
  let csp = isStaffPage(path) ? STAFF_CSP : SHOP_CSP;
  if (/^\/manage(\.html)?$/.test(path)) csp = csp.replace("frame-src 'none'", "frame-src 'self'");
  if (isFramedScreen(path)) {
    csp = csp.replace("frame-ancestors 'none'", "frame-ancestors 'self'");
    out.headers.set("X-Frame-Options", "SAMEORIGIN");
  }
  out.headers.set("Content-Security-Policy", csp);
  if (isStaffPage(path)) {
    out.headers.set("Cache-Control", "no-store");
    out.headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  return out;
}

/** Reads a request body, giving up (null) as soon as it passes `max` bytes. */
async function readCappedBody(request: Request, max: number): Promise<ArrayBuffer | null> {
  if (Number(request.headers.get("Content-Length") || "0") > max) return null;
  if (!request.body) return new ArrayBuffer(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) { out.set(c, offset); offset += c.byteLength; }
  return out.buffer;
}

function withSecurityHeaders(res: Response): Response {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    // A route may loosen this one on purpose (public product photos).
    if (k === "Cross-Origin-Resource-Policy" && out.headers.has(k)) continue;
    out.headers.set(k, v);
  }
  // Responses contain stock, orders and customer data: never cache them.
  if (!out.headers.has("Cache-Control")) out.headers.set("Cache-Control", "no-store");
  // Access-Control-Allow-Origin changes with the Origin header.
  out.headers.append("Vary", "Origin");
  return out;
}

// ---------- Rate limiting (per IP, stored in D1 table `rate_limits`) ----------

type LimitRule = { bucket: string; limit: number; windowSec: number };

const RULE_TRACK: LimitRule = { bucket: "track", limit: 15, windowSec: 600 };      // 15 lookups / 10 min
const RULE_CREATE: LimitRule = { bucket: "create", limit: 10, windowSec: 600 };    // 10 orders/repairs/reserves / 10 min
const RULE_VERIFY: LimitRule = { bucket: "verify", limit: 20, windowSec: 600 };
// Wrong mobile numbers tried against one order/repair ID, from anywhere: 5 per hour.
const RULE_ID_FAIL: LimitRule = { bucket: "idfail", limit: 5, windowSec: 3600 };
const RULE_AUTH_FAIL: LimitRule = { bucket: "authfail", limit: 10, windowSec: 900 }; // 10 wrong passwords / 15 min

function limitRuleFor(method: string, path: string): LimitRule | null {
  if (path === "/repairs/track" || path === "/orders/track" || path === "/orders/upi-ref" || path === "/invoices/mine" || path === "/offers/check") return RULE_TRACK;
  if (method === "POST" && ["/repairs", "/orders", "/payments/order", "/stock/reserve"].includes(path))
    return RULE_CREATE;
  if (method === "POST" && path === "/stock/notify") return RULE_CREATE;
  if (method === "POST" && path === "/payments/verify") return RULE_VERIFY;
  // /products and /payments/webhook (Razorpay servers, signature-checked) are not limited.
  return null;
}

function isProtectedPath(path: string): boolean {
  return path === "/auth/login";
}

/**
 * Groups an address the way an attacker controls them: one IPv4 address, or one
 * IPv6 /64 (a single home or server connection normally gets a whole /64).
 */
function clientNetwork(request: Request): string {
  const ip = (request.headers.get("CF-Connecting-IP") || "unknown").toLowerCase();
  if (!ip.includes(":")) return ip;
  const [head, tail = ""] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const full = ip.includes("::")
    ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right]
    : left;
  return full.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

/** Raw IPs are never stored – only a SHA-256 hash of bucket + network. */
async function limitKey(request: Request, bucket: string): Promise<string> {
  const ip = clientNetwork(request);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(bucket + "|" + ip));
  const hex = [...new Uint8Array(digest)].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
  return bucket + ":" + hex;
}

function windowStart(rule: LimitRule, now: number): number {
  return now - (now % rule.windowSec);
}

/** Counts this request and returns the new count for the current window. */
async function hitLimit(env: Env, key: string, rule: LimitRule, now: number): Promise<number> {
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (k, window_start, count) VALUES (?1, ?2, 1)
     ON CONFLICT(k) DO UPDATE SET
       count = CASE WHEN rate_limits.window_start = excluded.window_start THEN rate_limits.count + 1 ELSE 1 END,
       window_start = excluded.window_start
     RETURNING count`
  )
    .bind(key, windowStart(rule, now))
    .first<{ count: number }>();
  return row?.count ?? 1;
}

/** Reads the current count without adding to it. */
async function peekLimit(env: Env, key: string, rule: LimitRule, now: number): Promise<number> {
  const row = await env.DB.prepare("SELECT count FROM rate_limits WHERE k = ?1 AND window_start = ?2")
    .bind(key, windowStart(rule, now))
    .first<{ count: number }>();
  return row?.count ?? 0;
}

function tooManyRequests(rule: LimitRule, now: number, origin: string | null): Response {
  const retryAfter = windowStart(rule, now) + rule.windowSec - now;
  const res = json({ error: "Too many attempts. Please wait a few minutes and try again." }, 429, origin);
  res.headers.set("Retry-After", String(retryAfter));
  return res;
}

// ---------- Login sessions ----------
// After login the browser holds a signed cookie (role + expiry). It is HttpOnly (scripts
// can't read it), Secure, SameSite=Strict, and only accepted for changes when the request
// comes from this site. Changing ADMIN_PASSWORD or STAFF_PASSWORD signs everyone out.

type Role = "admin" | "staff";
type Session = { role: Role; exp: number };
const SESSION_COOKIE = "__Host-kb_session";
const SESSION_TTL_SEC = 12 * 3600;
const sessions = new WeakMap<Request, Session>();

const b64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function b64urlDecode(s: string): ArrayBuffer | null {
  try {
    const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  } catch { return null; }
}

async function sessionKey(env: Env): Promise<CryptoKey> {
  const material = new TextEncoder().encode(
    `kb-session-v1|${env.SESSION_SECRET || ""}|${env.ADMIN_PASSWORD || ""}|${env.STAFF_PASSWORD || ""}`
  );
  const digest = await crypto.subtle.digest("SHA-256", material);
  return crypto.subtle.importKey("raw", digest, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

async function createSessionToken(env: Env, role: Role): Promise<{ token: string; exp: number }> {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SEC;
  const nonce = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const body = `v1.${role}.${exp}.${nonce}`;
  const sig = await crypto.subtle.sign("HMAC", await sessionKey(env), new TextEncoder().encode(body));
  return { token: `${body}.${b64url(sig)}`, exp };
}

async function readSession(request: Request, env: Env): Promise<Session | null> {
  if (!env.ADMIN_PASSWORD) return null;
  const cookie = request.headers.get("Cookie") || "";
  const m = cookie.match(/(?:^|;\s*)__Host-kb_session=([A-Za-z0-9._-]{20,300})/);
  if (!m) return null;
  const parts = m[1].split(".");
  if (parts.length !== 5 || parts[0] !== "v1" || (parts[1] !== "admin" && parts[1] !== "staff")) return null;
  const exp = Number(parts[2]);
  if (!Number.isInteger(exp) || exp <= Math.floor(Date.now() / 1000)) return null;
  const sig = b64urlDecode(parts[4]);
  if (!sig) return null;
  const ok = await crypto.subtle.verify("HMAC", await sessionKey(env), sig, new TextEncoder().encode(parts.slice(0, 4).join(".")));
  return ok ? { role: parts[1] as Role, exp } : null;
}

function sessionCookie(token: string, maxAge: number): string {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}

/**
 * Same-site check for anything that changes data or logs in (blocks cross-site requests).
 * Compares with the address this request came in on, so it works on workers.dev today
 * and on your own domain once it is connected, with no code change.
 */
function fromOwnSite(request: Request): boolean {
  return request.headers.get("Origin") === new URL(request.url).origin;
}

function isAdmin(request: Request, _env: Env): boolean {
  return sessions.get(request)?.role === "admin";
}

function isStaff(request: Request, _env: Env): boolean {
  return sessions.get(request)?.role === "staff";
}

/** Whether an order / repair has a live GST bill the customer can view. */
async function hasBill(env: Env, type: string, refId: string): Promise<boolean> {
  try {
    return !!(await env.DB.prepare("SELECT 1 FROM invoices WHERE type = ? AND ref_id = ? AND status = 'issued'").bind(type, refId).first());
  } catch { return false; } // billing tables not created yet
}

/** 9876543210 -> 98XXXXX210 */
function maskPhone(phone: unknown): string {
  const p = String(phone ?? "");
  return p.length >= 6 ? p.slice(0, 2) + "X".repeat(p.length - 5) + p.slice(-3) : "XXXX";
}

/** Returns true if this order/repair ID has had too many wrong-phone lookups. Fails open. */
async function idLocked(env: Env, id: string): Promise<boolean> {
  try {
    return (await peekLimit(env, "idfail:" + id, RULE_ID_FAIL, Math.floor(Date.now() / 1000))) >= RULE_ID_FAIL.limit;
  } catch { return false; }
}
async function recordIdFail(env: Env, id: string): Promise<void> {
  try { await hitLimit(env, "idfail:" + id, RULE_ID_FAIL, Math.floor(Date.now() / 1000)); } catch { /* ignore */ }
}
const LOCKED_MSG = "Too many wrong attempts for this ID. Please try again in an hour or contact the shop.";

/** Reads {id, phone} from a POST JSON body. */
async function readTrackQuery(request: Request): Promise<{ id: string; phone: string } | null> {
  let body: any;
  try { body = await request.json(); } catch { return null; }
  const id = cleanText(body?.id, MAX_ID).toUpperCase();
  const phone = cleanPhone(body?.phone);
  if (!/^[A-Z0-9-]{4,32}$/.test(id) || !validIndianMobile(phone)) return null;
  return { id, phone };
}

// ---------- PART A: constants and helpers (top level) ----------

const DELIVERY_FEE = 100;            // rupees, home delivery below the free threshold
const FREE_DELIVERY_ABOVE = 5000;    // rupees
// Home delivery anywhere in Tamil Nadu: Tamil Nadu PIN codes run from 600000 to 643999.
const TN_PIN = /^6(0\d|1\d|2\d|3\d|4[0-3])\d{3}$/;
const CITY_RE = /^[A-Za-z][A-Za-z .'-]{1,39}$/;
const PAYMENT_METHODS = ["online", "cash", "upi"];
const ADMIN_ORDER_STATUSES = ["paid", "ready", "packed", "shipped", "delivered", "cancelled"];
// Orders in these states have already had their stock deducted, so cancelling puts it back.
const CANCELLABLE_ORDER_STATUSES = ["awaiting_payment", "placed", "paid", "ready", "packed"];

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function makeOrderId(): string {
  return "ORD-" + crypto.randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase();
}

type OrderLine = { id: string; name: string; qty: number; price: number };
type LinesResult =
  | { ok: true; lines: OrderLine[]; subtotal: number }
  | { ok: false; status: number; body: Record<string, unknown> };

/** Reads prices and stock from D1. Never trusts prices sent by the browser. */
async function buildLines(env: Env, items: any): Promise<LinesResult> {
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_ITEMS_PER_RESERVE) {
    return { ok: false, status: 400, body: { error: "Invalid items" } };
  }
  const lines: OrderLine[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const id = cleanText(item?.id, 40);
    const qty = Math.min(99, Math.max(1, Math.floor(Number(item?.qty) || 0)));
    if (!id || seen.has(id)) {
      return { ok: false, status: 400, body: { error: "Invalid or duplicate item" } };
    }
    seen.add(id);
    const row = await env.DB.prepare("SELECT id, name, price, stock FROM products WHERE id = ?")
      .bind(id)
      .first<{ id: string; name: string; price: number; stock: number }>();
    if (!row) return { ok: false, status: 404, body: { error: "Product not found", productId: id } };
    if (row.stock < qty) {
      return {
        ok: false,
        status: 409,
        body: { error: "Not enough stock", productId: id, available: row.stock },
      };
    }
    lines.push({ id, name: row.name, qty, price: row.price });
  }
  const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
  return { ok: true, lines, subtotal };
}

type Customer = { name: string; phone: string; email: string };
function parseCustomer(body: any): { ok: true; c: Customer } | { ok: false; error: string } {
  const name = cleanText(body?.customer?.name, MAX_NAME);
  const phone = cleanPhone(body?.customer?.phone);
  const email = cleanText(body?.customer?.email, 120);
  if (name.length < 2) return { ok: false, error: "Invalid name" };
  if (!validIndianMobile(phone)) return { ok: false, error: "Invalid mobile number" };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "Invalid email" };
  return { ok: true, c: { name, phone, email } };
}

type Delivery = { type: "pickup" | "delivery"; address: string; city: string; pin: string };
function parseDelivery(body: any): { ok: true; d: Delivery } | { ok: false; error: string } {
  if (body?.delivery?.type !== "delivery") {
    return { ok: true, d: { type: "pickup", address: "", city: "", pin: "" } };
  }
  const address = cleanText(body?.delivery?.address, 300);
  const city = cleanText(body?.delivery?.city, 40);
  const pin = String(body?.delivery?.pin ?? "").replace(/\D/g, "");
  if (address.length < 10) return { ok: false, error: "Please enter the full delivery address" };
  if (!CITY_RE.test(city)) return { ok: false, error: "Please enter your town or city" };
  if (!/^\d{6}$/.test(pin)) return { ok: false, error: "Invalid PIN code" };
  if (!TN_PIN.test(pin)) return { ok: false, error: "We deliver within Tamil Nadu only. Please check the PIN code." };
  return { ok: true, d: { type: "delivery", address, city, pin } };
}

function deliveryFee(type: "pickup" | "delivery", subtotal: number): number {
  if (type === "pickup") return 0;
  return subtotal >= FREE_DELIVERY_ABOVE ? 0 : DELIVERY_FEE;
}

// ---------- Offer codes ----------
let offersReady = false;
async function ensureOffers(env: Env): Promise<void> {
  if (offersReady) return;
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS offers (
       code TEXT PRIMARY KEY,
       percent INTEGER NOT NULL CHECK (percent BETWEEN 1 AND 90),
       max_off INTEGER NOT NULL DEFAULT 0,      -- rupees; 0 = no cap
       min_order INTEGER NOT NULL DEFAULT 0,    -- rupees (items total)
       max_uses INTEGER NOT NULL DEFAULT 0,     -- 0 = unlimited
       used INTEGER NOT NULL DEFAULT 0,
       expires TEXT NOT NULL DEFAULT '',        -- YYYY-MM-DD (last valid day, India time) or ''
       active INTEGER NOT NULL DEFAULT 1,
       created TEXT NOT NULL
     )`
  ).run();
  const { results } = await env.DB.prepare("PRAGMA table_info(orders)").all<{ name: string }>();
  const have = new Set((results ?? []).map((c) => c.name));
  for (const [col, type] of [["coupon_code", "TEXT DEFAULT ''"], ["discount", "INTEGER DEFAULT 0"]]) {
    if (have.has(col)) continue;
    try {
      await env.DB.prepare(`ALTER TABLE orders ADD COLUMN ${col} ${type}`).run();
    } catch (err) {
      if (!/duplicate column/i.test(String((err as any)?.message || err))) throw err;
    }
  }
  offersReady = true;
}

const istToday = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const normCode = (v: unknown) => String(v ?? "").trim().toUpperCase();

type OfferResult = { ok: true; code: string; percent: number; discount: number } | { ok: false; error: string };
/** Works out an offer code's discount (whole rupees) on the items total. The browser never decides this. */
async function evaluateOffer(env: Env, raw: unknown, subtotal: number): Promise<OfferResult> {
  const code = normCode(raw);
  if (!/^[A-Z0-9]{3,20}$/.test(code)) return { ok: false, error: "This offer code isn't valid" };
  await ensureOffers(env);
  const o = await env.DB.prepare("SELECT * FROM offers WHERE code = ?").bind(code).first<any>();
  if (!o || !o.active) return { ok: false, error: "This offer code isn't valid" };
  if (o.expires && o.expires < istToday()) return { ok: false, error: "This offer has ended" };
  if (o.max_uses > 0 && o.used >= o.max_uses) return { ok: false, error: "This offer has been fully used" };
  if (subtotal < o.min_order) return { ok: false, error: `This offer needs items worth ₹${Number(o.min_order).toLocaleString("en-IN")} or more` };
  let discount = Math.floor((subtotal * o.percent) / 100);
  if (o.max_off > 0) discount = Math.min(discount, o.max_off);
  if (discount < 1) return { ok: false, error: "This offer doesn't apply to this order" };
  return { ok: true, code, percent: o.percent, discount };
}

/** Offer requested with an order: none, or a valid one (the order is refused if the code fails). */
async function offerForOrder(env: Env, body: any, subtotal: number): Promise<{ ok: true; code: string; discount: number } | { ok: false; error: string }> {
  if (!normCode(body?.couponCode)) return { ok: true, code: "", discount: 0 };
  const r = await evaluateOffer(env, body.couponCode, subtotal);
  return r.ok ? { ok: true, code: r.code, discount: r.discount } : r;
}

function parsePaymentMethod(body: any): "online" | "cash" | "upi" | null {
  const m = body?.paymentMethod;
  return PAYMENT_METHODS.includes(m) ? m : null;
}

type FinalizeResult = {
  result: "paid" | "already" | "stock_issue" | "not_found" | "unconfirmed";
  orderId?: string;
};

/**
 * Marks an online order as paid and reduces stock. Called by both /payments/verify
 * and the webhook, so it must be safe to call twice.
 */
/**
 * Asks Razorpay directly whether this payment really paid this order in full.
 * A valid signature proves the IDs came from Razorpay; this also checks the
 * amount, currency and status, and captures the payment if it is only authorised.
 */
async function confirmWithRazorpay(
  env: Env,
  paymentId: string,
  rzpOrderId: string,
  amountPaise: number
): Promise<boolean> {
  if (!/^pay_[A-Za-z0-9]{6,40}$/.test(paymentId)) return false;
  const auth = "Basic " + btoa(env.RAZORPAY_KEY_ID + ":" + env.RAZORPAY_KEY_SECRET);
  try {
    const res = await fetch(`https://api.razorpay.com/v1/payments/${paymentId}`, { headers: { Authorization: auth } });
    if (!res.ok) return false;
    const p = (await res.json()) as { order_id?: string; amount?: number; currency?: string; status?: string };
    if (p.order_id !== rzpOrderId || p.amount !== amountPaise || p.currency !== "INR") return false;
    if (p.status === "captured") return true;
    if (p.status !== "authorized") return false;
    const cap = await fetch(`https://api.razorpay.com/v1/payments/${paymentId}/capture`, {
      method: "POST",
      headers: { Authorization: auth, "Content-Type": "application/json" },
      body: JSON.stringify({ amount: amountPaise, currency: "INR" }),
    });
    if (cap.ok) return true;
    // Another request may have captured it a moment ago.
    const again = await fetch(`https://api.razorpay.com/v1/payments/${paymentId}`, { headers: { Authorization: auth } });
    return again.ok && ((await again.json()) as { status?: string }).status === "captured";
  } catch (err) {
    console.error("Razorpay payment check failed", err);
    return false;
  }
}

async function finalizePaidOrder(env: Env, rzpOrderId: string, paymentId: string): Promise<FinalizeResult> {
  const order = await env.DB.prepare("SELECT id, items, status, amount FROM orders WHERE rzp_order_id = ?")
    .bind(rzpOrderId)
    .first<{ id: string; items: string; status: string; amount: number }>();
  if (!order) return { result: "not_found" };
  if (order.status !== "created") return { result: "already", orderId: order.id };
  if (!(await confirmWithRazorpay(env, paymentId, rzpOrderId, order.amount)))
    return { result: "unconfirmed", orderId: order.id };

  // Claim: only one caller can move the order from 'created' to 'paid'.
  const paidAt = new Date().toISOString();
  const claim = await env.DB.prepare(
    "UPDATE orders SET status = 'paid', payment_id = ?, paid_at = ? WHERE id = ? AND status = 'created'"
  )
    .bind(paymentId, paidAt, order.id)
    .run();
  if (claim.meta.changes === 0) return { result: "already", orderId: order.id };

  const lines: { id: string; qty: number }[] = JSON.parse(order.items);
  try {
    // Atomic: if any product would go below zero (CHECK stock >= 0), nothing is changed.
    await env.DB.batch(
      lines.map((l) =>
        env.DB.prepare("UPDATE products SET stock = stock - ? WHERE id = ?").bind(l.qty, l.id)
      )
    );
  } catch (err) {
    console.error("Stock issue after payment", order.id, paymentId, err);
    await env.DB.prepare("UPDATE orders SET status = 'paid_stock_issue' WHERE id = ?")
      .bind(order.id)
      .run();
    return { result: "stock_issue", orderId: order.id };
  }
  // The GST bill is ready as soon as the payment is confirmed, before packing.
  await autoInvoiceOrder(env, billDeps(), order.id);
  return { result: "paid", orderId: order.id };
}

const billDeps = () => ({ json, cleanText, cleanPhone, validIndianMobile });


/**
 * Hourly job (wrangler.toml [triggers]): UPI orders still unpaid after 24 hours are
 * cancelled and their stock is put back, so unpaid orders can't hold stock forever.
 */
async function cancelStaleUpiOrders(env: Env): Promise<number> {
  const cutoff = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { results } = await env.DB.prepare(
    `SELECT id, items FROM orders
     WHERE payment_method = 'upi' AND status = 'awaiting_payment' AND created < ? LIMIT 200`
  ).bind(cutoff).all<{ id: string; items: string }>();
  let cancelled = 0;
  for (const o of results ?? []) {
    const claim = await env.DB.prepare(
      "UPDATE orders SET status = 'cancelled' WHERE id = ? AND status = 'awaiting_payment'"
    ).bind(o.id).run();
    if (claim.meta.changes === 0) continue; // paid or cancelled meanwhile
    const lines: { id: string; qty: number }[] = JSON.parse(o.items || "[]");
    if (lines.length)
      await env.DB.batch(lines.map((l) => env.DB.prepare("UPDATE products SET stock = stock + ? WHERE id = ?").bind(l.qty, l.id)));
    cancelled++;
  }
  if (cancelled) console.log(`Auto-cancelled ${cancelled} unpaid UPI order(s)`);
  return cancelled;
}

export default {
  async scheduled(_event: unknown, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(cancelStaleUpiOrders(env));
  },

  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const origin = request.headers.get("Origin");
    const reqUrl = new URL(request.url);
    const path = reqUrl.pathname;
    const now = Math.floor(Date.now() / 1000);

    // Plain HTTP is never served: send every path to the same URL on HTTPS.
    // 301 for normal page loads; 308 for POST etc. so the method and body are kept.
    if (reqUrl.protocol === "http:") {
      reqUrl.protocol = "https:";
      const status = request.method === "GET" || request.method === "HEAD" ? 301 : 308;
      return withSecurityHeaders(
        new Response(null, { status, headers: { Location: reqUrl.toString() } })
      );
    }

    // Basic request hygiene. The webhook skips the Content-Type check: Razorpay sets its own headers.
    if (request.method === "POST") {
      if (path !== "/payments/webhook") {
        const type = (request.headers.get("Content-Type") || "").toLowerCase();
        if (!type.startsWith("application/json"))
          return withSecurityHeaders(json({ error: "Content-Type must be application/json" }, 415, origin));
      }
      // Read the body with a hard cap, whether or not the client sent Content-Length.
      const body = await readCappedBody(
        request,
        PHOTO_UPLOAD_PATHS.includes(path) ? MAX_UPLOAD_BODY_BYTES : MAX_BODY_BYTES
      );
      if (body === null) return withSecurityHeaders(json({ error: "Request too large" }, 413, origin));
      request = new Request(request.url, { method: "POST", headers: request.headers, body });
    }
    if (!["GET", "HEAD", "POST", "OPTIONS"].includes(request.method))
      return withSecurityHeaders(json({ error: "Method not allowed" }, 405, origin));

    // Website pages and files. Anything that isn't a file falls through to the API below.
    // Only page addresses, .html/.js/.css files and the app icons/manifest are ever served, so the Worker code,
    // wrangler.toml, schema.sql and notes stay private even if .assetsignore is missing.
    if ((request.method === "GET" || request.method === "HEAD") && env.ASSETS && isWebsitePath(path)) {
      const asset = await env.ASSETS.fetch(request);
      if (asset.status !== 404) {
        // App-install files: make sure phones read them as the right type (pages send nosniff).
        const appType = path.endsWith(".png") ? "image/png" : path.endsWith(".webmanifest") ? "application/manifest+json" : "";
        if (appType) {
          const res = new Response(asset.body, asset);
          res.headers.set("Content-Type", appType);
          return withPageHeaders(res, path);
        }
        return withPageHeaders(asset, path);
      }
    }

    // Rate limiting. If D1 has a problem we let the request through rather than take the shop down.
    let authFailKey = "";
    try {
      if (request.method !== "OPTIONS") {
        if (isProtectedPath(path)) {
          authFailKey = await limitKey(request, RULE_AUTH_FAIL.bucket);
          if ((await peekLimit(env, authFailKey, RULE_AUTH_FAIL, now)) >= RULE_AUTH_FAIL.limit)
            return withSecurityHeaders(tooManyRequests(RULE_AUTH_FAIL, now, origin));
        }
        const rule = limitRuleFor(request.method, path);
        if (rule) {
          const count = await hitLimit(env, await limitKey(request, rule.bucket), rule, now);
          if (count > rule.limit) return withSecurityHeaders(tooManyRequests(rule, now, origin));
        }
        // Occasionally clear out old counters.
        if (Math.random() < 0.01) {
          ctx.waitUntil(
            env.DB.prepare("DELETE FROM rate_limits WHERE window_start < ?").bind(now - 86400).run()
          );
        }
      }
    } catch (err) {
      console.error("Rate limit check failed", err);
    }

    // Work out who is logged in. Changes (POST) only count as logged in from this site.
    const sess = await readSession(request, env);
    if (sess && (request.method !== "POST" || fromOwnSite(request))) sessions.set(request, sess);

    const res = await route(request, env, ctx);

    // Count wrong admin/staff passwords so they can't be guessed endlessly.
    if (authFailKey && res.status === 401) {
      ctx.waitUntil(hitLimit(env, authFailKey, RULE_AUTH_FAIL, now).catch(() => {}));
    }
    return withSecurityHeaders(res);
  },
};

async function route(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  {
    const origin = request.headers.get("Origin");
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders(origin),
      });
    }

    try {
      // ---------- PUBLIC: products ----------
      if (request.method === "GET" && url.pathname === "/products") {
        await ensureCatalog(env);
        const { results } = await env.DB.prepare(PRODUCTS_WITH_IMAGES_SQL).all();
        return json(await withPhotos(env, results ?? []), 200, origin);
      }

      // ---------- PUBLIC: homepage banner photos ----------
      if (request.method === "GET" && url.pathname === "/banners") {
        await ensureBanners(env);
        const { results } = await env.DB.prepare("SELECT slot, mode, updated_at FROM banners ORDER BY slot")
          .all<{ slot: number; mode: string; updated_at: string }>();
        return json((results ?? []).map((b) => ({
          slot: b.slot,
          mode: b.mode === "side" ? "side" : "full",
          url: `/banner-img/${b.slot}?v=${(Date.parse(b.updated_at) || 0).toString(36)}`,
        })), 200, origin);
      }
      if ((request.method === "GET" || request.method === "HEAD") && /^\/banner-img\/[1-3]$/.test(url.pathname)) {
        await ensureBanners(env);
        const row = await env.DB.prepare("SELECT mime, data FROM banners WHERE slot = ?")
          .bind(Number(url.pathname.slice(12))).first<{ mime: string; data: string }>();
        if (!row) return json({ error: "Not found" }, 404, origin);
        const bin = atob(row.data);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return new Response(request.method === "HEAD" ? null : bytes, {
          status: 200,
          headers: {
            "Content-Type": row.mime,
            "Content-Length": String(bytes.length),
            "Cache-Control": url.searchParams.has("v") ? "public, max-age=31536000, immutable" : "public, max-age=300",
            "Content-Disposition": "inline",
            "Cross-Origin-Resource-Policy": "cross-origin",
          },
        });
      }

      // ---------- PUBLIC: product photo ----------
      if ((request.method === "GET" || request.method === "HEAD") && url.pathname.startsWith("/images/")) {
        let id = "";
        try { id = cleanText(decodeURIComponent(url.pathname.slice(8)), 40); } catch { id = ""; }
        const slot = Number(url.searchParams.get("slot") || 1);
        if (!Number.isInteger(slot) || slot < 1 || slot > MAX_PHOTOS) return json({ error: "Not found" }, 404, origin);
        if (slot > 1) await ensureCatalog(env);
        const row = !id
          ? null
          : slot === 1
            ? await env.DB.prepare("SELECT mime, data FROM product_images WHERE product_id = ?").bind(id).first<{ mime: string; data: string }>()
            : await env.DB.prepare("SELECT mime, data FROM product_photos WHERE product_id = ? AND slot = ?").bind(id, slot).first<{ mime: string; data: string }>();
        if (!row) return json({ error: "Not found" }, 404, origin);
        const bin = atob(row.data);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return new Response(request.method === "HEAD" ? null : bytes, {
          status: 200,
          headers: {
            "Content-Type": row.mime,
            "Content-Length": String(bytes.length),
            // Versioned addresses (?v=...) never change, so they can be cached for a year.
            "Cache-Control": url.searchParams.has("v") ? "public, max-age=31536000, immutable" : "public, max-age=300",
            "Content-Disposition": "inline",
            // Product photos are public: let the shop and admin pages show them from
            // either address (workers.dev or the old github.io copy).
            "Cross-Origin-Resource-Policy": "cross-origin",
          },
        });
      }

      // ---------- PUBLIC: check stock before a WhatsApp shop-visit request ----------
      if (request.method === "POST" && url.pathname === "/stock/reserve") {
        let body: any;
        try {
          body = await request.json();
        } catch {
          return json({ error: "Invalid JSON" }, 400, origin);
        }
        const items = Array.isArray(body?.items) ? body.items : [];
        if (items.length === 0) {
          return json({ error: "No items provided" }, 400, origin);
        }
        if (items.length > MAX_ITEMS_PER_RESERVE) {
          return json(
            { error: "Too many items in one request" },
            400,
            origin
          );
        }

        const cleanItems: { id: string; qty: number }[] = [];
        const seen = new Set<string>();
        for (const item of items) {
          const id = cleanText(item?.id, 40);
          const qty = Math.min(
            99,
            Math.max(1, Math.floor(Number(item?.qty) || 0))
          );
          if (!id || qty < 1 || seen.has(id)) continue;
          seen.add(id);
          cleanItems.push({ id, qty });
        }
        if (cleanItems.length === 0) {
          return json({ error: "No valid items" }, 400, origin);
        }

        // Check all stock first
        for (const item of cleanItems) {
          const row = await env.DB.prepare(
            "SELECT stock FROM products WHERE id = ?"
          )
            .bind(item.id)
            .first<{ stock: number }>();
          if (!row || row.stock < item.qty) {
            return json(
              {
                error: "Not enough stock",
                productId: item.id,
                available: row?.stock ?? 0,
                requested: item.qty,
              },
              409,
              origin
            );
          }
        }

        // Availability check only. Stock is NOT deducted here: this endpoint needs no
        // name or phone, so deducting let anyone empty the shop's stock anonymously.
        // Staff hold the items when the customer's WhatsApp message arrives.
        return json(
          { success: true, message: "Items available" },
          200,
          origin
        );
      }

      // ---------- PUBLIC: create repair ----------
      if (request.method === "POST" && url.pathname === "/repairs") {
        let body: any;
        try {
          body = await request.json();
        } catch {
          return json({ error: "Invalid JSON" }, 400, origin);
        }
        const name = cleanText(body.name, MAX_NAME);
        const phone = cleanPhone(body.phone);
        const device = cleanText(body.device, 120);
        const problem = cleanText(body.problem, MAX_TEXT);
        const priority = body.priority === "Urgent" ? "Urgent" : "Normal";

        if (name.length < 2)
          return json({ error: "Invalid name" }, 400, origin);
        if (!validIndianMobile(phone))
          return json({ error: "Invalid mobile number" }, 400, origin);
        if (device.length < 2)
          return json({ error: "Invalid device" }, 400, origin);
        if (problem.length < 3)
          return json({ error: "Please describe the problem" }, 400, origin);

        const id = makeId();
        const created = new Date().toISOString();
        await env.DB.prepare(
          `INSERT INTO repairs (id, name, phone, device, priority, problem, status, created, updated_by, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'Awaiting Accessories', ?, '', '')`
        )
          .bind(id, name, phone, device, priority, problem, created)
          .run();

        return json(
          {
            id,
            status: "Awaiting Accessories",
            created,
            message: "Repair call created. Bring the device to the shop.",
          },
          201,
          origin
        );
      }

      // ---------- PUBLIC: track repair (requires id + phone) ----------
      // POST with a JSON body keeps the mobile number out of URLs, logs and browser history.
      if (request.method === "POST" && url.pathname === "/repairs/track") {
        const q = await readTrackQuery(request);
        if (!q) return json({ error: "Enter valid call number and 10-digit mobile" }, 400, origin);
        if (await idLocked(env, q.id)) return json({ error: LOCKED_MSG }, 429, origin);
        // Only what the customer needs to see. Not returned: name, phone, the problem
        // description (can hold device passwords) or staff notes such as cancellation reasons.
        const row = await env.DB.prepare(
          `SELECT id, device, status, priority, created, updated_at
           FROM repairs WHERE id = ? AND phone = ?`
        )
          .bind(q.id, q.phone)
          .first<{ id: string; device: string; status: string; priority: string; created: string; updated_at: string }>();
        // Same message whether the ID is wrong or the phone is wrong, so IDs can't be probed.
        if (!row) {
          await recordIdFail(env, q.id);
          return json({ error: "No matching repair call found" }, 404, origin);
        }
        return json(
          {
            id: row.id,
            device: row.device,
            status: row.status,
            priority: row.priority,
            created: row.created,
            updated: row.updated_at || "",
            hasBill: await hasBill(env, "repair", row.id),
          },
          200,
          origin
        );
      }

      // ---------- ADMIN: list repairs ----------
      if (request.method === "GET" && url.pathname === "/admin/repairs") {
        if (!isAdmin(request, env))
          return json({ error: "Unauthorized" }, 401, origin);
        const { results } = await env.DB.prepare(
          "SELECT * FROM repairs ORDER BY created DESC"
        ).all();
        return json(results ?? [], 200, origin);
      }

      // ---------- ADMIN / STAFF: update status ----------
      if (
        request.method === "POST" &&
        (url.pathname === "/admin/status" || url.pathname === "/staff/status")
      ) {
        const isStaffReq = url.pathname === "/staff/status";
        if (isStaffReq && !isStaff(request, env))
          return json({ error: "Unauthorized" }, 401, origin);
        if (!isStaffReq && !isAdmin(request, env))
          return json({ error: "Unauthorized" }, 401, origin);

        let body: any;
        try {
          body = await request.json();
        } catch {
          return json({ error: "Invalid JSON" }, 400, origin);
        }

        const id = cleanText(body.id, MAX_ID).toUpperCase();
        const status = cleanText(body.status, 50);
        const reason = cleanText(body.reason, 300);
        const staffName = cleanText(body.staffName, 60);
        const allowed = [
          "Awaiting Accessories",
          "In Progress",
          "Ready for Pickup",
          "Completed",
          "Cancelled",
        ];

        if (!id || !allowed.includes(status))
          return json({ error: "Invalid id or status" }, 400, origin);
        if (status === "Cancelled" && reason.length < 3)
          return json(
            { error: "Please enter a reason for cancellation" },
            400,
            origin
          );
        if (isStaffReq && staffName.length < 2)
          return json({ error: "Please enter your name" }, 400, origin);

        const updatedBy = isStaffReq ? staffName : staffName || "Admin";
        const updatedAt = new Date().toISOString();

        if (status === "Cancelled" && reason) {
          await env.DB.prepare(
            `UPDATE repairs
             SET status = ?,
                 problem = problem || ' | Cancelled: ' || ?,
                 updated_by = ?,
                 updated_at = ?
             WHERE id = ?`
          )
            .bind(status, reason, updatedBy, updatedAt, id)
            .run();
        } else {
          await env.DB.prepare(
            `UPDATE repairs
             SET status = ?, updated_by = ?, updated_at = ?
             WHERE id = ?`
          )
            .bind(status, updatedBy, updatedAt, id)
            .run();
        }

        return json(
          { success: true, message: "Status updated", updatedBy },
          200,
          origin
        );
      }

      // ---------- STAFF: list repairs ----------
      if (request.method === "GET" && url.pathname === "/staff/repairs") {
        if (!isStaff(request, env))
          return json({ error: "Unauthorized" }, 401, origin);
        const { results } = await env.DB.prepare(
          `SELECT id, name, phone, device, priority, problem, status, created, updated_by, updated_at
           FROM repairs ORDER BY created DESC`
        ).all();
        // Staff only need to recognise the customer; full numbers are for the admin.
        const masked = (results ?? []).map((r: any) => ({ ...r, phone: maskPhone(r.phone) }));
        return json(masked, 200, origin);
      }

      // ---------- PUBLIC: "tell me when it's back in stock" ----------
      if (request.method === "POST" && url.pathname === "/stock/notify") {
        let body: any;
        try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400, origin); }
        const productId = cleanText(body?.productId, 40);
        const name = cleanText(body?.name, 60);
        const phone = cleanPhone(body?.phone);
        if (name.length < 2) return json({ error: "Please enter your name" }, 400, origin);
        if (!validIndianMobile(phone)) return json({ error: "Enter a valid 10-digit mobile number" }, 400, origin);
        await ensureCatalog(env);
        const prod = await env.DB.prepare("SELECT stock FROM products WHERE id = ?").bind(productId).first<{ stock: number }>();
        if (!prod) return json({ error: "Product not found" }, 404, origin);
        if (prod.stock > 0) return json({ error: "Good news, it's in stock now! You can order it." }, 409, origin);
        const pending = await env.DB.prepare("SELECT COUNT(*) AS n FROM stock_alerts WHERE phone = ? AND informed_at = ''")
          .bind(phone).first<{ n: number }>();
        if ((pending?.n || 0) >= 10) return json({ error: "You already have 10 requests waiting. We'll message you soon." }, 429, origin);
        await env.DB.prepare(
          `INSERT INTO stock_alerts (product_id, name, phone, created) VALUES (?, ?, ?, ?)
           ON CONFLICT(product_id, phone) DO UPDATE SET name = excluded.name, created = excluded.created, informed_at = ''`
        ).bind(productId, name, phone, new Date().toISOString()).run();
        return json({ success: true, message: "Done! We'll WhatsApp you when it's back in stock." }, 200, origin);
      }

      // ---------- ADMIN: customers waiting for stock ----------
      if (request.method === "GET" && url.pathname === "/admin/stock-alerts") {
        if (!isAdmin(request, env)) return json({ error: "Unauthorized" }, 401, origin);
        await ensureCatalog(env);
        const { results } = await env.DB.prepare(
          `SELECT a.id, a.product_id, a.name, a.phone, a.created, p.name AS product, p.stock
           FROM stock_alerts a LEFT JOIN products p ON p.id = a.product_id
           WHERE a.informed_at = '' ORDER BY (p.stock > 0) DESC, a.created LIMIT 300`
        ).all();
        return json(results ?? [], 200, origin);
      }
      if (request.method === "POST" && url.pathname === "/admin/stock-alerts/done") {
        if (!isAdmin(request, env)) return json({ error: "Unauthorized" }, 401, origin);
        let body: any;
        try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400, origin); }
        const alertId = Math.floor(Number(body?.id) || 0);
        await ensureCatalog(env);
        const r = await env.DB.prepare("UPDATE stock_alerts SET informed_at = ? WHERE id = ? AND informed_at = ''")
          .bind(new Date().toISOString(), alertId).run();
        return r.meta.changes ? json({ success: true }, 200, origin) : json({ error: "Not found" }, 404, origin);
      }

      // ---------- ADMIN: category list for the product form ----------
      if (request.method === "GET" && url.pathname === "/admin/categories") {
        if (!isAdmin(request, env)) return json({ error: "Unauthorized" }, 401, origin);
        return json(CATEGORIES, 200, origin);
      }

      // ---------- ADMIN: list products ----------
      if (request.method === "GET" && url.pathname === "/admin/products") {
        if (!isAdmin(request, env))
          return json({ error: "Unauthorized" }, 401, origin);
        await ensureCatalog(env);
        const { results } = await env.DB.prepare(PRODUCTS_WITH_IMAGES_SQL).all();
        return json(await withPhotos(env, results ?? []), 200, origin);
      }

      // ---------- STAFF: products list (for photos only; no prices are changed here) ----------
      if (request.method === "GET" && url.pathname === "/staff/products") {
        if (!isStaff(request, env)) return json({ error: "Unauthorized" }, 401, origin);
        await ensureCatalog(env);
        const { results } = await env.DB.prepare(PRODUCTS_WITH_IMAGES_SQL).all();
        return json(
          (await withPhotos(env, results ?? [])).map((p: any) => ({ id: p.id, name: p.name, icon: p.icon, image: p.image, photos: p.photos })),
          200,
          origin
        );
      }

      // ---------- ADMIN + STAFF: upload, replace or remove a product photo ----------
      if (
        request.method === "POST" &&
        ["/admin/product/image", "/staff/product/image", "/admin/product/image/delete", "/staff/product/image/delete"].includes(url.pathname)
      ) {
        const asAdmin = url.pathname.startsWith("/admin/");
        if (asAdmin ? !isAdmin(request, env) : !isStaff(request, env))
          return json({ error: "Unauthorized" }, 401, origin);
        let body: any;
        try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400, origin); }
        const id = cleanText(body?.id, 40);
        const exists = id
          ? await env.DB.prepare("SELECT id FROM products WHERE id = ?").bind(id).first()
          : null;
        if (!exists) return json({ error: "Product not found" }, 404, origin);
        // Slot 1 is the main photo (shown on the product card); 2–4 are extra photos for the product page.
        const slot = body?.slot === undefined ? 1 : Number(body.slot);
        if (!Number.isInteger(slot) || slot < 1 || slot > MAX_PHOTOS) return json({ error: "Photo slot must be 1 to 4" }, 400, origin);
        if (slot > 1) await ensureCatalog(env);

        if (url.pathname.endsWith("/delete")) {
          if (slot === 1) await env.DB.prepare("DELETE FROM product_images WHERE product_id = ?").bind(id).run();
          else await env.DB.prepare("DELETE FROM product_photos WHERE product_id = ? AND slot = ?").bind(id, slot).run();
          return json({ success: true, message: "Photo removed" }, 200, origin);
        }

        const photo = parsePhoto(body?.image);
        if (!photo.ok) return json({ error: photo.error }, 400, origin);
        const who = asAdmin ? "admin" : "staff: " + (cleanText(body?.staffName, 60) || "unknown");
        if (slot > 1) {
          await env.DB.prepare(
            `INSERT INTO product_photos (product_id, slot, mime, data, bytes, updated_at, updated_by)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(product_id, slot) DO UPDATE SET
               mime = excluded.mime, data = excluded.data, bytes = excluded.bytes,
               updated_at = excluded.updated_at, updated_by = excluded.updated_by`
          ).bind(id, slot, photo.mime, photo.b64, photo.size, new Date().toISOString(), who).run();
          return json({ success: true, message: "Photo saved" }, 200, origin);
        }
        await env.DB.prepare(
          `INSERT INTO product_images (product_id, mime, data, bytes, updated_at, updated_by)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(product_id) DO UPDATE SET
             mime = excluded.mime, data = excluded.data, bytes = excluded.bytes,
             updated_at = excluded.updated_at, updated_by = excluded.updated_by`
        )
          .bind(id, photo.mime, photo.b64, photo.size, new Date().toISOString(), who)
          .run();
        return json({ success: true, message: "Photo saved" }, 200, origin);
      }

      // ---------- ADMIN: homepage banner photos ----------
      if (request.method === "POST" && (url.pathname === "/admin/banner" || url.pathname === "/admin/banner/delete")) {
        if (!isAdmin(request, env)) return json({ error: "Unauthorized" }, 401, origin);
        let body: any;
        try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400, origin); }
        const slot = Number(body?.slot);
        if (!Number.isInteger(slot) || slot < 1 || slot > BANNER_SLOTS) return json({ error: "Banner must be 1 to 3" }, 400, origin);
        await ensureBanners(env);
        if (url.pathname.endsWith("/delete")) {
          await env.DB.prepare("DELETE FROM banners WHERE slot = ?").bind(slot).run();
          return json({ success: true, message: "Banner photo removed" }, 200, origin);
        }
        const mode = body?.mode === "side" ? "side" : "full";
        if (body?.image === undefined) {
          // Only switching how an existing photo is shown.
          const r = await env.DB.prepare("UPDATE banners SET mode = ?, updated_at = ? WHERE slot = ?")
            .bind(mode, new Date().toISOString(), slot).run();
          if (!r.meta?.changes) return json({ error: "Upload a photo for this banner first" }, 400, origin);
          return json({ success: true, message: "Banner updated" }, 200, origin);
        }
        const photo = parsePhoto(body.image);
        if (!photo.ok) return json({ error: photo.error }, 400, origin);
        await env.DB.prepare(
          `INSERT INTO banners (slot, mode, mime, data, bytes, updated_at) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(slot) DO UPDATE SET mode = excluded.mode, mime = excluded.mime, data = excluded.data,
             bytes = excluded.bytes, updated_at = excluded.updated_at`
        ).bind(slot, mode, photo.mime, photo.b64, photo.size, new Date().toISOString()).run();
        return json({ success: true, message: "Banner photo saved" }, 200, origin);
      }

      // ---------- ADMIN: add / update product ----------
      if (request.method === "POST" && url.pathname === "/admin/product") {
        if (!isAdmin(request, env))
          return json({ error: "Unauthorized" }, 401, origin);
        let body: any;
        try {
          body = await request.json();
        } catch {
          return json({ error: "Invalid JSON" }, 400, origin);
        }
        const id = cleanText(body.id, 40);
        const name = cleanText(body.name, 100);
        const price = Math.max(
          0,
          Math.min(999999, Math.floor(Number(body.price) || 0))
        );
        const icon = cleanText(body.icon, 20);
        const tag = cleanText(body.tag, 30);
        const stock = Math.max(
          0,
          Math.min(9999, Math.floor(Number(body.stock) || 0))
        );
        const category = CATEGORIES.includes(String(body.category)) ? String(body.category) : "";
        const brand = cleanText(body.brand, 40);
        const mrp = Math.max(0, Math.min(999999, Math.floor(Number(body.mrp) || 0)));
        // Multi-line fields keep their line breaks (each line is cleaned on its own).
        const multiline = (v: unknown, maxLines: number, maxLen: number) =>
          String(v ?? "").split(/\r?\n/).map((l) => cleanText(l, 200)).filter(Boolean).slice(0, maxLines).join("\n").slice(0, maxLen);
        const description = multiline(body.description, 30, 2000);
        const specs = multiline(body.specs, 30, 1500);
        const warranty = cleanText(body.warranty, 80);
        const sent = <T,>(key: string, v: T): T | null => (body && Object.prototype.hasOwnProperty.call(body, key) ? v : null);
        if (mrp && mrp < price)
          return json({ error: "MRP can't be lower than the selling price (leave MRP empty if not needed)" }, 400, origin);
        await ensureCatalog(env);

        if (!id || id.length < 2)
          return json({ error: "Invalid product id" }, 400, origin);
        if (name.length < 2)
          return json({ error: "Invalid product name" }, 400, origin);

        const existing = await env.DB.prepare(
          "SELECT id FROM products WHERE id = ?"
        )
          .bind(id)
          .first();

        if (existing) {
          await env.DB.prepare(
            `UPDATE products SET name = ?, price = ?, icon = ?, tag = ?, stock = ?,
               category = COALESCE(?, category), brand = COALESCE(?, brand), mrp = COALESCE(?, mrp),
               description = COALESCE(?, description), specs = COALESCE(?, specs), warranty = COALESCE(?, warranty)
             WHERE id = ?`
          )
            // A detail that wasn't sent (e.g. CSV import with only price/stock) keeps its saved value.
            .bind(name, price, icon, tag, stock, sent("category", category), sent("brand", brand), sent("mrp", mrp),
              sent("description", description), sent("specs", specs), sent("warranty", warranty), id)
            .run();
          return json(
            { success: true, message: "Product updated", id },
            200,
            origin
          );
        } else {
          await env.DB.prepare(
            `INSERT INTO products (id, name, price, icon, tag, stock, category, brand, mrp, description, specs, warranty)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
            .bind(id, name, price, icon, tag, stock, category, brand, mrp, description, specs, warranty)
            .run();
          return json(
            { success: true, message: "Product added", id },
            201,
            origin
          );
        }
      }

      // ---------- ADMIN: delete product ----------
      if (
        request.method === "POST" &&
        url.pathname === "/admin/product/delete"
      ) {
        if (!isAdmin(request, env))
          return json({ error: "Unauthorized" }, 401, origin);
        let body: any;
        try {
          body = await request.json();
        } catch {
          return json({ error: "Invalid JSON" }, 400, origin);
        }
        const id = cleanText(body.id, 40);
        if (!id) return json({ error: "Invalid product id" }, 400, origin);
        const result = await env.DB.prepare(
          "DELETE FROM products WHERE id = ?"
        )
          .bind(id)
          .run();
        await env.DB.prepare("DELETE FROM product_images WHERE product_id = ?").bind(id).run();
        await ensureCatalog(env);
        await env.DB.prepare("DELETE FROM stock_alerts WHERE product_id = ?").bind(id).run();
        await env.DB.prepare("DELETE FROM product_photos WHERE product_id = ?").bind(id).run();
        if (result.meta.changes === 0)
          return json({ error: "Product not found" }, 404, origin);
        return json(
          { success: true, message: "Product deleted" },
          200,
          origin
        );
      }

      // ---------- PUBLIC: start an online payment (Razorpay) ----------
      if (request.method === "POST" && url.pathname === "/payments/order") {
        if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
          return json({ error: "Online payment is not configured yet" }, 503, origin);
        }
        let body: any;
        try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400, origin); }

        const cust = parseCustomer(body);
        if (!cust.ok) return json({ error: cust.error }, 400, origin);
        const del = parseDelivery(body);
        if (!del.ok) return json({ error: del.error }, 400, origin);

        const built = await buildLines(env, body?.items);
        if (!built.ok) return json(built.body, built.status, origin);

        const offer = await offerForOrder(env, body, built.subtotal);
        if (!offer.ok) return json({ error: offer.error }, 400, origin);
        const fee = deliveryFee(del.d.type, built.subtotal);
        const total = built.subtotal - offer.discount + fee;
        const amount = total * 100; // paise
        if (amount < 100) return json({ error: "Order amount too small" }, 400, origin);

        const orderId = makeOrderId();
        const rzpRes = await fetch("https://api.razorpay.com/v1/orders", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Basic " + btoa(env.RAZORPAY_KEY_ID + ":" + env.RAZORPAY_KEY_SECRET),
          },
          body: JSON.stringify({
            amount,
            currency: "INR",
            receipt: orderId,
            notes: { order: orderId },
          }),
        });
        if (!rzpRes.ok) {
          console.error("Razorpay order failed", rzpRes.status);
          return json({ error: "Could not start payment. Please try again." }, 502, origin);
        }
        const rzp = (await rzpRes.json()) as { id: string };

        await ensureOffers(env);
        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO orders (id, rzp_order_id, items, subtotal, delivery_fee, amount, currency,
               payment_method, delivery_type, address, city, pin,
               customer_name, customer_phone, customer_email, status, created, coupon_code, discount)
             VALUES (?, ?, ?, ?, ?, ?, 'INR', 'online', ?, ?, ?, ?, ?, ?, ?, 'created', ?, ?, ?)`
          ).bind(
            orderId, rzp.id, JSON.stringify(built.lines), built.subtotal, fee, amount,
            del.d.type, del.d.address, del.d.city, del.d.pin,
            cust.c.name, cust.c.phone, cust.c.email, new Date().toISOString(), offer.code, offer.discount
          ),
          ...(offer.code ? [env.DB.prepare("UPDATE offers SET used = used + 1 WHERE code = ?").bind(offer.code)] : []),
        ]);

        return json(
          { orderId, rzpOrderId: rzp.id, amount, currency: "INR", keyId: env.RAZORPAY_KEY_ID, total, discount: offer.discount, couponCode: offer.code },
          201,
          origin
        );
      }

      // ---------- PUBLIC: browser confirms payment after Razorpay Checkout ----------
      if (request.method === "POST" && url.pathname === "/payments/verify") {
        if (!env.RAZORPAY_KEY_SECRET) {
          return json({ error: "Online payment is not configured yet" }, 503, origin);
        }
        let body: any;
        try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400, origin); }
        const rzpOrderId = cleanText(body?.razorpay_order_id, 60);
        const paymentId = cleanText(body?.razorpay_payment_id, 60);
        const signature = cleanText(body?.razorpay_signature, 200);
        if (!rzpOrderId || !paymentId || !signature)
          return json({ error: "Missing payment details" }, 400, origin);

        // Razorpay checkout signature = HMAC_SHA256(order_id + "|" + payment_id, key_secret)
        const expected = await hmacSha256Hex(env.RAZORPAY_KEY_SECRET, rzpOrderId + "|" + paymentId);
        if (!timingSafeEqual(expected, signature))
          return json({ error: "Payment signature mismatch" }, 400, origin);

        const fin = await finalizePaidOrder(env, rzpOrderId, paymentId);
        if (fin.result === "not_found") return json({ error: "Order not found" }, 404, origin);
        if (fin.result === "unconfirmed")
          return json(
            {
              error: "We couldn't confirm this payment with Razorpay yet. If money left your account, it will be confirmed or refunded automatically.",
              orderId: fin.orderId,
            },
            402,
            origin
          );
        if (fin.result === "stock_issue")
          return json(
            {
              error: "Payment received, but an item just sold out. Our team will contact you for a refund or replacement.",
              orderId: fin.orderId,
              paymentId,
            },
            409,
            origin
          );
        return json(
          {
            success: true,
            orderId: fin.orderId,
            message:
              fin.result === "already"
                ? "Payment already recorded"
                : "Payment successful. We'll confirm your order on WhatsApp.",
          },
          200,
          origin
        );
      }

      // ---------- PUBLIC: Razorpay webhook (server-to-server) ----------
      if (request.method === "POST" && url.pathname === "/payments/webhook") {
        if (!env.RAZORPAY_WEBHOOK_SECRET) return json({ error: "Webhook not configured" }, 503, origin);
        const raw = await request.text();
        const sig = request.headers.get("X-Razorpay-Signature") || "";
        const expected = await hmacSha256Hex(env.RAZORPAY_WEBHOOK_SECRET, raw);
        if (!timingSafeEqual(expected, sig)) return json({ error: "Bad signature" }, 400, origin);

        let event: any;
        try { event = JSON.parse(raw); } catch { return json({ error: "Invalid JSON" }, 400, origin); }

        // payment.captured and order.paid both carry the payment; finalizing is idempotent.
        if (event?.event === "payment.captured" || event?.event === "order.paid") {
          const pay = event?.payload?.payment?.entity;
          const rzpOrderId = cleanText(pay?.order_id, 60);
          const paymentId = cleanText(pay?.id, 60);
          if (rzpOrderId && paymentId) {
            const fin = await finalizePaidOrder(env, rzpOrderId, paymentId);
            if (fin.result === "stock_issue") console.error("Webhook: stock issue for", fin.orderId);
            if (fin.result === "unconfirmed") {
              // Tell Razorpay to retry later rather than accepting an unverified payment.
              return json({ error: "Payment not confirmed yet" }, 503, origin);
            }
          }
        }
        // Always 200 for valid events, so Razorpay does not keep retrying.
        return json({ received: true }, 200, origin);
      }

      // ---------- PUBLIC: place a cash order (pay on delivery or at the shop) ----------
      if (request.method === "POST" && url.pathname === "/orders") {
        let body: any;
        try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400, origin); }

        const cust = parseCustomer(body);
        if (!cust.ok) return json({ error: cust.error }, 400, origin);
        const del = parseDelivery(body);
        if (!del.ok) return json({ error: del.error }, 400, origin);
        const method = parsePaymentMethod(body);
        if (method !== "cash" && method !== "upi")
          return json({ error: "Use online payment for this option" }, 400, origin);
        const upi = upiConfig(env);
        if (method === "upi" && !upi) return json({ error: "UPI payment is not available right now" }, 503, origin);

        const built = await buildLines(env, body?.items);
        if (!built.ok) return json(built.body, built.status, origin);

        const offer = await offerForOrder(env, body, built.subtotal);
        if (!offer.ok) return json({ error: offer.error }, 400, origin);
        const fee = deliveryFee(del.d.type, built.subtotal);
        const total = built.subtotal - offer.discount + fee;
        const orderId = makeOrderId();
        const now = new Date().toISOString();
        await ensureOffers(env);

        // Stock reduction and the order insert run in one batch: both or neither.
        try {
          await env.DB.batch([
            ...built.lines.map((l) =>
              env.DB.prepare("UPDATE products SET stock = stock - ? WHERE id = ?").bind(l.qty, l.id)
            ),
            env.DB.prepare(
              `INSERT INTO orders (id, rzp_order_id, items, subtotal, delivery_fee, amount, currency,
                 payment_method, delivery_type, address, city, pin,
                 customer_name, customer_phone, customer_email, status, created, coupon_code, discount)
               VALUES (?, '', ?, ?, ?, ?, 'INR', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).bind(
              orderId, JSON.stringify(built.lines), built.subtotal, fee, total * 100, method,
              del.d.type, del.d.address, del.d.city, del.d.pin,
              cust.c.name, cust.c.phone, cust.c.email,
              method === "upi" ? "awaiting_payment" : "placed", now, offer.code, offer.discount
            ),
            ...(offer.code ? [env.DB.prepare("UPDATE offers SET used = used + 1 WHERE code = ?").bind(offer.code)] : []),
          ]);
        } catch (err) {
          console.error("Cash order failed", err);
          return json({ error: "Some items just sold out. Please update your order." }, 409, origin);
        }

        if (method === "upi" && upi) {
          return json(
            {
              orderId,
              total,
              discount: offer.discount,
              upi: { link: upiLink(upi, total, orderId), id: upi.id, name: upi.name },
              message: "Order reserved. Pay by UPI to confirm it.",
            },
            201,
            origin
          );
        }
        return json(
          {
            orderId,
            total,
            discount: offer.discount,
            message:
              del.d.type === "delivery"
                ? "Order placed. Pay cash when it is delivered."
                : "Order placed. Pay at the shop when you collect it.",
          },
          201,
          origin
        );
      }

      // ---------- Login / who am I / logout ----------
      if (request.method === "POST" && url.pathname === "/auth/login") {
        if (!fromOwnSite(request)) return json({ error: "Please log in from the shop's manage page" }, 403, origin);
        if (!env.ADMIN_PASSWORD || !env.STAFF_PASSWORD)
          return json({ error: "Passwords are not set up on the server" }, 503, origin);
        let body: any;
        try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400, origin); }
        // Username picks the account; each account has its own password.
        const user = String(body?.username ?? "").trim().toLowerCase().slice(0, 40);
        const pw = String(body?.password ?? "").slice(0, 200);
        const accounts: Record<string, { role: Role; secret: string }> = {
          admin: { role: "admin", secret: env.ADMIN_PASSWORD },
          staff: { role: "staff", secret: env.STAFF_PASSWORD },
        };
        const acct = accounts[user];
        // Always run one comparison so a wrong username takes as long as a wrong password.
        const match = timingSafeEqual(pw, acct ? acct.secret : env.ADMIN_PASSWORD) && !!acct;
        if (!match) return json({ error: "Wrong username or password" }, 401, origin);
        const role = acct.role;
        const { token, exp } = await createSessionToken(env, role);
        const res = json(
          {
            role,
            expiresAt: new Date(exp * 1000).toISOString(),
            // Same password for both accounts means staff could log in as admin.
            warning: role === "admin" && timingSafeEqual(env.STAFF_PASSWORD, env.ADMIN_PASSWORD)
              ? "Admin and staff passwords are the same, so staff can log in as admin. Please change one of them."
              : "",
          },
          200,
          origin
        );
        res.headers.append("Set-Cookie", sessionCookie(token, SESSION_TTL_SEC));
        return res;
      }
      if (request.method === "GET" && url.pathname === "/auth/me") {
        const sess = sessions.get(request);
        if (!sess) return json({ error: "Not logged in" }, 401, origin);
        return json({ role: sess.role, expiresAt: new Date(sess.exp * 1000).toISOString() }, 200, origin);
      }
      if (request.method === "POST" && url.pathname === "/auth/logout") {
        if (!fromOwnSite(request)) return json({ error: "Forbidden" }, 403, origin);
        const res = json({ success: true }, 200, origin);
        res.headers.append("Set-Cookie", sessionCookie("", 0));
        return res;
      }

      // ---------- PUBLIC: shop details for the contact section and job cards ----------
      if (request.method === "GET" && url.pathname === "/shop-info") {
        const res = json(await publicShopInfo(env), 200, origin);
        res.headers.set("Cache-Control", "public, max-age=300");
        return res;
      }

      // ---------- PUBLIC: a customer's own GST bill (order or repair ID + mobile) ----------
      if (request.method === "POST" && url.pathname === "/invoices/mine") {
        let body: any;
        try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400, origin); }
        const type = body?.type === "repair" ? "repair" : body?.type === "order" ? "order" : "";
        const id = cleanText(body?.id, MAX_ID).toUpperCase();
        const phone = cleanPhone(body?.phone);
        if (!type || !/^[A-Z0-9-]{4,32}$/.test(id) || !validIndianMobile(phone))
          return json({ error: "Enter a valid ID and 10-digit mobile" }, 400, origin);
        if (await idLocked(env, id)) return json({ error: LOCKED_MSG }, 429, origin);
        const r = await customerInvoice(env, type, id, phone);
        if (!r.found) {
          await recordIdFail(env, id);
          return json({ error: "No matching record found" }, 404, origin);
        }
        if (!r.invoice) return json({ error: "The bill isn't ready yet. Please check again later." }, 404, origin);
        return json(r.invoice, 200, origin);
      }

      // ---------- PUBLIC: which payment options are switched on ----------
      if (request.method === "GET" && url.pathname === "/payments/config") {
        const upi = upiConfig(env);
        return json(
          { online: !!(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET), upi: !!upi, upiName: upi?.name || "" },
          200,
          origin
        );
      }

      // ---------- PUBLIC: customer sends their UPI reference number (UTR) ----------
      if (request.method === "POST" && url.pathname === "/orders/upi-ref") {
        let body: any;
        try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400, origin); }
        const id = cleanText(body?.id, MAX_ID).toUpperCase();
        const phone = cleanPhone(body?.phone);
        const utr = String(body?.utr ?? "").replace(/\s/g, "");
        if (!/^[A-Z0-9-]{4,32}$/.test(id) || !validIndianMobile(phone))
          return json({ error: "Enter a valid order ID and 10-digit mobile" }, 400, origin);
        if (!/^\d{12}$/.test(utr))
          return json({ error: "The UPI reference (UTR) is the 12-digit number in your UPI app's payment details" }, 400, origin);
        if (await idLocked(env, id)) return json({ error: LOCKED_MSG }, 429, origin);
        const used = await env.DB.prepare(
          "SELECT id FROM orders WHERE payment_method = 'upi' AND payment_id = ? AND id != ? LIMIT 1"
        )
          .bind(utr, id)
          .first<{ id: string }>();
        if (used) return json({ error: "This UPI reference is already used for another order" }, 409, origin);
        const r = await env.DB.prepare(
          `UPDATE orders SET payment_id = ?
           WHERE id = ? AND customer_phone = ? AND payment_method = 'upi' AND status = 'awaiting_payment'`
        )
          .bind(utr, id, phone)
          .run();
        if (r.meta.changes === 0) {
          await recordIdFail(env, id);
          return json({ error: "No unpaid UPI order found for that ID and mobile" }, 404, origin);
        }
        return json({ success: true, message: "Thanks! We'll confirm your payment shortly." }, 200, origin);
      }

      // ---------- PUBLIC: track an order (order ID + mobile) ----------
      if (request.method === "POST" && url.pathname === "/orders/track") {
        const q = await readTrackQuery(request);
        if (!q) return json({ error: "Enter a valid order ID and 10-digit mobile" }, 400, origin);
        const { id, phone } = q;
        if (await idLocked(env, id)) return json({ error: LOCKED_MSG }, 429, origin);
        await ensureOffers(env);
        const row = await env.DB.prepare(
          `SELECT id, items, subtotal, delivery_fee, amount, payment_method, delivery_type, city, status, created,
                  courier, consignment_no, coupon_code, discount
           FROM orders WHERE id = ? AND customer_phone = ?`
        )
          .bind(id, phone)
          .first<any>();
        if (!row) {
          await recordIdFail(env, id);
          return json({ error: "No matching order found" }, 404, origin);
        }
        return json(
          {
            id: row.id,
            status: row.status,
            paymentMethod: row.payment_method,
            deliveryType: row.delivery_type,
            city: row.city,
            items: JSON.parse(row.items),
            subtotal: row.subtotal,
            deliveryFee: row.delivery_fee,
            discount: row.discount || 0,
            couponCode: row.coupon_code || "",
            total: Math.round(row.amount / 100),
            created: row.created,
            courier: row.courier || "",
            consignmentNo: row.consignment_no || "",
            hasBill: await hasBill(env, "order", row.id),
            ...(row.status === "awaiting_payment" && row.payment_method === "upi" && upiConfig(env)
              ? { upi: { link: upiLink(upiConfig(env)!, Math.round(row.amount / 100), row.id), id: upiConfig(env)!.id, name: upiConfig(env)!.name } }
              : {}),
          },
          200,
          origin
        );
      }

      // ---------- ADMIN: download a backup of the shop's data ----------
      if (request.method === "GET" && url.pathname === "/admin/backup") {
        if (!isAdmin(request, env)) return json({ error: "Unauthorized" }, 401, origin);
        await ensureCatalog(env);
        await ensureOffers(env);
        // Everything needed to rebuild the shop, except photos (they're large) and short-lived login counters.
        const TABLES = ["products", "product_tax", "orders", "repairs", "invoices", "invoice_payments", "invoice_counter",
          "settings", "offers", "stock_alerts"];
        const data: Record<string, unknown[]> = {};
        for (const t of TABLES) {
          try { data[t] = (await env.DB.prepare(`SELECT * FROM ${t}`).all()).results ?? []; }
          catch { data[t] = []; } // table not created yet
        }
        const stamp = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", "_").replace(":", "");
        const res = json({ shop: "KB Computers", createdAt: new Date().toISOString(), version: 1, note: "Product photos are not included.", tables: data }, 200, origin);
        res.headers.set("Content-Disposition", `attachment; filename="KB-Computers-backup-${stamp}.json"`);
        return res;
      }

      // ---------- PUBLIC: check an offer code against the cart ----------
      if (request.method === "POST" && url.pathname === "/offers/check") {
        let body: any;
        try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400, origin); }
        const built = await buildLines(env, body?.items);
        if (!built.ok) return json(built.body, built.status, origin);
        const r = await evaluateOffer(env, body?.code, built.subtotal);
        if (!r.ok) return json({ error: r.error }, 400, origin);
        return json({ code: r.code, percent: r.percent, discount: r.discount, subtotal: built.subtotal }, 200, origin);
      }

      // ---------- ADMIN: offer codes ----------
      if (url.pathname === "/admin/offers" || url.pathname.startsWith("/admin/offers/")) {
        if (!isAdmin(request, env)) return json({ error: "Unauthorized" }, 401, origin);
        await ensureOffers(env);
        if (request.method === "GET" && url.pathname === "/admin/offers") {
          const { results } = await env.DB.prepare("SELECT * FROM offers ORDER BY active DESC, created DESC").all();
          return json({ today: istToday(), offers: results ?? [] }, 200, origin);
        }
        let body: any;
        try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400, origin); }
        const code = normCode(body?.code);
        if (!/^[A-Z0-9]{3,20}$/.test(code)) return json({ error: "Code: 3 to 20 letters or numbers, e.g. DIWALI10" }, 400, origin);
        if (request.method === "POST" && url.pathname === "/admin/offers/save") {
          const int = (v: unknown, lo: number, hi: number) => Math.floor(Number(v) || 0) >= lo && Math.floor(Number(v) || 0) <= hi;
          const percent = Math.floor(Number(body?.percent) || 0);
          if (!int(percent, 1, 90)) return json({ error: "Discount must be 1% to 90%" }, 400, origin);
          const maxOff = Math.floor(Number(body?.maxOff) || 0), minOrder = Math.floor(Number(body?.minOrder) || 0), maxUses = Math.floor(Number(body?.maxUses) || 0);
          if (!int(maxOff, 0, 1000000) || !int(minOrder, 0, 10000000) || !int(maxUses, 0, 1000000))
            return json({ error: "Check the numbers (no negatives)" }, 400, origin);
          const expires = String(body?.expires ?? "");
          if (expires && (!/^\d{4}-\d{2}-\d{2}$/.test(expires) || isNaN(Date.parse(expires)))) return json({ error: "Invalid end date" }, 400, origin);
          const active = body?.active === false ? 0 : 1;
          await env.DB.prepare(
            `INSERT INTO offers (code, percent, max_off, min_order, max_uses, expires, active, created)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(code) DO UPDATE SET percent = excluded.percent, max_off = excluded.max_off,
               min_order = excluded.min_order, max_uses = excluded.max_uses, expires = excluded.expires, active = excluded.active`
          ).bind(code, percent, maxOff, minOrder, maxUses, expires, active, new Date().toISOString()).run();
          return json({ success: true, code }, 200, origin);
        }
        if (request.method === "POST" && url.pathname === "/admin/offers/delete") {
          const r = await env.DB.prepare("DELETE FROM offers WHERE code = ?").bind(code).run();
          return r.meta.changes ? json({ success: true }, 200, origin) : json({ error: "Not found" }, 404, origin);
        }
        return json({ error: "Not found" }, 404, origin);
      }

      // ---------- ADMIN: list orders ----------
      if (request.method === "GET" && url.pathname === "/admin/orders") {
        if (!isAdmin(request, env)) return json({ error: "Unauthorized" }, 401, origin);
        await ensureOffers(env);
        const { results } = await env.DB.prepare(
          `SELECT id, payment_method, delivery_type, address, city, pin, customer_name, customer_phone,
                  subtotal, delivery_fee, amount, status, payment_id, created, paid_at,
                  courier, consignment_no, coupon_code, discount
           FROM orders ORDER BY created DESC LIMIT 200`
        ).all();
        return json(results ?? [], 200, origin);
      }

      // ---------- ADMIN: mark an order ready or delivered (no stock change) ----------
      if (request.method === "POST" && url.pathname === "/admin/order/status") {
        if (!isAdmin(request, env)) return json({ error: "Unauthorized" }, 401, origin);
        let body: any;
        try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400, origin); }
        const id = cleanText(body?.id, 32).toUpperCase();
        const status = cleanText(body?.status, 20);
        if (!id || !ADMIN_ORDER_STATUSES.includes(status))
          return json({ error: "Invalid id or status" }, 400, origin);
        const courier = cleanText(body?.courier, 60);
        const consignmentNo = cleanText(body?.consignmentNo, 60);
        if (status === "shipped" && (!courier || consignmentNo.length < 3))
          return json({ error: "Courier name and consignment number are required" }, 400, origin);
        // Bill before packing: paid orders already have one; cash orders get theirs here.
        const withBill = async () => {
          const inv = await autoInvoiceOrder(env, billDeps(), id);
          return json({ success: true, id, status, invoiceId: inv.id || "", invoiceError: inv.error || "" }, 200, origin);
        };

        if (status === "paid") {
          // Admin confirms a direct UPI payment after checking the bank app.
          const r = await env.DB.prepare(
            `UPDATE orders SET status = 'paid', paid_at = ?
             WHERE id = ? AND payment_method = 'upi' AND status = 'awaiting_payment'`
          )
            .bind(new Date().toISOString(), id)
            .run();
          if (r.meta.changes === 0)
            return json({ error: "Only UPI orders awaiting payment can be marked paid" }, 409, origin);
          return withBill();
        }

        if (status === "cancelled") {
          // Claim the cancel first so stock can only ever be returned once.
          const order = await env.DB.prepare("SELECT items FROM orders WHERE id = ?")
            .bind(id)
            .first<{ items: string }>();
          const claim = await env.DB.prepare(
            `UPDATE orders SET status = 'cancelled' WHERE id = ? AND status IN (${CANCELLABLE_ORDER_STATUSES.map(() => "?").join(", ")})`
          )
            .bind(id, ...CANCELLABLE_ORDER_STATUSES)
            .run();
          if (!order || claim.meta.changes === 0)
            return json({ error: "Only unpaid, placed, paid, ready or packed orders can be cancelled" }, 409, origin);
          const lines: { id: string; qty: number }[] = JSON.parse(order.items);
          if (lines.length) {
            await env.DB.batch(
              lines.map((l) => env.DB.prepare("UPDATE products SET stock = stock + ? WHERE id = ?").bind(l.qty, l.id))
            );
          }
          // Its automatic bill is cancelled too (the number stays, marked CANCELLED, as GST requires).
          await env.DB.prepare(
            `UPDATE invoices SET status = 'cancelled', cancel_reason = 'Order cancelled', cancelled_at = ?
             WHERE type = 'order' AND ref_id = ? AND status = 'issued'`
          ).bind(new Date().toISOString(), id).run();
          return json({ success: true, id, status, restocked: true }, 200, origin);
        }
        const r = await env.DB.prepare(
          `UPDATE orders SET status = ?,
             courier = CASE WHEN ? = 'shipped' THEN ? ELSE courier END,
             consignment_no = CASE WHEN ? = 'shipped' THEN ? ELSE consignment_no END
           WHERE id = ? AND status IN ('placed', 'paid', 'ready', 'packed', 'shipped')`
        )
          .bind(status, status, courier, status, consignmentNo, id)
          .run();
        if (r.meta.changes === 0)
          return json({ error: "Order not found or cannot be changed" }, 404, origin);
        return withBill();
      }

      // ---------- ADMIN: daily summary (reports.ts) ----------
      if (url.pathname === "/admin/summary") {
        if (!isAdmin(request, env)) return json({ error: "Unauthorized" }, 401, origin);
        const res = await handleReports(request, env, url, json, origin);
        if (res) return res;
      }

      // ---------- ADMIN: GST billing (billing.ts) ----------
      if (url.pathname.startsWith("/admin/billing/") || url.pathname.startsWith("/admin/invoices/")) {
        if (!isAdmin(request, env)) return json({ error: "Unauthorized" }, 401, origin);
        const res = await handleBilling(request, url, env, origin, { json, cleanText, cleanPhone, validIndianMobile });
        if (res) return res;
      }

      return json({ error: "Not found" }, 404, origin);
    } catch (err) {
      console.error(err);
      return json({ error: "Server error" }, 500, origin);
    }
  }
}

