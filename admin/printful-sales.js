/* Golf Carts of Texas — Merch Sales */
(function () {
  "use strict";
  var card = document.getElementById("merchSales");
  var body = document.getElementById("merchSalesBody");
  var app = document.getElementById("appView");
  var reports = document.getElementById("tab-reports");
  var rangeBar = document.getElementById("merchRange");
  if (!card || !body || !app || !reports) return;

  var initialHTML = body.innerHTML;
  var data = null;
  var fetchedAt = 0;
  var sequence = 0;
  var pending = null;
  var refreshQueued = false;
  var labels = { d7: "Last 7 days", d30: "Last 30 days", all: "All time" };
  var statuses = {
    draft: "Draft", pending: "Pending", inreview: "In review",
    failed: "Failed", canceled: "Canceled", cancelled: "Canceled",
    inprocess: "In process", onhold: "On hold", partial: "Partially shipped",
    fulfilled: "Fulfilled", archived: "Archived", returned: "Returned"
  };

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function num(n) { return Number(n || 0).toLocaleString("en-US"); }
  function cash(n) {
    if (n == null || n === "" || !Number.isFinite(Number(n))) return "—";
    return Number(n).toLocaleString("en-US", { style: "currency", currency: "USD" });
  }
  function date(iso) {
    if (!iso) return "";
    return new Date(iso).toLocaleDateString("en-US", {
      timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric"
    });
  }
  function range() {
    var b = rangeBar && rangeBar.querySelector(".seg-btn.is-active");
    var r = b && b.getAttribute("data-range");
    return r && labels[r] ? r : "d30";
  }
  function visible() {
    return !app.hidden && !reports.hidden;
  }
  function variantText(v) {
    if (v.color || v.size) {
      return [v.color ? "Color: " + v.color : "", v.size ? "Size: " + v.size : ""].filter(Boolean).join(" · ");
    }
    return v.variant || "";
  }
  function empty(text) {
    return '<p class="muted small ps-empty">' + esc(text) + "</p>";
  }
  function productHTML(p, max) {
    var variants = p.variants || [];
    return '<div class="bar-row ps-product">' +
      '<div class="ps-line"><strong>' + esc(p.product) + '</strong><strong class="ps-qty">' + num(p.quantity) + " sold</strong></div>" +
      '<div class="bar-track"><div class="bar-fill" style="width:' + Math.round(Number(p.quantity || 0) / max * 100) + '%"></div></div>' +
      '<ul class="ps-variants">' + variants.map(function (v) {
        return '<li><span>' + esc(variantText(v) || "Variant not specified") + '</span><span>' + num(v.quantity) + "</span></li>";
      }).join("") + "</ul></div>";
  }


  function amount(v) {
    if (v == null || v === "") return null;
    var n = Number(v);
    return Number.isFinite(n) ? Math.round(n * 100) : null;
  }
  function dayOf(d) {
    var p = {};
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
    return p.year + "-" + p.month + "-" + p.day;
  }
  function startDay(days) {
    var d = new Date(dayOf(new Date()) + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() - days + 1);
    return d.toISOString().slice(0, 10);
  }

  function aggregate(rows, r) {
    var since = r === "d7" ? startDay(7) : r === "d30" ? startDay(30) : null;
    var inRange = rows.filter(function (o) {
      return !since || o.day >= since;
    });
    var sold = inRange.filter(function (o) {
      return ["draft", "canceled", "cancelled"].indexOf(o.status.toLowerCase()) === -1;
    });
    var revenue = 0, cost = 0, profit = 0;
    var knownCost = 0, knownProfit = 0, itemsSold = 0;
    var products = new Map();
    sold.forEach(function (o) {
      revenue += amount(o.order_total) || 0;
      var c = amount(o.printful_cost);
      var p = amount(o.profit);
      if (c !== null) { cost += c; knownCost++; }
      if (p === null && c !== null) p = (amount(o.order_total) || 0) - c;
      if (p !== null) { profit += p; knownProfit++; }
      o.normalizedItems.forEach(function (i) {
        itemsSold += i.quantity;
        if (!products.has(i.product)) products.set(i.product, { product: i.product, quantity: 0, variantMap: new Map() });
        var product = products.get(i.product);
        product.quantity += i.quantity;
        var key = JSON.stringify([i.color, i.size]);
        if (!product.variantMap.has(key)) product.variantMap.set(key, { color: i.color, size: i.size, quantity: 0 });
        product.variantMap.get(key).quantity += i.quantity;
      });
    });
    var best = Array.from(products.values()).map(function (p) {
      return {
        product: p.product,
        quantity: p.quantity,
        variants: Array.from(p.variantMap.values()).sort(function (a, b) { return b.quantity - a.quantity; })
      };
    }).sort(function (a, b) { return b.quantity - a.quantity || a.product.localeCompare(b.product); });
    return {
      orders: sold.length,
      items_sold: itemsSold,
      revenue: revenue / 100,
      cost: knownCost === sold.length ? cost / 100 : null,
      profit: knownProfit === sold.length || knownProfit > 0 ? profit / 100 : null,
      known_profit: knownProfit,
      known_cost: knownCost,
      partial_cost: cost / 100,
      excluded_orders: inRange.length - sold.length,
      in_range: inRange.length,
      best_sellers: best,
      recent_orders: inRange.slice(0, 10).map(function (o) {
        return {
          date: o.order_date,
          status: o.status,
          first_name: o.customer_first_name ? String(o.customer_first_name).trim().split(/\s+/)[0] : "",
          items: o.normalizedItems,
          total: o.order_total
        };
      })
    };
  }

  function normalize(rows) {
    return rows.map(function (o) {
      var d = new Date(o && o.order_date);
      if (!o || !Number.isFinite(d.getTime()) || !Array.isArray(o.items) || amount(o.order_total) === null) {
        throw new Error("A recorded merch order has invalid data.");
      }
      return Object.assign({}, o, {
        day: dayOf(d),
        timestamp: d.getTime(),
        status: String(o.status || "unknown"),
        normalizedItems: o.items.map(function (i) {
          if (!i || typeof i !== "object" || Array.isArray(i)) throw new Error("A recorded merch order has an invalid item.");
          var q = Number(i.qty);
          if (!Number.isFinite(q) || q < 0) throw new Error("A recorded merch order has an invalid quantity.");
          return {
            product: String(i.product || "Unknown product"),
            color: i.color || null,
            size: i.size || null,
            quantity: q
          };
        })
      });
    }).sort(function (a, b) { return b.timestamp - a.timestamp || Number(b.id || 0) - Number(a.id || 0); });
  }

  function render() {
    if (!data) return;
    var r = range();
    if (!data.rows.length) {
      body.innerHTML = initialHTML;
      card.classList.remove("ps-connected");
      return;
    }
    var d = aggregate(data.rows, r);
    var best = Array.isArray(d.best_sellers) ? d.best_sellers : [];
    var recent = Array.isArray(d.recent_orders) ? d.recent_orders : [];
    var max = Math.max.apply(null, best.map(function (p) { return Number(p.quantity) || 0; }).concat([1]));
    var kpis = [
      { label: "Orders", value: num(d.orders) },
      { label: "Items Sold", value: num(d.items_sold) },
      { label: "Revenue", value: cash(d.revenue) },
      { label: "Profit", value: cash(d.profit), lime: true }
    ];
    var html = '<p class="muted small ps-period">' + esc(labels[r]) + " · Actual Printful orders</p>" +
      '<div class="ps-kpis">' + kpis.map(function (k) {
        return '<div class="kpi-card' + (k.lime ? " is-lime" : "") + '"><div class="kpi-label">' +
          esc(k.label) + '</div><div class="kpi-val">' + esc(k.value) + "</div></div>";
      }).join("") + "</div>";
    var note = "";
    if (d.orders === 0) {
      note = "No sales in this period. ";
    } else {
      if (d.cost != null) note += "Printful cost: " + esc(cash(d.cost)) + ". ";
      else if (d.known_cost > 0) note += "Known Printful cost: " + esc(cash(d.partial_cost)) + " (" + num(d.known_cost) + " of " + num(d.orders) + " orders). ";
      else note += "Printful cost not recorded. ";
      if (d.known_profit === 0) note += "Profit not recorded. ";
      else if (d.known_profit < d.orders) note += "Profit shown for " + num(d.known_profit) + " of " + num(d.orders) + " orders. ";
    }
    if (d.excluded_orders) note += num(d.excluded_orders) + " draft or canceled order" + (d.excluded_orders === 1 ? " is" : "s are") + " excluded from totals.";
    html += '<p class="muted small ps-note">' + note + "</p>";
    html += '<div class="ps-columns"><div class="ps-section"><h4>Best Sellers</h4><div class="bar-list">' +
      (best.length ? best.slice(0, 6).map(function (p) { return productHTML(p, max); }).join("") : empty("No merch sold in this period.")) +
      "</div>";
    if (best.length > 6) {
      html += '<details class="ps-more"><summary>Show ' + num(best.length - 6) + ' more</summary><div class="bar-list">' +
        best.slice(6).map(function (p) { return productHTML(p, max); }).join("") + "</div></details>";
    }
    html += '</div><div class="ps-section"><h4>Recent Orders</h4><div class="ps-orders">' +
      (recent.length ? recent.slice(0, 10).map(function (o) {
        var items = o.items || [];
        return '<article class="ps-order"><div class="ps-line"><span class="ps-order-date">' + esc(date(o.date)) +
          (o.first_name ? " · " + esc(o.first_name) : "") + '</span><strong class="ps-total">' + esc(cash(o.total)) + "</strong></div>" +
          '<ul class="ps-order-items">' + items.map(function (i) {
            return "<li>" + num(i.quantity) + " × " + esc(i.product) +
              (variantText(i) ? '<span class="bar-sub">' + esc(variantText(i)) + "</span>" : "") + "</li>";
          }).join("") + "</ul>" +
          '<span class="ps-status' + (o.status === "canceled" || o.status === "cancelled" || o.status === "failed" ? " ps-status-warn" : "") + '">' +
          esc(statuses[o.status] || o.status || "Unknown") + "</span></article>";
      }).join("") : empty("No orders in this period.")) +
      "</div></div></div>";
    if (data.generated_at) {
      html += '<p class="muted small ps-updated">Sales sync from Printful daily.</p>';
    }
    body.innerHTML = html;
    card.classList.add("ps-connected");
  }

  function clear() {
    sequence++;
    refreshQueued = false;
    pending = null;
    data = null;
    fetchedAt = 0;
    card.classList.remove("ps-connected");
    body.innerHTML = initialHTML;
    body.removeAttribute("aria-busy");
  }

  async function getPage(offset, limit) {
    var cfg = window.GCT_SUPABASE;
    if (!cfg || typeof window.GCTAdminAuthHeaders !== "function") {
      throw new Error("Sign in to see merch sales.");
    }
    var headers = await window.GCTAdminAuthHeaders();
    headers.Prefer = "count=exact";
    var sent = headers.Authorization;
    function send(h) {
      h.Prefer = "count=exact";
      var url = cfg.url + "/rest/v1/merch_orders?select=id,printful_order_id,order_date,status,items,order_total,printful_cost,profit,customer_first_name,created_at" +
        "&order=order_date.desc,id.desc&limit=" + limit + "&offset=" + offset;
      return fetch(url, { method: "GET", headers: h, cache: "no-store" });
    }
    var res = await send(headers);
    if (res.status === 401 && !app.hidden) {
      var fresh = await window.GCTAdminAuthHeaders(true, sent);
      res = await send(fresh);
    }
    var json = await res.json().catch(function () { return null; });
    if (!res.ok || !Array.isArray(json)) {
      var err = new Error(res.status === 401 || res.status === 403 ?
        "Sign in as an admin to see merch sales." : "Merch sales could not be loaded. Please try again.");
      err.status = res.status;
      throw err;
    }
    return { rows: json, contentRange: res.headers.get("content-range") };
  }

  async function request() {
    var rows = [];
    var seen = new Set();
    var offset = 0;
    for (;;) {
      var result = await getPage(offset, 500);
      var page = result.rows;
      if (!page.length) break;
      offset += page.length;
      page.forEach(function (o) {
        if (!seen.has(o.id)) {
          seen.add(o.id);
          rows.push(o);
        }
      });
      var match = (result.contentRange || "").match(/\/(\d+)$/);
      if (match && offset >= Number(match[1])) break;
      if (app.hidden) throw new Error("Signed out.");
    }
    return { rows: normalize(rows), generated_at: new Date().toISOString() };
  }

  function load(force) {
    if (app.hidden) return Promise.resolve();
    if (pending) {
      if (force) refreshQueued = true;
      return pending;
    }
    if (!force && fetchedAt && Date.now() - fetchedAt < 5 * 60 * 1000) {
      if (data) {
        try { render(); } catch (e) { showError("Merch sales could not be displayed."); }
      }
      return Promise.resolve();
    }
    var seq = ++sequence;
    body.setAttribute("aria-busy", "true");
    if (!data && !fetchedAt) body.innerHTML = '<p class="muted small ps-empty">Loading merch sales…</p>';
    var job = (async function () {
      try {
        var result = await request();
        if (seq !== sequence || app.hidden) return;
        var renderValue = result;
        var previous = data;
        var previousHTML = body.innerHTML;
        var previousConnected = card.classList.contains("ps-connected");
        try {
          data = renderValue;
          render();
        } catch (renderError) {
          data = previous;
          body.innerHTML = previousHTML;
          card.classList.toggle("ps-connected", previousConnected);
          throw renderError;
        }
        fetchedAt = Date.now();
      } catch (e) {
        if (seq !== sequence || app.hidden) return;
        console.error("Merch sales could not be loaded:", e && e.message ? e.message : "Unknown error");
        if (e && (e.status === 401 || e.status === 403)) {
          data = null;
          card.classList.remove("ps-connected");
        }
        showError(e && e.message ? e.message : "Merch sales could not be loaded. Please try again.");
      } finally {
        if (seq === sequence) {
          pending = null;
          body.removeAttribute("aria-busy");
          if (refreshQueued) {
            refreshQueued = false;
            if (visible()) load(true);
            else fetchedAt = 0;
          }
        }
      }
    })();
    pending = job;
    return job;
  }

  function showError(message) {
    if (!data) {
      card.classList.remove("ps-connected");
      body.innerHTML = "";
    } else {
      var old = body.querySelector(".ps-error");
      if (old) old.remove();
    }
    var box = document.createElement("div");
    box.className = "traffic-error ps-error";
    var p = document.createElement("p");
    p.textContent = message + (data ? " Previous sales are still shown." : "");
    var retry = document.createElement("button");
    retry.type = "button";
    retry.className = "btn btn-ghost btn-sm";
    retry.textContent = "Try Again";
    retry.addEventListener("click", function () { load(true); });
    box.appendChild(p);
    box.appendChild(retry);
    body.insertBefore(box, body.firstChild);
  }

  if (rangeBar) {
    rangeBar.addEventListener("click", function (e) {
      if (!e.target.closest(".seg-btn")) return;
      try {
        if (data) render();
        else if (visible()) load(false);
      } catch (err) {
        console.error("Merch sales could not be displayed.");
        showError("Merch sales could not be displayed.");
      }
    });
  }
  document.addEventListener("gct:reports-open", function () { load(false); });
  document.addEventListener("gct:data-refresh", function () {
    if (visible()) load(true);
    else fetchedAt = 0;
  });
  var refreshButton = document.getElementById("refreshAllBtn");
  if (refreshButton) {
    // The main handler reuses a refresh already in progress. Still refresh this card.
    refreshButton.addEventListener("click", function () {
      if (refreshButton.getAttribute("aria-busy") === "true" && visible()) load(true);
    }, true);
  }
  document.addEventListener("gct:admin-logout", clear);
  new MutationObserver(function () {
    if (app.hidden) clear();
    else if (visible()) load(false);
  }).observe(app, { attributes: true, attributeFilter: ["hidden"] });
  if (visible()) load(false);
})();
