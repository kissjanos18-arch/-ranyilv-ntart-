(function () {
  "use strict";
  const endpoint = "https://xhyhubjhpcnhnolbeguj.supabase.co/functions/v1/sajat-qr-public";
  const $ = (id) => document.getElementById(id);
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[c]);
  let selectedResource = null;
  let createdAsset = null;
  let createdSvg = "";
  let busy = false;

  function client() {
    if (!window.MYSHIFT_RUNTIME?.ready || !window.MYSHIFT_RUNTIME.user) {
      throw new Error("A QR-kód kezeléséhez jelentkezz be a SAJÁT MYSHIFT-be.");
    }
    return window.MYSHIFT_RUNTIME.getClient();
  }
  function randomToken() {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }
  async function hash(value) {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  async function invoke(action, fields) {
    const form = new FormData();
    form.set("action", action);
    for (const [key, value] of Object.entries(fields || {})) if (value !== undefined && value !== null) form.set(key, value);
    const { data, error } = await client().functions.invoke("sajat-qr-public", { body: form });
    if (error) throw error;
    return data;
  }
  function ensureDialog() {
    if ($("sajatQrDialog")) return;
    const style = document.createElement("style");
    style.textContent = `
      #sajatQrDialog{width:min(680px,calc(100vw - 28px));max-height:88vh;overflow:auto;border:1px solid rgba(255,255,255,.14);border-radius:20px;background:#17191e;color:#f5f6f8;padding:22px;box-shadow:0 24px 80px #0009}
      #sajatQrDialog::backdrop{background:#08090ccc;backdrop-filter:blur(5px)}
      #sajatQrDialog h2{margin:0 0 8px;font-size:22px}#sajatQrDialog p{color:#b9bdc6}
      #sajatQrDialog .qr-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
      #sajatQrDialog label{display:block;font-size:13px;color:#c5c8cf;margin:10px 0}
      #sajatQrDialog input{display:block;width:100%;margin-top:6px;box-sizing:border-box;padding:12px;border:1px solid #444955;border-radius:10px;background:#22262e;color:white}
      #sajatQrDialog button{border:1px solid #555d6b;border-radius:10px;padding:10px 14px;background:#272c35;color:white;cursor:pointer;margin:5px 5px 5px 0}
      #sajatQrDialog button.primary{background:#c91f32;border-color:#c91f32}#sajatQrDialog button:disabled{opacity:.5;cursor:wait}
      #sajatQrDialog .qr-status{min-height:22px;color:#f0a3ab;margin:10px 0}
      #sajatQrDialog .qr-preview{display:flex;gap:18px;align-items:center;padding:14px;border:1px solid #424751;border-radius:14px;margin-top:14px}
      #sajatQrDialog .qr-preview img{width:150px;height:150px;background:white;padding:6px;border-radius:8px}
      #sajatQrDialog .qr-report{padding:12px 0;border-bottom:1px solid #3b404a}
      #sajatQrDialog .qr-report select{padding:8px;background:#252a33;color:white;border:1px solid #555;border-radius:8px}
      @media(max-width:560px){#sajatQrDialog .qr-grid{grid-template-columns:1fr}#sajatQrDialog .qr-preview{align-items:flex-start;flex-direction:column}}
    `;
    document.head.append(style);
    const dialog = document.createElement("dialog");
    dialog.id = "sajatQrDialog";
    dialog.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px"><div><small style="color:#e45a68;letter-spacing:.12em">MYSHIFT / SAJÁT</small><h2>QR-címke kezelése</h2></div><button type="button" data-qr-close aria-label="Bezárás">✕</button></div>
      <p id="sajatQrResourceName"></p>
      <form id="sajatQrForm">
        <div class="qr-grid">
          <label>QR-címke neve<input name="label" maxlength="120" required placeholder="Pl. Szivattyú – 01"></label>
          <label>Termék / eszköz neve<input name="itemName" maxlength="160" required></label>
          <label>Cégnév (opcionális)<input name="companyName" maxlength="120" placeholder="Megrendelő cég"></label>
          <label>Projektszám (opcionális)<input name="projectNumber" maxlength="80" placeholder="Pl. PRJ-2026-014"></label>
        </div>
        <label>Műszaki adatok / fontos tudnivalók<textarea name="technicalDetails" maxlength="8000" rows="3" placeholder="Típus, paraméterek, ellenőrizendő pontok…"></textarea></label>
        <label>Felelősök a hozzárendelt cég SAJÁT-felhasználói közül</label>
        <div id="sajatQrResponsibleUsers" class="qr-responsible-users" aria-live="polite">A céges felhasználók betöltése…</div>
        <div class="qr-status" id="sajatQrStatus" role="status" aria-live="polite"></div>
        <button class="primary" type="submit" id="sajatQrCreate">QR-kód létrehozása és nyomtatása</button>
      </form>
      <div id="sajatQrResult" hidden></div>
      <div style="display:flex;justify-content:flex-end;margin-top:16px"><button type="button" data-qr-close>Bezárás</button></div>
    `;
    document.body.append(dialog);
    dialog.querySelectorAll("[data-qr-close]").forEach((button) => button.addEventListener("click", () => dialog.close()));
    dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
    $("sajatQrForm").addEventListener("submit", createAsset);
  }
  function setStatus(message, error) {
    const host = $("sajatQrStatus");
    if (host) { host.textContent = message || ""; host.style.color = error ? "#ff9ca6" : "#9de0b0"; }
  }
  async function openCreate(resource) {
    try {
      const currentClient = client();
      ensureDialog();
      selectedResource = resource;
      createdAsset = null;
      createdSvg = "";
      const form = $("sajatQrForm");
      form.hidden = false;
      $("sajatQrResult").hidden = true;
      form.elements.label.value = resource.defaultLabel || resource.itemName;
      form.elements.itemName.value = resource.itemName || "";
      form.elements.itemName.readOnly = resource.type !== "product";
      form.elements.companyName.value = "";
      form.elements.projectNumber.value = resource.projectNumber || "";
      form.elements.technicalDetails.value = "";
      const host = $("sajatQrResponsibleUsers");
      host.textContent = "A céghez rendelt SAJÁT-felhasználók betöltése…";
      $("sajatQrResourceName").textContent = resource.type === "vehicle" ? "GARAGE jármű" : resource.type === "project" ? "Projekt / JOB FILE" : "Új termék";
      $("sajatQrDialog").showModal();
      const {data,error} = await currentClient.rpc("myshift_sajat_company_users");
      if (error) {
        if (error.code === "PGRST202" || /function .* not found|could not find the function/i.test(error.message || "")) {
          host.replaceChildren();
          const first = document.createElement("label");
          first.textContent = "Első felelős MYSHIFT e-mail címe";
          const email = document.createElement("input"); email.type = "email"; email.name = "responsibleEmail"; email.required = true; email.value = window.MYSHIFT_RUNTIME.user.email || "";
          first.append(email);
          const extra = document.createElement("label");
          extra.textContent = "További felelősök e-mail címei (vesszővel elválasztva)";
          const extraInput = document.createElement("input"); extraInput.type = "text"; extraInput.name = "extraEmails";
          extra.append(extraInput);
          host.append(first,extra);
          setStatus("A név szerinti céges felelőslista a Supabase-migráció alkalmazása után lesz elérhető. A régi e-mailes QR-hozzárendelés átmenetileg használható.");
          return;
        }
        throw error;
      }
      const users = Array.isArray(data?.users) ? data.users : [];
      if (!data?.company || !users.length) {
        host.textContent = "Ehhez a SAJÁT-fiókhoz még nincs cég rendelve, vagy a céghez nem tartozik aktív SAJÁT-felhasználó. A KÖZPONTI felületen állítsd be a cégbesorolást.";
        setStatus("Felelős kijelöléséhez előbb központi cég-hozzárendelés szükséges.", true);
        return;
      }
      form.elements.companyName.value = data.company.name || "";
      host.replaceChildren();
      for (const user of users) {
        const label = document.createElement("label");
        label.style.cssText = "display:flex;align-items:center;gap:10px;padding:8px 10px;margin:4px 0;border:1px solid #414753;border-radius:9px;background:#20242c";
        const input = document.createElement("input");
        input.type = "checkbox";
        input.name = "responsibleUserIds";
        input.value = user.user_id;
        input.checked = user.user_id === window.MYSHIFT_RUNTIME.user.id;
        input.style.cssText = "width:18px;height:18px;margin:0;flex:0 0 auto";
        const name = document.createElement("span");
        name.textContent = user.name || "Név nincs megadva";
        label.append(input,name);
        host.append(label);
      }
      setStatus("Válassz ki egy vagy több felelőst. A listában csak a hozzárendelt cég aktív SAJÁT-felhasználói szerepelnek.");
    } catch (error) {
      setStatus(error?.message || "A céges felelőslista nem tölthető be.", true);
    }
  }
  async function createAsset(event) {
    event.preventDefault();
    if (busy || !selectedResource) return;
    busy = true;
    const button = $("sajatQrCreate");
    button.disabled = true;
    try {
      const form = event.currentTarget;
      const token = randomToken();
      const tokenHash = await hash(token);
      const args = {
        p_resource_type: selectedResource.type,
        p_resource_id: selectedResource.id || crypto.randomUUID(),
        p_item_name: form.elements.itemName.value.trim(),
        p_label: form.elements.label.value.trim(),
        p_company_name: form.elements.companyName.value.trim() || null,
        p_project_number: form.elements.projectNumber.value.trim() || null,
        p_token_hash: tokenHash,
      };
      const selectedResponsibles = [...form.querySelectorAll('input[name="responsibleUserIds"]:checked')].map(input => input.value);
      let assetId, error;
      if (selectedResponsibles.length) {
        const { data, error: createError } = await client().rpc("sajat_qr_create_asset_by_users", { ...args, p_responsible_user_ids: selectedResponsibles });
        assetId = data; error = createError;
      } else if (form.elements.responsibleEmail) {
        args.p_responsible_email = form.elements.responsibleEmail.value.trim();
        const { data, error: createError } = await client().rpc("sajat_qr_create_asset", args);
        assetId = data; error = createError;
      } else {
        throw new Error("Legalább egy felelőst válassz ki.");
      }
      if (error) throw error;
      createdAsset = { id: assetId, token, label: args.p_label, itemName: args.p_item_name, companyName: args.p_company_name, projectNumber: args.p_project_number };
      let warning = "";
      if (form.elements.extraEmails?.value.trim()) {
        const legacyEmails = [...new Set(form.elements.extraEmails.value.split(",").map(email => email.trim()).filter(Boolean))];
        for (const email of legacyEmails) {
          const { error: addError } = await client().rpc("sajat_qr_add_responsible", { p_qr_asset_id: assetId, p_responsible_email: email });
          if (addError) warning = (warning ? warning + " " : "") + "Nem sikerült további felelőst hozzáadni: " + email + ".";
        }
      }
      const technicalDetails = form.elements.technicalDetails.value.trim();
      if (technicalDetails) {
        const { error: detailError } = await client().rpc("sajat_qr_update_details", { p_qr_asset_id: assetId, p_technical_details: technicalDetails });
        if (detailError) warning = "A QR elkészült, de a műszaki adatok mentése nem sikerült: " + detailError.message;
      }
      const qr = await invoke("render", { token });
      if (typeof qr !== "string" || !qr.includes("<svg")) throw new Error("A QR-kép nem készült el.");
      createdSvg = qr;
      form.hidden = true;
      const result = $("sajatQrResult");
      result.hidden = false;
      result.innerHTML = `<div class="qr-preview"><img alt="QR-kód" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr)}"><div><strong>${escapeHtml(args.p_label)}</strong><p>${escapeHtml(args.p_item_name)}</p><p style="font-size:12px">A QR-kód beolvasásával a megrendelő belépés nélkül hibát jelenthet be.</p></div></div><button type="button" class="primary" id="sajatQrPrint">Címke nyomtatása</button><button type="button" id="sajatQrDisable">QR-kód letiltása</button><button type="button" id="sajatQrReports">Hibajegyek megtekintése</button>`;
      $("sajatQrPrint").addEventListener("click", printLabel);
      $("sajatQrDisable").addEventListener("click", disableAsset);
      $("sajatQrReports").addEventListener("click", showReports);
      setStatus(warning || "A QR-kód elkészült. A felelősök hozzárendelése sikeres.", !!warning);
    } catch (error) {
      setStatus(error?.message || "A QR-kód létrehozása nem sikerült.", true);
    } finally {
      busy = false;
      button.disabled = false;
    }
  }
  function printLabel() {
    if (!createdAsset || !createdSvg) return;
    const win = window.open("", "_blank");
    if (!win) { setStatus("A nyomtatási ablakot a böngésző letiltotta. Engedélyezd az előugró ablakot.", true); return; }
    const a = createdAsset;
    win.document.write(`<!doctype html><html lang="hu"><meta charset="utf-8"><title>${escapeHtml(a.label)}</title><style>body{font-family:Arial,sans-serif;margin:20px;color:#111}.label{width:90mm;min-height:55mm;border:1px solid #999;padding:6mm;display:flex;gap:5mm;align-items:center;box-sizing:border-box}svg{width:38mm;height:38mm}.meta{font-size:11pt}.name{font-size:17pt;font-weight:bold;margin-bottom:5mm}.small{font-size:9pt;color:#444;margin:2mm 0}@media print{body{margin:0}.label{border:0}}</style><div class="label">${createdSvg}<div class="meta"><div class="name">${escapeHtml(a.label)}</div><strong>${escapeHtml(a.itemName)}</strong><div class="small">${escapeHtml(a.companyName || "")}</div><div class="small">${escapeHtml(a.projectNumber || "")}</div></div></div><p>MYSHIFT · Hibabejelentés QR</p><script>window.onload=()=>window.print()<\/script></html>`);
    win.document.close();
  }
  async function disableAsset() {
    if (!createdAsset || !confirm("Letiltod ezt a QR-kódot? A korábbi nyomtatott kód ezután nem fog hibabejelentést fogadni.")) return;
    const { error } = await client().from("sajat_qr_assets").update({ active: false, updated_at: new Date().toISOString() }).eq("id", createdAsset.id);
    if (error) { setStatus(error.message, true); return; }
    setStatus("A QR-kód letiltva. A régi nyomtatott címke többé nem használható.");
    $("sajatQrDisable").disabled = true;
  }

  async function openInternal(token) {
    ensureDialog();
    try {
      const currentClient = client();
      const tokenHash = await hash(token);
      const { data: asset, error } = await currentClient.from("sajat_qr_assets")
        .select("id,owner_id,resource_type,item_name,label,company_name,project_number,technical_details,active")
        .eq("token_hash", tokenHash).maybeSingle();
      if (error) throw error;
      if (!asset) throw new Error("Ehhez a QR-kódhoz nincs belső hozzáférésed. Ellenőrizd a MYSHIFT-fiókot vagy kérj hozzáférést a tulajdonostól.");
      createdAsset = { id: asset.id, token, label: asset.label, itemName: asset.item_name, companyName: asset.company_name, projectNumber: asset.project_number };
      $("sajatQrResourceName").textContent = asset.label + " · " + asset.item_name;
      $("sajatQrForm").hidden = true;
      const result = $("sajatQrResult"); result.hidden = false; result.replaceChildren();
      const heading = document.createElement("h3"); heading.textContent = "Belső eszközadatlap"; result.append(heading);
      const meta = document.createElement("p"); meta.textContent = [asset.company_name, asset.project_number, asset.resource_type].filter(Boolean).join(" · "); result.append(meta);
      const details = document.createElement("p"); details.textContent = asset.technical_details || "Nincs külön műszaki leírás."; result.append(details);
      const { data: sessionData } = await currentClient.auth.getSession();
      const isOwner = sessionData?.session?.user?.id === asset.owner_id;
      if (isOwner) {
        const edit = document.createElement("textarea"); edit.rows = 4; edit.maxLength = 8000; edit.value = asset.technical_details || ""; edit.style.cssText = "width:100%;margin:10px 0;padding:10px;background:#222;color:white;border:1px solid #555;border-radius:8px";
        const save = document.createElement("button"); save.textContent = "Műszaki adatok mentése";
        save.addEventListener("click", async () => {
          const { error: saveError } = await currentClient.rpc("sajat_qr_update_details", { p_qr_asset_id: asset.id, p_technical_details: edit.value });
          if (saveError) alert(saveError.message); else { details.textContent = edit.value || "Nincs külön műszaki leírás."; save.textContent = "Mentve"; }
        });
        result.append(edit, save);
      }
      const docsTitle = document.createElement("h3"); docsTitle.textContent = "Munkalapok és dokumentumok"; result.append(docsTitle);
      const docsHost = document.createElement("div"); result.append(docsHost);
      async function refreshDocs() {
        const docs = await invoke("document-list", { assetId: asset.id });
        docsHost.replaceChildren();
        for (const doc of docs.documents || []) {
          const line = document.createElement("div"); line.className = "qr-report";
          const name = document.createElement("span"); name.textContent = doc.file_name + " · " + Math.ceil(doc.size_bytes / 1024) + " KB"; line.append(name);
          const open = document.createElement("button"); open.textContent = "Megnyitás";
          open.addEventListener("click", async () => { try { const data = await invoke("document-download", { documentId: doc.id }); window.open(data.url, "_blank", "noopener"); } catch (e) { alert(e.message); } });
          line.append(open);
          if (docs.canUpload) {
            const remove = document.createElement("button"); remove.textContent = "Törlés";
            remove.addEventListener("click", async () => { if (!confirm("Törlöd ezt a QR-hez csatolt dokumentumot?")) return; try { await invoke("document-delete", { documentId: doc.id }); await refreshDocs(); } catch (e) { alert(e.message); } });
            line.append(remove);
          }
          docsHost.append(line);
        }
        if (!docs.documents?.length) docsHost.textContent = "Még nincs csatolt munkalap vagy dokumentum.";
        if (docs.canUpload && !docsHost.querySelector("input")) {
          const upload = document.createElement("input"); upload.type = "file"; upload.accept = ".pdf,.jpg,.jpeg,.png,.webp,.heic,.txt,.csv,.doc,.docx,.xls,.xlsx,.ppt,.pptx";
          upload.style.cssText = "display:block;margin:12px 0;color:white";
          const button = document.createElement("button"); button.textContent = "Dokumentum feltöltése";
          button.addEventListener("click", async () => {
            if (!upload.files?.[0]) { alert("Válassz ki egy dokumentumot."); return; }
            button.disabled = true;
            try { await invoke("document-upload", { assetId: asset.id, file: upload.files[0] }); await refreshDocs(); }
            catch (e) { alert(e.message || "A feltöltés nem sikerült."); }
            finally { button.disabled = false; }
          });
          docsHost.append(upload, button);
        }
      }
      await refreshDocs();
      const reportsButton = document.createElement("button"); reportsButton.textContent = "Korábbi hibák és javítások";
      reportsButton.addEventListener("click", () => { createdAsset = { id: asset.id, token, label: asset.label, itemName: asset.item_name }; showReports(); });
      result.append(reportsButton);
      $("sajatQrDialog").showModal();
      setStatus(isOwner ? "Tulajdonosi adatlap." : "Csak olvasási jogosultságod van ehhez az eszközhöz.");
    } catch (error) {
      ensureDialog(); $("sajatQrForm").hidden = true; $("sajatQrResult").hidden = false;
      $("sajatQrResult").textContent = error.message || "A belső adatlap nem nyitható meg.";
      $("sajatQrDialog").showModal();
    }
  }


  async function refreshInboxBadge(button) {
    if (!button || button.dataset.loading === "true") return;
    button.dataset.loading = "true";
    try {
      const currentClient = client();
      const { data: reports, error } = await currentClient.from("sajat_qr_fault_reports")
        .select("id").order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      const ids = (reports || []).map((report) => report.id);
      if (!ids.length) { button.textContent = "QR hibajegyek"; return; }
      const { data: reads, error: readError } = await currentClient.from("sajat_qr_fault_report_reads")
        .select("report_id").in("report_id", ids);
      if (readError) throw readError;
      const readIds = new Set((reads || []).map((row) => row.report_id));
      const unread = ids.filter((id) => !readIds.has(id)).length;
      button.textContent = unread ? "QR hibajegyek · " + unread + " új" : "QR hibajegyek";
    } catch (error) {
      button.textContent = "QR hibajegyek";
    } finally {
      delete button.dataset.loading;
    }
  }

  async function openQrManager() {
    ensureDialog();
    $("sajatQrResourceName").textContent = "QR-címkék kezelése";
    $("sajatQrForm").hidden = true;
    const result = $("sajatQrResult");
    result.hidden = false;
    result.replaceChildren();
    const heading = document.createElement("h3"); heading.textContent = "Saját QR-címkék"; result.append(heading);
    const loading = document.createElement("p"); loading.textContent = "QR-címkék betöltése…"; result.append(loading);
    $("sajatQrDialog").showModal();
    try {
      const currentClient = client();
      const { data: assets, error } = await currentClient.from("sajat_qr_assets")
        .select("id,resource_type,item_name,label,company_name,project_number,active,created_at")
        .eq("owner_id", window.MYSHIFT_RUNTIME.user.id)
        .order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      result.replaceChildren(heading);
      if (!assets?.length) { const empty = document.createElement("p"); empty.textContent = "Még nincs létrehozott QR-címkéd."; result.append(empty); return; }
      for (const asset of assets) {
        const card = document.createElement("div"); card.className = "qr-report";
        const title = document.createElement("strong"); title.textContent = asset.label + " · " + asset.item_name; card.append(title);
        const meta = document.createElement("p"); meta.textContent = [asset.company_name, asset.project_number, asset.resource_type, asset.active ? "Aktív" : "Letiltva"].filter(Boolean).join(" · "); card.append(meta);
        const reprint = document.createElement("button"); reprint.textContent = "Új QR nyomtatása";
        reprint.addEventListener("click", async () => {
          if (!confirm("Új QR-kód készül. A régi, korábban kinyomtatott QR ezzel érvénytelenné válik. Folytatod?")) return;
          reprint.disabled = true;
          try {
            const token = randomToken();
            const svg = await invoke("render", { token });
            const { error: rotateError } = await currentClient.rpc("sajat_qr_rotate_token", { p_qr_asset_id: asset.id, p_token_hash: await hash(token) });
            if (rotateError) throw rotateError;
            createdAsset = { id: asset.id, token, label: asset.label, itemName: asset.item_name, companyName: asset.company_name, projectNumber: asset.project_number };
            createdSvg = svg;
            result.replaceChildren();
            const labelTitle = document.createElement("h3"); labelTitle.textContent = asset.label + " · új QR-kód"; result.append(labelTitle);
            const preview = document.createElement("img"); preview.alt = "Új QR-kód"; preview.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); preview.style.cssText = "width:190px;height:190px;background:white;padding:8px;border-radius:10px";
            const warning = document.createElement("p"); warning.textContent = "A korábbi QR-kód már nem használható. Ezt az új címkét nyomtasd ki.";
            const print = document.createElement("button"); print.className = "primary"; print.textContent = "Címke nyomtatása"; print.addEventListener("click", printLabel);
            result.append(preview, warning, print);
          } catch (error) { alert(error.message || "Az új QR-kód nem készült el."); }
          finally { reprint.disabled = false; }
        });
        const reports = document.createElement("button"); reports.textContent = "Hibajegyek";
        reports.addEventListener("click", () => { createdAsset = { id: asset.id, label: asset.label, itemName: asset.item_name }; void showReports(); });
        card.append(reprint, reports);
        if (asset.active) {
          const disable = document.createElement("button"); disable.textContent = "Letiltás";
          disable.addEventListener("click", async () => {
            if (!confirm("Letiltod ezt a QR-kódot? A nyomtatott címke nem fog több hibabejelentést fogadni.")) return;
            const { error: disableError } = await currentClient.from("sajat_qr_assets").update({ active: false, updated_at: new Date().toISOString() }).eq("id", asset.id);
            if (disableError) alert(disableError.message);
            else { asset.active = false; meta.textContent = [asset.company_name, asset.project_number, asset.resource_type, "Letiltva"].filter(Boolean).join(" · "); disable.remove(); }
          });
          card.append(disable);
        }
        result.append(card);
      }
    } catch (error) {
      result.textContent = error.message || "A QR-címkék nem tölthetők be.";
    }
  }
  function openInbox() {
    createdAsset = null;
    ensureDialog();
    $("sajatQrResourceName").textContent = "QR hibajegyek";
    $("sajatQrForm").hidden = true;
    $("sajatQrResult").hidden = false;
    $("sajatQrDialog").showModal();
    void showReports();
  }
  async function showReports() {
    const result = $("sajatQrResult");
    result.innerHTML = "<p>Hibajegyek betöltése…</p>";
    try {
      let query = client().from("sajat_qr_fault_reports")
        .select("id,owner_id,qr_asset_id,description,status,created_at,photo_path")
        .order("created_at", { ascending: false });
      const requestedReport = new URLSearchParams(window.location.search).get("qr-report");
      if (requestedReport && /^[0-9a-f-]{36}$/i.test(requestedReport)) query = query.eq("id", requestedReport);
      else if (createdAsset?.id) query = query.eq("qr_asset_id", createdAsset.id);
      const { data, error } = await query.limit(50);
      if (error) throw error;
      if (!data?.length) { result.textContent = requestedReport ? "A hibajegy nem található, vagy nincs hozzáférésed." : "Még nincs hibabejelentés."; return; }
      const reportIds = data.map((report) => report.id);
      const assetIds = [...new Set(data.map((report) => report.qr_asset_id))];
      const { data: responsibleRows, error: responsibleError } = await client().from("sajat_qr_responsibles")
        .select("qr_asset_id").eq("responsible_user_id", window.MYSHIFT_RUNTIME.user.id).in("qr_asset_id", assetIds);
      if (responsibleError) throw responsibleError;
      const responsibleAssetIds = new Set((responsibleRows || []).map((row) => row.qr_asset_id));
      const { data: reads, error: readError } = await client().from("sajat_qr_fault_report_reads")
        .select("report_id").in("report_id", reportIds);
      if (readError) throw readError;
      const readIds = new Set((reads || []).map((row) => row.report_id));
      const unreadIds = reportIds.filter((id) => !readIds.has(id));
      if (unreadIds.length) {
        await Promise.all(unreadIds.map((id) => client().rpc("sajat_qr_mark_report_read", { p_report_id: id })));
      }
      result.replaceChildren();
      const heading = document.createElement("h3"); heading.textContent = "Beérkezett hibajegyek"; result.append(heading);
      void refreshInboxBadge(document.querySelector("[data-sajat-qr-inbox]"));
      for (const report of data) {
        const card = document.createElement("div"); card.className = "qr-report";
        const desc = document.createElement("p"); desc.textContent = report.description; card.append(desc);
        const date = document.createElement("small"); date.textContent = new Date(report.created_at).toLocaleString("hu-HU"); card.append(date);
        const status = document.createElement("select");
        for (const [value,label] of [["new","Új"],["accepted","Elfogadva"],["in_progress","Folyamatban"],["waiting_parts","Alkatrészre vár"],["resolved","Megoldva"],["closed","Lezárva"]]) {
          const option = document.createElement("option"); option.value = value; option.textContent = label; status.append(option);
        }
        status.value = report.status;
        if (report.owner_id === window.MYSHIFT_RUNTIME.user.id || responsibleAssetIds.has(report.qr_asset_id)) {
          const save = document.createElement("button"); save.textContent = "Állapot mentése";
          save.addEventListener("click", async () => {
            try { await invoke("update-status", { reportId: report.id, status: status.value }); save.textContent = "Mentve"; }
            catch (error) { alert(error.message || "Nem sikerült menteni."); }
          });
          card.append(status, save);
        } else {
          status.disabled = true; card.append(status);
        }
        if (report.photo_path) {
          const photo = document.createElement("button"); photo.textContent = "Hibafotó megnyitása";
          photo.addEventListener("click", async () => {
            try { const data = await invoke("photo", { reportId: report.id }); window.open(data.url, "_blank", "noopener"); }
            catch (error) { alert(error.message || "A fotó nem nyitható meg."); }
          });
          card.append(photo);
        }
        result.append(card);
      }
    } catch (error) { result.textContent = error.message || "A hibajegyek nem tölthetők be."; }
  }
  function addAction(host, resource) {
    if (!host || host.querySelector("[data-sajat-qr-action]")) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "secondary";
    button.textContent = "QR-címke";
    button.dataset.sajatQrAction = "true";
    button.addEventListener("click", () => openCreate(resource));
    host.append(button);
  }
  function enhanceGarage() {
    if (!Array.isArray(garageVehicles)) return;
    document.querySelectorAll("#garageVehicleList .garage-vehicle-card").forEach((card) => {
      const plate = card.querySelector(".garage-vehicle-plate")?.textContent?.trim();
      const vehicle = garageVehicles.find((v) => String(v.plate || "RENDSZÁM NÉLKÜL") === plate);
      if (!vehicle) return;
      addAction(card.querySelector(".garage-vehicle-actions"), {
        type: "vehicle", id: vehicle.id, itemName: vehicle.name || vehicle.plate || "Jármű",
        defaultLabel: vehicle.name || vehicle.plate || "Jármű",
      });
    });
  }
  function enhanceProjects() {
    if (!Array.isArray(projects)) return;
    document.querySelectorAll("#projectList .project-card").forEach((card) => {
      const name = card.querySelector(".project-card-name")?.textContent?.trim();
      const project = projects.find((p) => p.name === name);
      if (!project) return;
      addAction(card.querySelector(".project-card-actions"), {
        type: "project", id: project.id || project.name, itemName: project.name,
        defaultLabel: project.name, projectNumber: project.projectNumber || project.number || "",
      });
    });
    const list = $("projectList");
    if (list && !list.querySelector("[data-sajat-qr-manager]")) {
      const manager = document.createElement("button");
      manager.className = "secondary";
      manager.dataset.sajatQrManager = "true";
      manager.textContent = "QR-címkék kezelése";
      manager.addEventListener("click", openQrManager);
      list.prepend(manager);
    }
    if (list && !list.querySelector("[data-sajat-qr-inbox]")) {
      const inbox = document.createElement("button");
      inbox.className = "secondary";
      inbox.dataset.sajatQrInbox = "true";
      inbox.textContent = "QR hibajegyek";
      inbox.addEventListener("click", openInbox);
      list.prepend(inbox);
      void refreshInboxBadge(inbox);
    }
    if (list && !list.querySelector("[data-sajat-qr-product]")) {
      const button = document.createElement("button");
      button.className = "secondary";
      button.dataset.sajatQrProduct = "true";
      button.textContent = "＋ Új termék QR-címkéje";
      button.addEventListener("click", () => openCreate({ type: "product", itemName: "", defaultLabel: "Új termék" }));
      list.prepend(button);
    }
  }
  function enhanceJobFile() {
    const status = $("jobFileProjectStatus");
    if (!status || !jobFileSelectedProject) return;
    const project = projects.find((p) => p.name === jobFileSelectedProject);
    if (!project) return;
    addAction(status.parentElement, { type: "project", id: project.id || project.name, itemName: project.name, defaultLabel: project.name });
  }
  function wrap(name, enhance) {
    const original = window[name];
    if (typeof original !== "function" || original.__sajatQrWrapped) return;
    const wrapped = function (...args) { const result = original.apply(this, args); try { enhance(); } catch (error) { console.warn("SAJÁT QR UI:", error); } return result; };
    wrapped.__sajatQrWrapped = true;
    window[name] = wrapped;
  }
  function init() {
    wrap("renderGarage", enhanceGarage);
    wrap("renderProjects", enhanceProjects);
    wrap("renderJobFile", enhanceJobFile);
    const qrToken = new URLSearchParams(window.location.search).get("qr");
    if (qrToken && window.MYSHIFT_RUNTIME) {
      let opened = false;
      const maybeOpen = (state) => { if (!opened && state?.user) { opened = true; void openInternal(qrToken); } };
      if (window.MYSHIFT_RUNTIME.ready) maybeOpen({ user: window.MYSHIFT_RUNTIME.user });
      window.MYSHIFT_RUNTIME.subscribe(maybeOpen);
    }
  }
  init();
})();
