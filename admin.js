// Refuse to run inside another site's frame (clickjacking protection).
if (window.top !== window.self) { document.documentElement.style.display = "none"; throw new Error("Framed"); }
    const API_BASE = "https://kb-computers-api.nramsingh93.workers.dev";
    let adminPass = "";
    let editingId = null;

    const $ = (id) => document.getElementById(id);

    function showMsg(el, text, type) {
      el.textContent = text;
      el.className = "msg " + type;
      el.classList.remove("hidden");
    }
    function hideMsg(el) { el.classList.add("hidden"); }

    function escapeHtml(str) {
      return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    }

    async function api(path, options = {}) {
      const headers = {
        "Content-Type": "application/json",
        "X-Admin-Password": adminPass,
        ...(options.headers || {})
      };
      const res = await fetch(API_BASE + path, { ...options, headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Request failed");
      return data;
    }

    // LOGIN
    $("loginBtn").onclick = async () => {
      const pass = $("password").value.trim();
      if (!pass) return showMsg($("loginMsg"), "Enter password", "error");
      adminPass = pass;
      try {
        await api("/admin/products");
        $("loginBox").classList.add("hidden");
        $("dashboard").classList.remove("hidden");
        loadProducts();
        loadRepairs();
      } catch (e) {
        adminPass = "";
        showMsg($("loginMsg"), "Wrong password", "error");
      }
    };
    $("password").onkeydown = (e) => { if (e.key === "Enter") $("loginBtn").click(); };

    $("logoutBtn").onclick = () => {
      adminPass = "";
      $("dashboard").classList.add("hidden");
      $("loginBox").classList.remove("hidden");
      $("password").value = "";
      hideMsg($("loginMsg"));
      clearForm();
    };

    // ICON PREVIEW
    $("pIcon").oninput = () => {
      $("iconPreview").textContent = $("pIcon").value;
    };

    // CLEAR FORM
    function clearForm() {
      editingId = null;
      $("formTitle").textContent = "Add New Product";
      $("pId").value = "";
      $("pId").disabled = false;
      $("pName").value = "";
      $("pPrice").value = "";
      $("pStock").value = "";
      $("pIcon").value = "";
      $("pTag").value = "";
      $("iconPreview").textContent = "";
      hideMsg($("productMsg"));
    }
    $("clearFormBtn").onclick = clearForm;

    // SAVE PRODUCT (Add or Update)
    $("saveProductBtn").onclick = async () => {
      const id = $("pId").value.trim();
      const name = $("pName").value.trim();
      const price = parseInt($("pPrice").value, 10) || 0;
      const stock = parseInt($("pStock").value, 10) || 0;
      const icon = $("pIcon").value.trim();
      const tag = $("pTag").value.trim();

      if (!id || id.length < 2) return showMsg($("productMsg"), "Enter valid Product ID", "error");
      if (!name || name.length < 2) return showMsg($("productMsg"), "Enter product name", "error");

      try {
        await api("/admin/product", {
          method: "POST",
          body: JSON.stringify({ id, name, price, icon, tag, stock })
        });
        showMsg($("productMsg"), editingId ? "Product updated" : "Product added", "success");
        clearForm();
        loadProducts();
        setTimeout(() => hideMsg($("productMsg")), 2500);
      } catch (e) {
        showMsg($("productMsg"), e.message, "error");
      }
    };

    let allProducts = [];
    function setDashboardStats() {
      $("statProducts").textContent = allProducts.length;
      $("statStock").textContent = allProducts.reduce((sum,p)=>sum+(Number(p.stock)||0),0);
      $("statLow").textContent = allProducts.filter(p=>(Number(p.stock)||0)<=3).length;
    }
    function filterProducts() {
      const q = $("productSearch").value.trim().toLowerCase();
      const f = $("productStockFilter").value;
      const filtered = allProducts.filter(p => {
        const text = [p.name,p.id,p.tag].map(v=>String(v||"").toLowerCase()).join(" ");
        const stock = Number(p.stock)||0;
        return (!q || text.includes(q)) && (f==="all" || (f==="in"&&stock>3) || (f==="low"&&stock>0&&stock<=3) || (f==="out"&&stock<=0));
      });
      renderProductTable(filtered);
    }
    function renderProductTable(products) {
      if (!products.length) { $("stockTable").textContent="No matching products."; return; }
      let html=`<table><thead><tr><th>Photo</th><th>Name</th><th>Price</th><th>Stock</th><th>Tag</th><th>Actions</th></tr></thead><tbody>`;
      for(const p of products){html+=`<tr><td class="u33">${p.image?`<img class="thumb" src="${escapeHtml(API_BASE+p.image)}" alt="" loading="lazy">`:escapeHtml(p.icon||"📦")}</td><td>${escapeHtml(p.name)}<br><span class="small">${escapeHtml(p.id)}</span></td><td>₹${p.price}</td><td>${p.stock}</td><td>${escapeHtml(p.tag||"-")}</td><td><button class="small" data-edit="${escapeHtml(p.id)}">Edit</button> <button class="small" data-photo="${escapeHtml(p.id)}">${p.image?"Change photo":"Add photo"}</button>${p.image?` <button class="small secondary" data-unphoto="${escapeHtml(p.id)}">Remove photo</button>`:""} <button class="small danger" data-del="${escapeHtml(p.id)}">Del</button></td></tr>`;}
      html+=`</tbody></table>`; $("stockTable").innerHTML=html;
      $("stockTable").querySelectorAll("[data-edit]").forEach(btn=>btn.onclick=()=>{const p=allProducts.find(x=>x.id===btn.dataset.edit);if(!p)return;editingId=p.id;$("formTitle").textContent="Edit Product";$("pId").value=p.id;$("pId").disabled=true;$("pName").value=p.name;$("pPrice").value=p.price;$("pStock").value=p.stock;$("pIcon").value=p.icon||"";$("pTag").value=p.tag||"";$("iconPreview").textContent=p.icon||"";window.scrollTo({top:0,behavior:"smooth"});});
      $("stockTable").querySelectorAll("[data-photo]").forEach(btn=>btn.onclick=()=>{photoFor=btn.dataset.photo;$("photoInput").value="";$("photoInput").click();});
      $("stockTable").querySelectorAll("[data-unphoto]").forEach(btn=>btn.onclick=async()=>{if(!confirm("Remove this product's photo? The shop will show its icon instead."))return;try{await api("/admin/product/image/delete",{method:"POST",body:JSON.stringify({id:btn.dataset.unphoto})});showMsg($("stockMsg"),"Photo removed","success");await loadProducts();}catch(e){showMsg($("stockMsg"),e.message,"error")}});
      $("stockTable").querySelectorAll("[data-del]").forEach(btn=>btn.onclick=async()=>{if(!confirm("Delete this product?"))return;try{await api("/admin/product/delete",{method:"POST",body:JSON.stringify({id:btn.dataset.del})});showMsg($("stockMsg"),"Product deleted","success");await loadProducts();setTimeout(()=>hideMsg($("stockMsg")),2000)}catch(e){showMsg($("stockMsg"),e.message,"error")}});
    }
    // ===== Product photos =====
    let photoFor = null;
    $("photoInput").onchange = async () => {
      const file = $("photoInput").files[0];
      const id = photoFor;
      if (!file || !id) return;
      showMsg($("stockMsg"), "Preparing photo…", "success");
      try {
        const photo = await window.KBPhoto.prepare(file);
        showMsg($("stockMsg"), `Uploading photo (${Math.round(photo.bytes / 1024)} KB)…`, "success");
        await api("/admin/product/image", { method: "POST", body: JSON.stringify({ id, image: photo.base64 }) });
        showMsg($("stockMsg"), "Photo saved. It's live in the shop now.", "success");
        await loadProducts();
        setTimeout(() => hideMsg($("stockMsg")), 3000);
      } catch (e) {
        showMsg($("stockMsg"), e.message, "error");
      }
    };

    async function loadProducts() {
      try { allProducts=await api("/admin/products"); setDashboardStats(); filterProducts(); }
      catch(e){showMsg($("stockMsg"),e.message,"error");}
    }
    $("productSearch").oninput=filterProducts; $("productStockFilter").onchange=filterProducts;
    function csvCell(v){let t=String(v??"");if(/^[=+\-@\t\r]/.test(t))t="'"+t;return '"'+t.replace(/"/g,'""')+'"';} // leading ' stops Excel running formulas
    function exportProductsCsv(){const lines=[["id","name","price","stock","icon","tag"],...allProducts.map(p=>[p.id,p.name,p.price,p.stock,p.icon||"",p.tag||""])].map(r=>r.map(csvCell).join(","));const blob=new Blob(["\ufeff"+lines.join("\n")],{type:"text/csv;charset=utf-8"});const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="kb-computers-products.csv";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
    function parseCsv(text){const rows=[];let row=[],cell="",q=false;for(let i=0;i<text.length;i++){const c=text[i],n=text[i+1];if(c==='"'){if(q&&n==='"'){cell+='"';i++}else q=!q}else if(c===','&&!q){row.push(cell);cell=""}else if((c==='\n'||c==='\r')&&!q){if(c==='\r'&&n==='\n')i++;row.push(cell);if(row.some(x=>x.trim()))rows.push(row);row=[];cell=""}else cell+=c}row.push(cell);if(row.some(x=>x.trim()))rows.push(row);return rows}
    async function importProductsCsv(file){const rows=parseCsv(await file.text());if(rows.length<2)throw Error("CSV has no product rows.");const h=rows[0].map(x=>x.trim().toLowerCase());for(const k of ["id","name","price","stock"])if(!h.includes(k))throw Error("Missing CSV column: "+k);const idx=k=>h.indexOf(k);let n=0;for(const r of rows.slice(1)){const id=(r[idx("id")]||"").trim(),name=(r[idx("name")]||"").trim();if(!id||!name)continue;await api("/admin/product",{method:"POST",body:JSON.stringify({id,name,price:parseInt(r[idx("price")]||"0",10)||0,stock:parseInt(r[idx("stock")]||"0",10)||0,icon:h.includes("icon")?(r[idx("icon")]||"").trim():"",tag:h.includes("tag")?(r[idx("tag")]||"").trim():""})});n++}return n}
    $("exportCsvBtn").onclick=exportProductsCsv; $("importCsvBtn").onclick=()=>$("csvFile").click();
    $("csvFile").onchange=async()=>{const f=$("csvFile").files[0];if(!f)return;try{const n=await importProductsCsv(f);showMsg($("importMsg"),`Import complete: ${n} product(s) processed.` ,"success");await loadProducts()}catch(e){showMsg($("importMsg"),e.message,"error")}$("csvFile").value=""};

    // REPAIRS
    async function loadRepairs() {
      try {
        const repairs = await api("/admin/repairs");
        if (!repairs.length) {
          $("repairTable").textContent = "No repair calls yet.";
          return;
        }

        let html = `<table><thead><tr>
          <th>ID</th><th>Customer</th><th>Device</th><th>Status</th><th>Change</th><th>Bill</th>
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
            <td>
              <select class="u34" data-id="${escapeHtml(r.id)}">
                <option value="Awaiting Accessories">Awaiting Accessories</option>
                <option value="In Progress">In Progress</option>
                <option value="Ready for Pickup">Ready for Pickup</option>
                <option value="Completed">Completed</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </td>
            <td><a class="btn-link" href="admin-billing.html?repair=${encodeURIComponent(r.id)}" target="_blank" rel="noopener">Bill</a></td>
          </tr>`;
        }
        html += `</tbody></table>`;
        $("repairTable").innerHTML = html;

        $("repairTable").querySelectorAll("select").forEach(sel => {
          const row = repairs.find(r => r.id === sel.dataset.id);
          if (row) sel.value = row.status;

          sel.onchange = async () => {
            let reason = "";
            if (sel.value === "Cancelled") {
              reason = prompt("Please enter reason for cancellation:");
              if (!reason || reason.trim().length < 3) {
                showMsg($("repairMsg"), "Cancellation requires a reason", "error");
                loadRepairs(); // reset select
                return;
              }
            }
            try {
              await api("/admin/status", {
                method: "POST",
                body: JSON.stringify({ id: sel.dataset.id, status: sel.value, reason: reason })
              });
              showMsg($("repairMsg"), "Status updated", "success");
              setTimeout(() => hideMsg($("repairMsg")), 2000);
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
