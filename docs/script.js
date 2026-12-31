/* ============================================================
   Chetan — New Year 2027 card  ·  script
   no libraries, no build step. sirf vanilla JS.
   ============================================================ */
(function () {
  "use strict";

  /* ----------------------------------------------------------
     0 · CONFIG  —  naam yahan badal do, poori site badal jayegi
     ---------------------------------------------------------- */
  const CONFIG = {
    name: "Chetan",
    year: "2027",
    newYear: "2027-01-01T00:00:00+05:30",
    photo: "assets/photo.jpg"
  };

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const pad = (n) => (n < 10 ? "0" + n : "" + n);
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };
  const buzz = (ms = 12) => { if (navigator.vibrate) { try { navigator.vibrate(ms); } catch (e) {} } };

  /* naam + saal inject */
  $$("[data-name]").forEach((el) => (el.textContent = CONFIG.name));
  $$("[data-year]").forEach((el) => (el.textContent = CONFIG.year));

  /* ----------------------------------------------------------
     1 · TOAST
     ---------------------------------------------------------- */
  const toastEl = $("#toast");
  let toastTimer;
  function toast(msg, ms = 2400) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("on"), ms);
  }

  /* ----------------------------------------------------------
     2 · SOUND  (sab synth hai — koi mp3 nahi)
     ---------------------------------------------------------- */
  const Sfx = (function () {
    let ctx = null, master = null, on = false;

    function ac() {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!ctx) {
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.22;
        master.connect(ctx.destination);
      }
      if (ctx.state === "suspended") ctx.resume();
      return ctx;
    }

    function tone(o) {
      if (!on) return;
      const c = ac(); if (!c) return;
      const t = c.currentTime + (o.delay || 0);
      const dur = o.dur || 0.18;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = o.type || "sine";
      osc.frequency.setValueAtTime(o.f, t);
      if (o.f2) osc.frequency.exponentialRampToValueAtTime(Math.max(30, o.f2), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.001, o.vol || 0.5), t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      let node = osc;
      if (o.filter) {
        const bp = c.createBiquadFilter();
        bp.type = "bandpass"; bp.frequency.value = o.filter; bp.Q.value = o.q || 5;
        node.connect(bp); node = bp;
      }
      node.connect(g); g.connect(master);
      osc.start(t); osc.stop(t + dur + 0.05);
    }

    return {
      get enabled() { return on; },
      enable(v) {
        on = v;
        if (on) { ac(); tone({ f: 660, type: "triangle", dur: 0.14, vol: 0.4 }); }
        const btn = $("#soundToggle");
        if (btn) {
          btn.setAttribute("aria-pressed", String(on));
          $(".st-icon", btn).textContent = on ? "🔊" : "🔈";
          $(".st-text", btn).textContent = on ? "sound on" : "sound off";
        }
      },
      pop() { tone({ f: 480, f2: 880, type: "triangle", dur: 0.12, vol: 0.35 }); tone({ f: 1200, dur: 0.08, vol: 0.14, delay: 0.03 }); },
      chime() {
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
          tone({ f, type: "sine", dur: 0.5, vol: 0.22, delay: i * 0.075 }));
      },
      sparkle() { [1400, 1800, 2400].forEach((f, i) => tone({ f, type: "sine", dur: 0.14, vol: 0.1, delay: i * 0.05 })); },
      bad() { tone({ f: 220, f2: 120, type: "sawtooth", dur: 0.22, vol: 0.18, filter: 700, q: 2 }); },
      meow() {
        if (!on) return;
        const c = ac(); if (!c) return;
        const t = c.currentTime;
        const osc = c.createOscillator(), g = c.createGain(), bp = c.createBiquadFilter();
        bp.type = "bandpass"; bp.frequency.value = 1000; bp.Q.value = 5;
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(430, t);
        osc.frequency.linearRampToValueAtTime(760, t + 0.13);
        osc.frequency.linearRampToValueAtTime(500, t + 0.4);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.42, t + 0.06);
        g.gain.linearRampToValueAtTime(0.0001, t + 0.44);
        osc.connect(bp); bp.connect(g); g.connect(master);
        osc.start(t); osc.stop(t + 0.5);
      },
      boom() {
        if (!on) return;
        tone({ f: 160, f2: 40, type: "sine", dur: 0.55, vol: 0.3 });
        tone({ f: 90, f2: 30, type: "square", dur: 0.4, vol: 0.12, delay: 0.02, filter: 300, q: 1 });
      },
      whoosh() { tone({ f: 900, f2: 180, type: "sine", dur: 0.45, vol: 0.16 }); }
    };
  })();

  $("#soundToggle")?.addEventListener("click", () => {
    const next = !Sfx.enabled;
    Sfx.enable(next);
    toast(next ? "Sound on 🔊 headphones lagao" : "Sound off 🔈");
  });

  /* ----------------------------------------------------------
     3 · FX CANVAS  (confetti + fireworks)
     ---------------------------------------------------------- */
  const FX = (function () {
    const cv = $("#fx");
    if (!cv) return { confetti() {}, firework() {}, show() {}, sparkle() {} };
    const ctx = cv.getContext("2d");
    let parts = [], raf = null, W = 0, H = 0;
    const COLORS = ["#ffd479", "#ff9ec7", "#9ff5d5", "#c9a7ff", "#fff6dc", "#ffb347"];

    function resize() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      W = window.innerWidth; H = window.innerHeight;
      cv.width = Math.floor(W * dpr); cv.height = Math.floor(H * dpr);
      cv.style.width = W + "px"; cv.style.height = H + "px";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();
    window.addEventListener("resize", resize);

    function loop() {
      ctx.clearRect(0, 0, W, H);
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.vy += p.g;
        p.vx *= p.drag; p.vy *= p.drag;
        p.x += p.vx; p.y += p.vy;
        p.life -= 1;
        const a = Math.max(0, p.life / p.max);
        ctx.globalAlpha = a;
        ctx.fillStyle = p.color;
        if (p.shape === "rect") {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate((p.rot += p.spin));
          ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
          ctx.restore();
        } else {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (0.4 + a * 0.6), 0, Math.PI * 2);
          ctx.fill();
        }
        if (p.life <= 0 || p.y > H + 60) parts.splice(i, 1);
      }
      ctx.globalAlpha = 1;
      if (parts.length) raf = requestAnimationFrame(loop);
      else { raf = null; ctx.clearRect(0, 0, W, H); }
    }
    function kick() { if (!raf) raf = requestAnimationFrame(loop); }

    function confetti(x, y, count = 50, spread = 7) {
      const cx = x == null ? W / 2 : x;
      const cy = y == null ? H * 0.35 : y;
      for (let i = 0; i < count; i++) {
        const ang = rand(-Math.PI, Math.PI);
        const sp = rand(2, spread);
        parts.push({
          x: cx, y: cy,
          vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - rand(1, 4),
          g: rand(0.06, 0.16), drag: 0.985,
          size: rand(5, 11), color: pick(COLORS),
          rot: rand(0, 6), spin: rand(-0.3, 0.3),
          life: rand(60, 130), max: 130, shape: Math.random() < 0.55 ? "rect" : "dot"
        });
      }
      kick();
    }

    function firework(x, y) {
      const color = pick(COLORS);
      const n = 54;
      for (let i = 0; i < n; i++) {
        const ang = (i / n) * Math.PI * 2 + rand(-0.05, 0.05);
        const sp = rand(1.5, 6.2);
        parts.push({
          x, y,
          vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp,
          g: 0.045, drag: 0.972,
          size: rand(2, 4.4), color: Math.random() < 0.4 ? "#fff6dc" : color,
          life: rand(50, 95), max: 95, shape: "dot"
        });
      }
      kick();
    }

    function sparkle(x, y, n = 10) {
      for (let i = 0; i < n; i++) {
        const ang = rand(-Math.PI, Math.PI), sp = rand(0.6, 3);
        parts.push({
          x, y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 1,
          g: 0.03, drag: 0.96, size: rand(2, 4.5),
          color: pick(["#ff9ec7", "#ffd479", "#fff"]),
          life: rand(24, 46), max: 46, shape: "dot"
        });
      }
      kick();
    }

    function show(times = 6) {
      for (let i = 0; i < times; i++) {
        setTimeout(() => {
          firework(rand(W * 0.12, W * 0.88), rand(H * 0.12, H * 0.5));
          Sfx.boom();
        }, i * 320);
      }
    }

    return { confetti, firework, sparkle, show, get size() { return { W, H }; } };
  })();

  /* ----------------------------------------------------------
     4 · STARS
     ---------------------------------------------------------- */
  (function stars() {
    const box = $("#stars");
    if (!box) return;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < 90; i++) {
      const s = document.createElement("span");
      s.className = "star" + (Math.random() < 0.12 ? " big" : "");
      s.style.left = rand(0, 100).toFixed(2) + "%";
      s.style.top = rand(0, 100).toFixed(2) + "%";
      s.style.animationDelay = rand(0, 4).toFixed(2) + "s";
      s.style.opacity = rand(0.25, 0.95).toFixed(2);
      frag.appendChild(s);
    }
    box.appendChild(frag);
  })();

  /* ----------------------------------------------------------
     5 · REVEAL ON SCROLL
     ---------------------------------------------------------- */
  (function reveals() {
    const items = $$(".reveal");
    if (!("IntersectionObserver" in window)) { items.forEach((el) => el.classList.add("in")); return; }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -8% 0px" });
    items.forEach((el, i) => { el.style.transitionDelay = Math.min(i * 40, 240) + "ms"; io.observe(el); });
  })();

  /* ----------------------------------------------------------
     6 · COUNTDOWN
     ---------------------------------------------------------- */
  (function countdown() {
    const target = new Date(CONFIG.newYear).getTime();
    const D = $("#cdD"), H = $("#cdH"), M = $("#cdM"), S = $("#cdS"), note = $("#cdNote");
    let celebrated = false;

    function tick() {
      const diff = target - Date.now();
      if (diff <= 0) {
        [D, H, M, S].forEach((el) => el && (el.textContent = "00"));
        if (note) { note.textContent = "Happy New Year " + CONFIG.year + "! 🎉"; note.classList.add("party"); }
        if (!celebrated) {
          celebrated = true;
          FX.show(8);
          setTimeout(() => Sfx.chime(), 300);
        }
        return;
      }
      const s = Math.floor(diff / 1000);
      if (D) D.textContent = pad(Math.floor(s / 86400));
      if (H) H.textContent = pad(Math.floor((s % 86400) / 3600));
      if (M) M.textContent = pad(Math.floor((s % 3600) / 60));
      if (S) S.textContent = pad(s % 60);
    }
    tick();
    setInterval(tick, 500);
  })();

  /* ----------------------------------------------------------
     7 · SCRAPBOOK DECK
     ---------------------------------------------------------- */
  const Deck = (function () {
    const track = $("#deckTrack");
    if (!track) return { goTo() {} };
    const sheets = $$(".sheet", track);
    const dotsBox = $("#dots");
    const prev = $("#deckPrev"), next = $("#deckNext");
    let index = 0, lock = false;

    sheets.forEach((s, i) => {
      const b = document.createElement("button");
      b.className = "dot" + (i === 0 ? " on" : "");
      b.type = "button";
      b.setAttribute("aria-label", "Page " + (i + 1));
      b.addEventListener("click", () => goTo(i));
      dotsBox && dotsBox.appendChild(b);
    });
    const dots = dotsBox ? $$(".dot", dotsBox) : [];

    function sync() {
      const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
      index = Math.max(0, Math.min(sheets.length - 1, i));
      dots.forEach((d, k) => d.classList.toggle("on", k === index));
      if (prev) prev.disabled = index === 0;
      if (next) next.disabled = index === sheets.length - 1;
    }

    function goTo(i, silent) {
      index = Math.max(0, Math.min(sheets.length - 1, i));
      const target = sheets[index];
      track.scrollTo({ left: target.offsetLeft - sheets[0].offsetLeft, behavior: silent ? "auto" : "smooth" });
      dots.forEach((d, k) => d.classList.toggle("on", k === index));
      if (prev) prev.disabled = index === 0;
      if (next) next.disabled = index === sheets.length - 1;
      if (!silent) Sfx.whoosh();
    }

    let scrollTimer;
    track.addEventListener("scroll", () => {
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(sync, 90);
    }, { passive: true });

    prev && prev.addEventListener("click", () => goTo(index - 1));
    next && next.addEventListener("click", () => goTo(index + 1));

    window.addEventListener("keydown", (e) => {
      const r = track.getBoundingClientRect();
      const visible = r.top < window.innerHeight * 0.72 && r.bottom > window.innerHeight * 0.28;
      if (!visible) return;
      if (e.key === "ArrowRight") { e.preventDefault(); goTo(index + 1); }
      if (e.key === "ArrowLeft") { e.preventDefault(); goTo(index - 1); }
    });

    sync();
    return { goTo: (i) => goTo(i) };
  })();

  /* polaroid photo (agar assets/photo.jpg na ho to doodle) */
  (function photo() {
    const frame = $("#polaroidFrame");
    if (!frame) return;
    const img = new Image();
    img.alt = CONFIG.name;
    img.loading = "lazy";
    img.onload = () => { frame.innerHTML = ""; frame.appendChild(img); };
    img.onerror = () => {};
    img.src = CONFIG.photo;
  })();

  /* ----------------------------------------------------------
     8 · CAT CORNER
     ---------------------------------------------------------- */
  (function cats() {
    const grid = $("#catGrid");
    if (!grid) return;
    const countEl = $("#petCount"), note = $("#petNote");
    const lines = [
      "Mochi purr kar rahi hai… 🐾",
      "Biscuit ne tumhari Maggi dekh li 👀",
      "Kaali boli: Mrrrow. Matlab pyaar.",
      "Masala thoda teekha ho gaya 😼",
      "Doodh ne aankhein band kar li 😻",
      "Sabzi naam se naraz hai, par tumse nahi 🐾",
      "Ye billiyan officially tumhari ho gayi 🐈",
      "Purr-o-meter: 100% 😌"
    ];
    let n = 0;
    grid.addEventListener("click", (e) => {
      const card = e.target.closest(".cat-card");
      if (!card) return;
      n++;
      countEl.textContent = n;
      card.classList.remove("petted");
      void card.offsetWidth;
      card.classList.add("petted");
      const r = card.getBoundingClientRect();
      FX.sparkle(r.left + r.width / 2, r.top + r.height / 2, 14);
      Sfx.meow();
      buzz(10);
      note.textContent = pick(lines);
      if (n % 20 === 0) { FX.confetti(r.left + r.width / 2, r.top, 40); toast("20 pets! Chetan, ab to cat adopt karna padega 🐈"); }
    });
  })();

  /* ----------------------------------------------------------
     9 · BUCKET LIST
     ---------------------------------------------------------- */
  (function bucket() {
    const list = $("#bucket");
    if (!list) return;
    const boxes = $$('input[type="checkbox"]', list);
    const bar = $("#bucketBar"), note = $("#bucketNote");
    const KEY = "chetan_ny27_bucket";
    const saved = store.get(KEY, []);
    if (Array.isArray(saved)) boxes.forEach((b, i) => (b.checked = !!saved[i]));

    function update(play) {
      const done = boxes.filter((b) => b.checked).length;
      if (bar) bar.style.width = (done / boxes.length) * 100 + "%";
      if (note) {
        const msg = done === boxes.length
          ? "Poora list done! " + CONFIG.year + " tumhara hai 🎉"
          : done + " / " + boxes.length + " done — chalo shuru karein.";
        note.textContent = msg;
      }
      store.set(KEY, boxes.map((b) => b.checked));
      if (play) {
        if (done === boxes.length) { FX.confetti(window.innerWidth / 2, window.innerHeight * 0.4, 70); Sfx.chime(); }
        else { Sfx.pop(); buzz(8); }
      }
    }
    list.addEventListener("change", () => update(true));
    update(false);
  })();

  /* ----------------------------------------------------------
     10 · TABS
     ---------------------------------------------------------- */
  (function tabs() {
    const tabs = $$(".tab");
    const panels = { maggi: $("#panel-maggi"), cake: $("#panel-cake"), cat: $("#panel-cat") };
    function open(name) {
      tabs.forEach((t) => {
        const on = t.dataset.tab === name;
        t.classList.toggle("active", on);
        t.setAttribute("aria-selected", String(on));
      });
      Object.keys(panels).forEach((k) => {
        if (panels[k]) panels[k].classList.toggle("active", k === name);
      });
      Sfx.pop();
    }
    tabs.forEach((t) => t.addEventListener("click", () => open(t.dataset.tab)));
    $$("[data-jump]").forEach((btn) => {
      btn.addEventListener("click", () => {
        open(btn.dataset.jump);
        $("#arcade")?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
  })();

  /* ----------------------------------------------------------
     11 · MAGGI STUDIO
     ---------------------------------------------------------- */
  (function maggi() {
    const steps = $("#maggiSteps");
    if (!steps) return;
    const flame = $("#flame"), water = $("#water"), noodles = $("#noodles"),
      steam = $("#steam"), timerPill = $("#maggiTimer"), msg = $("#maggiMsg"),
      resetBtn = $("#maggiReset");
    const ORDER = ["stove", "water", "maggi", "masala", "stir", "serve"];
    const LABEL = {
      stove: "pehle stove on karo 🔥",
      water: "ab paani daalo 💧",
      maggi: "Maggi todo 🍜",
      masala: "tastemaker daalo 🧂",
      stir: "ab chalao 2 min 🥄",
      serve: "plate mein serve karo 🍽️"
    };
    let step = 0, timer = null, boiling = false;

    function say(text, cls) {
      msg.textContent = text;
      msg.className = "game-msg" + (cls ? " " + cls : "");
    }
    function markDone(id) {
      const b = $('.step[data-step="' + id + '"]', steps);
      if (b) b.classList.add("done");
    }
    function pulse(id) {
      const b = $('.step[data-step="' + id + '"]', steps);
      if (!b) return;
      b.classList.remove("pulse"); void b.offsetWidth; b.classList.add("pulse");
    }

    function doStep(id) {
      const expect = ORDER[step];
      const btn = $('.step[data-step="' + id + '"]', steps);

      if (!expect) { say("Maggi ready hai — Serve daba do 🍽️", "good"); return; }
      if (id !== expect) {
        Sfx.bad(); buzz(30);
        if (btn) { btn.classList.remove("shake"); void btn.offsetWidth; btn.classList.add("shake"); }
        say("Arre nahi! " + LABEL[expect], "bad");
        pulse(expect);
        return;
      }

      /* sahi step */
      Sfx.pop(); buzz(10);

      if (id === "stove") {
        flame.classList.add("on");
        say("Stove on 🔥 — ab paani daalo.");
        markDone(id); step++;
      } else if (id === "water") {
        water.style.height = "58%";
        setTimeout(() => { water.classList.add("boil"); boiling = true; }, 500);
        say("Paani garam ho raha hai… 💧");
        markDone(id); step++;
      } else if (id === "maggi") {
        noodles.classList.add("on");
        say("Maggi andar! Thoda tod ke daalna tha 😄");
        markDone(id); step++;
      } else if (id === "masala") {
        noodles.classList.add("masala");
        say("Tastemaker + extra mirch 🧂 (non-negotiable)");
        markDone(id); step++;
      } else if (id === "stir") {
        steam.classList.add("on");
        markDone(id); step++;
        startTimer();
      } else if (id === "serve") {
        steam.classList.remove("on");
        flame.classList.remove("on");
        markDone(id); step++;
        say("Maggi ready! 🍜 10/10, Chetan-approved.", "good");
        FX.confetti(window.innerWidth / 2, window.innerHeight * 0.42, 70);
        Sfx.chime();
        toast("Maggi ban gayi 🍜 ab cake kaato!");
      }
    }

    /* 2 min ko fast-forward: 120 "maggi-seconds" @ 12 per 100ms = 10s */
    function startTimer() {
      let left = 120;
      clearInterval(timer);
      say("Chalao chalao… sirf 2 minute! 🥄");
      timer = setInterval(() => {
        left -= 12;
        if (left < 0) left = 0;
        const mm = Math.floor(left / 60), ss = left % 60;
        timerPill.textContent = "timer: " + mm + ":" + pad(ss);
        if (left === 0) {
          clearInterval(timer);
          timer = null;
          timerPill.textContent = "timer: done ✓";
          say("Ho gayi! Ab plate mein nikaalo 🍽️", "good");
          Sfx.sparkle();
          pulse("serve");
        }
      }, 100);
      timerPill.textContent = "timer: 2:00";
    }

    steps.addEventListener("click", (e) => {
      const btn = e.target.closest(".step");
      if (!btn) return;
      if (btn.classList.contains("done")) return;
      if (btn.dataset.step === "serve" && timer) { say("Ruk ja! Abhi 2 minute poore nahi hue 🥄", "bad"); return; }
      doStep(btn.dataset.step);
    });

    resetBtn && resetBtn.addEventListener("click", () => {
      clearInterval(timer); timer = null;
      step = 0;
      flame.classList.remove("on");
      water.style.height = "0"; water.classList.remove("boil"); boiling = false;
      noodles.classList.remove("on", "masala");
      steam.classList.remove("on");
      timerPill.textContent = "timer: --";
      $$(".step", steps).forEach((b) => b.classList.remove("done", "pulse", "shake"));
      say("Ready? Stove se shuru karo.");
      Sfx.pop();
    });

    return { boiling: () => boiling };
  })();

  /* ----------------------------------------------------------
     12 · CAKE
     ---------------------------------------------------------- */
  (function cake() {
    const blowBtn = $("#blowBtn");
    if (!blowBtn) return;
    const candles = $$(".candle");
    const fill = $("#blowFill"), cutBtn = $("#cutBtn"), msg = $("#cakeMsg"), slice = $("#slice");
    let level = 0, holding = false, raf = null, out = 0;

    function loop() {
      if (holding) level = Math.min(100, level + 1.6);
      else level = Math.max(0, level - 1.1);
      fill.style.width = level + "%";
      if (level >= 100 && out < candles.length) blowOne();
      if (level <= 0 && !holding) { raf = null; fill.style.width = "0%"; return; }
      raf = requestAnimationFrame(loop);
    }
    function start() {
      if (out >= candles.length) return;
      holding = true;
      blowBtn.textContent = "phoonk rahe ho… 🌬️";
      Sfx.whoosh();
      if (!raf) raf = requestAnimationFrame(loop);
    }
    function stop() {
      holding = false;
      blowBtn.textContent = "Blow karo 🌬️ (hold)";
    }
    function blowOne() {
      const c = candles[out];
      if (!c) return;
      c.classList.add("out");
      out++;
      Sfx.pop(); buzz(18);
      const r = c.getBoundingClientRect();
      FX.sparkle(r.left + r.width / 2, r.top, 8);
      if (out === candles.length) {
        stop();
        msg.textContent = "Saari candles bujh gayi! Ab cake kaato 🔪";
        msg.className = "game-msg good";
        cutBtn.disabled = false;
        blowBtn.disabled = true;
        fill.style.width = "100%";
        Sfx.chime();
        level = 0; holding = false;
        FX.confetti(window.innerWidth / 2, window.innerHeight * 0.4, 60);
      } else {
        msg.textContent = out + "/3 candles bujhi… aur zor se!";
        msg.className = "game-msg";
      }
    }

    ["pointerdown", "touchstart"].forEach((ev) =>
      blowBtn.addEventListener(ev, (e) => { e.preventDefault(); start(); }, { passive: false }));
    ["pointerup", "pointerleave", "pointercancel", "touchend", "blur"].forEach((ev) =>
      blowBtn.addEventListener(ev, stop));

    cutBtn.addEventListener("click", () => {
      slice.classList.add("on");
      cutBtn.disabled = true;
      msg.textContent = "Cake cut! 🍰 Pehla slice tumhara, " + CONFIG.name + ".";
      msg.className = "game-msg good";
      FX.confetti(window.innerWidth / 2, window.innerHeight * 0.45, 90, 9);
      Sfx.chime(); buzz(20);
      toast("Happy New Year " + CONFIG.year + "! 🎂");
    });
  })();

  /* ----------------------------------------------------------
     13 · CATCH THE CAT
     ---------------------------------------------------------- */
  (function catchCat() {
    const field = $("#playfield");
    if (!field) return;
    const startBtn = $("#catStart"), scoreEl = $("#catScore"), bestEl = $("#catBest"),
      timeEl = $("#catTime"), msg = $("#catMsg"), pfStart = $("#pfStart");
    const KEY = "chetan_ny27_best";
    let score = 0, time = 20, playing = false, tick = null, spawnT = null, cleanups = [];
    let best = store.get(KEY, 0);
    if (bestEl) bestEl.textContent = best;

    function cleanup() {
      cleanups.forEach((t) => clearTimeout(t));
      cleanups = [];
      $$(".sprite", field).forEach((s) => s.remove());
    }

    function spawn() {
      if (!playing) return;
      const isCuke = Math.random() < 0.22;
      const el = document.createElement("button");
      el.type = "button";
      el.className = "sprite";
      el.textContent = isCuke ? "🥒" : pick(["🐱", "🐈", "🐈‍⬛", "😻", "🐾"]);
      el.style.left = rand(12, 88) + "%";
      el.style.top = rand(16, 84) + "%";
      el.setAttribute("aria-label", isCuke ? "cucumber" : "cat");
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!playing || el.dataset.hit) return;
        el.dataset.hit = "1";
        if (isCuke) {
          score = Math.max(0, score - 1);
          Sfx.bad();
          msg.textContent = "Cucumber! Billi daar gayi 🥒 (-1)";
          msg.className = "game-msg bad";
        } else {
          score++;
          Sfx.meow();
          msg.textContent = pick(["nice catch! 🐾", "+1 — billi khush hai", "purr-fect!", "ek aur mila 🐈"]);
          msg.className = "game-msg good";
        }
        buzz(10);
        const r = el.getBoundingClientRect();
        FX.sparkle(r.left + r.width / 2, r.top + r.height / 2, 8);
        scoreEl.textContent = score;
        el.classList.add("gone");
        setTimeout(() => el.remove(), 260);
      });
      field.appendChild(el);
      cleanups.push(setTimeout(() => { if (el.parentNode) el.remove(); }, 1500));

      const gap = Math.max(320, 780 - (20 - time) * 24);
      spawnT = setTimeout(spawn, gap);
    }

    function end() {
      playing = false;
      clearInterval(tick); clearTimeout(spawnT);
      cleanup();
      if (score > best) {
        best = score;
        store.set(KEY, best);
        bestEl.textContent = best;
        toast("Naya best score: " + best + " 🏆");
        FX.confetti(window.innerWidth / 2, window.innerHeight * 0.4, 80);
        Sfx.chime();
      }
      msg.textContent = score >= 15 ? "Chetan, tum to cat-whisperer ho 🐈‍⬛ " + score + " cats!"
        : score >= 8 ? "Solid! " + score + " cats pakdi 🐾"
          : "Bas " + score + "? Billiyan bhaag gayi 😹 phir se try karo.";
      msg.className = "game-msg";
      if (pfStart) { pfStart.style.display = "grid"; pfStart.textContent = "Score: " + score + " — phir se khelo?"; }
      startBtn.disabled = false;
      startBtn.textContent = "Start 🐾";
    }

    startBtn.addEventListener("click", () => {
      if (playing) return;
      cleanup();
      score = 0; time = 20; playing = true;
      scoreEl.textContent = "0"; timeEl.textContent = "20";
      if (pfStart) pfStart.style.display = "none";
      startBtn.disabled = true;
      startBtn.textContent = "khel rahe ho…";
      msg.textContent = "Cats ko pakdo! 🐾";
      msg.className = "game-msg";
      Sfx.pop();
      spawn();
      tick = setInterval(() => {
        time--;
        timeEl.textContent = Math.max(0, time);
        if (time <= 0) end();
      }, 1000);
    });
  })();

  /* ----------------------------------------------------------
     14 · COMPLIMENT MACHINE
     ---------------------------------------------------------- */
  (function compliment() {
    const btn = $("#compBtn"), line = $("#compLine");
    if (!btn || !line) return;
    const LINES = [
      "Tumhari smile free WiFi jaisi hai — sab connect ho jaate hain.",
      "Tum ho to Maggi ka swaad double ho jaata hai.",
      "Cats bhi jaanti hain — tum safe ho.",
      "Tumhara patience ek legend hai. Seriously.",
      "Tum roti bhi bana lo to Michelin star mil jaaye.",
      "Duniya ko tum jaisa ek insaan aur chahiye. Bas ek, extra nahi.",
      "Tumhare jokes 3/10, par tumhari hansi 11/10.",
      "Tum stress mein bhi aesthetic lagte ho.",
      "Aaj ka best decision: tumse baat karna.",
      "Tum ho, isliye " + CONFIG.year + " already better lag raha hai.",
      "Tumhari neend ka timing kharab hai, par sapne acche hain.",
      "Ek cat, ek plate Maggi, aur tum — perfect evening.",
      "Tum bilkul Maggi ho: simple, sasta, aur sabki favourite.",
      "Cake tumhare naam ka, calories meri tension.",
      "Tumhare paas jo bhi hai, tum usse zyada ho.",
      "Sirf tum hi ho jo meri 2 baje wali Maggi ke liye jaagte ho."
    ];
    let last = -1;
    btn.addEventListener("click", () => {
      let i = Math.floor(Math.random() * LINES.length);
      if (i === last) i = (i + 1) % LINES.length;
      last = i;
      line.classList.remove("in");
      void line.offsetWidth;
      line.textContent = LINES[i];
      line.classList.add("in");
      Sfx.sparkle();
      buzz(8);
    });
  })();

  /* ----------------------------------------------------------
     15 · COVER + FINALE
     ---------------------------------------------------------- */
  $("#openCard")?.addEventListener("click", () => {
    Sfx.chime();
    FX.confetti(window.innerWidth / 2, window.innerHeight * 0.55, 80);
    $("#book")?.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  $("#fireworksBtn")?.addEventListener("click", () => {
    FX.show(7);
    Sfx.chime();
    toast("Happy New Year " + CONFIG.year + "! 🎆");
  });

  $("#shareBtn")?.addEventListener("click", async () => {
    const data = {
      title: "Happy New Year " + CONFIG.year + " 🐾",
      text: CONFIG.name + " ke liye ek chhoti si New Year card — cats, Maggi aur cake ke saath 🍜🎂",
      url: location.href
    };
    try {
      if (navigator.share) { await navigator.share(data); return; }
      throw new Error("no share");
    } catch (e) {
      try {
        await navigator.clipboard.writeText(data.text + " " + data.url);
        toast("Link copy ho gaya 📋 ab bhej do!");
      } catch (err) {
        toast("Link copy karo: " + location.href, 5000);
      }
    }
  });

  /* pehle tap pe audio unlock + halka confetti (sirf ek baar) */
  let firstTap = false;
  document.addEventListener("pointerdown", () => {
    if (firstTap) return;
    firstTap = true;
    if (!Sfx.enabled) return;
    Sfx.pop();
  }, { once: false });

  /* chhoti si welcome sparkle */
  setTimeout(() => FX.sparkle(window.innerWidth / 2, window.innerHeight * 0.28, 18), 700);
})();
