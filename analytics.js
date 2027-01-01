/* Golf Carts of Texas — private first-party traffic counter.
   Invisible: adds nothing to the page. Sends one small record per page view
   (path, referring site domain, random browser id, device type) to the site's
   own database. No names, emails, IP addresses or cookies.
   Skips: admin pages, automated/headless browsers, and browsers that have
   signed in to the dealer admin (flag gct_admin_browser). */
(function () {
  try {
    var CFG = window.GCT_SUPABASE;
    if (!CFG || !CFG.url || !CFG.anonKey) return;
    var path = location.pathname || '/';
    if (/\/admin(\/|$)/.test(path)) return;
    if (!/^https?:$/.test(location.protocol)) return;
    if (navigator.webdriver) return;
    var ua = navigator.userAgent || '';
    if (/bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|facebookexternalhit|phantom|puppeteer|playwright|selenium|prerender|pingdom|uptime/i.test(ua)) return;
    try { if (localStorage.getItem('gct_admin_browser') === '1') return; } catch (e) {}
    if (window.__gctTracked) return;
    window.__gctTracked = true;

    function rid() {
      try {
        var a = new Uint8Array(12); crypto.getRandomValues(a);
        return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
      } catch (e) { return String(Date.now()) + Math.random().toString(16).slice(2, 12); }
    }
    function stored(store, key) {
      try {
        var v = store.getItem(key);
        if (!v || v.length < 8 || v.length > 64) { v = rid(); store.setItem(key, v); }
        return v;
      } catch (e) { return null; }
    }
    var vid = stored(localStorage, 'gct_vid');
    var sid = stored(sessionStorage, 'gct_sid');
    var device = (navigator.userAgentData && navigator.userAgentData.mobile) || /Mobi|Android|iPhone|iPod/i.test(ua) ? 'mobile'
      : (/iPad|Tablet/i.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua)) ? 'tablet' : 'desktop');

    // Normalize: /merch/index.html -> /merch/ ; strip nothing else.
    path = path.replace(/index\.html?$/i, '');
    if (path.length > 300) path = path.slice(0, 300);

    var ref = null;
    try {
      if (document.referrer) {
        var h = new URL(document.referrer).hostname.toLowerCase().replace(/^www\./, '');
        if (h && h !== location.hostname.toLowerCase().replace(/^www\./, '')) ref = h.slice(0, 120);
      }
    } catch (e) {}

    function send(table, row) {
      try {
        fetch(CFG.url + '/rest/v1/' + table, {
          method: 'POST',
          keepalive: true,
          headers: { 'Content-Type': 'application/json', apikey: CFG.anonKey, Authorization: 'Bearer ' + CFG.anonKey, Prefer: 'return=minimal' },
          body: JSON.stringify(row)
        }).catch(function () {});
      } catch (e) {}
    }

    function start() {
      send('page_views', { path: path, referrer: ref, visitor_id: vid, session_id: sid, device: device });
    }
    // Wait until the page has loaded so tracking never competes with rendering.
    if (document.readyState === 'complete') setTimeout(start, 0);
    else window.addEventListener('load', function () { setTimeout(start, 0); });

    /* ---- Merch interest: Buy Now clicks and item views (zoom viewer) ---- */
    function cardInfo(card) {
      if (!card) return { product: null, variant: null };
      var h = card.querySelector('h3');
      var sel = card.querySelector('button.merch-color-dot[aria-pressed="true"]');
      return { product: h ? h.textContent.trim().slice(0, 160) : null, variant: sel ? (sel.getAttribute('data-color') || '').slice(0, 80) || null : null };
    }
    function logEvent(type, info) {
      if (!info.product) return;
      send('page_events', { event_type: type, path: path, product: info.product, variant: info.variant, visitor_id: vid, session_id: sid, device: device });
    }
    document.addEventListener('click', function (e) {
      try {
        var t = e.target;
        if (!t || !t.closest) return;
        var a = t.closest('a.merch-buy, a.mz-buy, a[href*="printful.me/product"]');
        if (a) {
          var card = a.closest('.merch-card, article');
          var info;
          if (card) info = cardInfo(card);
          else {
            // Buy button inside the full-screen viewer: use the item on screen.
            var tt = document.querySelector('.mz-title');
            var label = a.getAttribute('aria-label') || '';
            var name = tt && tt.textContent.trim() ? tt.textContent.trim() : label.replace(/^Buy Now:\s*/i, '').replace(/\s*\(opens in a new tab\)\s*$/i, '');
            var pressed = document.querySelector('.merch-card button.merch-color-dot[aria-pressed="true"]');
            info = { product: name ? name.slice(0, 160) : null, variant: null };
            // Find the card matching this product to read its selected color.
            var cards = document.querySelectorAll('.merch-card');
            for (var i = 0; i < cards.length; i++) {
              var hh = cards[i].querySelector('h3');
              if (hh && hh.textContent.trim() === name) { info.variant = cardInfo(cards[i]).variant; break; }
            }
          }
          if (!info.product) {
            var lab = (a.getAttribute('aria-label') || '').replace(/^Buy Now:\s*/i, '').replace(/\s*\(opens in a new tab\)\s*$/i, '');
            info.product = lab ? lab.slice(0, 160) : null;
          }
          logEvent('merch_buy', info);
          return;
        }
        var z = t.closest('button.merch-zoom');
        if (z) logEvent('merch_view', cardInfo(z.closest('.merch-card, article')));
      } catch (err) {}
    }, true);

    // Moving to the next/previous item inside the viewer counts as viewing that item.
    document.addEventListener('click', function (e) {
      try {
        var t = e.target;
        if (!t || !t.closest || !t.closest('.mz-prev, .mz-next, [data-mz="prev"], [data-mz="next"]')) return;
        setTimeout(function () {
          var tt = document.querySelector('.mz-title');
          var name = tt ? tt.textContent.trim() : '';
          if (!name || name === lastViewed) return;
          lastViewed = name;
          var variant = null;
          var cards = document.querySelectorAll('.merch-card');
          for (var i = 0; i < cards.length; i++) {
            var hh = cards[i].querySelector('h3');
            if (hh && hh.textContent.trim() === name) { variant = cardInfo(cards[i]).variant; break; }
          }
          logEvent('merch_view', { product: name.slice(0, 160), variant: variant });
        }, 50);
      } catch (err) {}
    }, true);
    var lastViewed = '';
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (t && t.closest && t.closest('button.merch-zoom')) {
        var c = t.closest('.merch-card, article');
        var h = c && c.querySelector('h3');
        lastViewed = h ? h.textContent.trim() : '';
      }
    }, true);
  } catch (e) {}
})();
