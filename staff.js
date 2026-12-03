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
              <select data-id="${escapeHtml(r.id)}" style="width:auto;min-width:140px;padding:6px;">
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
