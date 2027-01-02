/* Golf Carts of Texas — Admin Monitoring Cards
   Independent module for:
   1. Interest per cart (admin_cart_interest_report)
   2. Days on lot (inventory.listed_at / created_at)
   3. Google Review clicks (admin_review_clicks_report)
   4. Google Search Console (admin_gsc_report)
   5. Facebook & Instagram posts (admin_social_posts_report)
   6. Trade-In requests tab (admin_trade_ins_report)
*/
(function () {
  var CFG = window.GCT_SUPABASE || {
    url: "https://shotmceudbjhwsjezzeb.supabase.co",
    anonKey: ""
  };
  var SESSION_KEY = "gct_admin_session_v1";
  var cartRange = "d30";
  var cartReportData = null;

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtNum(n) {
    var v = Number(n);
    return isFinite(v) ? v.toLocaleString("en-US") : "0";
  }

  function money(n) {
    if (n == null || n === "" || isNaN(Number(n))) return "";
    return "$" + Number(n).toLocaleString("en-US", { maximumFractionDigits: 0 });
  }

  function fmtDate(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  }

  function fmtDateTime(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }

  function cleanTel(p) {
    return String(p || "").replace(/[^0-9+]/g, "");
  }

  function showToast(msg) {
    var t = $("toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("is-show");
    clearTimeout(t.__monTimer);
    t.__monTimer = setTimeout(function () { t.classList.remove("is-show"); }, 3600);
  }

  function readToken() {
    try {
      var raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      var s = JSON.parse(raw);
      return s && s.access_token ? s.access_token : null;
    } catch (e) {
      return null;
    }
  }

  async function rpc(name, body) {
    var tok = readToken();
    if (!tok) throw new Error("Not signed in");
    var url = CFG.url + "/rest/v1/rpc/" + name + "?cb=" + Date.now();
    var res = await fetch(url, {
      method: "POST",
      cache: "no-store",
      headers: {
        apikey: CFG.anonKey,
        Authorization: "Bearer " + tok,
        "Content-Type": "application/json",
        Accept: "application/json"
      },
      body: JSON.stringify(body || {})
    });
    var text = await res.text();
    var data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
    if (!res.ok) {
      var msg = (data && (data.message || data.error_description || data.hint)) || ("HTTP " + res.status);
      throw new Error(msg);
    }
    return data;
  }

  /* ---- 1. Cart Interest ---- */
  function renderCartInterest() {
    var kpiEl = $("cartInterestKpis");
    var listEl = $("cartInterestList");
    if (!kpiEl || !listEl) return;
    if (!cartReportData) {
      kpiEl.innerHTML = "";
      listEl.innerHTML = '<p class="muted">No cart interest data loaded yet.</p>';
      return;
    }
    var rows = Array.isArray(cartReportData[cartRange]) ? cartReportData[cartRange] : [];
    var totalViews = 0, totalTaps = 0, hotCount = 0;
    rows.forEach(function (r) {
      totalViews += Number(r.views || 0);
      totalTaps += Number(r.taps || 0);
      if (Number(r.taps || 0) >= 2 || Number(r.views || 0) >= 10) hotCount++;
    });

    kpiEl.innerHTML =
      '<div class="kpi-card"><div class="kpi-val">' + fmtNum(totalViews) + '</div><div class="kpi-lbl">Cart Views</div></div>' +
      '<div class="kpi-card"><div class="kpi-val">' + fmtNum(totalTaps) + '</div><div class="kpi-lbl">Quote / Finance / Call Taps</div></div>' +
      '<div class="kpi-card"><div class="kpi-val">' + fmtNum(hotCount) + '</div><div class="kpi-lbl">Hot Carts</div></div>';

    if (!rows.length) {
      listEl.innerHTML = '<p class="muted">No live carts found.</p>';
      return;
    }

    var maxScore = Math.max.apply(null, rows.map(function (r) { return Number(r.score || 0); }).concat([1]));
    var anyActivity = totalViews > 0 || totalTaps > 0;
    var headerNote = anyActivity
      ? ""
      : '<p class="muted small mon-subnote">Tracking is live on golfcartsoftexas.com/current-inventory/. Views and taps will rank here as shoppers browse.</p>';

    listEl.innerHTML = headerNote + rows.map(function (r) {
      var views = Number(r.views || 0);
      var q = Number(r.quote_taps || 0);
      var f = Number(r.finance_taps || 0);
      var c = Number(r.call_taps || 0);
      var taps = q + f + c;
      var heat, heatCls;
      if (taps >= 2 || views >= 10) { heat = "HOT"; heatCls = "badge-hot"; }
      else if (taps >= 1 || views >= 3) { heat = "WARM"; heatCls = "badge-warm"; }
      else { heat = "COLD"; heatCls = "badge-cold"; }
      var pct = anyActivity ? Math.max(4, Math.round((Number(r.score || 0) / maxScore) * 100)) : 0;
      return (
        '<div class="mon-row">' +
          '<div class="mon-row-main">' +
            '<div class="mon-row-title">' +
              '<strong>' + esc(r.title || "Untitled Cart") + '</strong>' +
              '<span class="badge ' + heatCls + '">' + heat + '</span>' +
              (r.price ? '<span class="muted small">' + esc(money(r.price)) + '</span>' : '') +
              (r.location ? '<span class="muted small">· ' + esc(r.location) + '</span>' : '') +
            '</div>' +
            '<div class="mon-row-metrics">' +
              '<span><b>' + fmtNum(views) + '</b> views</span>' +
              '<span><b>' + fmtNum(q) + '</b> quote</span>' +
              '<span><b>' + fmtNum(f) + '</b> finance</span>' +
              '<span><b>' + fmtNum(c) + '</b> call</span>' +
            '</div>' +
          '</div>' +
          (anyActivity ? '<div class="bar-track mon-track"><div class="bar-fill" style="width:' + pct + '%"></div></div>' : '') +
        '</div>'
      );
    }).join("");
  }

  /* ---- 2. Days on Lot ---- */
  function renderLotAge(carts) {
    var kpiEl = $("lotAgeKpis");
    var listEl = $("lotAgeList");
    if (!kpiEl || !listEl) return;
    var list = Array.isArray(carts) ? carts : (Array.isArray(window.GCT_ADMIN_CARTS) ? window.GCT_ADMIN_CARTS : []);
    var visible = list.filter(function (c) {
      return c && c.visible !== false && String(c.status || "").toLowerCase() !== "sold";
    }).map(function (c) {
      var raw = c.listed_at || c.created_at;
      var ms = raw ? (Date.now() - new Date(raw).getTime()) : 0;
      var days = isFinite(ms) && ms > 0 ? Math.floor(ms / 86400000) : 0;
      var title = [c.year, c.brand, c.model].filter(Boolean).join(" ") || "Untitled Cart";
      return { id: c.id, title: title, price: c.price, location: c.location, days: days, listed_at: raw };
    }).sort(function (a, b) { return b.days - a.days || a.title.localeCompare(b.title); });

    var warn30 = visible.filter(function (x) { return x.days > 30 && x.days <= 60; }).length;
    var alert60 = visible.filter(function (x) { return x.days > 60; }).length;
    var avg = visible.length ? Math.round(visible.reduce(function (s, x) { return s + x.days; }, 0) / visible.length) : 0;

    kpiEl.innerHTML =
      '<div class="kpi-card"><div class="kpi-val">' + fmtNum(avg) + 'd</div><div class="kpi-lbl">Avg Days</div></div>' +
      '<div class="kpi-card kpi-warn"><div class="kpi-val">' + fmtNum(warn30) + '</div><div class="kpi-lbl">&gt; 30 Days</div></div>' +
      '<div class="kpi-card kpi-alert"><div class="kpi-val">' + fmtNum(alert60) + '</div><div class="kpi-lbl">&gt; 60 Days</div></div>';

    if (!visible.length) {
      listEl.innerHTML = '<p class="muted">No visible carts on the lot.</p>';
      return;
    }

    listEl.innerHTML = visible.map(function (x) {
      var cls = x.days > 60 ? "badge-age-alert" : (x.days > 30 ? "badge-age-warn" : "badge-age-ok");
      var flag = x.days > 60 ? " · Over 60d" : (x.days > 30 ? " · Over 30d" : "");
      return (
        '<div class="mon-row mon-row-tight">' +
          '<div class="mon-row-title">' +
            '<strong>' + esc(x.title) + '</strong>' +
            (x.location ? '<span class="muted small">· ' + esc(x.location) + '</span>' : '') +
          '</div>' +
          '<span class="badge ' + cls + '">' + x.days + 'd' + flag + '</span>' +
        '</div>'
      );
    }).join("");
  }

  /* ---- 3. Google Review Clicks ---- */
  function renderReviewClicks(data) {
    var el = $("reviewClicksBody");
    if (!el) return;
    if (!data) {
      el.innerHTML = '<p class="muted">No review click data yet.</p>';
      return;
    }
    var d7 = data.d7 || { total: 0, bacliff: 0, galveston: 0 };
    var d30 = data.d30 || { total: 0, bacliff: 0, galveston: 0 };
    var all = data.all || { total: 0, bacliff: 0, galveston: 0 };
    el.innerHTML =
      '<div class="kpi-grid mon-kpis-3 mon-kpis-compact">' +
        '<div class="kpi-card"><div class="kpi-val">' + fmtNum(d7.total) + '</div><div class="kpi-lbl">7 Days</div></div>' +
        '<div class="kpi-card"><div class="kpi-val">' + fmtNum(d30.total) + '</div><div class="kpi-lbl">30 Days</div></div>' +
        '<div class="kpi-card"><div class="kpi-val">' + fmtNum(all.total) + '</div><div class="kpi-lbl">All Time</div></div>' +
      '</div>' +
      '<div class="mon-list">' +
        '<div class="mon-row mon-row-tight"><strong>Bacliff review button</strong><span><b>' + fmtNum(all.bacliff) + '</b> all time <span class="muted small">(' + fmtNum(d30.bacliff) + ' in 30d)</span></span></div>' +
        '<div class="mon-row mon-row-tight"><strong>Galveston review button</strong><span><b>' + fmtNum(all.galveston) + '</b> all time <span class="muted small">(' + fmtNum(d30.galveston) + ' in 30d)</span></span></div>' +
      '</div>' +
      '<p class="muted small mon-subnote">Tracks clicks on the Google review buttons on the homepage, footer, and inventory page.</p>';
  }

  /* ---- 4. Google Search Console ---- */
  function shortUrl(u) {
    try {
      var parsed = new URL(u);
      return parsed.pathname || "/";
    } catch (e) {
      return String(u || "/");
    }
  }

  function renderGsc(data) {
    var kpiEl = $("gscKpis");
    var qEl = $("gscQueries");
    var pEl = $("gscPages");
    var noteEl = $("gscNote");
    if (!kpiEl || !qEl || !pEl) return;
    var totals = (data && data.totals) || { clicks: 0, impressions: 0, ctr: 0, avg_position: 0, row_count: 0 };
    if (noteEl && data && data.min_date && data.max_date) {
      noteEl.textContent = "Google Search Console for golfcartsoftexas.com (" + data.min_date + " to " + data.max_date + ").";
    }
    kpiEl.innerHTML =
      '<div class="kpi-card"><div class="kpi-val">' + fmtNum(totals.clicks) + '</div><div class="kpi-lbl">Search Clicks</div></div>' +
      '<div class="kpi-card"><div class="kpi-val">' + fmtNum(totals.impressions) + '</div><div class="kpi-lbl">Impressions</div></div>' +
      '<div class="kpi-card"><div class="kpi-val">' + Number(totals.ctr || 0).toFixed(1) + '%</div><div class="kpi-lbl">Avg CTR</div></div>' +
      '<div class="kpi-card"><div class="kpi-val">' + Number(totals.avg_position || 0).toFixed(1) + '</div><div class="kpi-lbl">Avg Position</div></div>';

    var queries = (data && Array.isArray(data.top_queries)) ? data.top_queries : [];
    if (!queries.length) {
      qEl.innerHTML = '<p class="muted">No Google search query data yet.</p>';
    } else {
      var maxQ = Math.max.apply(null, queries.map(function (x) { return Number(x.impressions || 0); }).concat([1]));
      qEl.innerHTML = queries.slice(0, 15).map(function (x) {
        var pct = Math.max(4, Math.round((Number(x.impressions || 0) / maxQ) * 100));
        return (
          '<div class="bar-row">' +
            '<div class="bar-label"><span>' + esc(x.query) + '</span><span>' + fmtNum(x.clicks) + ' clicks · ' + fmtNum(x.impressions) + ' impr · #' + esc(x.position) + '</span></div>' +
            '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%"></div></div>' +
          '</div>'
        );
      }).join("");
    }

    var pages = (data && Array.isArray(data.top_pages)) ? data.top_pages : [];
    if (!pages.length) {
      pEl.innerHTML = '<p class="muted">No Google search page data yet.</p>';
    } else {
      var maxP = Math.max.apply(null, pages.map(function (x) { return Number(x.impressions || 0); }).concat([1]));
      pEl.innerHTML = pages.slice(0, 15).map(function (x) {
        var pct = Math.max(4, Math.round((Number(x.impressions || 0) / maxP) * 100));
        return (
          '<div class="bar-row">' +
            '<div class="bar-label"><span>' + esc(shortUrl(x.page)) + '</span><span>' + fmtNum(x.clicks) + ' clicks · ' + fmtNum(x.impressions) + ' impr</span></div>' +
            '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%"></div></div>' +
          '</div>'
        );
      }).join("");
    }
  }

  /* ---- 5. Facebook & Instagram ---- */
  function renderSocial(data) {
    var listEl = $("socialPostsList");
    var noteEl = $("socialPostsNote");
    if (!listEl) return;
    var posts = (data && Array.isArray(data.posts)) ? data.posts : [];
    var hasMetrics = !!(data && data.has_metrics);
    if (noteEl) {
      noteEl.textContent = hasMetrics
        ? "Recent Facebook and Instagram posts ranked by reach."
        : "Recent published posts from Facebook & Instagram. Stats update daily once metrics sync.";
    }
    if (!posts.length) {
      listEl.innerHTML = '<div class="sales-empty"><p class="muted">No published social posts tracked yet. Stats update daily.</p></div>';
      return;
    }

    listEl.innerHTML = posts.map(function (p) {
      var plat = String(p.platform || "facebook").toLowerCase();
      var platLabel = plat === "instagram" ? "Instagram" : "Facebook";
      var platCls = plat === "instagram" ? "badge-ig" : "badge-fb";
      var metricsHtml = (p.reach != null || p.impressions != null || p.likes != null)
        ? ('<span><b>' + fmtNum(p.reach || 0) + '</b> reach</span>' +
           '<span><b>' + fmtNum(p.impressions || 0) + '</b> impr</span>' +
           '<span><b>' + fmtNum(p.likes || 0) + '</b> likes</span>' +
           '<span><b>' + fmtNum(p.comments || 0) + '</b> comments</span>' +
           '<span><b>' + fmtNum(p.shares || 0) + '</b> shares</span>' +
           '<span><b>' + fmtNum(p.clicks || 0) + '</b> clicks</span>')
        : '<span class="muted small">Stats update daily</span>';
      return (
        '<div class="mon-row social-row">' +
          '<div class="mon-row-main">' +
            '<div class="mon-row-title">' +
              '<span class="badge ' + platCls + '">' + platLabel + '</span>' +
              '<span class="muted small">' + esc(fmtDateTime(p.posted_at)) + '</span>' +
            '</div>' +
            '<p class="social-caption">' + esc(p.caption_snippet || "(No caption)") + '</p>' +
            '<div class="mon-row-metrics">' + metricsHtml + '</div>' +
          '</div>' +
        '</div>'
      );
    }).join("");
  }

  /* ---- 6. Trade-Ins Tab ---- */
  function renderTradeIns(data) {
    var listEl = $("tradeInsList");
    var emptyEl = $("tradeInsEmpty");
    var sumEl = $("tradeInsSummaryText");
    var pillEl = $("tabTradeInCount");
    if (!listEl) return;
    var items = (data && Array.isArray(data.items)) ? data.items : [];
    if (pillEl) pillEl.textContent = String(items.length);
    if (sumEl) {
      sumEl.textContent = items.length
        ? (items.length + " trade-in " + (items.length === 1 ? "request" : "requests") + " from the website")
        : "0 trade-in requests yet · Website trade-ins sync from Forminit";
    }
    if (!items.length) {
      listEl.innerHTML = "";
      if (emptyEl) emptyEl.hidden = false;
      return;
    }
    if (emptyEl) emptyEl.hidden = true;

    listEl.innerHTML = items.map(function (t) {
      var cartDesc = [t.cart_year, t.make, t.model].filter(Boolean).join(" ") || "Trade-In Cart";
      var tel = cleanTel(t.phone);
      var photos = Array.isArray(t.photo_urls) ? t.photo_urls.filter(Boolean) : [];
      var photosHtml = photos.length
        ? '<div class="tradein-photos">' + photos.map(function (u) {
            return '<a href="' + esc(u) + '" target="_blank" rel="noopener"><img loading="lazy" src="' + esc(u) + '" alt="Trade-in photo"></a>';
          }).join("") + '</div>'
        : "";
      return (
        '<article class="lead-card tradein-card">' +
          '<div class="lead-top">' +
            '<div>' +
              '<h3 class="lead-name">' + esc(t.name || "Unnamed Customer") + '</h3>' +
              '<div class="lead-badges">' +
                '<span class="badge">' + esc(cartDesc) + '</span>' +
                (t.condition ? '<span class="badge">' + esc(t.condition) + '</span>' : '') +
                (t.source ? '<span class="badge">' + esc(t.source) + '</span>' : '') +
              '</div>' +
            '</div>' +
            '<div class="lead-date">' + esc(fmtDateTime(t.created_at)) + '</div>' +
          '</div>' +
          '<div class="lead-contact-btns">' +
            (tel ? '<a class="btn btn-lime btn-sm" href="tel:' + esc(tel) + '">📞 Call ' + esc(t.phone) + '</a>' : '') +
            (t.email ? '<a class="btn btn-ghost btn-sm" href="mailto:' + esc(t.email) + '">✉️ ' + esc(t.email) + '</a>' : '') +
          '</div>' +
          (t.notes ? '<div class="lead-details"><div><strong>Notes:</strong> ' + esc(t.notes) + '</div></div>' : '') +
          photosHtml +
        '</article>'
      );
    }).join("");
  }

  /* ---- Independent Loader ---- */
  async function loadAllMonitoring() {
    if (!readToken()) return;
    renderLotAge(window.GCT_ADMIN_CARTS);

    var tasks = [
      {
        label: "Cart interest",
        run: function () { return rpc("admin_cart_interest_report"); },
        ok: function (d) { cartReportData = d; renderCartInterest(); },
        fail: function (e) {
          var el = $("cartInterestList");
          if (el) el.innerHTML = '<div class="traffic-error">Could not load cart interest: ' + esc(e.message) + '</div>';
        }
      },
      {
        label: "Google review clicks",
        run: function () { return rpc("admin_review_clicks_report"); },
        ok: renderReviewClicks,
        fail: function (e) {
          var el = $("reviewClicksBody");
          if (el) el.innerHTML = '<div class="traffic-error">Could not load review clicks: ' + esc(e.message) + '</div>';
        }
      },
      {
        label: "Google search",
        run: function () { return rpc("admin_gsc_report", { days_back: 90 }); },
        ok: renderGsc,
        fail: function (e) {
          var q = $("gscQueries");
          if (q) q.innerHTML = '<div class="traffic-error">Could not load Google Search data: ' + esc(e.message) + '</div>';
        }
      },
      {
        label: "Social posts",
        run: function () { return rpc("admin_social_posts_report"); },
        ok: renderSocial,
        fail: function (e) {
          var el = $("socialPostsList");
          if (el) el.innerHTML = '<div class="traffic-error">Could not load social posts: ' + esc(e.message) + '</div>';
        }
      },
      {
        label: "Trade-ins",
        run: function () { return rpc("admin_trade_ins_report"); },
        ok: renderTradeIns,
        fail: function (e) {
          var el = $("tradeInsSummaryText");
          if (el) el.textContent = "Could not load trade-ins: " + e.message;
        }
      }
    ];

    var errs = [];
    await Promise.all(tasks.map(async function (t) {
      try {
        var res = await t.run();
        t.ok(res);
      } catch (err) {
        console.error("[monitoring]", t.label, err);
        t.fail(err);
        errs.push(t.label + " failed");
      }
    }));

    if (errs.length) {
      showToast("Some monitoring cards could not load: " + errs.join(", ") + ".");
    }
  }

  // Range toggle for Cart Interest
  var seg = $("cartInterestRange");
  if (seg) {
    seg.addEventListener("click", function (e) {
      var btn = e.target.closest("button[data-range]");
      if (!btn) return;
      cartRange = btn.getAttribute("data-range") || "d30";
      seg.querySelectorAll(".seg-btn").forEach(function (b) {
        b.classList.toggle("is-active", b === btn);
      });
      renderCartInterest();
    });
  }

  window.addEventListener("gct:data-refresh", loadAllMonitoring);
  window.addEventListener("gct:reports-open", function () {
    renderLotAge(window.GCT_ADMIN_CARTS);
    if (!cartReportData) loadAllMonitoring();
  });
  window.addEventListener("gct:tradeins-open", function () {
    if (readToken()) {
      rpc("admin_trade_ins_report").then(renderTradeIns).catch(function (e) { console.error(e); });
    }
  });
  window.addEventListener("gct:inventory-loaded", function () {
    renderLotAge(window.GCT_ADMIN_CARTS);
  });

  if (readToken()) {
    setTimeout(loadAllMonitoring, 200);
  }
})();
