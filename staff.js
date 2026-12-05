// Refuse to run inside another site's frame (clickjacking protection).
if (window.top !== window.self) { document.documentElement.style.display = "none"; throw new Error("Framed"); }
    const API_BASE = "https://kb-computers-api.nramsingh93.workers.dev";
    let staffPass = "";
    const $ = (id) => document.getElementById(id);

    function showMsg(el, text, type) {
      el.textContent = text;
      el.className = "msg " + type;
      el.classList.remove("hidden");
    }
    function hideMsg(el) { el.classList.add("hidden"); }
    function escapeHtml(str) {
      return String(str ?? "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
    }

    async function api(path, options = {}) {
      const headers = {
        "Content-Type": "application/json",
        "X-Staff-Password": staffPass,
        ...(options.headers || {})
      };
      const res = await fetch(API_BASE + path, { ...options, headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Request failed");
      return data;
    }

    $("loginBtn").onclick = async () => {
      const pass = $("password").value.trim();
      if (!pass) return showMsg($("loginMsg"), "Enter password", "error");
      staffPass = pass;
      try {
        await api("/staff/repairs");
        $("loginBox").classList.add("hidden");
        $("dashboard").classList.remove("hidden");
        loadRepairs();
        loadPhotos();
      } catch (e) {
        staffPass = "";
        showMsg($("loginMsg"), "Wrong password", "error");
      }
    };
    $("password").onkeydown = (e) => { if (e.key === "Enter") $("loginBtn").click(); };

    $("logoutBtn").onclick = () => {
      staffPass = "";
      $("dashboard").classList.add("hidden");
      $("loginBox").classList.remove("hidden");
      $("password").value = "";
      $("staffName").value = "";
      hideMsg($("loginMsg"));
    };

    // ===== Product photos =====
    let photoFor = null;
    async function loadPhotos() {
      try {
        const products = await api("/staff/products");
        if (!products.length) { $("photoList").textContent = "No products yet."; return; }
        $("photoList").innerHTML = products.map(p => `
          <div class="photo-row">
            <div class="photo-thumb">${p.image ? `<img src="${escapeHtml(API_BASE + p.image)}" alt="" loading="lazy">` : escapeHtml(p.icon || "📦")}</div>
            <div class="photo-name">${escapeHtml(p.name)}<br><span class="small">${escapeHtml(p.id)}</span></div>
            <div class="photo-actions">
              <button class="small" data-photo="${escapeHtml(p.id)}">${p.image ? "Change" : "Add photo"}</button>
              ${p.image ? `<button class="small secondary" data-unphoto="${escapeHtml(p.id)}">Remove</button>` : ""}
            </div>
          </div>`).join("");
        $("photoList").querySelectorAll("[data-photo]").forEach(b => b.onclick = () => {
          photoFor = b.dataset.photo; $("photoInput").value = ""; $("photoInput").click();
        });
        $("photoList").querySelectorAll("[data-unphoto]").forEach(b => b.onclick = async () => {
          if (!confirm("Remove this product's photo?")) return;
          try {
            await api("/staff/product/image/delete", { method: "POST", body: JSON.stringify({ id: b.dataset.unphoto }) });
            showMsg($("photoMsg"), "Photo removed", "success");
            loadPhotos();
          } catch (e) { showMsg($("photoMsg"), e.message, "error"); }
        });
      } catch (e) { showMsg($("photoMsg"), e.message, "error"); }
    }
    $("photoInput").onchange = async () => {
      const file = $("photoInput").files[0];
      const id = photoFor;
      if (!file || !id) return;
      const staffName = $("staffName").value.trim();
      if (!staffName) { showMsg($("photoMsg"), "Enter your name at the top first.", "error"); return; }
      showMsg($("photoMsg"), "Preparing photo…", "success");
      try {
        const photo = await window.KBPhoto.prepare(file);
        showMsg($("photoMsg"), `Uploading photo (${Math.round(photo.bytes / 1024)} KB)…`, "success");
        await api("/staff/product/image", { method: "POST", body: JSON.stringify({ id, image: photo.base64, staffName }) });
        showMsg($("photoMsg"), "Photo saved. It's live in the shop now.", "success");
        loadPhotos();
      } catch (e) { showMsg($("photoMsg"), e.message, "error"); }
    };

    async function loadRepairs() {
      try {
        const repairs = await api("/staff/repairs");
        if (!repairs.length) {
          $("repairTable").textContent = "No repair calls yet.";
          return;
        }
        let html = `<table><thead><tr>
          <th>ID</th><th>Customer</th><th>Device</th><th>Status</th><th>Updated By</th><th>Change</th>
        </tr></thead><tbody>`;
        for (const r of repairs) {
          const badgeClass = {
            "Awaiting Accessories": "pending",
            "In Progress": "progress",
            "Ready for Pickup": "ready",
            "Completed": "done",
            "Cancelled": "cancel"
          }[r.status] || "pending";
          html += `<tr>
            <td class="small">${escapeHtml(r.id)}</td>
            <td>${escapeHtml(r.name)}<br><span class="small">${escapeHtml(r.phone)}</span></td>
            <td>${escapeHtml(r.device)}<br><span class="small">${escapeHtml(r.priority)}</span></td>
            <td><span class="badge ${badgeClass}">${escapeHtml(r.status)}</span></td>
            <td class="small">${escapeHtml(r.updated_by || "-")}</td>
            <td>
              <select class="u34" data-id="${escapeHtml(r.id)}">
                <option value="Awaiting Accessories">Awaiting Accessories</option>
                <option value="In Progress">In Progress</option>
                <option value="Ready for Pickup">Ready for Pickup</option>
                <option value="Completed">Completed</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </td>
          </tr>`;
        }
        html += `</tbody></table>`;
        $("repairTable").innerHTML = html;

        $("repairTable").querySelectorAll("select").forEach(sel => {
          const row = repairs.find(r => r.id === sel.dataset.id);
          if (row) sel.value = row.status;
          sel.onchange = async () => {
            const staffName = $("staffName").value.trim();
            if (staffName.length < 2) {
              showMsg($("repairMsg"), "Please enter your name first", "error");
              loadRepairs();
              return;
            }
            let reason = "";
            if (sel.value === "Cancelled") {
              reason = prompt("Reason for cancellation:");
              if (!reason || reason.trim().length < 3) {
                showMsg($("repairMsg"), "Cancellation requires a reason", "error");
                loadRepairs();
                return;
              }
            }
            try {
              await api("/staff/status", {
                method: "POST",
                body: JSON.stringify({
                  id: sel.dataset.id,
                  status: sel.value,
                  reason,
                  staffName
                })
              });
              showMsg($("repairMsg"), "Status updated by " + staffName, "success");
              setTimeout(() => hideMsg($("repairMsg")), 2500);
              loadRepairs();
            } catch (e) {
              showMsg($("repairMsg"), e.message, "error");
              loadRepairs();
            }
          };
        });
      } catch (e) {
        showMsg($("repairMsg"), e.message, "error");
      }
    }
