/* ==========================================================================
   מנוע האתר. מרנדר את כל הסקשנים מתוך window.CONTENT (content.js).
   כדי לשנות טקסט — לערוך את content.js, לא את הקובץ הזה.
   ========================================================================== */
(function () {
  'use strict';

  var C = window.CONTENT;
  var app = document.getElementById('app');

  /* ---------- עזרים קטנים ---------- */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function section(id, title, lead) {
    var s = el('section', 'section reveal');
    s.id = id;
    if (title) {
      var head = el('div', 'section__head');
      head.appendChild(el('h2', 'section__title', title));
      if (lead) head.appendChild(el('p', 'lead', lead));
      s.appendChild(head);
    }
    return s;
  }

  function quote(text) {
    var q = el('div', 'quote reveal');
    q.appendChild(el('p', null, text));
    return q;
  }

  /* ---------- שמי לילה + אבק פיות ---------- */
  function sky() {
    var canvas = document.getElementById('stars');
    var ctx = canvas.getContext('2d');
    var stars = [];
    var dust = [];
    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function resize() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      canvas.style.width = window.innerWidth + 'px';
      canvas.style.height = window.innerHeight + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      var count = Math.round((window.innerWidth * window.innerHeight) / 9000);
      stars = [];
      for (var i = 0; i < count; i++) {
        stars.push({
          x: Math.random() * window.innerWidth,
          y: Math.random() * window.innerHeight,
          r: Math.random() * 1.3 + 0.25,
          a: Math.random() * 0.6 + 0.2,
          tw: Math.random() * 0.02 + 0.004,
          dir: Math.random() > 0.5 ? 1 : -1,
        });
      }
    }

    /* שובל אבק פיות אחרי הסמן / האצבע */
    function trail(x, y) {
      if (reduced) return;
      for (var i = 0; i < 2; i++) {
        dust.push({
          x: x, y: y,
          vx: (Math.random() - 0.5) * 0.6,
          vy: Math.random() * 0.5 + 0.15,
          life: 1,
          r: Math.random() * 1.8 + 0.6,
        });
      }
      if (dust.length > 260) dust.splice(0, dust.length - 260);
    }

    function frame() {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      for (var i = 0; i < stars.length; i++) {
        var s = stars[i];
        if (!reduced) {
          s.a += s.tw * s.dir;
          if (s.a > 0.85 || s.a < 0.15) s.dir *= -1;
        }
        ctx.globalAlpha = s.a;
        ctx.fillStyle = '#fff8e6';
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      for (var j = dust.length - 1; j >= 0; j--) {
        var d = dust[j];
        d.x += d.vx;
        d.y += d.vy;
        d.life -= 0.016;
        if (d.life <= 0) { dust.splice(j, 1); continue; }
        ctx.globalAlpha = d.life * 0.9;
        ctx.fillStyle = '#f6c453';
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r * d.life, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.globalAlpha = 1;
      requestAnimationFrame(frame);
    }

    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('mousemove', function (e) { trail(e.clientX, e.clientY); });
    window.addEventListener('touchmove', function (e) {
      var t = e.touches[0];
      if (t) trail(t.clientX, t.clientY);
    }, { passive: true });
    requestAnimationFrame(frame);
  }

  /* ---------- HERO ---------- */
  function buildHero() {
    var h = el('header', 'hero');
    var inner = el('div', 'hero__inner');
    inner.appendChild(el('p', 'eyebrow', C.hero.eyebrow));

    var title = el('h1', 'hero__title', C.hero.title);
    title.appendChild(el('span', 'hero__name', C.her.name));
    inner.appendChild(title);

    inner.appendChild(el('p', 'hero__subtitle', C.hero.subtitle));
    h.appendChild(inner);
    h.appendChild(el('div', 'hero__hint', C.hero.scrollHint));
    return h;
  }

  /* ---------- ספירה לאחור ---------- */
  function buildCountdown() {
    var s = section('countdown', C.countdown.title);
    var wrap = el('div', 'countdown');
    var order = ['days', 'hours', 'minutes', 'seconds'];
    var cells = {};

    order.forEach(function (key) {
      var box = el('div', 'count');
      var num = el('div', 'count__num', '--');
      box.appendChild(num);
      box.appendChild(el('div', 'count__label', C.countdown.units[key]));
      wrap.appendChild(box);
      cells[key] = num;
    });

    var msg = el('div', 'countdown__msg');
    msg.hidden = true;
    s.appendChild(wrap);
    s.appendChild(msg);

    var target = new Date(C.event.startsAt).getTime();

    function tick() {
      var diff = target - Date.now();

      if (diff <= 0) {
        wrap.hidden = true;
        msg.hidden = false;
        // עד 4 שעות אחרי ההתחלה — "מתחיל עכשיו", אחר כך הודעת סיום.
        msg.textContent = diff > -4 * 3600e3 ? C.countdown.liveLabel : C.countdown.doneLabel;
        return;
      }

      var sec = Math.floor(diff / 1000);
      cells.days.textContent    = Math.floor(sec / 86400);
      cells.hours.textContent   = pad(Math.floor(sec / 3600) % 24);
      cells.minutes.textContent = pad(Math.floor(sec / 60) % 60);
      cells.seconds.textContent = pad(sec % 60);
    }

    function pad(n) { return n < 10 ? '0' + n : String(n); }

    tick();
    setInterval(tick, 1000);
    return s;
  }

  /* ---------- כרטיס ההזמנה ---------- */
  function buildInvite() {
    var s = section('invite', C.invite.title);
    var card = el('div', 'ticket');

    var top = el('div', 'ticket__top');
    top.appendChild(el('p', 'eyebrow', C.event.show));
    top.appendChild(el('p', 'lead', C.invite.lead));
    card.appendChild(top);

    var rows = el('div', 'ticket__rows');
    C.invite.rows.forEach(function (r) {
      var row = el('div', 'ticket__row');
      row.appendChild(el('div', 'ticket__label', r.label));
      row.appendChild(el('div', 'ticket__value', r.value));
      rows.appendChild(row);
    });
    card.appendChild(rows);

    if (C.invite.note) card.appendChild(el('div', 'ticket__note', C.invite.note));
    s.appendChild(card);
    return s;
  }

  /* ---------- ציר זמן ---------- */
  function buildTimeline() {
    var s = section('timeline', C.timeline.title);
    var list = el('div', 'timeline');

    C.timeline.items.forEach(function (item) {
      var row = el('div', 'tl');
      row.appendChild(el('div', 'tl__time', item.time));
      row.appendChild(el('h3', 'tl__title', item.title));
      if (item.text) row.appendChild(el('p', 'tl__text', item.text));
      list.appendChild(row);
    });

    s.appendChild(list);
    return s;
  }

  /* ---------- 27 דברים ---------- */
  function buildReasons() {
    var s = section('reasons', C.reasons.title, C.reasons.lead);
    var grid = el('div', 'reasons');

    for (var i = 0; i < C.her.age; i++) {
      (function (index) {
        var text = C.reasons.items[index];
        var card = el('button', 'reason');
        card.type = 'button';
        card.setAttribute('aria-label', 'פתק ' + (index + 1));

        var num = el('span', 'reason__num', String(index + 1));
        card.appendChild(num);

        card.addEventListener('click', function () {
          if (card.classList.contains('is-open')) {
            card.classList.remove('is-open', 'is-empty');
            card.innerHTML = '';
            card.appendChild(num);
            return;
          }
          card.classList.add('is-open');
          if (!text) card.classList.add('is-empty');
          card.innerHTML = '';
          card.appendChild(el('span', 'reason__text', text || C.reasons.placeholder));
        });

        grid.appendChild(card);
      })(i);
    }

    s.appendChild(grid);
    return s;
  }

  /* ---------- ציר הזמן של הזוגיות ---------- */
  function buildStory() {
    var s = section('story', C.story.title, C.story.lead);
    var list = el('div', 'story');

    C.story.items.forEach(function (item) {
      var row = el('article', 'story__item');
      row.appendChild(el('span', 'story__marker', '✦'));

      var body = el('div', 'story__body');
      if (item.date) body.appendChild(el('div', 'story__date', item.date));
      body.appendChild(el('h3', 'story__title', item.title));
      if (item.text) body.appendChild(el('p', 'story__text', item.text));
      row.appendChild(body);

      if (item.photo) {
        var img = el('img', 'story__photo');
        img.src = item.photo;
        img.alt = item.title;
        img.loading = 'lazy';
        row.appendChild(img);
      }

      list.appendChild(row);
    });

    s.appendChild(list);
    return s;
  }

  /* ---------- מוזיקת רקע ---------- */
  function buildMusic() {
    var m = C.music;
    if (!m || !m.src) return;

    var audio = document.createElement('audio');
    audio.src = m.src;
    audio.loop = true;
    audio.preload = 'auto';
    audio.volume = 0;
    document.body.appendChild(audio);

    var btn = el('button', 'music');
    btn.type = 'button';

    var bars = el('span', 'music__bars');
    for (var i = 0; i < 3; i++) bars.appendChild(el('i'));
    btn.appendChild(bars);

    var label = el('span', 'music__label', m.labelOff);
    btn.appendChild(label);
    document.body.appendChild(btn);

    /* אין קובץ מוזיקה — הכפתור פשוט לא מופיע */
    audio.addEventListener('error', function () { btn.remove(); });

    var target = typeof m.volume === 'number' ? m.volume : 0.35;
    var fader = null;

    function fade(to, done) {
      clearInterval(fader);
      fader = setInterval(function () {
        var step = to > audio.volume ? 0.02 : -0.04;
        var next = audio.volume + step;
        if ((step > 0 && next >= to) || (step < 0 && next <= to)) {
          audio.volume = to;
          clearInterval(fader);
          if (done) done();
          return;
        }
        audio.volume = next;
      }, 40);
    }

    function start() {
      return audio.play().then(function () {
        btn.classList.add('is-playing');
        label.textContent = m.labelOn;
        fade(target);
      });
    }

    function stop() {
      fade(0, function () { audio.pause(); });
      btn.classList.remove('is-playing');
      label.textContent = m.labelOff;
    }

    btn.addEventListener('click', function () {
      if (audio.paused) start().catch(function () {}); else stop();
    });

    /* דפדפנים חוסמים ניגון אוטומטי — מנסים שוב במגע הראשון בדף */
    function onFirstGesture() {
      start().then(cleanup).catch(function () {});
    }

    function cleanup() {
      ['pointerdown', 'keydown', 'touchstart'].forEach(function (ev) {
        window.removeEventListener(ev, onFirstGesture);
      });
    }

    start().then(cleanup).catch(function () {
      ['pointerdown', 'keydown', 'touchstart'].forEach(function (ev) {
        window.addEventListener(ev, onFirstGesture, { once: true });
      });
    });
  }

  /* ---------- גלריה ---------- */
  function buildGallery() {
    var s = section('gallery', C.gallery.title, C.gallery.lead);

    if (!C.gallery.items.length) {
      s.appendChild(el('div', 'empty', C.gallery.emptyHint));
      return s;
    }

    var grid = el('div', 'gallery');
    C.gallery.items.forEach(function (item) {
      var fig = el('figure', 'photo');
      var img = el('img');
      img.src = item.src;
      img.alt = item.caption || '';
      img.loading = 'lazy';
      fig.appendChild(img);
      if (item.caption) fig.appendChild(el('figcaption', 'photo__caption', item.caption));
      grid.appendChild(fig);
    });

    s.appendChild(grid);
    return s;
  }

  /* ---------- מכתב ---------- */
  function buildLetter() {
    var s = section('letter', C.letter.title);
    var body = el('div', 'letter');
    C.letter.paragraphs.forEach(function (p) { body.appendChild(el('p', null, p)); });
    body.appendChild(el('p', 'letter__sign', C.letter.signature));
    s.appendChild(body);
    return s;
  }

  /* ---------- סיום ---------- */
  function buildOutro() {
    var s = el('footer', 'outro reveal');
    var inner = el('div');
    inner.appendChild(el('h2', 'outro__title', C.outro.title));
    inner.appendChild(el('p', 'lead', C.outro.text));
    s.appendChild(inner);
    return s;
  }

  /* ---------- אנימציית כניסה בגלילה ---------- */
  function watchReveals() {
    var nodes = document.querySelectorAll('.reveal');

    if (!('IntersectionObserver' in window)) {
      nodes.forEach(function (n) { n.classList.add('is-in'); });
      return;
    }

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-in');
        io.unobserve(entry.target);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -8% 0px' });

    nodes.forEach(function (n) { io.observe(n); });
  }

  /* ---------- הרכבה ---------- */
  function build() {
    var q = C.quotes || [];

    app.appendChild(buildHero());
    app.appendChild(buildCountdown());
    app.appendChild(buildInvite());
    if (q[0]) app.appendChild(quote(q[0]));
    app.appendChild(buildTimeline());
    app.appendChild(buildStory());
    if (q[1]) app.appendChild(quote(q[1]));
    app.appendChild(buildReasons());
    app.appendChild(buildGallery());
    app.appendChild(buildLetter());
    if (q[2]) app.appendChild(quote(q[2]));
    app.appendChild(buildOutro());

    document.title = C.hero.title + ' · ' + C.her.name;
    sky();
    watchReveals();
    buildMusic();
  }

  build();
})();
