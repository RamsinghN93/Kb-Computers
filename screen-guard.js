// Shared by the admin / orders / billing / staff screens, which are tabs inside /manage.
// - Opened directly (old bookmarks, github.io copy): forward to /manage on the real site.
// - Framed by any other website: refuse to show (clickjacking protection).
// - Lets a screen tell /manage that the login has expired.
(function () {
  "use strict";
  const OWN = "https://kb-computers-api.nramsingh93.workers.dev";
  const TAB = { "/admin": "products", "/admin-orders": "orders", "/admin-billing": "billing", "/staff": "staff" };

  if (window.top === window.self) {
    const tab = TAB[location.pathname.replace(/\.html$/, "")] || "";
    const q = new URLSearchParams(location.search);
    const extra = ["order", "repair"]
      .filter(k => /^[A-Za-z0-9-]{4,32}$/.test(q.get(k) || ""))
      .map(k => `&${k}=${encodeURIComponent(q.get(k))}`).join("");
    document.documentElement.style.display = "none";
    location.replace(`${OWN}/manage${tab ? `?tab=${tab}${extra}` : ""}`);
    return;
  }

  let sameSite = false;
  try { sameSite = window.top.location.origin === location.origin; } catch (e) { sameSite = false; }
  if (!sameSite) { document.documentElement.style.display = "none"; return; }

  window.KBScreen = {
    /** The server said 401: ask /manage to show the login again. */
    loggedOut() { window.parent.postMessage({ type: "kb-logged-out" }, location.origin); },
  };
})();
