/* New Year 2027 theme extras: fireworks over the home hero, 2027 accent, banner dismiss.
   Only runs when the head check added html.ny-on (Jan 1-7, 2027 America/Chicago, or ?newyear=1). */
(function () {
  var root = document.documentElement;
  if (!root.classList.contains('ny-on')) return;
  function init() {
    var banner = document.querySelector('.ny-banner');
    if (banner) {
      var close = banner.querySelector('.ny-close');
      if (close) close.addEventListener('click', function () {
        root.classList.add('ny-dismissed');
        try { sessionStorage.setItem('nyDismissed', '1'); } catch (e) {}
      });
    }
    var hero = document.querySelector('.home-hero');
    if (!hero) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var c = document.createElement('canvas');
    c.className = 'ny-fx';
    c.setAttribute('aria-hidden', 'true');
    hero.appendChild(c);
    var ctx = c.getContext('2d');
    if (!ctx) return;
    var W = 0, H = 0, dpr = Math.min(window.devicePixelRatio || 1, 2);
    function size() {
      W = hero.clientWidth; H = hero.clientHeight;
      c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    size();
    window.addEventListener('resize', size);
    var colors = ['#F4D27A', '#FFE9B0', '#D9B45A', '#7CC242', '#A6E06A', '#FFFFFF'];
    var parts = [], rockets = [];
    function burst(x, y, n) {
      var base = colors[(Math.random() * colors.length) | 0];
      for (var i = 0; i < n; i++) {
        var a = (Math.PI * 2 * i) / n + Math.random() * 0.2;
        var s = 1.6 + Math.random() * 3.2;
        parts.push({ x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1, decay: 0.008 + Math.random() * 0.008,
          col: Math.random() < 0.7 ? base : colors[(Math.random() * colors.length) | 0], r: 1.2 + Math.random() * 1.4 });
      }
    }
    function launch() {
      // Bursts favor the right/upper area so the hero text stays readable.
      var x = W * (0.45 + Math.random() * 0.5);
      var y = H * (0.08 + Math.random() * 0.32);
      rockets.push({ x: x, y: H * 0.9, tx: x + (Math.random() - 0.5) * 40, ty: y, vy: -Math.max(6, H / 70) });
    }
    var start = performance.now(), lastLaunch = -2000, running = true, raf = 0;
    var CYCLE = 9000, ACTIVE = 5200;
    function frame(t) {
      if (!running) return;
      var el = t - start;
      var phase = el % CYCLE;
      ctx.clearRect(0, 0, W, H);
      if (phase < ACTIVE && t - lastLaunch > 650) { launch(); lastLaunch = t; }
      for (var i = rockets.length - 1; i >= 0; i--) {
        var r = rockets[i];
        r.y += r.vy; r.x += (r.tx - r.x) * 0.05;
        ctx.globalAlpha = 0.8; ctx.fillStyle = '#FFE9B0';
        ctx.beginPath(); ctx.arc(r.x, r.y, 1.6, 0, Math.PI * 2); ctx.fill();
        if (r.y <= r.ty) { burst(r.x, r.y, W < 600 ? 30 : 46); rockets.splice(i, 1); }
      }
      ctx.globalCompositeOperation = 'lighter';
      for (var j = parts.length - 1; j >= 0; j--) {
        var p = parts[j];
        p.x += p.vx; p.y += p.vy; p.vy += 0.035; p.vx *= 0.985; p.vy *= 0.985;
        p.life -= p.decay;
        if (p.life <= 0) { parts.splice(j, 1); continue; }
        ctx.globalAlpha = Math.max(0, p.life) * 0.85;
        ctx.fillStyle = p.col;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      if (phase >= ACTIVE && !rockets.length && !parts.length) {
        // Idle gap between cycles: sleep until the next cycle instead of drawing.
        raf = 0;
        setTimeout(function () { if (running && !raf) raf = requestAnimationFrame(frame); }, Math.max(0, CYCLE - phase));
        return;
      }
      raf = requestAnimationFrame(frame);
    }
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }
      else if (!running) { running = true; raf = requestAnimationFrame(frame); }
    });
    raf = requestAnimationFrame(frame);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
