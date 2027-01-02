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
    var url = CFG.url + "/rest/v1/rpc/" + name;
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

  var gscTrendData = null;
  var gscResizeTimer = null;

  function gscDayNumber(d) {
    return Math.round(Date.parse(String(d).slice(0, 10) + "T00:00:00Z") / 86400000);
  }
  function gscDateFromNumber(n) {
    return new Date(n * 86400000).toISOString().slice(0, 10);
  }
  function gscDateLabel(d) {
    return new Date(String(d).slice(0, 10) + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  }
  function gscCurrentDates() {
    return ["America/Los_Angeles", "America/Chicago"].map(function (tz) {
      var parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
      var p = {};
      parts.forEach(function (x) { p[x.type] = x.value; });
      return p.year + "-" + p.month + "-" + p.day;
    });
  }
  function gscAggregate(rows) {
    var clicks = 0, impressions = 0, weighted = 0;
    rows.forEach(function (r) {
      clicks += Number(r.clicks || 0);
      impressions += Number(r.impressions || 0);
      weighted += Number(r.position || 0) * Number(r.impressions || 0);
    });
    return {
      clicks: clicks,
      impressions: impressions,
      ctr: impressions ? clicks / impressions * 100 : 0,
      position: impressions ? weighted / impressions : null
    };
  }

  function gscChart(container, rows, kind) {
    if (!container) return;
    var width = Math.max(240, Math.floor(container.clientWidth || 320));
    var height = 210, left = 39, right = 18, top = 22, bottom = 32;
    var plotW = width - left - right, plotH = height - top - bottom;
    var first = gscDayNumber(rows[0].date), last = gscDayNumber(rows[rows.length - 1].date);
    var span = Math.max(1, last - first);
    var isClicks = kind === "clicks";
    var x = function (r) {
      return left + (last === first ? plotW / 2 : (gscDayNumber(r.date) - first) / span * (plotW - 36) + 18);
    };
    var positions = rows.filter(function (r) { return Number(r.impressions) > 0; }).map(function (r) { return Number(r.position); });
    var min = 0, max = 1;
    if (isClicks) {
      var peak = Math.max.apply(null, rows.map(function (r) { return Number(r.clicks || 0); }).concat([1]));
      var step = Math.max(1, Math.ceil(peak / 4));
      max = step * 4;
    } else {
      min = positions.length ? Math.max(1, Math.floor(Math.min.apply(null, positions) - 1)) : 1;
      max = positions.length ? Math.max(min + 1, Math.ceil(Math.max.apply(null, positions) + 1)) : 10;
      max = min + Math.max(4, Math.ceil((max-min)/4)*4);
    }
    var y = function (v) {
      return isClicks ? top + plotH - v / max * plotH : top + (v - min) / (max - min) * plotH;
    };
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="' + (isClicks ? "Daily Google Search clicks" : "Daily average Google position; higher on the chart is better") + '">';
    for (var i = 0; i <= 4; i++) {
      var tick = isClicks ? max * i / 4 : min + (max - min) * i / 4;
      var ty = y(tick);
      svg += '<line x1="' + left + '" x2="' + (width-right) + '" y1="' + ty + '" y2="' + ty + '" stroke="rgba(255,255,255,.11)"/>';
      svg += '<text x="' + (left-7) + '" y="' + (ty+4) + '" text-anchor="end" fill="#9aa9bf" font-size="11">' + (isClicks ? fmtNum(tick) : Number(tick.toFixed(1))) + '</text>';
    }
    var current = gscCurrentDates();
    if (isClicks) {
      var bw = Math.min(44, Math.max(2, plotW / Math.max(1, last-first+1) * .55));
      rows.forEach(function (r) {
        var cx = x(r), cy = y(Number(r.clicks || 0));
        var partial = current.indexOf(r.date) !== -1;
        svg += '<rect x="' + (cx-bw/2) + '" y="' + cy + '" width="' + bw + '" height="' + Math.max(1, top+plotH-cy) + '" rx="3" fill="#9ae619"' + (partial ? ' fill-opacity=".55" stroke="#9ae619" stroke-dasharray="3 2"' : '') + '><title>' + esc(gscDateLabel(r.date) + ": " + fmtNum(r.clicks) + " clicks" + (partial ? " (partial)" : "")) + '</title></rect>';
        if (rows.length <= 14) svg += '<text x="' + cx + '" y="' + (cy-6) + '" text-anchor="middle" fill="#eef3fa" font-size="11" font-weight="700">' + fmtNum(r.clicks) + '</text>';
      });
    } else {
      var pr = rows.filter(function (r) { return Number(r.impressions) > 0; });
      var points = pr.map(function (r) { return x(r) + "," + y(Number(r.position)); }).join(" ");
      svg += '<polyline points="' + points + '" fill="none" stroke="#38bdf8" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>';
      pr.forEach(function (r) {
        svg += '<circle cx="' + x(r) + '" cy="' + y(Number(r.position)) + '" r="4" fill="#38bdf8"><title>' + esc(gscDateLabel(r.date) + ": average position " + Number(r.position).toFixed(1)) + '</title></circle>';
        if (rows.length <= 14) svg += '<text x="' + x(r) + '" y="' + (y(Number(r.position))-10) + '" text-anchor="middle" fill="#eef3fa" font-size="11" font-weight="700">' + Number(r.position).toFixed(1) + '</text>';
      });
    }
    var maxLabels = width < 420 ? 4 : 7;
    var labelRows = [];
    if (rows.length <= maxLabels) labelRows = rows;
    else {
      for (var j=0; j<maxLabels; j++) labelRows.push(rows[Math.round(j*(rows.length-1)/(maxLabels-1))]);
    }
    labelRows.forEach(function (r, i) {
      var anchor = rows.length > 1 && i === 0 ? "start" : rows.length > 1 && i === labelRows.length-1 ? "end" : "middle";
      var lx = x(r);
      if (anchor === "start") lx = Math.max(left, lx-12);
      if (anchor === "end") lx = Math.min(width-4, lx+12);
      svg += '<text x="' + lx + '" y="' + (height-9) + '" text-anchor="' + anchor + '" fill="#9aa9bf" font-size="11">' + esc(gscDateLabel(r.date)) + '</text>';
    });
    container.innerHTML = svg + "</svg>";
  }

  function drawGscCharts() {
    if (!gscTrendData || !gscTrendData.length) return;
    var last = gscDayNumber(gscTrendData[gscTrendData.length-1].date);
    var rows = gscTrendData.filter(function (r) { return gscDayNumber(r.date) > last-30; });
    gscChart($("gscClicksChart"), rows, "clicks");
    gscChart($("gscPositionChart"), rows, "position");
  }

  function renderGscTrend(data) {
    var el = $("gscTrendContent");
    if (!el) return;
    var rows = (data && Array.isArray(data.daily_totals) ? data.daily_totals : []).map(function (r) {
      return { date: String(r.date).slice(0,10), clicks: Number(r.clicks||0), impressions: Number(r.impressions||0), ctr: Number(r.ctr||0), position: Number(r.position||0) };
    }).filter(function (r) { return r.date >= "2026-12-29"; }).sort(function (a,b) { return a.date.localeCompare(b.date); });
    gscTrendData = rows;
    if (!rows.length) {
      el.innerHTML = '<p class="traffic-error">No daily Google Search totals yet.</p>';
      return;
    }
    var current = gscCurrentDates();
    var partial = function (r) { return current.indexOf(r.date) !== -1; };
    var start = gscDayNumber("2026-12-29");
    var end = gscDayNumber(rows[rows.length-1].date);
    var weekly = end - start + 1 >= 14;
    var before, after, beforeLabel, afterLabel;
    if (weekly) {
      before = rows.filter(function (r) { var n=gscDayNumber(r.date); return n>=start && n<=start+6; });
      after = rows.filter(function (r) { var n=gscDayNumber(r.date); return n>=end-6 && n<=end; });
      beforeLabel = "First week|" + gscDateLabel(gscDateFromNumber(start)) + "–" + gscDateLabel(gscDateFromNumber(start+6));
      afterLabel = "Latest week|" + gscDateLabel(gscDateFromNumber(end-6)) + "–" + gscDateLabel(gscDateFromNumber(end));
    } else {
      before = [rows[0]];
      after = [rows[rows.length-1]];
      beforeLabel = "First day|" + gscDateLabel(rows[0].date);
      afterLabel = "Latest day|" + gscDateLabel(rows[rows.length-1].date);
    }
    var a = gscAggregate(before), b = gscAggregate(after);
    var metrics = [
      { key:"clicks", label:"Clicks" },
      { key:"impressions", label:"Times shown" },
      { key:"ctr", label:"CTR" },
      { key:"position", label:"Avg position" }
    ];
    var format = function (key,v) {
      if (v == null) return "—";
      if (key === "ctr") return Number(v).toFixed(1) + "%";
      if (key === "position") return Number(v).toFixed(1);
      return fmtNum(v);
    };
    var rounded = function (key,v) {
      return key === "ctr" || key === "position" ? Number(Number(v).toFixed(1)) : Number(v);
    };
    var comparison = metrics.map(function (m) {
      var av=a[m.key], bv=b[m.key], change="", cls="neutral", symbol="→";
      if (av == null || bv == null) {
        change="—";
      } else {
        var diff=rounded(m.key,bv)-rounded(m.key,av);
        if (diff>0) symbol="↑";
        else if (diff<0) symbol="↓";
        if (diff!==0) cls=((m.key==="position" ? diff<0 : diff>0) ? "good" : "bad");
        change=symbol + " " + (m.key==="ctr" ? Math.abs(diff).toFixed(1)+" pts" : m.key==="position" ? Math.abs(diff).toFixed(1) : fmtNum(Math.abs(diff)));
      }
      return '<tr><th scope="row">' + m.label + '</th><td>' + format(m.key,av) + '</td><td>' + format(m.key,bv) + '</td><td class="trend-' + cls + '">' + change + '</td></tr>';
    }).join("");

    var daily=rows.slice().reverse().map(function (r) {
      return '<tr><th scope="row"><time datetime="' + esc(r.date) + '">' + esc(gscDateLabel(r.date)) + '</time>' +
        (partial(r) ? '<span class="gsc-partial">partial</span>' : '') + '</th>' +
        '<td>' + fmtNum(r.clicks) + '</td><td>' + fmtNum(r.impressions) + '</td>' +
        '<td>' + (r.impressions ? (r.clicks/r.impressions*100).toFixed(1) : "0.0") + '%</td>' +
        '<td>' + (r.impressions ? r.position.toFixed(1) : "—") + '</td></tr>';
    }).join("");

    el.innerHTML =
      '<section class="report-card gsc-block" id="gscComparison"><h3>Since tracking started (Dec 29, 2026)</h3>' +
        '<table class="admin-trend-table gsc-compare-table"><colgroup><col style="width:25%"><col style="width:25%"><col style="width:25%"><col style="width:25%"></colgroup><thead><tr><th scope="col">Metric</th><th scope="col">' + esc(beforeLabel).replace('|','<br>') + '</th><th scope="col">' + esc(afterLabel).replace('|','<br>') + '</th><th scope="col">Change</th></tr></thead><tbody>' + comparison + '</tbody></table>' +
        '<p class="muted trend-help">Green means improving; red means declining. A lower position number is better.' +
        (weekly ? '' : ' Showing first day vs latest day until two full, separate weeks are available; then this compares the first week with the latest week.') +
        (after.some(partial) ? ' The latest period includes a partial day.' : '') + '</p>' +
      '</section>' +
      '<div class="report-grid gsc-block">' +
        '<section class="report-card"><h3>Daily clicks</h3><div class="gsc-chart" id="gscClicksChart"></div><p class="muted trend-help">Last 30 days of recorded data. A lighter bar marks a partial day.</p></section>' +
        '<section class="report-card"><h3>Average position</h3><div class="gsc-chart" id="gscPositionChart"></div><p class="muted trend-help">Higher on this chart means a better Google ranking.</p></section>' +
      '</div>' +
      '<section class="report-card gsc-block"><h3>Day by day</h3><div class="gsc-table-scroll"><table class="admin-trend-table gsc-daily-table"><colgroup><col class="gsc-date-col"><col><col><col><col></colgroup><thead><tr><th scope="col">Date</th><th scope="col">Clicks</th><th scope="col">Times shown<span class="gsc-header-sub">impressions</span></th><th scope="col">CTR</th><th scope="col">Avg position</th></tr></thead><tbody>' + daily + '</tbody></table></div><p class="muted trend-help">Google Search Console dates use Pacific Time. Recent data may change.</p></section>';
    drawGscCharts();
  }

  var visitorPeriod = "d7";
  var visitorRequest = 0;
  function renderVisitorSources(data) {
    var el=$("visitorSourcesContent");
    if (!el) return;
    var total=Number(data && data.visitors || 0);
    function list(items) {
      return '<div class="visitor-list">' + (items || []).map(function (item) {
        var n=Number(item.visitors||0);
        var pct=total ? n/total*100 : 0;
        return '<div class="visitor-item"><div class="visitor-label"><span>' + esc(item.name) + '</span><span><strong>' + fmtNum(n) + '</strong> · ' + Math.round(pct) + '%</span></div><div class="visitor-track"><div style="width:' + pct.toFixed(1) + '%"></div></div></div>';
      }).join("") + '</div>';
    }
    el.innerHTML = '<p class="visitor-total"><strong>' + fmtNum(total) + '</strong> unique visitors</p>' +
      '<div class="visitor-groups"><div><h3>By source</h3>' + list(data && data.sources) + '</div>' +
      '<div><h3>By device</h3>' + list(data && data.devices) + '</div></div>' +
      '<p class="muted trend-help">Each visitor is counted once. Source is the first known referral in the selected period; visits with no identifiable referral are Direct/other.</p>';
  }
  function loadVisitorSources() {
    var request=++visitorRequest;
    return rpc("admin_visitor_sources_report", { period: visitorPeriod }).then(function (data) {
      if (request===visitorRequest) renderVisitorSources(data);
    }).catch(function (e) {
      if (request!==visitorRequest) return;
      var el=$("visitorSourcesContent");
      if (el) el.innerHTML='<div class="traffic-error">Could not load visitor sources: ' + esc(e.message) + '</div>';
      throw e;
    });
  }
  if ($("visitorSourcesToggle")) {
    $("visitorSourcesToggle").addEventListener("click",function (e) {
      var btn=e.target.closest("button[data-visitor-period]");
      if (!btn) return;
      visitorPeriod=btn.getAttribute("data-visitor-period");
      $("visitorSourcesToggle").querySelectorAll("button").forEach(function (b) {
        var active=b===btn;
        b.classList.toggle("is-active",active);
        b.setAttribute("aria-pressed",String(active));
      });
      $("visitorSourcesContent").innerHTML='<p class="muted">Loading visitor sources…</p>';
      loadVisitorSources().catch(function () {});
    });
  }
  var gscLastWidth=window.innerWidth;
  window.addEventListener("resize",function () {
    clearTimeout(gscResizeTimer);
    gscResizeTimer=setTimeout(function () {
      if (gscLastWidth!==window.innerWidth) {
        gscLastWidth=window.innerWidth;
        if (!document.getElementById("gscClicksChart")) return;
        if (document.getElementById("gscClicksChart").clientWidth) drawGscCharts();
      }
    },150);
  });
  document.addEventListener("gct:reports-open",function () { setTimeout(function () {
    var chart=$("gscClicksChart");
    if (chart && chart.clientWidth) drawGscCharts();
  },0); });
  document.addEventListener("gct:admin-logout",function () {
    visitorRequest++;
    gscTrendData=null;
    if ($("gscTrendContent")) $("gscTrendContent").innerHTML="";
    if ($("visitorSourcesContent")) $("visitorSourcesContent").innerHTML="";
  });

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
        ok: function (d) { renderGsc(d); renderGscTrend(d); },
        fail: function (e) {
          var trend = $("gscTrendContent");
          if (trend) trend.innerHTML = '<div class="traffic-error">Could not load Google Search trend: ' + esc(e.message) + '</div>';
          var q = $("gscQueries");
          if (q) q.innerHTML = '<div class="traffic-error">Could not load Google Search data: ' + esc(e.message) + '</div>';
        }
      },
      {
        label: "Visitor sources",
        run: loadVisitorSources,
        ok: function () {},
        fail: function () {}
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

  document.addEventListener("gct:data-refresh", loadAllMonitoring);
  document.addEventListener("gct:reports-open", function () {
    renderLotAge(window.GCT_ADMIN_CARTS);
    if (!cartReportData) loadAllMonitoring();
  });
  document.addEventListener("gct:tradeins-open", function () {
    if (readToken()) {
      rpc("admin_trade_ins_report").then(renderTradeIns).catch(function (e) { console.error(e); });
    }
  });
  document.addEventListener("gct:inventory-loaded", function () {
    renderLotAge(window.GCT_ADMIN_CARTS);
  });
  document.addEventListener("gct:admin-logout", function () {
    cartReportData = null;
  });

  if (readToken()) {
    setTimeout(loadAllMonitoring, 200);
  }
})();
