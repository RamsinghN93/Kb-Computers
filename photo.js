// Prepares a product photo on the phone/computer before upload:
// fixes rotation, shrinks it to at most 1000px, re-saves it as WebP (or JPEG),
// and drops hidden data such as GPS location. Works under the strict CSP
// (no blob: or data: images are displayed). Exposes window.KBPhoto.prepare(file).
(function () {
  "use strict";
  const MAX_BYTES = 550 * 1024; // the server accepts up to 600 KB
  const ACCEPT = /^image\/(jpeg|png|webp|heic|heif|gif|bmp)$/i;

  function toBlob(canvas, type, quality) {
    return new Promise(resolve => canvas.toBlob(resolve, type, quality));
  }

  function toBase64(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(",")[1] || "");
      r.onerror = () => reject(new Error("Could not read the photo"));
      r.readAsDataURL(blob);
    });
  }

  async function encode(bitmap, maxSide, quality) {
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff"; // transparent PNGs get a white background
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0, w, h);
    let blob = await toBlob(canvas, "image/webp", quality);
    if (!blob || blob.type !== "image/webp") blob = await toBlob(canvas, "image/jpeg", quality);
    return blob;
  }

  // opts.sizes: [[maxSide, quality], …] tried in order (banners use wider sizes).
  async function prepare(file, opts) {
    if (!file) throw new Error("No photo chosen");
    if (file.type && !ACCEPT.test(file.type)) throw new Error("Please choose a photo (JPEG, PNG or WebP)");
    if (file.size > 25 * 1024 * 1024) throw new Error("That photo is too big (over 25 MB)");
    let bitmap;
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch (e) {
      throw new Error("This photo format isn't supported here. Please use a JPEG or PNG.");
    }
    try {
      const sizes = (opts && opts.sizes) || [[1000, 0.82], [1000, 0.7], [800, 0.7], [640, 0.65]];
      for (const [side, q] of sizes) {
        const blob = await encode(bitmap, side, q);
        if (blob && blob.size <= MAX_BYTES) return { base64: await toBase64(blob), bytes: blob.size, type: blob.type };
      }
    } finally {
      if (bitmap.close) bitmap.close();
    }
    throw new Error("Couldn't make this photo small enough. Please try another one.");
  }

  window.KBPhoto = { prepare };
})();
