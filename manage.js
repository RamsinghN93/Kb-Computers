// Shop manager: one login, then tabs for each area. The admin / orders / billing / staff
// screens open inside the page; the login itself is a secure cookie the server checks.
if (window.top !== window.self) { document.documentElement.style.display = "none"; throw new Error("Framed"); }
// GitHub Pages can't run the login (no server there). Show where to log in instead of redirecting.
if (location.hostname.endsWith("github.io")) {
  document.addEventListener("DOMContentLoaded", () => {
    const box = document.getElementById("loginBox");
    document.getElementById("loading").classList.add("hidden");
    box.classList.remove("hidden");
    box.textContent = "";
    const h = document.createElement("h1"); h.textContent = "Please use the main address";
    const p = document.createElement("p"); p.className = "muted";
    p.textContent = "The shop manager login works only on the shop's main address (the Cloudflare address, or your own domain once it is connected).";
    const a = document.createElement("a"); a.className = "btn btn-primary"; a.href = "https://kb-computers-api.nramsingh93.workers.dev/manage"; a.textContent = "Open the shop manager";
    box.append(h, p, a);
  });
  throw new Error("Login not available on GitHub Pages");
}
(function () {
  "use strict";
  const TABS = {
    admin: [
      { id: "today", label: "Today", src: "/admin-today" },
      { id: "products", label: "Products & Repairs", src: "/admin" },
      { id: "orders", label: "Orders", src: "/admin-orders" },
      { id: "billing", label: "Billing", src: "/admin-billing" },
    ],
    staff: [{ id: "staff", label: "Repairs & Photos", src: "/staff" }],
  };
  const $ = id => document.getElementById(id);
  let role = null;
  let expiryTimer = null;

  async function call(path, options = {}) {
    const res = await fetch(path, {
      ...options,
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  }

  function showLogin(message) {
    role = null;
    clearTimeout(expiryTimer);
    $("loading").classList.add("hidden");
    $("screen").classList.add("hidden");
    $("screen").removeAttribute("src");
    $("tabs").classList.add("hidden");
    $("tabs").textContent = "";
    $("logoutBtn").classList.add("hidden");
    $("roleChip").classList.add("hidden");
    $("loginBox").classList.remove("hidden");
    $("loginMsg").textContent = message || "";
    $("pw").value = "";
    $("warnBox").classList.add("hidden");
    ($("user").value ? $("pw") : $("user")).focus();
  }

  function showApp(r, expiresAt) {
    role = r;
    $("loading").classList.add("hidden");
    $("loginBox").classList.add("hidden");
    $("logoutBtn").classList.remove("hidden");
    $("roleChip").textContent = r === "admin" ? "Admin" : "Staff";
    $("roleChip").classList.remove("hidden");
    const tabs = TABS[r];
    $("tabs").textContent = "";
    for (const t of tabs) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "tab";
      b.setAttribute("role", "tab");
      b.dataset.tab = t.id;
      b.textContent = t.label;
      b.addEventListener("click", () => openTab(t.id));
      $("tabs").appendChild(b);
    }
    $("tabs").classList.toggle("hidden", tabs.length < 2);
    // Which tab to open: ?tab=… (links from other screens), then #tab, then the first one.
    const q = new URLSearchParams(location.search);
    const want = q.get("tab") || location.hash.slice(1);
    const tab = tabs.find(t => t.id === want) || tabs[0];
    const params = new URLSearchParams();
    for (const k of ["order", "repair"]) {
      const v = q.get(k);
      if (v && /^[A-Za-z0-9-]{4,32}$/.test(v)) params.set(k, v);
    }
    openTab(tab.id, params.toString());
    // Log out automatically when the 12-hour session ends.
    const ms = Date.parse(expiresAt) - Date.now();
    clearTimeout(expiryTimer);
    if (ms > 0) expiryTimer = setTimeout(() => showLogin("Your 12-hour session ended. Please log in again."), Math.min(ms, 2147483647));
  }

  function openTab(id, query) {
    const tab = (TABS[role] || []).find(t => t.id === id);
    if (!tab) return;
    document.querySelectorAll(".tab").forEach(b => {
      const on = b.dataset.tab === id;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    $("screen").src = tab.src + (query ? "?" + query : "");
    $("screen").title = tab.label;
    $("screen").classList.remove("hidden");
    history.replaceState(null, "", "/manage#" + id);
  }

  async function logIn(e) {
    e.preventDefault();
    const username = $("user").value.trim().toLowerCase();
    const password = $("pw").value;
    if (!username || !password) return;
    $("loginBtn").disabled = true;
    $("loginMsg").textContent = "";
    try {
      const r = await call("/auth/login", { method: "POST", body: JSON.stringify({ username, password }) });
      if (r.ok) {
        $("pw").value = "";
        $("warnBox").textContent = r.data.warning || "";
        $("warnBox").classList.toggle("hidden", !r.data.warning);
        showApp(r.data.role, r.data.expiresAt);
      }
      else $("loginMsg").textContent = r.status === 401 ? "Wrong username or password." : r.data.error || "Could not log in.";
    } catch (err) {
      $("loginMsg").textContent = "Network error. Please try again.";
    } finally {
      $("loginBtn").disabled = false;
    }
  }

  async function logOut() {
    await call("/auth/logout", { method: "POST", body: "{}" }).catch(() => {});
    showLogin("You have logged out.");
  }

  // A screen inside reports that the login has expired.
  window.addEventListener("message", e => {
    if (e.origin !== location.origin || !e.data || e.data.type !== "kb-logged-out") return;
    if (role) showLogin("Your session ended. Please log in again.");
  });

  $("loginForm").addEventListener("submit", logIn);
  $("logoutBtn").addEventListener("click", logOut);

  call("/auth/me")
    .then(r => (r.ok ? showApp(r.data.role, r.data.expiresAt) : showLogin()))
    .catch(() => showLogin("Network error. Please refresh."));
})();
