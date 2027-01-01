/* Golf Carts of Texas — Dealer Admin Portal
   Uses Supabase Auth (Email Magic Link + 6-digit OTP), PostgREST, and Storage.
   Only the public anon key is used; RLS + public.is_admin() enforce allowlist access.
*/
(function () {
  var CFG = window.GCT_SUPABASE || {
    url: "https://shotmceudbjhwsjezzeb.supabase.co",
    anonKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNob3RtY2V1ZGJqaHdzamV6emViIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg3ODQ1MTcsImV4cCI6MjExNDM2MDUxN30.cEFXSsGnDeEn2uMk8lmsZK44nuiofk6Fa-PflN3uFqU"
  };
  var SESSION_KEY = "gct_admin_session_v1";
  var REDIRECT_URL = "https://golfcartsoftexas.com/admin/";

  var state = {
    session: null,
    carts: [],
    leads: [],
    leadStatusFilter: "",
    activeTab: "inventory",
    editingPhotos: [],
    pendingEmail: ""
  };

  var $ = function (id) { return document.getElementById(id); };
  var toastTimer = null;

  function toast(msg) {
    var el = $("toast");
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 3200);
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function money(n) {
    if (n == null || n === "" || !Number(n)) return "Call for pricing";
    return "$" + Number(n).toLocaleString("en-US");
  }

  function todayISO() {
    var d = new Date();
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, "0");
    var day = String(d.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  function fmtDateTime(iso) {
    if (!iso) return "";
    try {
      return new Date(iso).toLocaleString("en-US", {
        month: "short", day: "numeric", year: "numeric",
        hour: "numeric", minute: "2-digit"
      });
    } catch (e) { return iso; }
  }

  function cleanTel(p) {
    return String(p || "").replace(/[^+0-9]/g, "");
  }

  /* ---- Session & Auth ---- */
  function saveSession(sess) {
    state.session = sess;
    if (sess) {
      try { localStorage.setItem(SESSION_KEY, JSON.stringify(sess)); } catch (e) {}
    } else {
      try { localStorage.removeItem(SESSION_KEY); } catch (e) {}
    }
  }

  function loadSession() {
    try {
      var raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) { return null; }
  }

  async function refreshSessionIfNeeded() {
    if (!state.session || !state.session.refresh_token) return state.session;
    var now = Math.floor(Date.now() / 1000);
    if (state.session.expires_at && state.session.expires_at - now > 300) {
      return state.session;
    }
    var res = await fetch(CFG.url + "/auth/v1/token?grant_type=refresh_token", {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: CFG.anonKey },
      body: JSON.stringify({ refresh_token: state.session.refresh_token })
    });
    if (!res.ok) {
      saveSession(null);
      return null;
    }
    var data = await res.json();
    var sess = {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: Math.floor(Date.now() / 1000) + Number(data.expires_in || 3600),
      user: data.user || state.session.user
    };
    saveSession(sess);
    return sess;
  }

  async function authHeaders(extra) {
    await refreshSessionIfNeeded();
    var h = {
      apikey: CFG.anonKey,
      Authorization: "Bearer " + (state.session ? state.session.access_token : CFG.anonKey)
    };
    if (extra) {
      Object.keys(extra).forEach(function (k) { h[k] = extra[k]; });
    }
    return h;
  }

  async function api(path, opts) {
    opts = opts || {};
    var headers = await authHeaders(opts.headers || {});
    var res = await fetch(CFG.url + path, {
      method: opts.method || "GET",
      headers: headers,
      body: opts.body
    });
    var text = await res.text();
    var json = null;
    try { json = text ? JSON.parse(text) : null; } catch (e) {}
    if (!res.ok) {
      var msg = (json && (json.message || json.error_description || json.msg || json.hint)) || ("HTTP " + res.status);
      throw new Error(msg);
    }
    return json;
  }

  async function checkIsAdmin() {
    var ok = await api("/rest/v1/rpc/is_admin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}"
    });
    return ok === true;
  }

  function showLoginError(msg) {
    var el = $("loginError");
    if (!msg) { el.hidden = true; el.textContent = ""; return; }
    el.textContent = msg;
    el.hidden = false;
  }

  function showLoginView() {
    $("loginView").hidden = false;
    $("appView").hidden = true;
  }

  async function enterApp() {
    showLoginError("");
    var isAdmin = false;
    try { isAdmin = await checkIsAdmin(); } catch (e) { isAdmin = false; }
    if (!isAdmin) {
      saveSession(null);
      showLoginView();
      showLoginError("This email is not on the Golf Carts of Texas admin list. Contact Spike if you need access.");
      return;
    }
    try {
      var me = await api("/auth/v1/user");
      if (me) { state.session.user = me; saveSession(state.session); }
      if (me && me.user_metadata && me.user_metadata.must_change_password) {
        $("emailForm").hidden = true;
        $("otpForm").hidden = true;
        $("changePwForm").hidden = false;
        $("loginView").hidden = false;
        $("appView").hidden = true;
        $("newPassword").focus();
        return;
      }
    } catch (e) {}
    $("changePwForm").hidden = true;
    $("emailForm").hidden = false;
    var email = (state.session.user && state.session.user.email) || "";
    $("userEmailLabel").textContent = email;
    $("loginView").hidden = true;
    $("appView").hidden = false;
    await loadAllData();
  }

  async function handleHashCallback() {
    var hash = window.location.hash || "";
    if (hash.indexOf("access_token=") === -1) return false;
    var params = new URLSearchParams(hash.replace(/^#/, ""));
    var access_token = params.get("access_token");
    var refresh_token = params.get("refresh_token") || "";
    var expires_in = Number(params.get("expires_in") || 3600);
    if (!access_token) return false;
    try { history.replaceState(null, "", window.location.pathname + window.location.search); } catch (e) {}
    var userRes = await fetch(CFG.url + "/auth/v1/user", {
      headers: { apikey: CFG.anonKey, Authorization: "Bearer " + access_token }
    });
    var user = userRes.ok ? await userRes.json() : null;
    saveSession({
      access_token: access_token,
      refresh_token: refresh_token,
      expires_at: Math.floor(Date.now() / 1000) + expires_in,
      user: user
    });
    return true;
  }

  /* ---- Data Loading ---- */
  async function loadAllData() {
    try {
      var results = await Promise.all([
        api("/rest/v1/inventory?select=*&order=sort_order.asc,created_at.desc"),
        api("/rest/v1/leads?select=*&order=created_at.desc")
      ]);
      state.carts = Array.isArray(results[0]) ? results[0] : [];
      state.leads = Array.isArray(results[1]) ? results[1] : [];
      renderInventory();
      renderLeads();
      renderReports();
      updateTabBadges();
    } catch (err) {
      toast("Failed to load data: " + err.message);
    }
  }

  function isLeadOverdue(lead) {
    if (!lead.next_follow_up) return false;
    if (lead.status === "Sold" || lead.status === "Lost") return false;
    return lead.next_follow_up < todayISO();
  }

  function isLeadDueToday(lead) {
    if (!lead.next_follow_up) return false;
    if (lead.status === "Sold" || lead.status === "Lost") return false;
    return lead.next_follow_up === todayISO();
  }

  function updateTabBadges() {
    $("tabInvCount").textContent = String(state.carts.filter(function (c) { return c.status !== "Sold"; }).length);
    var newCount = state.leads.filter(function (l) { return l.status === "New" || isLeadOverdue(l); }).length;
    var badge = $("tabLeadBadge");
    badge.textContent = String(newCount);
    badge.className = "pill" + (newCount > 0 ? " pill-red" : "");
  }

  /* ---- Inventory Rendering & CRUD ---- */
  function cartPhotoUrl(c) {
    var p = c.photo || (Array.isArray(c.photos) && c.photos[0]) || "";
    if (!p) return "../img/gcot-logo-footer.png?v=2";
    if (/^https?:\/\//i.test(p)) return p;
    return "../" + p.replace(/^\//, "");
  }

  function renderInventory() {
    var q = ($("invSearch").value || "").trim().toLowerCase();
    var st = $("invStatusFilter").value;
    var loc = $("invLocFilter").value;

    var rows = state.carts.filter(function (c) {
      if (st === "Hidden") { if (c.visible !== false) return false; }
      else if (st && c.status !== st) return false;
      if (loc && c.location !== loc) return false;
      if (q) {
        var hay = [c.brand, c.model, c.year, c.color, c.location, c.notes, c.condition].join(" ").toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    var availCount = state.carts.filter(function (c) { return c.visible && c.status !== "Sold"; }).length;
    $("invSummaryText").textContent = state.carts.length + " total carts · " + availCount + " live on website";

    var list = $("invList");
    var empty = $("invEmpty");
    if (!rows.length) {
      list.innerHTML = "";
      empty.hidden = false;
      return;
    }
    empty.hidden = true;

    list.innerHTML = rows.map(function (c) {
      var title = [c.year, c.brand, c.model].filter(Boolean).join(" ") || "Untitled Cart";
      var stClass = c.status === "Sold" ? "badge-sold" : (c.status === "On Hold" ? "badge-hold" : "badge-avail");
      var photos = Array.isArray(c.photos) && c.photos.length ? c.photos : (c.photo ? [c.photo] : []);
      var meta = [c.color, c.seats ? c.seats + " seats" : "", c.location, c.condition, c.lifted ? "Lifted" : "", c.street_legal ? "Street Legal" : ""].filter(Boolean);
      return (
        '<article class="cart-card' + (c.visible ? "" : " is-hidden") + '" data-id="' + esc(c.id) + '">' +
          '<div class="cart-media">' +
            '<img loading="lazy" src="' + esc(cartPhotoUrl(c)) + '" alt="' + esc(title) + '">' +
            '<div class="cart-badges">' +
              '<span class="badge ' + stClass + '">' + esc(c.status) + '</span>' +
              (!c.visible ? '<span class="badge badge-hidden">Hidden</span>' : '') +
            '</div>' +
            (photos.length > 1 ? '<span class="photo-count-badge">' + photos.length + ' photos</span>' : '') +
          '</div>' +
          '<div class="cart-body">' +
            '<h3 class="cart-title">' + esc(title) + '</h3>' +
            '<div class="cart-meta">' + meta.map(function (m) { return '<span>' + esc(m) + '</span>'; }).join(" · ") + '</div>' +
            '<div class="cart-price">' + esc(money(c.price)) + '</div>' +
            (c.notes ? '<p class="cart-notes">' + esc(c.notes) + '</p>' : '') +
            '<div class="cart-actions">' +
              '<button type="button" class="btn btn-sm" data-act="edit">Edit</button>' +
              '<button type="button" class="btn btn-sm btn-ghost" data-act="toggle-vis">' + (c.visible ? "Hide" : "Show") + '</button>' +
              '<button type="button" class="btn btn-sm btn-ghost" data-act="toggle-sold">' + (c.status === "Sold" ? "Mark Available" : "Mark Sold") + '</button>' +
              '<button type="button" class="btn btn-sm btn-danger" data-act="delete">Delete</button>' +
            '</div>' +
          '</div>' +
        '</article>'
      );
    }).join("");
  }

  function renderPhotoThumbs() {
    var grid = $("cartPhotoGrid");
    if (!state.editingPhotos.length) {
      grid.innerHTML = '<p class="muted small" style="grid-column:1/-1;margin:0">No photos added yet.</p>';
      return;
    }
    grid.innerHTML = state.editingPhotos.map(function (url, idx) {
      return (
        '<div class="photo-thumb' + (idx === 0 ? " is-main" : "") + '">' +
          '<img src="' + esc(url) + '" alt="Cart photo ' + (idx + 1) + '">' +
          '<div class="photo-thumb-actions">' +
            (idx === 0
              ? '<span style="font-size:10.5px;color:#9ae619;font-weight:700;padding:2px">MAIN</span>'
              : '<button type="button" data-photo-main="' + idx + '">Set Main</button>') +
            '<button type="button" data-photo-del="' + idx + '" aria-label="Remove">✕</button>' +
          '</div>' +
        '</div>'
      );
    }).join("");
  }

  function openCartModal(cart) {
    $("cartModalTitle").textContent = cart ? "EDIT CART" : "ADD CART";
    $("cartId").value = cart ? cart.id : "";
    $("cartBrand").value = cart ? (cart.brand || "") : "";
    $("cartModel").value = cart ? (cart.model || "") : "";
    $("cartYear").value = cart && cart.year != null ? String(cart.year) : "";
    $("cartCondition").value = cart ? (cart.condition || "") : "";
    $("cartColor").value = cart ? (cart.color || "") : "";
    $("cartSeats").value = cart && cart.seats != null ? String(cart.seats) : "4";
    $("cartPrice").value = cart && cart.price != null ? String(cart.price) : "";
    $("cartStatus").value = cart ? (cart.status || "Available") : "Available";
    $("cartLocation").value = cart ? (cart.location || "Bacliff") : "Bacliff";
    $("cartLifted").checked = cart ? !!cart.lifted : false;
    $("cartStreetLegal").checked = cart ? !!cart.street_legal : false;
    $("cartVisible").checked = cart ? cart.visible !== false : true;
    $("cartNotes").value = cart ? (cart.notes || "") : "";
    $("cartPhotoInput").value = "";
    $("photoUploadStatus").textContent = "Photos resize automatically for fast upload.";

    var photos = [];
    if (cart) {
      if (Array.isArray(cart.photos) && cart.photos.length) photos = cart.photos.slice();
      else if (cart.photo) photos = [cart.photo];
    }
    state.editingPhotos = photos;
    renderPhotoThumbs();
    $("cartModal").hidden = false;
  }

  function resizeImageFile(file, maxDim, quality) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      var objectUrl = URL.createObjectURL(file);
      img.onload = function () {
        URL.revokeObjectURL(objectUrl);
        var w = img.naturalWidth || img.width;
        var h = img.naturalHeight || img.height;
        var scale = Math.min(1, maxDim / Math.max(w, h));
        var tw = Math.max(1, Math.round(w * scale));
        var th = Math.max(1, Math.round(h * scale));
        var canvas = document.createElement("canvas");
        canvas.width = tw;
        canvas.height = th;
        var ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, tw, th);
        canvas.toBlob(function (blob) {
          if (!blob) return reject(new Error("Could not encode photo"));
          resolve(blob);
        }, "image/jpeg", quality);
      };
      img.onerror = function () {
        URL.revokeObjectURL(objectUrl);
        reject(new Error("Could not read image " + file.name));
      };
      img.src = objectUrl;
    });
  }

  async function uploadPhotoBlob(blob) {
    var name = "cart-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8) + ".jpg";
    var headers = await authHeaders({
      "Content-Type": "image/jpeg",
      "x-upsert": "true"
    });
    var res = await fetch(CFG.url + "/storage/v1/object/inventory-photos/" + name, {
      method: "POST",
      headers: headers,
      body: blob
    });
    if (!res.ok) {
      var t = await res.text();
      throw new Error("Upload failed (" + res.status + "): " + t.slice(0, 120));
    }
    return CFG.url + "/storage/v1/object/public/inventory-photos/" + name;
  }

  /* ---- Leads Rendering & CRUD ---- */
  function renderLeads() {
    var q = ($("leadSearch").value || "").trim().toLowerCase();
    var st = state.leadStatusFilter;

    var counts = { "": state.leads.length, New: 0, Contacted: 0, Quoted: 0, Sold: 0, Lost: 0, OVERDUE: 0 };
    state.leads.forEach(function (l) {
      if (counts[l.status] != null) counts[l.status]++;
      if (isLeadOverdue(l)) counts.OVERDUE++;
    });

    document.querySelectorAll("#leadStatusPills .filter-pill").forEach(function (btn) {
      var key = btn.getAttribute("data-status");
      var baseLabel = key === "" ? "All" : (key === "OVERDUE" ? "Overdue" : key);
      btn.textContent = baseLabel + " (" + (counts[key] || 0) + ")";
      btn.classList.toggle("is-active", key === st);
    });

    var rows = state.leads.filter(function (l) {
      if (st === "OVERDUE") { if (!isLeadOverdue(l)) return false; }
      else if (st && l.status !== st) return false;
      if (q) {
        var hay = [l.name, l.phone, l.email, l.source, l.request_type, l.cart_of_interest, l.trade_in_details, l.shop, l.notes, l.message, l.assigned_to].join(" ").toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    $("leadsSummaryText").textContent = state.leads.length + " total leads · " + counts.New + " new · " + counts.OVERDUE + " overdue follow-ups";

    var list = $("leadsList");
    var empty = $("leadsEmpty");
    if (!rows.length) {
      list.innerHTML = "";
      empty.hidden = false;
      return;
    }
    empty.hidden = true;

    list.innerHTML = rows.map(function (l) {
      var overdue = isLeadOverdue(l);
      var dueToday = isLeadDueToday(l);
      var tel = cleanTel(l.phone);
      var cardCls = "lead-card" + (overdue ? " is-overdue" : (dueToday ? " is-due-today" : ""));
      var statusOpts = ["New", "Contacted", "Quoted", "Sold", "Lost"].map(function (opt) {
        return '<option value="' + opt + '"' + (l.status === opt ? " selected" : "") + '>' + opt + '</option>';
      }).join("");

      return (
        '<article class="' + cardCls + '" data-lead-id="' + esc(l.id) + '">' +
          '<div class="lead-top">' +
            '<div>' +
              '<h3 class="lead-name">' + esc(l.name || "Unnamed Lead") + '</h3>' +
              '<div class="lead-badges">' +
                '<span class="badge">' + esc(l.status) + '</span>' +
                (l.source ? '<span class="badge">' + esc(l.source) + '</span>' : '') +
                (l.shop ? '<span class="badge">' + esc(l.shop) + '</span>' : '') +
                (overdue ? '<span class="badge badge-sold">OVERDUE FOLLOW-UP</span>' : '') +
                (dueToday ? '<span class="badge badge-hold">FOLLOW UP TODAY</span>' : '') +
              '</div>' +
            '</div>' +
            '<div class="lead-date">' + esc(fmtDateTime(l.created_at)) + '</div>' +
          '</div>' +

          '<div class="lead-contact-btns">' +
            (tel ? '<a class="btn btn-lime btn-sm" href="tel:' + esc(tel) + '">📞 Call ' + esc(l.phone) + '</a>' : '') +
            (tel ? '<a class="btn btn-sm" href="sms:' + esc(tel) + '">💬 Text</a>' : '') +
            (l.email ? '<a class="btn btn-ghost btn-sm" href="mailto:' + esc(l.email) + '">✉️ ' + esc(l.email) + '</a>' : '') +
          '</div>' +

          '<div class="lead-details">' +
            (l.request_type ? '<div><strong>Request:</strong> ' + esc(l.request_type) + '</div>' : '') +
            (l.cart_of_interest ? '<div><strong>Cart of interest:</strong> ' + esc(l.cart_of_interest) + '</div>' : '') +
            (l.trade_in_details ? '<div><strong>Trade-in:</strong> ' + esc(l.trade_in_details) + '</div>' : '') +
            (l.financing ? '<div><strong>Financing:</strong> ' + esc(l.financing) + '</div>' : '') +
            (l.message ? '<div><strong>Customer message:</strong> ' + esc(l.message) + '</div>' : '') +
          '</div>' +

          '<div class="lead-edit-grid">' +
            '<label class="field"><span>Status</span><select class="js-l-status">' + statusOpts + '</select></label>' +
            '<label class="field"><span>Assigned To</span><input type="text" list="assigneeSuggestions" class="js-l-assigned" value="' + esc(l.assigned_to || "") + '" placeholder="Dave, Spike…"></label>' +
            '<label class="field"><span>Next Follow-Up</span><input type="date" class="js-l-followup" value="' + esc(l.next_follow_up || "") + '"></label>' +
          '</div>' +
          '<label class="field"><span>Team Notes</span><textarea class="js-l-notes" rows="2" placeholder="Called, quoted price, trade-in value…">' + esc(l.notes || "") + '</textarea></label>' +
          '<div class="lead-foot">' +
            '<button type="button" class="btn btn-sm btn-danger" data-lead-act="delete">Delete Lead</button>' +
            '<button type="button" class="btn btn-sm btn-lime" data-lead-act="save">Save Update</button>' +
          '</div>' +
        '</article>'
      );
    }).join("");
  }

  /* ---- Reports Rendering ---- */
  function renderBarList(el, pairs) {
    if (!pairs.length) {
      el.innerHTML = '<p class="muted small" style="margin:0">No data yet.</p>';
      return;
    }
    var max = Math.max.apply(null, pairs.map(function (p) { return p[1]; }).concat([1]));
    el.innerHTML = pairs.map(function (p) {
      var pct = Math.round((p[1] / max) * 100);
      return (
        '<div class="bar-row">' +
          '<div class="bar-meta"><span>' + esc(p[0]) + '</span><strong>' + p[1] + '</strong></div>' +
          '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%"></div></div>' +
        '</div>'
      );
    }).join("");
  }

  function renderReports() {
    var avail = state.carts.filter(function (c) { return c.visible && c.status === "Available"; }).length;
    var hold = state.carts.filter(function (c) { return c.status === "On Hold"; }).length;
    var sold = state.carts.filter(function (c) { return c.status === "Sold"; }).length;
    var hidden = state.carts.filter(function (c) { return !c.visible; }).length;

    var dueToday = state.leads.filter(isLeadDueToday);
    var overdue = state.leads.filter(isLeadOverdue);

    $("reportKpis").innerHTML = [
      { label: "Carts Available", val: avail, cls: "is-lime" },
      { label: "Carts Sold", val: sold, cls: "" },
      { label: "Total Leads", val: state.leads.length, cls: "" },
      { label: "Follow-Ups Today / Overdue", val: dueToday.length + overdue.length, cls: overdue.length ? "is-red" : (dueToday.length ? "is-amber" : "") }
    ].map(function (k) {
      return '<div class="kpi-card ' + k.cls + '"><div class="kpi-label">' + esc(k.label) + '</div><div class="kpi-val">' + k.val + '</div></div>';
    }).join("") +
    '<div class="kpi-card"><div class="kpi-label">Carts On Hold</div><div class="kpi-val">' + hold + '</div></div>' +
    '<div class="kpi-card"><div class="kpi-label">Hidden Carts</div><div class="kpi-val">' + hidden + '</div></div>';

    var byStatus = {};
    ["New", "Contacted", "Quoted", "Sold", "Lost"].forEach(function (s) { byStatus[s] = 0; });
    var bySource = {};
    var byMonth = {};
    state.leads.forEach(function (l) {
      byStatus[l.status] = (byStatus[l.status] || 0) + 1;
      var src = l.source || "Website";
      bySource[src] = (bySource[src] || 0) + 1;
      var ym = (l.created_at || "").slice(0, 7) || "Unknown";
      byMonth[ym] = (byMonth[ym] || 0) + 1;
    });

    renderBarList($("repByStatus"), Object.keys(byStatus).map(function (k) { return [k, byStatus[k]]; }));
    renderBarList($("repBySource"), Object.keys(bySource).sort(function (a, b) { return bySource[b] - bySource[a]; }).map(function (k) { return [k, bySource[k]]; }));
    renderBarList($("repByMonth"), Object.keys(byMonth).sort().reverse().map(function (k) { return [k, byMonth[k]]; }));

    var followList = overdue.concat(dueToday);
    var fuEl = $("repFollowUps");
    if (!followList.length) {
      fuEl.innerHTML = '<p class="muted small" style="margin:0">All caught up — no follow-ups due today or overdue.</p>';
    } else {
      fuEl.innerHTML = followList.map(function (l) {
        var tel = cleanTel(l.phone);
        var tag = isLeadOverdue(l) ? '<span class="badge badge-sold">Overdue ' + esc(l.next_follow_up) + '</span>' : '<span class="badge badge-hold">Today</span>';
        return (
          '<div class="followup-item">' +
            '<div><strong>' + esc(l.name) + '</strong> ' + tag + '<div class="muted small">' + esc(l.cart_of_interest || l.request_type || l.status) + '</div></div>' +
            '<div style="display:flex;gap:6px">' +
              (tel ? '<a class="btn btn-lime btn-sm" href="tel:' + esc(tel) + '">Call</a>' : '') +
              (tel ? '<a class="btn btn-sm" href="sms:' + esc(tel) + '">Text</a>' : '') +
            '</div>' +
          '</div>'
        );
      }).join("");
    }
  }

  /* ---- Event Wiring ---- */
  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll(".tab-btn").forEach(function (b) {
      b.classList.toggle("is-active", b.getAttribute("data-tab") === tab);
    });
    ["inventory", "leads", "reports"].forEach(function (t) {
      $("tab-" + t).hidden = t !== tab;
    });
  }

  document.querySelectorAll(".tab-btn").forEach(function (btn) {
    btn.addEventListener("click", function () { switchTab(btn.getAttribute("data-tab")); });
  });

  // Login: email + password
  $("emailForm").addEventListener("submit", async function (e) {
    e.preventDefault();
    showLoginError("");
    var email = ($("loginEmail").value || "").trim().toLowerCase();
    var pw = $("loginPassword").value || "";
    if (!email || !pw) return showLoginError("Enter your email and password.");
    var btn = $("passwordBtn");
    btn.disabled = true;
    btn.textContent = "Signing in…";
    try {
      var res = await fetch(CFG.url + "/auth/v1/token?grant_type=password", {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: CFG.anonKey },
        body: JSON.stringify({ email: email, password: pw })
      });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok || !data.access_token) {
        throw new Error(res.status === 400 ? "Wrong email or password." : (data.msg || data.error_description || "Could not sign in."));
      }
      saveSession({
        access_token: data.access_token,
        refresh_token: data.refresh_token,
        expires_at: Math.floor(Date.now() / 1000) + Number(data.expires_in || 3600),
        user: data.user
      });
      $("loginPassword").value = "";
      await enterApp();
    } catch (err) {
      showLoginError(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "Sign In";
    }
  });

  // Login: backup magic link
  $("sendOtpBtn").addEventListener("click", async function (e) {
    e.preventDefault();
    showLoginError("");
    var email = ($("loginEmail").value || "").trim().toLowerCase();
    if (!email) return showLoginError("Enter your email address.");
    var btn = $("sendOtpBtn");
    btn.disabled = true;
    btn.textContent = "Sending…";
    try {
      var res = await fetch(CFG.url + "/auth/v1/otp?redirect_to=" + encodeURIComponent(REDIRECT_URL), {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: CFG.anonKey },
        body: JSON.stringify({ email: email, create_user: false })
      });
      if (!res.ok) {
        var j = await res.json().catch(function () { return {}; });
        throw new Error(j.msg || j.error_description || ("Could not send email (HTTP " + res.status + ")"));
      }
      state.pendingEmail = email;
      $("otpHint").textContent = "Sent to " + email + ". Open that email on this same device and tap the sign-in link. It can take a minute, and check spam if you don't see it.";
      $("emailForm").hidden = true;
      $("otpForm").hidden = false;
    } catch (err) {
      showLoginError(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "Forgot password? Email me a sign-in link";
    }
  });

  // Login: Verify 6-digit OTP
  $("otpForm").addEventListener("submit", async function (e) {
    e.preventDefault();
    showLoginError("");
    var token = ($("otpCode").value || "").trim();
    if (!token) return showLoginError("Enter the 6-digit code from your email.");
    var btn = $("verifyOtpBtn");
    btn.disabled = true;
    btn.textContent = "Verifying…";
    try {
      var res = await fetch(CFG.url + "/auth/v1/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: CFG.anonKey },
        body: JSON.stringify({ email: state.pendingEmail, token: token, type: "email" })
      });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok || !data.access_token) {
        throw new Error(data.msg || data.error_description || "Invalid or expired code.");
      }
      saveSession({
        access_token: data.access_token,
        refresh_token: data.refresh_token,
        expires_at: Math.floor(Date.now() / 1000) + Number(data.expires_in || 3600),
        user: data.user
      });
      await enterApp();
    } catch (err) {
      showLoginError(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "Verify Code & Sign In";
    }
  });

  $("changePwForm").addEventListener("submit", async function (e) {
    e.preventDefault();
    showLoginError("");
    var a = $("newPassword").value || "", b = $("newPassword2").value || "";
    if (a.length < 8) return showLoginError("Use at least 8 characters.");
    if (a !== b) return showLoginError("The two passwords don't match.");
    var btn = $("changePwBtn");
    btn.disabled = true;
    btn.textContent = "Saving…";
    try {
      await api("/auth/v1/user", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: a, data: { must_change_password: false } })
      });
      $("newPassword").value = ""; $("newPassword2").value = "";
      toast("Password saved.");
      await enterApp();
    } catch (err) {
      showLoginError(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "Save Password & Continue";
    }
  });

  $("backToEmailBtn").addEventListener("click", function () {
    $("otpForm").hidden = true;
    $("emailForm").hidden = false;
    showLoginError("");
  });

  $("signOutBtn").addEventListener("click", function () {
    saveSession(null);
    showLoginView();
    toast("Signed out.");
  });

  $("refreshAllBtn").addEventListener("click", loadAllData);

  // Inventory filters & actions
  $("invSearch").addEventListener("input", renderInventory);
  $("invStatusFilter").addEventListener("change", renderInventory);
  $("invLocFilter").addEventListener("change", renderInventory);
  $("addCartBtn").addEventListener("click", function () { openCartModal(null); });

  $("invList").addEventListener("click", async function (e) {
    var btn = e.target.closest("button[data-act]");
    if (!btn) return;
    var card = btn.closest("[data-id]");
    var id = card && card.getAttribute("data-id");
    var cart = state.carts.find(function (c) { return c.id === id; });
    if (!cart) return;
    var act = btn.getAttribute("data-act");

    if (act === "edit") {
      openCartModal(cart);
      return;
    }
    if (act === "toggle-vis") {
      try {
        await api("/rest/v1/inventory?id=eq." + encodeURIComponent(id), {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ visible: !cart.visible })
        });
        toast(cart.visible ? "Cart hidden from website." : "Cart is now visible on website.");
        await loadAllData();
      } catch (err) { toast("Error: " + err.message); }
      return;
    }
    if (act === "toggle-sold") {
      var nextStatus = cart.status === "Sold" ? "Available" : "Sold";
      try {
        await api("/rest/v1/inventory?id=eq." + encodeURIComponent(id), {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: nextStatus })
        });
        toast("Marked as " + nextStatus + ".");
        await loadAllData();
      } catch (err) { toast("Error: " + err.message); }
      return;
    }
    if (act === "delete") {
      var name = [cart.year, cart.brand, cart.model].filter(Boolean).join(" ");
      if (!confirm("Delete " + name + "? This cannot be undone.")) return;
      try {
        await api("/rest/v1/inventory?id=eq." + encodeURIComponent(id), { method: "DELETE" });
        toast("Cart deleted.");
        await loadAllData();
      } catch (err) { toast("Error: " + err.message); }
    }
  });

  // Photo upload & reorder
  $("cartPhotoInput").addEventListener("change", async function (e) {
    var files = Array.prototype.slice.call(e.target.files || []);
    if (!files.length) return;
    var status = $("photoUploadStatus");
    $("saveCartBtn").disabled = true;
    try {
      for (var i = 0; i < files.length; i++) {
        status.textContent = "Resizing & uploading photo " + (i + 1) + " of " + files.length + "…";
        var blob = await resizeImageFile(files[i], 1400, 0.82);
        var url = await uploadPhotoBlob(blob);
        state.editingPhotos.push(url);
        renderPhotoThumbs();
      }
      status.textContent = "Uploaded " + files.length + " photo" + (files.length > 1 ? "s" : "") + ".";
    } catch (err) {
      status.textContent = "Upload error: " + err.message;
      toast("Photo upload error: " + err.message);
    } finally {
      $("saveCartBtn").disabled = false;
      e.target.value = "";
    }
  });

  $("cartPhotoGrid").addEventListener("click", function (e) {
    var mainBtn = e.target.closest("[data-photo-main]");
    if (mainBtn) {
      var idx = Number(mainBtn.getAttribute("data-photo-main"));
      var picked = state.editingPhotos.splice(idx, 1)[0];
      state.editingPhotos.unshift(picked);
      renderPhotoThumbs();
      return;
    }
    var delBtn = e.target.closest("[data-photo-del]");
    if (delBtn) {
      var dIdx = Number(delBtn.getAttribute("data-photo-del"));
      state.editingPhotos.splice(dIdx, 1);
      renderPhotoThumbs();
    }
  });

  // Save Cart
  $("cartForm").addEventListener("submit", async function (e) {
    e.preventDefault();
    var id = $("cartId").value;
    var priceRaw = ($("cartPrice").value || "").trim();
    var yearRaw = ($("cartYear").value || "").trim();
    var seatsRaw = ($("cartSeats").value || "").trim();

    var payload = {
      photo: state.editingPhotos[0] || "",
      photos: state.editingPhotos.slice(),
      brand: ($("cartBrand").value || "").trim(),
      model: ($("cartModel").value || "").trim(),
      year: yearRaw ? Number(yearRaw) : null,
      condition: $("cartCondition").value,
      color: ($("cartColor").value || "").trim(),
      seats: seatsRaw ? Number(seatsRaw) : null,
      price: priceRaw ? Number(priceRaw) : null,
      status: $("cartStatus").value,
      location: $("cartLocation").value,
      lifted: $("cartLifted").checked,
      street_legal: $("cartStreetLegal").checked,
      visible: $("cartVisible").checked,
      notes: ($("cartNotes").value || "").trim()
    };

    var btn = $("saveCartBtn");
    btn.disabled = true;
    btn.textContent = "Saving…";
    try {
      if (id) {
        await api("/rest/v1/inventory?id=eq." + encodeURIComponent(id), {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        toast("Cart updated.");
      } else {
        await api("/rest/v1/inventory", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        toast("Cart added to inventory.");
      }
      $("cartModal").hidden = true;
      await loadAllData();
    } catch (err) {
      toast("Save error: " + err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "Save Cart";
    }
  });

  // Leads filters & actions
  $("leadStatusPills").addEventListener("click", function (e) {
    var btn = e.target.closest(".filter-pill");
    if (!btn) return;
    state.leadStatusFilter = btn.getAttribute("data-status");
    renderLeads();
  });
  $("leadSearch").addEventListener("input", renderLeads);
  $("addLeadBtn").addEventListener("click", function () {
    $("newLeadForm").reset();
    $("leadModal").hidden = false;
  });

  $("newLeadForm").addEventListener("submit", async function (e) {
    e.preventDefault();
    var btn = $("saveNewLeadBtn");
    btn.disabled = true;
    try {
      await api("/rest/v1/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: ($("nlName").value || "").trim(),
          phone: ($("nlPhone").value || "").trim(),
          email: ($("nlEmail").value || "").trim(),
          source: $("nlSource").value,
          shop: $("nlShop").value,
          cart_of_interest: ($("nlCart").value || "").trim(),
          assigned_to: ($("nlAssigned").value || "").trim(),
          next_follow_up: $("nlFollowUp").value || null,
          notes: ($("nlNotes").value || "").trim(),
          status: "New"
        })
      });
      $("leadModal").hidden = true;
      toast("Lead added.");
      await loadAllData();
    } catch (err) {
      toast("Error: " + err.message);
    } finally {
      btn.disabled = false;
    }
  });

  $("leadsList").addEventListener("click", async function (e) {
    var btn = e.target.closest("button[data-lead-act]");
    if (!btn) return;
    var card = btn.closest("[data-lead-id]");
    var id = card && card.getAttribute("data-lead-id");
    if (!id) return;
    var act = btn.getAttribute("data-lead-act");

    if (act === "save") {
      btn.disabled = true;
      try {
        await api("/rest/v1/leads?id=eq." + encodeURIComponent(id), {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: card.querySelector(".js-l-status").value,
            assigned_to: card.querySelector(".js-l-assigned").value.trim(),
            next_follow_up: card.querySelector(".js-l-followup").value || null,
            notes: card.querySelector(".js-l-notes").value.trim()
          })
        });
        toast("Lead saved.");
        await loadAllData();
      } catch (err) {
        toast("Save error: " + err.message);
      } finally {
        btn.disabled = false;
      }
      return;
    }

    if (act === "delete") {
      if (!confirm("Delete this lead? This cannot be undone.")) return;
      try {
        await api("/rest/v1/leads?id=eq." + encodeURIComponent(id), { method: "DELETE" });
        toast("Lead deleted.");
        await loadAllData();
      } catch (err) {
        toast("Delete error: " + err.message);
      }
    }
  });

  // Modal close handlers
  document.querySelectorAll("[data-close]").forEach(function (el) {
    el.addEventListener("click", function () {
      var target = $(el.getAttribute("data-close"));
      if (target) target.hidden = true;
    });
  });

  /* ---- Boot ---- */
  (async function init() {
    var fromHash = await handleHashCallback();
    if (!fromHash) {
      state.session = loadSession();
      if (state.session) {
        await refreshSessionIfNeeded();
      }
    }
    if (state.session && state.session.access_token) {
      await enterApp();
    } else {
      showLoginView();
    }
  })();
})();
