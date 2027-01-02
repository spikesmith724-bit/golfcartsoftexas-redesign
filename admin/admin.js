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
    toastTimer = setTimeout(function () { el.hidden = true; }, String(msg).length > 80 ? 6500 : 3200);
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
      // Mark this browser as a dealer browser so its visits are not counted in website traffic.
      try { localStorage.setItem("gct_admin_browser", "1"); } catch (e) {}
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

  var sessionRefreshPromise = null;
  var sessionExpired = false;

  function expireSession() {
    sessionExpired = true;
    saveSession(null);
    showLoginView();
    showLoginError("Your session expired. Please sign in again.");
    toast("Your session expired. Please sign in again.");
  }

  function newerStoredSession() {
    var stored = loadSession();
    if (state.session && stored && stored.access_token && stored.user && state.session.user &&
        stored.user.id === state.session.user.id &&
        stored.refresh_token !== state.session.refresh_token &&
        Number(stored.expires_at || 0) >= Number(state.session.expires_at || 0) &&
        Number(stored.expires_at || 0) > Math.floor(Date.now() / 1000)) {
      return stored;
    }
    return null;
  }

  function refreshSessionIfNeeded(force) {
    if (sessionRefreshPromise) return sessionRefreshPromise;
    if (!state.session) return Promise.resolve(null);

    var now = Math.floor(Date.now() / 1000);
    var expiresAt = Number(state.session.expires_at || 0);
    if (!force && expiresAt && expiresAt - now > 300) return Promise.resolve(state.session);

    // Reuse a session renewed by another admin tab.
    var newer = newerStoredSession();
    if (newer) {
      state.session = newer;
      return Promise.resolve(newer);
    }
    if (!state.session.refresh_token) {
      if (force || (expiresAt && expiresAt <= now)) {
        expireSession();
        return Promise.reject(new Error("Your session expired. Please sign in again."));
      }
      return Promise.resolve(state.session);
    }

    var original = state.session;
    sessionRefreshPromise = (async function () {
      var res = await fetch(CFG.url + "/auth/v1/token?grant_type=refresh_token", {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: CFG.anonKey },
        body: JSON.stringify({ refresh_token: original.refresh_token })
      });
      if (state.session !== original) return state.session;
      if (!res.ok) {
        if (res.status === 400 || res.status === 401 || res.status === 403) {
          var latest = newerStoredSession();
          if (latest) {
            state.session = latest;
            return latest;
          }
          expireSession();
          throw new Error("Your session expired. Please sign in again.");
        }
        throw new Error("Could not renew your session (HTTP " + res.status + "). Please try again.");
      }
      var data = await res.json();
      if (state.session !== original) return state.session;
      if (!data || !data.access_token || !data.refresh_token) {
        throw new Error("Could not renew your session. Please try again.");
      }
      var sess = {
        access_token: data.access_token,
        refresh_token: data.refresh_token,
        expires_at: Math.floor(Date.now() / 1000) + Number(data.expires_in || 3600),
        user: data.user || original.user
      };
      saveSession(sess);
      return sess;
    })().finally(function () { sessionRefreshPromise = null; });
    return sessionRefreshPromise;
  }

  async function authHeaders(extra) {
    await refreshSessionIfNeeded();
    if (!state.session || !state.session.access_token) {
      throw new Error("Your session expired. Please sign in again.");
    }
    var h = {
      apikey: CFG.anonKey,
      Authorization: "Bearer " + (state.session ? state.session.access_token : CFG.anonKey)
    };
    if (extra) {
      Object.keys(extra).forEach(function (k) { h[k] = extra[k]; });
    }
    return h;
  }

  function salesEvent(name) {
    try { document.dispatchEvent(new CustomEvent(name)); }
    catch (err) { console.error("Merch sales update failed.", err); }
  }

  window.GCTAdminAuthHeaders = async function (force, sent) {
    if (force && state.session && "Bearer " + state.session.access_token === sent) {
      await refreshSessionIfNeeded(true);
    }
    return authHeaders();
  };

  async function api(path, opts) {
    opts = opts || {};
    // Anonymous requests succeed for some tables but return empty or partial
    // data. Never use them to populate the admin page.
    await refreshSessionIfNeeded();
    function requireSession() {
      if (!state.session || !state.session.access_token) {
        throw new Error("Your session expired. Please sign in again.");
      }
    }
    requireSession();
    var sentToken = state.session.access_token;
    function send() {
      requireSession();
      var headers = { apikey: CFG.anonKey, Authorization: "Bearer " + state.session.access_token };
      if (opts.headers) Object.assign(headers, opts.headers);
      return fetch(CFG.url + path, {
        method: opts.method || "GET",
        headers: headers,
        body: opts.body
      });
    }
    var res = await send();
    var isRead = !opts.method || opts.method === "GET" ||
      path === "/rest/v1/rpc/is_admin" || path === "/rest/v1/rpc/admin_traffic_report";
    if (res.status === 401 && isRead) {
      requireSession();
      if (state.session.access_token === sentToken) await refreshSessionIfNeeded(true);
      res = await send();
      if (res.status === 401) {
        expireSession();
        throw new Error("Your session expired. Please sign in again.");
      }
    }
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
    salesEvent("gct:admin-logout");
  }

  async function enterApp() {
    sessionExpired = false;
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
  function errorText(err) {
    return err && err.message ? err.message : String(err);
  }

  function reportError(message, errors) {
    if (Array.isArray(errors)) errors.push(message);
    else if (!sessionExpired) toast(message);
  }

  function safeRender(label, ids, fn, errors) {
    var snapshots = [];
    try {
      ids.forEach(function (id) {
        var el = $(id);
        if (el) snapshots.push({
          el: el,
          nodes: Array.prototype.slice.call(el.childNodes),
          hidden: el.hidden,
          className: el.className
        });
      });
      fn();
      return true;
    } catch (err) {
      snapshots.forEach(function (snap) {
        try {
          while (snap.el.firstChild) snap.el.removeChild(snap.el.firstChild);
          snap.nodes.forEach(function (n) { snap.el.appendChild(n); });
          snap.el.hidden = snap.hidden;
          snap.el.className = snap.className;
        } catch (restoreErr) { console.error(restoreErr); }
      });
      console.error("Could not display " + label + ":", err);
      reportError("Could not display " + label + ". Previous content was kept.", errors);
      return false;
    }
  }

  var activeLoad = null;
  var queuedLoad = null;

  function loadAllData() {
    if (activeLoad) {
      // A save can request fresh data while an earlier load is running.
      if (!queuedLoad) {
        queuedLoad = activeLoad.catch(function () {}).then(function () {
          queuedLoad = null;
          return loadAllData();
        });
      }
      return queuedLoad;
    }
    activeLoad = performLoadAllData().finally(function () { activeLoad = null; });
    return activeLoad;
  }

  async function performLoadAllData() {
    salesEvent("gct:data-refresh");
    var errors = [];
    var btn = $("refreshAllBtn");
    if (btn) btn.setAttribute("aria-busy", "true");

    async function loadMainData() {
      try {
        var results = await Promise.all([
          api("/rest/v1/inventory?select=*&order=sort_order.asc,created_at.desc"),
          api("/rest/v1/leads?select=*&order=created_at.desc"),
          checkIsAdmin()
        ]);
        if (!state.session) throw new Error("Your session expired. Please sign in again.");
        if (results[2] !== true) throw new Error("Admin access could not be verified.");
        if (!Array.isArray(results[0]) || !Array.isArray(results[1])) {
          throw new Error("The server returned an unexpected response.");
        }
        state.carts = results[0];
        state.leads = results[1];
        window.GCT_ADMIN_CARTS = state.carts;
        salesEvent("gct:inventory-loaded");

        try {
          safeRender("inventory", ["invSummaryText", "invList", "invEmpty"], renderInventory, errors);
        } catch (err) { console.error(err); }
        try {
          var leadIds = ["leadsSummaryText", "leadsList", "leadsEmpty", "leadStatusPills"];
          Array.prototype.forEach.call(document.querySelectorAll("#leadStatusPills .filter-pill"), function (pill, i) {
            if (!pill.id) pill.id = "leadStatusPill-" + i;
            leadIds.push(pill.id);
          });
          safeRender("leads", leadIds, renderLeads, errors);
        } catch (err) {
          console.error(err);
          errors.push("Could not display leads.");
        }
        try {
          renderReports(errors);
        } catch (err) {
          console.error(err);
          errors.push("Could not display reports.");
        }
        try {
          safeRender("tab counts", ["tabInvCount", "tabLeadBadge"], updateTabBadges, errors);
        } catch (err) { console.error(err); }
      } catch (err) {
        errors.push("Failed to load data: " + errorText(err) + " Previous data is still shown.");
      }
    }

    try {
      await Promise.all([loadMainData(), loadTraffic(errors)]);
    } catch (err) {
      console.error(err);
      errors.push("Refresh failed: " + errorText(err));
    } finally {
      if (btn) btn.removeAttribute("aria-busy");
    }
    if (errors.length) {
      var unique = errors.filter(function (m, i) { return errors.indexOf(m) === i; });
      toast(sessionExpired ? "Your session expired. Please sign in again." : unique.join(" "));
    }
  }

  async function notifyIfUpdated() {
    try {
      var current = document.querySelector('script[src*="admin.js"]');
      if (!current) return;
      var res = await fetch(window.location.pathname, { cache: "no-store" });
      if (!res.ok) return;
      var doc = new DOMParser().parseFromString(await res.text(), "text/html");
      var latest = doc.querySelector('script[src*="admin.js"]');
      if (latest && new URL(latest.getAttribute("src"), res.url).href !== current.src) {
        var el = $("toast");
        if (el && el.hidden) toast("A new version of the admin page is available. Reload the page to update it.");
      }
    } catch (e) { /* Checking for updates does not affect loaded data. */ }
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

  function daysOnLot(cart) {
    var raw = (cart && (cart.listed_at || cart.created_at)) || null;
    if (!raw) return 0;
    var ms = Date.now() - new Date(raw).getTime();
    if (!isFinite(ms) || ms < 0) return 0;
    return Math.floor(ms / 86400000);
  }

  function timeAgo(iso) {
    if (!iso) return "";
    var ms = Date.now() - new Date(iso).getTime();
    if (!isFinite(ms) || ms < 0) return "just now";
    var mins = Math.floor(ms / 60000);
    if (mins < 60) return mins + "m ago";
    var hrs = Math.floor(mins / 60);
    if (hrs < 48) return hrs + "h ago";
    var days = Math.floor(hrs / 24);
    var remH = hrs % 24;
    return days + "d" + (remH ? " " + remH + "h" : "") + " ago";
  }

  function isStaleNewLead(lead) {
    if (!lead || !lead.created_at) return false;
    if (String(lead.status || "").toLowerCase() !== "new") return false;
    return (Date.now() - new Date(lead.created_at).getTime()) > 86400000;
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
      var lotDays = (c.visible && c.status !== "Sold") ? daysOnLot(c) : null;
      var lotBadge = "";
      if (lotDays != null) {
        var ageCls = lotDays > 60 ? "badge-age-alert" : (lotDays > 30 ? "badge-age-warn" : "badge-age-ok");
        lotBadge = '<span class="badge ' + ageCls + '">' + lotDays + 'd on lot</span>';
      }
      var photos = Array.isArray(c.photos) && c.photos.length ? c.photos : (c.photo ? [c.photo] : []);
      var meta = [c.color, c.seats ? c.seats + " seats" : "", c.location, c.condition, c.lifted ? "Lifted" : "", c.street_legal ? "Street Legal" : ""].filter(Boolean);
      return (
        '<article class="cart-card' + (c.visible ? "" : " is-hidden") + '" data-id="' + esc(c.id) + '">' +
          '<div class="cart-media">' +
            '<img loading="lazy" src="' + esc(cartPhotoUrl(c)) + '" alt="' + esc(title) + '">' +
            '<div class="cart-badges">' +
              '<span class="badge ' + stClass + '">' + esc(c.status) + '</span>' +
              (!c.visible ? '<span class="badge badge-hidden">Hidden</span>' : '') +
              lotBadge +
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

    var staleCount = state.leads.filter(isStaleNewLead).length;
    $("leadsSummaryText").textContent = state.leads.length + " total leads · " + counts.New + " new" + (staleCount ? " (" + staleCount + " unanswered >24h)" : "") + " · " + counts.OVERDUE + " overdue follow-ups";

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
      var staleNew = isStaleNewLead(l);
      var tel = cleanTel(l.phone);
      var ageText = timeAgo(l.created_at);
      var cardCls = "lead-card" + (staleNew ? " is-stale-new" : "") + (overdue ? " is-overdue" : (dueToday ? " is-due-today" : ""));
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
                (staleNew ? '<span class="badge badge-stale">UNANSWERED &gt; 24H</span>' : '') +
                (overdue ? '<span class="badge badge-sold">OVERDUE FOLLOW-UP</span>' : '') +
                (dueToday ? '<span class="badge badge-hold">FOLLOW UP TODAY</span>' : '') +
              '</div>' +
            '</div>' +
            '<div class="lead-date">' + esc(fmtDateTime(l.created_at)) + (ageText ? '<div class="lead-age">' + esc(ageText) + '</div>' : '') + (l.contacted_at ? '<div class="lead-contacted-at">Contacted ' + esc(fmtDateTime(l.contacted_at)) + '</div>' : '') + '</div>' +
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
            '<div class="lead-foot-right">' +
              (String(l.status || "").toLowerCase() === "new" ? '<button type="button" class="btn btn-sm btn-contacted" data-lead-act="mark-contacted">✓ Mark Contacted</button>' : '') +
              '<button type="button" class="btn btn-sm btn-lime" data-lead-act="save">Save Update</button>' +
            '</div>' +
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

  function renderReports(errors) {
    safeRender("report totals", ["reportKpis"], function () {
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

    }, errors);
    safeRender("leads by status", ["repByStatus"], function () {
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

    }, errors);
    safeRender("leads by source", ["repBySource"], function () {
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

    renderBarList($("repBySource"), Object.keys(bySource).sort(function (a, b) { return bySource[b] - bySource[a]; }).map(function (k) { return [k, bySource[k]]; }));

    }, errors);
    safeRender("leads by month", ["repByMonth"], function () {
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

    renderBarList($("repByMonth"), Object.keys(byMonth).sort().reverse().map(function (k) { return [k, byMonth[k]]; }));

    }, errors);
    safeRender("follow-ups", ["repFollowUps"], function () {
    var dueToday = state.leads.filter(isLeadDueToday);
    var overdue = state.leads.filter(isLeadOverdue);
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
    }, errors);
  }


  /* ---- Website Traffic & Merch Interest ---- */
  var trafficData = null;
  var merchRange = "d30";

  var PAGE_NAMES = {
    "/": "Home",
    "/current-inventory/": "Current Inventory",
    "/merch/": "Merch",
    "/parts-service/": "Parts & Service",
    "/contact-us/": "Contact Us",
    "/get-a-quote/": "Get a Quote",
    "/trade-in/": "Trade-In",
    "/finance/": "Financing",
    "/about-golf-carts-of-texas/": "About Us",
    "/showroom/": "Showroom",
    "/gallery/": "Gallery",
    "/new-golf-carts/": "New Golf Carts",
    "/pre-owned-golf-carts/": "Pre-Owned Golf Carts",
    "/custom-builds/": "Custom Builds",
    "/custom-golf-carts/": "Custom Golf Carts",
    "/custom-paint-jobs/": "Custom Paint Jobs",
    "/lift-kits/": "Lift Kits",
    "/lithium-batteries/": "Lithium Batteries",
    "/golf-cart-accessories/": "Accessories",
    "/electronics-sound-systems/": "Electronics & Sound Systems",
    "/tires-and-wheels/": "Tires & Wheels",
    "/seats/": "Seats",
    "/steering-wheels/": "Steering Wheels",
    "/brush-guards-wind-shields/": "Brush Guards & Windshields",
    "/fleet-government/": "Fleet & Government",
    "/capabilities-statement/": "Capabilities Statement",
    "/areas-we-serve/": "Areas We Serve",
    "/videos/": "Videos",
    "/gcot-video/": "Video",
    "/golf-cart-battery-maintenance/": "Battery Maintenance",
    "/privacy-policy/": "Privacy Policy",
    "/thank-you/": "Thank You"
  };

  function normPath(p) {
    p = String(p || "/");
    p = p.replace(/index\.html?$/i, "");
    if (p.charAt(0) !== "/") p = "/" + p;
    if (p.length > 1 && p.charAt(p.length - 1) !== "/") p += "/";
    return p;
  }

  function titleCase(slug) {
    return slug.split("-").map(function (w) {
      if (!w) return w;
      if (w === "tx") return "TX";
      if (w === "ev") return "EV";
      return w.charAt(0).toUpperCase() + w.slice(1);
    }).join(" ");
  }

  function pageName(p) {
    var n = normPath(p);
    if (PAGE_NAMES[n]) return PAGE_NAMES[n];
    var parts = n.split("/").filter(Boolean);
    if (!parts.length) return "Home";
    if (parts[0] === "new-golf-carts" && parts.length > 1) return titleCase(parts[parts.length - 1]);
    var m = /^golf-carts-(.+)-tx$/.exec(parts[0]);
    if (m) return "Golf Carts " + titleCase(m[1]) + " TX";
    return titleCase(parts[parts.length - 1]);
  }

  function sourceName(s) {
    s = String(s || "Direct").toLowerCase();
    if (s === "direct") return "Direct / typed in / app";
    if (/(^|\.)google\./.test(s) || s === "com.google.android.googlequicksearchbox") return "Google";
    if (/facebook\.com$|^facebook\.com|fb\.com$|fb\.me$/.test(s)) return "Facebook";
    if (/instagram\.com$/.test(s)) return "Instagram";
    if (/bing\.com$/.test(s)) return "Bing";
    if (/duckduckgo\.com$/.test(s)) return "DuckDuckGo";
    if (/yahoo\./.test(s)) return "Yahoo";
    if (/tiktok\.com$/.test(s)) return "TikTok";
    if (/(^|\.)t\.co$|twitter\.com$|x\.com$/.test(s)) return "X / Twitter";
    if (/youtube\.com$|youtu\.be$/.test(s)) return "YouTube";
    if (/golfcartsoftexas\.printful\.me$|printful\./.test(s)) return "Printful store";
    if (/nextdoor\.com$/.test(s)) return "Nextdoor";
    if (/craigslist\./.test(s)) return "Craigslist";
    return s;
  }

  function renderBarListSub(el, rows) {
    if (!rows.length) {
      el.innerHTML = '<p class="muted small" style="margin:0">No data yet.</p>';
      return;
    }
    var max = Math.max.apply(null, rows.map(function (r) { return r.count; }).concat([1]));
    el.innerHTML = rows.map(function (r) {
      var pct = Math.round((r.count / max) * 100);
      return '<div class="bar-row">' +
        '<div class="bar-meta"><span>' + esc(r.label) + (r.sub ? '<span class="bar-sub">' + esc(r.sub) + '</span>' : '') + '</span><strong>' + r.count + '</strong></div>' +
        '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%"></div></div>' +
        '</div>';
    }).join("");
  }

  function fmtDay(iso, withMonth) {
    var p = String(iso).split("-");
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    return withMonth ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : String(d.getDate());
  }

  function renderDaily(el, days) {
    if (!days || !days.length) { el.innerHTML = '<p class="muted small">No data yet.</p>'; return; }
    var max = Math.max.apply(null, days.map(function (d) { return d.views; }).concat([1]));
    var narrow = window.innerWidth < 640;
    el.innerHTML = days.map(function (d, i) {
      var h = d.views ? Math.max(4, Math.round((d.views / max) * 100)) : 2;
      var isToday = i === days.length - 1;
      var showLbl = narrow ? (i % 5 === 0 || isToday) : (i % 2 === 0 || isToday);
      var lbl = showLbl ? fmtDay(d.day, i === 0 || String(d.day).slice(-2) === "01" || isToday) : "";
      return '<div class="daily-col" title="' + esc(fmtDay(d.day, true)) + ': ' + d.views + ' views, ' + d.visitors + ' visitors">' +
        '<div class="daily-bar' + (d.views ? '' : ' is-zero') + (isToday ? ' is-today' : '') + '" style="height:' + h + '%">' +
        (d.views && (!narrow || d.views === max) ? '<span class="daily-num">' + d.views + '</span>' : '') +
        '</div><div class="daily-lbl">' + esc(lbl) + '</div></div>';
    }).join("");
  }

  function renderDevices(el, list) {
    var totals = { mobile: 0, desktop: 0, tablet: 0 };
    (list || []).forEach(function (d) { if (totals[d.device] != null) totals[d.device] += Number(d.views) || 0; });
    var sum = totals.mobile + totals.desktop + totals.tablet;
    if (!sum) { el.innerHTML = '<p class="muted small" style="margin:0">No data yet.</p>'; return; }
    var keys = ["mobile", "desktop"].concat(totals.tablet ? ["tablet"] : []);
    var names = { mobile: "Mobile", desktop: "Desktop", tablet: "Tablet" };
    el.innerHTML = '<div class="device-bar">' + keys.map(function (k) {
      return '<div class="device-seg ' + k + '" style="width:' + (totals[k] / sum * 100).toFixed(1) + '%"></div>';
    }).join("") + '</div><div class="device-legend">' + keys.map(function (k) {
      return '<span><i class="' + k + '"></i>' + names[k] + ' <strong>' + totals[k] + '</strong> (' + Math.round(totals[k] / sum * 100) + '%)</span>';
    }).join("") + '</div>';
  }

  function renderTraffic(errors) {
    var t = trafficData || {};
    var r = isRecord(t.ranges) ? t.ranges : {};
    var periods = [["today", "Today"], ["d7", "Last 7 Days"], ["d30", "Last 30 Days"], ["all", "All Time"]];
    safeRender("traffic totals", ["trafficPeriods"], function () {
    $("trafficPeriods").innerHTML = periods.map(function (p) {
      var x = r[p[0]] || { views: 0, visitors: 0 };
      return '<div class="period-card' + (p[0] === "today" ? ' is-today' : '') + '">' +
        '<div class="period-label">' + p[1] + '</div>' +
        '<div class="period-views">' + Number(x.views || 0).toLocaleString("en-US") + '<small>views</small></div>' +
        '<div class="period-visitors"><strong>' + Number(x.visitors || 0).toLocaleString("en-US") + '</strong> unique visitor' + (Number(x.visitors) === 1 ? '' : 's') + '</div>' +
        '</div>';
    }).join("");
    }, errors);
    safeRender("traffic note", ["trafficNote"], function () {
    if (t.since) {
      $("trafficNote").textContent = "How many people visit golfcartsoftexas.com and which pages they look at. Counting since " + fmtDateTime(t.since) + ".";
    } else {
      $("trafficNote").textContent = "How many people visit golfcartsoftexas.com and which pages they look at. No visits recorded yet.";
    }
    }, errors);
    safeRender("daily views", ["trafficDaily"], function () {
    renderDaily($("trafficDaily"), t.daily || []);

    }, errors);
    safeRender("top pages", ["trafficPages"], function () {
    // Merge paths that differ only by trailing slash.
    var merged = {};
    (t.pages || []).forEach(function (p) {
      var k = normPath(p.path);
      if (!merged[k]) merged[k] = { views: 0, visitors: 0 };
      merged[k].views += Number(p.views) || 0;
    });
    var pages = Object.keys(merged).sort(function (a, b) { return merged[b].views - merged[a].views; }).slice(0, 12);
    renderBarListSub($("trafficPages"), pages.map(function (k) {
      return { label: pageName(k), sub: k, count: merged[k].views };
    }));

    }, errors);
    safeRender("traffic sources", ["trafficRefs"], function () {
    var refs = {};
    (t.referrers || []).forEach(function (x) {
      var n = sourceName(x.source);
      refs[n] = (refs[n] || 0) + (Number(x.views) || 0);
    });
    renderBarListSub($("trafficRefs"), Object.keys(refs).sort(function (a, b) { return refs[b] - refs[a]; }).map(function (k) {
      return { label: k, count: refs[k] };
    }));
    }, errors);
    safeRender("devices", ["trafficDevices"], function () {
    renderDevices($("trafficDevices"), t.devices);
    }, errors);
    try {
      renderMerch(errors);
    } catch (err) {
      console.error(err);
      reportError("Could not display merch interest.", errors);
    }
  }

  function renderMerch(errors) {
    var t = trafficData || {};
    safeRender("merch totals", ["merchKpis"], function () {
    var t = trafficData || {};
    var mp = t.merch_page || {};
    var buys = ((t.merch_buy || {})[merchRange]) || [];
    var views = ((t.merch_item_views || {})[merchRange]) || [];
    var buyTotal = buys.reduce(function (a, b) { return a + (Number(b.clicks) || 0); }, 0);
    $("merchKpis").innerHTML = [
      { label: "Merch Page Views", val: Number(mp[merchRange] || 0) },
      { label: "Buy Now Clicks", val: buyTotal },
      { label: "Merch Items Viewed Larger", val: views.reduce(function (a, b) { return a + (Number(b.views) || 0); }, 0) }
    ].map(function (k) {
      return '<div class="kpi-card"><div class="kpi-label">' + esc(k.label) + '</div><div class="kpi-val">' + k.val.toLocaleString("en-US") + '</div></div>';
    }).join("");

    }, errors);
    safeRender("merch buy clicks", ["merchBuy"], function () {
    var t = trafficData || {};
    var mp = t.merch_page || {};
    var buys = ((t.merch_buy || {})[merchRange]) || [];
    var views = ((t.merch_item_views || {})[merchRange]) || [];
    var buyTotal = buys.reduce(function (a, b) { return a + (Number(b.clicks) || 0); }, 0);
    // Group Buy Now clicks by product, list colors underneath.
    var byProduct = {};
    buys.forEach(function (b) {
      var n = b.product || "Unknown";
      if (!byProduct[n]) byProduct[n] = { clicks: 0, variants: {} };
      byProduct[n].clicks += Number(b.clicks) || 0;
      if (b.variant) byProduct[n].variants[b.variant] = (byProduct[n].variants[b.variant] || 0) + (Number(b.clicks) || 0);
    });
    renderBarListSub($("merchBuy"), Object.keys(byProduct).sort(function (a, b) { return byProduct[b].clicks - byProduct[a].clicks; }).slice(0, 12).map(function (k) {
      var v = byProduct[k].variants;
      var sub = Object.keys(v).sort(function (a, b) { return v[b] - v[a]; }).map(function (c) { return c + " " + v[c]; }).join(" · ");
      return { label: k, sub: sub, count: byProduct[k].clicks };
    }));
    }, errors);
    safeRender("merch item views", ["merchViews"], function () {
      var views = ((t.merch_item_views || {})[merchRange]) || [];
    renderBarListSub($("merchViews"), views.slice(0, 12).map(function (x) {
      return { label: x.product || "Unknown", count: Number(x.views) || 0 };
    }));
    }, errors);
  }

  function isRecord(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  }

  function normalizeTraffic(data) {
    if (Array.isArray(data) && data.length === 0) data = {};
    if (!isRecord(data)) throw new Error("The server returned an unexpected traffic response.");
    var t = Object.assign({}, data);
    ["daily", "pages", "referrers", "devices"].forEach(function (k) {
      if (t[k] == null) t[k] = [];
    });
    ["ranges", "merch_page", "merch_buy", "merch_item_views"].forEach(function (k) {
      if (t[k] == null) t[k] = {};
    });
    return t;
  }

  var trafficSequence = 0;

  async function loadTraffic(errors) {
    var sequence = ++trafficSequence;
    try {
      var data = await api("/rest/v1/rpc/admin_traffic_report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}"
      });
      if (sequence !== trafficSequence) return;
      if (!state.session) throw new Error("Your session expired. Please sign in again.");
      trafficData = normalizeTraffic(data);
      try {
        renderTraffic(errors);
      } catch (err) {
        console.error(err);
        reportError("Could not display website traffic.", errors);
      }
    } catch (err) {
      console.error("Website traffic could not be loaded:", err);
      reportError("Website traffic could not be loaded: " + errorText(err), errors);
    }
  }

  /* ---- Event Wiring ---- */
  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll(".tab-btn").forEach(function (b) {
      b.classList.toggle("is-active", b.getAttribute("data-tab") === tab);
    });
    ["inventory", "leads", "tradeins", "reports"].forEach(function (t) {
      var el = $("tab-" + t);
      if (el) el.hidden = t !== tab;
    });
    if (tab === "reports") salesEvent("gct:reports-open");
    if (tab === "tradeins") salesEvent("gct:tradeins-open");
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

  $("refreshAllBtn").addEventListener("click", async function () {
    try {
      await (activeLoad || loadAllData());
      await notifyIfUpdated();
    } catch (err) {
      console.error(err);
      toast("Refresh failed. Previous data is still shown.");
    }
  });
  if ($("merchRange")) {
    $("merchRange").addEventListener("click", function (e) {
      var b = e.target.closest(".seg-btn");
      if (!b) return;
      merchRange = b.getAttribute("data-range") || "d30";
      Array.prototype.forEach.call($("merchRange").querySelectorAll(".seg-btn"), function (x) { x.classList.toggle("is-active", x === b); });
      renderMerch();
    });
  }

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

    if (act === "mark-contacted") {
      btn.disabled = true;
      try {
        await api("/rest/v1/leads?id=eq." + encodeURIComponent(id), {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: "Contacted",
            contacted_at: new Date().toISOString()
          })
        });
        toast("Lead marked contacted.");
        await loadAllData();
      } catch (err) {
        toast("Update error: " + err.message);
      } finally {
        btn.disabled = false;
      }
      return;
    }

    if (act === "save") {
      btn.disabled = true;
      try {
        var existingLead = state.leads.find(function (x) { return x.id === id; });
        var nextStatus = card.querySelector(".js-l-status").value;
        var patchBody = {
          status: nextStatus,
          assigned_to: card.querySelector(".js-l-assigned").value.trim(),
          next_follow_up: card.querySelector(".js-l-followup").value || null,
          notes: card.querySelector(".js-l-notes").value.trim()
        };
        if (existingLead && !existingLead.contacted_at && (nextStatus === "Contacted" || nextStatus === "Quoted" || nextStatus === "Sold")) {
          patchBody.contacted_at = new Date().toISOString();
        }
        await api("/rest/v1/leads?id=eq." + encodeURIComponent(id), {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patchBody)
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
    try {
    var fromHash = await handleHashCallback();
    if (!fromHash) {
      state.session = loadSession();
      if (state.session) { try { localStorage.setItem("gct_admin_browser", "1"); } catch (e) {} }
      if (state.session) {
        await refreshSessionIfNeeded();
      }
    }
    if (state.session && state.session.access_token) {
      await enterApp();
    } else {
      showLoginView();
    }
    } catch (err) {
      console.error(err);
      if ($("appView").hidden) {
        showLoginView();
        if (!sessionExpired) showLoginError("Could not load the admin page: " + errorText(err));
      } else {
        toast("Failed to load data: " + errorText(err));
      }
    }
  })();
})();
