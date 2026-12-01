/* =====================================================================
   SGPR Motion — moteur d'animation unifié
   - Ouverture orchestrée de chaque page (navbar, titres ligne par ligne,
     textes, boutons, images, cartes, logos, chiffres, formulaires)
   - Révélations au scroll, une seule fois par élément
   - Transitions de page : View Transitions API (navigation entre documents)
     + alternative WAAPI pour les navigateurs qui ne la gèrent pas
   - Préchargement : Speculation Rules (prerender au survol) / prefetch
   Le contenu, la structure et les styles du site ne sont jamais modifiés :
   seules des animations temporaires (Web Animations API) sont appliquées.
   ===================================================================== */
(function () {
  'use strict';

  var d = document, html = d.documentElement, w = window;
  var reduce = w.matchMedia('(prefers-reduced-motion: reduce)');
  var NAV_KEY = 'sgpr:nav';
  var PAGE_RE = /(^|\/)(index|marques|nouveautes|contact|devis)\.html$/;
  var http = /^https?:$/.test(location.protocol);
  var nativeVT = http && 'onpagereveal' in w && typeof w.CSSViewTransitionRule !== 'undefined';
  var motionOK = !!html.animate && !reduce.matches;
  var internal = html.classList.contains('sgpr-internal');

  /* Courbes d'accélération */
  var EXPO = 'cubic-bezier(.16,1,.3,1)';
  var QUART_IO = 'cubic-bezier(.7,0,.2,1)';
  var BACK = 'cubic-bezier(.34,1.42,.64,1)';
  var BACK_SOFT = 'cubic-bezier(.3,1.22,.6,1)';
  var EXIT = 'cubic-bezier(.5,0,.75,0)';

  function qsa(s, root) { return Array.prototype.slice.call((root || d).querySelectorAll(s)); }
  function unlock() { html.classList.remove('sgpr-preload', 'sgpr-internal'); }
  function markNav() { try { sessionStorage.setItem(NAV_KEY, String(Date.now())); } catch (e) {} }

  /* ===================================================================
     1. NAVIGATION : transitions + préchargement
     =================================================================== */
  var dir = new URL('.', location.href).href;

  function destination(event) {
    var link = event.target && event.target.closest && event.target.closest('a[href]');
    if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return null;
    var url;
    try { url = new URL(link.href, location.href); } catch (e) { return null; }
    if (url.protocol !== location.protocol || url.host !== location.host) return null;
    if (new URL('.', url).href !== dir || !PAGE_RE.test(url.pathname)) return null;
    if (url.pathname === location.pathname) return null;          // ancre / même page
    return url;
  }

  /* -- Préchargement ------------------------------------------------- */
  var saveData = navigator.connection && navigator.connection.saveData;
  var specOK = http && !saveData && w.HTMLScriptElement && HTMLScriptElement.supports &&
    HTMLScriptElement.supports('speculationrules');

  if (specOK) {
    /* Chrome / Edge : la page de destination est pré-rendue dès l'intention
       (survol ~200 ms, appui tactile) → navigation quasi instantanée. */
    var rules = d.createElement('script');
    rules.type = 'speculationrules';
    rules.textContent = JSON.stringify({
      prerender: [{
        source: 'document',
        where: { and: [
          { selector_matches: 'a[href$=".html"]' },
          { not: { href_matches: location.pathname } }
        ] },
        eagerness: 'moderate'
      }]
    });
    d.head.appendChild(rules);
  } else if (http && !saveData) {
    var warmed = {};
    var warm = function (event) {
      var url = destination(event);
      if (!url || warmed[url.href]) return;
      warmed[url.href] = 1;
      var l = d.createElement('link');
      l.rel = 'prefetch';
      l.href = url.href;
      d.head.appendChild(l);
    };
    d.addEventListener('pointerover', warm, { passive: true });
    d.addEventListener('touchstart', warm, { passive: true });
    d.addEventListener('focusin', warm);
  }

  /* -- Marqueur de navigation interne (la navbar reste alors en place) -- */
  w.addEventListener('pageswap', function (e) {
    var type = e.activation && e.activation.navigationType;
    if (type !== 'reload') markNav();
  });

  /* -- Onglet actif : la « pastille » bleu marine glisse d'un lien à l'autre */
  (function tagActiveTab() {
    var tab = d.querySelector('header.sgpr-shared-nav > a.active:not(.logo), header.sgpr-shared-nav > a[aria-current="page"]:not(.logo)');
    if (!tab && /devis\.html$/.test(location.pathname)) tab = d.querySelector('.sgpr-shared-topbar .devis');
    if (tab) tab.setAttribute('data-sgpr-tab', '');
  })();

  /* -- Alternative sans View Transitions : sortie animée puis navigation -- */
  var leaving = null;

  function leave(url) {
    if (leaving) return;
    markNav();
    var go = function () { if (leaving && !leaving.gone) { leaving.gone = true; location.assign(url.href); } };
    leaving = { anims: [], gone: false };
    var vh = w.innerHeight, i = 0;
    qsa('body > *').forEach(function (el) {
      if (el.matches('script,style,link,noscript,template,header.sgpr-shared-nav,.sgpr-shared-topbar')) return;
      var r = el.getBoundingClientRect();
      var onScreen = r.bottom > 0 && r.top < vh && r.height > 0;
      leaving.anims.push(el.animate(
        [{ opacity: 1, translate: '0 0' }, { opacity: 0, translate: '0 -30px' }],
        { duration: onScreen ? 300 : 1, delay: onScreen ? Math.min(i++, 3) * 35 : 0, easing: EXIT, fill: 'forwards' }
      ));
    });
    Promise.all(leaving.anims.map(function (a) { return a.finished; })).then(go, go);
    setTimeout(go, 480);
  }

  d.addEventListener('click', function (event) {
    if (nativeVT || !motionOK || reduce.matches || event.defaultPrevented || event.button !== 0 ||
        event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    var url = destination(event);
    if (!url) return;
    event.preventDefault();
    leave(url);
  });

  w.addEventListener('pageshow', function (e) {
    if (leaving) { leaving.anims.forEach(function (a) { a.cancel(); }); leaving = null; }
    if (e.persisted) unlock();
  });

  /* ===================================================================
     2. ANIMATIONS D'ENTRÉE ET DE SCROLL
     =================================================================== */
  if (!motionOK) { unlock(); return; }

  var MASK = w.CSS && CSS.supports && (CSS.supports('mask-size', '1px 1px') || CSS.supports('-webkit-mask-size', '1px 1px'));

  /* Ordre de priorité : un élément reçoit le premier type qui lui correspond */
  var RULES = [
    ['.sgprp-stats-bg', 'bg'],
    ['.sgprp-hero-video', 'bg'],
    ['.home-carousel .slide:first-child img', 'hero'],
    ['.brand-item, .brands-home-slide, .sgprp-logo-item', 'logo'],
    ['[data-count], [data-target].sgpr-counter', 'num'],
    ['.sgprp-stat-grid > div', 'stat'],
    ['.sgprp-value-card, .sgprp-service-card, .sgprp-testimonial, .review, .nv-card, .nv-photo, .details, .sgprp-team-card', 'card'],
    ['.sgpr-about-me-card, .quote-wrap, .right-side, section.cta, .bottom-contact', 'panel'],
    ['h1, h2, h3, h4, .topic-text', 'title'],
    ['.sgprp-kicker, .sgprp-label, .eyebrow, .tag, .topic, .stars, label', 'label'],
    ['.line, .heading-line', 'line'],
    ['.sgprp-icon, .sgprp-quote, .details .icon', 'icon'],
    ['.sgprp-client img', 'avatar'],
    ['.sgprp-btn, .btn, .contact-cta, .sgpr-footer-btn, .brands-home-more a, button, .arrow, .sgprp-scroll, input[type="submit"]', 'btn'],
    ['input:not([type="hidden"]), textarea, select', 'field'],
    ['img, video, iframe', 'media'],
    ['p, blockquote, li, figcaption, .text-one, .text-two, .sgprp-play-label, .sgprp-client > div, .sgprp-stat-grid span, .sgpr-footer-bottom span', 'text']
  ];

  /* Conteneurs à défilement horizontal : leurs éléments se révèlent ensemble */
  var GROUPS = '.carousel-window, .brands-home-viewport, .sgprp-logo-marquee';

  function radius(el) {
    var r = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
    return r + 'px';
  }
  function hasClip(el) { var c = getComputedStyle(el).clipPath; return c && c !== 'none'; }

  /* Images de départ (l'état d'arrivée est toujours le style réel de l'élément) */
  var SPEC = {
    /* Images : fondu d'un seul bloc (plus de dévoilement morceau par morceau) */
    hero:   { dur: 1100, ease: EXPO, f: function () { return [{ offset: 0, opacity: 0, scale: '1.06' }]; } },
    bg:     { dur: 900, ease: EXPO, f: function () { return [{ offset: 0, opacity: 0, scale: '1.16' }]; } },
    media:  { dur: 800, ease: EXPO, f: function () { return [{ offset: 0, opacity: 0, scale: '1.04' }]; } },
    card:   { dur: 760, ease: EXPO, f: function () { return [{ offset: 0, opacity: 0, translate: '0 44px', scale: '.965' }]; } },
    panel:  { dur: 760, ease: EXPO, f: function () { return [{ offset: 0, opacity: 0, translate: '0 34px' }]; } },
    stat:   { dur: 700, ease: EXPO, f: function () { return [{ offset: 0, opacity: 0, translate: '0 30px' }]; } },
    num:    { dur: 700, ease: EXPO, f: function () { return [{ offset: 0, opacity: 0, translate: '0 .45em', clipPath: 'inset(0 0 100% 0)' }, { offset: 1, clipPath: 'inset(0 0 0% 0)' }]; } },
    logo:   { dur: 620, ease: EXPO, f: function () { return [{ offset: 0, opacity: 0, translate: '0 26px', scale: '.86' }]; } },
    label:  { dur: 640, ease: EXPO, f: function (el) {
      if (hasClip(el)) return [{ offset: 0, opacity: 0, translate: '-10px 0' }];
      return [{ offset: 0, opacity: 0, translate: '-10px 0', clipPath: 'inset(0 100% 0 0)' }, { offset: 1, clipPath: 'inset(0 0% 0 0)' }]; } },
    line:   { dur: 760, ease: EXPO, f: function () { return [{ offset: 0, scale: '0 1' }]; } },
    icon:   { dur: 640, ease: BACK, f: function () { return [{ offset: 0, opacity: 0, scale: '.4', rotate: '-28deg' }]; } },
    avatar: { dur: 560, ease: BACK, f: function () { return [{ offset: 0, opacity: 0, scale: '.5' }]; } },
    btn:    { dur: 600, ease: BACK_SOFT, f: function () { return [{ offset: 0, opacity: 0, translate: '0 16px', scale: '.92' }]; } },
    field:  { dur: 700, ease: QUART_IO, f: function (el) {
      if (hasClip(el)) return [{ offset: 0, opacity: 0, translate: '0 12px' }];
      var r = radius(el);
      return [{ offset: 0, opacity: 0, clipPath: 'inset(0 100% 0 0 round ' + r + ')' },
              { offset: .35, opacity: 1 },
              { offset: 1, clipPath: 'inset(0 0% 0 0 round ' + r + ')' }]; } },
    title:  { dur: 720, ease: EXPO, f: function () { return [{ offset: 0, opacity: 0, translate: '0 .5em' }]; } },
    text:   { dur: 620, ease: EXPO, f: function () { return [{ offset: 0, opacity: 0, translate: '0 14px' }]; } }
  };

  /* -- Révélation ligne par ligne par masque (titres et paragraphes) -----
     Les lignes réelles sont mesurées sans toucher au texte ni au DOM ;
     chaque ligne reçoit sa propre couche de masque, révélée en cascade. */
  function easeOut(p) { return 1 - Math.pow(1 - p, 4); }

  function lineReveal(el, opt) {
    if (!MASK) return null;
    var cs = getComputedStyle(el);
    if (cs.display === 'inline' || cs.display === 'contents') return null;
    var box = el.getBoundingClientRect();
    if (!box.height || !el.offsetHeight) return null;
    var k = el.offsetHeight / box.height;
    var walker = d.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    var range = d.createRange();
    var lines = [];
    while (walker.nextNode()) {
      var node = walker.currentNode;
      if (!node.textContent.trim()) continue;
      range.selectNodeContents(node);
      var rects = range.getClientRects();
      for (var i = 0; i < rects.length; i++) {
        var r = rects[i];
        if (!r.width || !r.height) continue;
        var found = null;
        for (var j = 0; j < lines.length; j++) {
          if (Math.abs(lines[j].top - r.top) < r.height * 0.5) { found = lines[j]; break; }
        }
        if (found) { found.top = Math.min(found.top, r.top); found.bottom = Math.max(found.bottom, r.bottom); }
        else lines.push({ top: r.top, bottom: r.bottom });
      }
    }
    if (!lines.length || lines.length > opt.max) return null;
    lines.sort(function (a, b) { return a.top - b.top; });

    var H = el.offsetHeight, n = lines.length, bounds = [0];
    for (var b = 1; b < n; b++) bounds.push(Math.max(0, ((lines[b - 1].bottom + lines[b].top) / 2 - box.top) * k));
    bounds.push(H);
    var heights = [];
    for (var h = 0; h < n; h++) heights.push(Math.max(1, bounds[h + 1] - bounds[h]));

    var feather = Math.max(6, Math.min(26, heights[0] * 0.55));
    var grad = 'linear-gradient(to bottom, #000 calc(100% - ' + feather.toFixed(1) + 'px), transparent)';
    var image = [], pos = [];
    for (var m = 0; m < n; m++) { image.push(grad); pos.push('0px ' + bounds[m].toFixed(1) + 'px'); }
    image = image.join(','); pos = pos.join(',');

    var total = opt.line + (n - 1) * opt.stagger;
    var STEPS = 22, frames = [];
    for (var s = 0; s <= STEPS; s++) {
      var t = total * s / STEPS, sizes = [];
      for (var q = 0; q < n; q++) {
        var p = Math.min(1, Math.max(0, (t - q * opt.stagger) / opt.line));
        sizes.push('100% ' + ((heights[q] + feather) * easeOut(p)).toFixed(2) + 'px');
      }
      sizes = sizes.join(',');
      var rise = opt.rise * (1 - easeOut(Math.min(1, t / total)));
      frames.push({
        offset: s / STEPS,
        maskImage: image, maskPosition: pos, maskSize: sizes, maskRepeat: 'no-repeat',
        webkitMaskImage: image, webkitMaskPosition: pos, webkitMaskSize: sizes, webkitMaskRepeat: 'no-repeat',
        translate: '0 ' + rise.toFixed(2) + 'px'
      });
    }
    return { frames: frames, dur: total, ease: 'linear' };
  }

  /* -- Collecte des éléments --------------------------------------------- */
  var units = [], byEl = new Map(), groups = new Map(), live = new Set();

  function excluded(el) {
    if (el.closest('header.sgpr-shared-nav, .sgpr-shared-topbar, .success-view, #sgpr-kpi, .home-hero-copy, [hidden], template, noscript')) return true;
    if (el.matches('.sgprp-hero-video iframe')) return true;
    var slide = el.closest('.home-carousel .slide');
    if (slide && slide !== slide.parentElement.firstElementChild) return true;
    if (!el.getClientRects().length) return true;   // non affiché
    return false;
  }

  RULES.forEach(function (rule) {
    qsa(rule[0]).forEach(function (el) {
      if (byEl.has(el) || excluded(el)) return;
      var u = { el: el, type: rule[1], done: false, hold: null, parent: null };
      byEl.set(el, u);
      units.push(u);
    });
  });
  units.sort(function (a, b) {
    return a.el === b.el ? 0 : (a.el.compareDocumentPosition(b.el) & 4 ? -1 : 1);
  });
  units.forEach(function (u, i) {
    u.idx = i;
    var p = u.el.parentElement;
    while (p && p !== d.body) { if (byEl.has(p)) { u.parent = byEl.get(p); break; } p = p.parentElement; }
    /* Un élément entièrement masqué par clip-path n'est pas « vu » par
       IntersectionObserver : on observe alors son parent. */
    var clipped = /^(hero|media|field|label|num)$/.test(u.type);
    var trigger = u.el.closest(GROUPS) || (clipped && u.el.parentElement !== d.body ? u.el.parentElement : u.el);
    if (!groups.has(trigger)) groups.set(trigger, []);
    groups.get(trigger).push(u);
  });

  /* -- États de départ (posés avant le premier affichage) ------------------ */
  function holdFrames(u) {
    if (u.type === 'title' || u.type === 'text') return [{ offset: 0, opacity: 0 }];
    return SPEC[u.type].f(u.el);
  }
  units.forEach(function (u) {
    try {
      u.hold = u.el.animate(holdFrames(u), { duration: 1000, fill: 'both' });
      u.hold.pause();
    } catch (e) { u.hold = null; }
  });

  /* -- Navbar : ouverture élégante (première visite / rechargement) ------- */
  var headerAnims = [];
  function stage(el, frames, dur, delay, ease) {
    if (!el) return;
    var a = el.animate(frames, { duration: dur, delay: delay, easing: ease, fill: 'backwards' });
    a.pause();
    headerAnims.push(a);
  }
  if (!internal) {
    var topbar = d.querySelector('.sgpr-shared-topbar');
    var nav = d.querySelector('header.sgpr-shared-nav');
    if (topbar) {
      stage(topbar, [{ offset: 0, clipPath: 'inset(0 0 100% 0)' }, { offset: 1, clipPath: 'inset(0 0 0% 0)' }], 620, 0, QUART_IO);
      qsa('.infos span', topbar).forEach(function (s, i) {
        stage(s, [{ offset: 0, opacity: 0, translate: '0 -10px' }], 520, 180 + i * 60, EXPO);
      });
      var devisBtn = topbar.querySelector('.devis');
      stage(devisBtn, [{ offset: 0, clipPath: 'inset(0 0 0 100%)' }, { offset: 1, clipPath: 'inset(0 0 0 0%)' }], 640, 260, QUART_IO);
    }
    if (nav) {
      stage(nav.querySelector('.logo img'),
        [{ offset: 0, opacity: 0, translate: '-26px 0', scale: '.94', filter: 'blur(6px)' }, { offset: 1, filter: 'blur(0px)' }],
        780, 140, EXPO);
      qsa(':scope > a:not(.logo)', nav).forEach(function (a, i) {
        var active = a.hasAttribute('data-sgpr-tab');
        stage(a, active
          ? [{ offset: 0, clipPath: 'inset(100% 0 0 0)' }, { offset: 1, clipPath: 'inset(0% 0 0 0)' }]
          : [{ offset: 0, opacity: 0, translate: '0 -14px' }],
          active ? 640 : 540, 260 + i * 60, active ? QUART_IO : EXPO);
      });
    }
  }

  /* Tout est en place : la page peut s'afficher sans aucun « flash » */
  unlock();

  /* -- Compteurs (comportement d'origine conservé) ------------------------ */
  var counterValues = new Map(), frame = 0;
  function renderCounters(time) {
    frame = 0;
    counterValues.forEach(function (state, element) {
      if (state.start === null) state.start = time;
      var progress = Math.min((time - state.start) / state.duration, 1);
      var value = Math.round(state.target * (1 - Math.pow(1 - progress, 3)));
      if (progress === 1 || (value !== state.last && time - state.writtenAt >= 32)) {
        element.textContent = value + state.suffix;
        state.last = value;
        state.writtenAt = time;
      }
      if (progress === 1) counterValues.delete(element);
    });
    if (counterValues.size) frame = requestAnimationFrame(renderCounters);
  }
  function startCounter(element) {
    var raw = element.dataset.count != null ? element.dataset.count : element.dataset.target;
    var target = Number(raw);
    if (!isFinite(target)) return;
    counterValues.set(element, {
      target: target, suffix: element.dataset.suffix || '', start: null,
      duration: element.hasAttribute('data-count') ? 1200 : 1500, last: null, writtenAt: -Infinity
    });
    if (!frame) frame = requestAnimationFrame(renderCounters);
  }

  /* -- Lecture d'une animation -------------------------------------------- */
  function track(a) {
    live.add(a);
    a.onfinish = a.oncancel = function () { live.delete(a); };
    return a;
  }

  function animateUnit(u, delay) {
    var el = u.el, spec = SPEC[u.type], res = null;
    if (u.type === 'title') res = lineReveal(el, { line: 700, stagger: 85, rise: Math.min(22, parseFloat(getComputedStyle(el).fontSize) * 0.32), max: 8 });
    else if (u.type === 'text') res = lineReveal(el, { line: 600, stagger: 48, rise: 10, max: 10 });
    var frames = res ? res.frames : spec.f(el);
    if (u.hold) { u.hold.cancel(); u.hold = null; }
    track(el.animate(frames, {
      duration: res ? res.dur : spec.dur, delay: delay,
      easing: res ? res.ease : spec.ease, fill: 'backwards'
    }));

    /* Filet décoratif ::after sous certains titres */
    if (u.type === 'title') {
      var after = getComputedStyle(el, '::after');
      if (after.content && after.content !== 'none' && parseFloat(after.height) <= 8 && parseFloat(after.width) > 0) {
        var origin = /center/.test(getComputedStyle(el).textAlign) ? '50% 50%' : '0 50%';
        try {
          track(el.animate([{ offset: 0, scale: '0 1', transformOrigin: origin }, { offset: 1, transformOrigin: origin }],
            { duration: 760, delay: delay + 260, easing: EXPO, fill: 'backwards', pseudoElement: '::after' }));
        } catch (e) {}
      }
    }
    if (el.matches('[data-count], [data-target].sgpr-counter')) {
      setTimeout(function () { startCounter(el); }, delay + 120);
    }
  }

  function run(u, delay) {
    if (u.done) return;
    u.done = true;
    var el = u.el;
    /* Image pas encore chargée : on attend qu'elle soit prête (max 700 ms) */
    if (el.tagName === 'IMG') {
      /* On cache l'image tant qu'elle n'est pas entièrement décodée,
         pour qu'elle apparaisse d'un coup et jamais par bandes. */
      var t0 = performance.now(), fired = false;
      el.style.opacity = '0';
      var fire = function () {
        if (fired) return; fired = true;
        el.style.opacity = '';
        animateUnit(u, Math.max(0, delay - (performance.now() - t0)));
      };
      var ready = el.complete ? Promise.resolve() : new Promise(function (ok) {
        el.addEventListener('load', ok, { once: true });
        el.addEventListener('error', ok, { once: true });
      });
      ready.then(function () { return el.decode ? el.decode() : null; })
           .then(fire, fire);
      setTimeout(fire, 2500);
      return;
    }
    animateUnit(u, delay);
  }

  /* Cascade : éléments de même niveau décalés de 65 ms,
     éléments imbriqués (contenu d'une carte…) enchaînés juste après. */
  function reveal(list, base) {
    list.sort(function (a, b) { return a.idx - b.idx; });
    var delays = new Map(), childCount = new Map(), top = 0;
    list.forEach(function (u) {
      if (u.done) return;
      var p = u.parent;
      while (p && !delays.has(p)) p = p.parent;
      var delay;
      if (p) {
        var c = childCount.get(p) || 0;
        childCount.set(p, c + 1);
        delay = delays.get(p) + 70 + Math.min(c, 16) * 34;
      } else {
        delay = base + Math.min(top, 12) * 60;
        top++;
      }
      delays.set(u, delay);
      run(u, delay);
    });
  }

  /* -- Déclenchement au scroll -------------------------------------------- */
  var io = null;
  function onIntersect(entries) {
    var batch = [];
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      io.unobserve(entry.target);
      var list = groups.get(entry.target);
      if (list) { groups.delete(entry.target); batch.push.apply(batch, list); }
    });
    if (batch.length) reveal(batch, 0);
  }

  /* Bas de page atteint : on révèle ce qui reste visible */
  var ticking = false;
  function checkBottom() {
    ticking = false;
    if (w.innerHeight + w.scrollY < d.documentElement.scrollHeight - 4) return;
    var batch = [], vh = w.innerHeight;
    groups.forEach(function (list, trigger) {
      var r = trigger.getBoundingClientRect();
      if (r.top < vh && r.bottom > 0) {
        if (io) io.unobserve(trigger);
        groups.delete(trigger);
        batch.push.apply(batch, list);
      }
    });
    if (batch.length) reveal(batch, 0);
  }

  var started = false;
  function start(base) {
    if (started) return;
    started = true;
    headerAnims.forEach(function (a) { a.play(); track(a); });
    var contentBase = base + (internal ? 0 : 260);
    var vh = w.innerHeight, intro = [];
    if ('IntersectionObserver' in w) {
      io = new IntersectionObserver(onIntersect, { threshold: 0, rootMargin: '0px 0px -7% 0px' });
    }
    groups.forEach(function (list, trigger) {
      var r = trigger.getBoundingClientRect();
      if (!io || (r.bottom > 0 && r.top < vh)) {
        intro.push.apply(intro, list);
        groups.delete(trigger);
      } else io.observe(trigger);
    });
    reveal(intro, contentBase);
    w.addEventListener('scroll', function () {
      if (!ticking) { ticking = true; requestAnimationFrame(checkBottom); }
    }, { passive: true });
  }

  /* Démarrage : avec View Transition, on laisse l'ancienne page s'effacer */
  var painted = performance.getEntriesByType && performance.getEntriesByType('paint').length > 0;
  if ('onpagereveal' in w && (d.prerendering || !painted)) {
    w.addEventListener('pagereveal', function (e) { start(e.viewTransition ? 200 : 0); }, { once: true });
    if (!d.prerendering) setTimeout(function () { start(0); }, 400);
    else d.addEventListener('prerenderingchange', function () { setTimeout(function () { start(0); }, 200); }, { once: true });
  } else {
    start(0);
  }

  /* -- Accessibilité et robustesse ---------------------------------------- */
  function revealNow(el) {
    while (el && el !== d.body) {
      var u = byEl.get(el);
      if (u && !u.done) run(u, 0);
      el = el.parentElement;
    }
  }
  d.addEventListener('focusin', function (e) { revealNow(e.target); });

  function finishAll() {
    units.forEach(function (u) { if (u.hold) { u.hold.cancel(); u.hold = null; } u.done = true; });
    headerAnims.forEach(function (a) { a.cancel(); });
    live.forEach(function (a) { a.cancel(); });
    if (io) io.disconnect();
    groups.clear();
    counterValues.forEach(function (state, el) { el.textContent = state.target + state.suffix; });
    counterValues.clear();
  }
  w.addEventListener('beforeprint', finishAll);
  if (reduce.addEventListener) reduce.addEventListener('change', function (e) { if (e.matches) finishAll(); });
})();
