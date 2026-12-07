// The shop's old GitHub Pages address (ramsinghn93.github.io/Kb-Computers/) still works
// as a link: it sends visitors to the real, secure site, keeping any ?track=… details.
(function () {
  "use strict";
  var REAL = "https://kb-computers-api.nramsingh93.workers.dev";
  if (location.hostname === "ramsinghn93.github.io") {
    document.documentElement.style.display = "none";
    location.replace(REAL + "/" + location.search + location.hash);
  }
})();
