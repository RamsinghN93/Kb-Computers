// "Install the KB Computers app" bar (Android/Chrome and desktop). iPhone users can use
// Share → Add to Home Screen; the icon is provided by apple-touch-icon.png.
(function () {
  "use strict";
  const KEY = "kb_install_dismissed";
  const bar = document.getElementById("installBar");
  if (!bar) return;
  let deferred = null;
  const dismissedRecently = () => {
    try { return Date.now() - Number(localStorage.getItem(KEY) || 0) < 30 * 86400e3; } catch (e) { return false; }
  };
  const standalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

  window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault();
    deferred = e;
    if (!standalone() && !dismissedRecently()) setTimeout(() => bar.classList.remove("hidden"), 4000);
  });
  document.getElementById("installBtn").addEventListener("click", async () => {
    bar.classList.add("hidden");
    if (!deferred) return;
    deferred.prompt();
    try { await deferred.userChoice; } catch (e) { /* ignore */ }
    deferred = null;
  });
  document.getElementById("installClose").addEventListener("click", () => {
    bar.classList.add("hidden");
    try { localStorage.setItem(KEY, String(Date.now())); } catch (e) { /* ignore */ }
  });
  window.addEventListener("appinstalled", () => bar.classList.add("hidden"));
})();
