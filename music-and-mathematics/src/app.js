(() => {
  "use strict";

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const SVG_NS = "http://www.w3.org/2000/svg";

  const store = {
    get(key, fallback) {
      try {
        const raw = window.localStorage.getItem(key);
        return raw === null ? fallback : JSON.parse(raw);
      } catch (error) {
        return fallback;
      }
    },
    set(key, value) {
      try {
        window.localStorage.setItem(key, JSON.stringify(value));
      } catch (error) {
        /* localStorage is optional */
      }
    }
  };

  const PC_LABEL = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];
  const PC_SHARP = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];

  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const mod = (value, n) => ((value % n) + n) % n;
  const signed = (value) => (value > 0 ? `+${value}` : value < 0 ? `−${Math.abs(value)}` : "0");
  const midiToFreq = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
  const pcToFreq = (pc, octave = 4) => midiToFreq(12 * (octave + 1) + mod(pc, 12));

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function highlight(text, query) {
    const safe = escapeHtml(text);
    const q = query.trim();
    if (!q) return safe;
    try {
      return safe.replace(new RegExp(escapeRegExp(q), "gi"), (match) => `<mark>${match}</mark>`);
    } catch (error) {
      return safe;
    }
  }

  function nearestPitch(frequency) {
    const midi = 69 + 12 * Math.log2(frequency / 440);
    const nearest = Math.round(midi);
    const cents = Math.round((midi - nearest) * 100);
    const name = PC_SHARP[mod(nearest, 12)];
    const octave = Math.floor(nearest / 12) - 1;
    return { name: `${name}${octave}`, cents, midi: nearest };
  }

  function chordPcs(root, quality) {
    const intervals = quality === "major" ? [0, 4, 7] : [0, 3, 7];
    return intervals.map((interval) => mod(root + interval, 12));
  }

  const AudioKit = {
    ctx: null,
    master: null,
    ensure() {
      if (!this.ctx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        this.ctx = new Ctx();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.36;
        this.master.connect(this.ctx.destination);
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    },
    tone(frequency, duration = 0.45, options = {}) {
      const ctx = this.ensure();
      if (!ctx) return;
      const {
        type = "sine",
        gain = 0.2,
        when = 0,
        attack = 0.012,
        release = 0.1
      } = options;
      const start = ctx.currentTime + when;
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(20, frequency), start);
      amp.gain.setValueAtTime(0.0001, start);
      amp.gain.linearRampToValueAtTime(gain, start + attack);
      amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(amp);
      amp.connect(this.master);
      osc.start(start);
      osc.stop(start + duration + release);
    },
    chord(frequencies, duration = 1.1, options = {}) {
      frequencies.forEach((frequency, index) => {
        this.tone(frequency, duration, {
          ...options,
          gain: options.gain || 0.1,
          when: (options.when || 0) + index * 0.018
        });
      });
    },
    sequence(frequencies, gap = 0.18, options = {}) {
      frequencies.forEach((frequency, index) => {
        this.tone(frequency, options.duration || gap * 0.8, {
          ...options,
          when: (options.when || 0) + index * gap,
          gain: options.gain || 0.16
        });
      });
    }
  };

  function svgEl(tag, attributes = {}, parent = null) {
    const element = document.createElementNS(SVG_NS, tag);
    Object.entries(attributes).forEach(([key, value]) => {
      if (value !== null && value !== undefined) element.setAttribute(key, value);
    });
    if (parent) parent.appendChild(element);
    return element;
  }

  function initNavigation() {
    const body = document.body;
    const menuToggle = $("#menuToggle");
    const sidebar = $("#sidebar");
    const scrim = $("#sidebarScrim");
    const sidebarLinks = $$(".toc-link");
    const chapters = ["ch1", "ch2", "ch3", "ch4", "ch5", "ch6", "ch7", "ch8", "ch9"];
    const learned = new Set(store.get("mm-learned-chapters", []).filter((id) => chapters.includes(id)));
    const progressRing = $("#progressRing");
    const progressValue = $("#progressValue");
    const progressDetail = $("#progressDetail");
    const toTop = $("#toTop");
    let lastFocused = null;

    const setSidebar = (open) => {
      body.classList.toggle("sidebar-open", open);
      if (menuToggle) {
        menuToggle.setAttribute("aria-expanded", String(open));
        menuToggle.setAttribute("aria-label", open ? "关闭目录" : "打开目录");
      }
      if (open) {
        lastFocused = document.activeElement;
        window.setTimeout(() => {
          const first = $(".toc-link", sidebar);
          if (first) first.focus({ preventScroll: true });
        }, 100);
      } else if (lastFocused && typeof lastFocused.focus === "function") {
        lastFocused.focus({ preventScroll: true });
      }
    };

    if (menuToggle) {
      menuToggle.addEventListener("click", () => {
        setSidebar(!body.classList.contains("sidebar-open"));
      });
    }
    if (scrim) {
      scrim.addEventListener("click", () => setSidebar(false));
    }
    if (sidebar) {
      sidebar.addEventListener("click", (event) => {
        if (event.target.closest(".toc-link")) setSidebar(false);
      });
    }
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && body.classList.contains("sidebar-open")) {
        setSidebar(false);
      }
    });
    window.addEventListener("resize", () => {
      if (window.innerWidth > 920 && body.classList.contains("sidebar-open")) {
        body.classList.remove("sidebar-open");
        if (menuToggle) {
          menuToggle.setAttribute("aria-expanded", "false");
          menuToggle.setAttribute("aria-label", "打开目录");
        }
      }
    });

    const paintProgress = () => {
      const count = learned.size;
      if (progressRing) progressRing.style.setProperty("--progress", `${(count / chapters.length) * 100}%`);
      if (progressValue) progressValue.textContent = `${count}/9`;
      if (progressDetail) progressDetail.textContent = `已学 ${count} / 9 章`;
      chapters.forEach((id) => {
        const link = sidebarLinks.find((item) => item.getAttribute("href") === `#${id}`);
        if (link) link.classList.toggle("is-done", learned.has(id));
        const button = document.querySelector(`[data-mark="${id}"]`);
        if (button) {
          const done = learned.has(id);
          button.classList.toggle("is-done", done);
          button.setAttribute("aria-pressed", String(done));
          button.textContent = done ? "已学完 ✓" : "标记为已学";
        }
      });
    };

    document.addEventListener("click", (event) => {
      const button = event.target.closest("[data-mark]");
      if (!button) return;
      const id = button.getAttribute("data-mark");
      if (!chapters.includes(id)) return;
      if (learned.has(id)) {
        learned.delete(id);
      } else {
        learned.add(id);
      }
      store.set("mm-learned-chapters", [...learned]);
      paintProgress();
    });
    paintProgress();

    const sections = sidebarLinks
      .map((link) => {
        const id = (link.getAttribute("href") || "").replace("#", "");
        const element = document.getElementById(id);
        return element ? { id, element, link } : null;
      })
      .filter(Boolean);

    const navTargets = new Map(sections.map((item) => [item.id, item.link]));
    let ticking = false;

    const updateScrollState = () => {
      const doc = document.documentElement;
      const maxScroll = doc.scrollHeight - window.innerHeight;
      const scrollTop = window.scrollY || doc.scrollTop;
      const progress = maxScroll > 0 ? clamp(scrollTop / maxScroll, 0, 1) : 0;
      const bar = $("#reading-progress");
      if (bar) bar.style.width = `${progress * 100}%`;
      if (toTop) toTop.classList.toggle("is-visible", scrollTop > 640);

      let current = sections[0] ? sections[0].id : "";
      sections.forEach((item) => {
        if (item.element.getBoundingClientRect().top <= 150) current = item.id;
      });
      if (maxScroll > 0 && scrollTop >= maxScroll - 4 && sections.length) {
        current = sections[sections.length - 1].id;
      }
      sections.forEach((item) => item.link.classList.toggle("is-active", item.id === current));
      navTargets.forEach((link, id) => {
        if (id === current) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      });
    };

    const requestUpdate = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        ticking = false;
        updateScrollState();
      });
    };
    window.addEventListener("scroll", requestUpdate, { passive: true });
    window.addEventListener("resize", requestUpdate);
    updateScrollState();

    if (toTop) {
      toTop.addEventListener("click", () => {
        window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      });
    }
  }

  function initKeyboard() {
    const svg = $("#keyboardSvg");
    if (!svg) return;

    const whitePcs = new Set([0, 2, 4, 5, 7, 9, 11]);
    const fixedSolfège = {
      0: "do",
      1: "升 do",
      2: "re",
      3: "升 re",
      4: "mi",
      5: "fa",
      6: "升 fa",
      7: "sol",
      8: "升 sol",
      9: "la",
      10: "升 la",
      11: "si"
    };
    const notes = [];
    for (let midi = 60; midi <= 72; midi += 1) {
      const pc = mod(midi, 12);
      notes.push({
        midi,
        pc,
        name: `${PC_SHARP[pc]}${Math.floor(midi / 12) - 1}`,
        isWhite: whitePcs.has(pc),
        frequency: midiToFreq(midi)
      });
    }

    svg.textContent = "";
    const whiteLayer = svgEl("g", { "aria-label": "白键" }, svg);
    const blackLayer = svgEl("g", { "aria-label": "黑键" }, svg);
    const noteGroups = new Map();
    let whiteIndex = 0;

    notes.forEach((note) => {
      if (note.isWhite) {
        const x = 24 + whiteIndex * 88;
        const group = svgEl("g", {
          class: "kb-key",
          "data-midi": note.midi,
          role: "button",
          tabindex: "0",
          "aria-label": `${note.name}，频率 ${note.frequency.toFixed(2)} 赫兹`
        }, whiteLayer);
        const title = svgEl("title", {}, group);
        title.textContent = `${note.name} · ${note.frequency.toFixed(2)} Hz · ${fixedSolfège[note.pc]}`;
        svgEl("rect", {
          class: "kb-white",
          x,
          y: 44,
          width: 85,
          height: 160,
          rx: 5
        }, group);
        const label = svgEl("text", {
          class: "kb-label",
          x: x + 42.5,
          y: 187
        }, group);
        label.textContent = note.name;
        noteGroups.set(note.midi, group);
        whiteIndex += 1;
      } else {
        const boundary = 24 + whiteIndex * 88;
        const x = boundary - 25;
        const group = svgEl("g", {
          class: "kb-key",
          "data-midi": note.midi,
          role: "button",
          tabindex: "0",
          "aria-label": `${note.name}，频率 ${note.frequency.toFixed(2)} 赫兹`
        }, blackLayer);
        const title = svgEl("title", {}, group);
        title.textContent = `${note.name} · ${note.frequency.toFixed(2)} Hz · ${fixedSolfège[note.pc]}`;
        svgEl("rect", {
          class: "kb-black",
          x,
          y: 44,
          width: 50,
          height: 101,
          rx: 4
        }, group);
        const label = svgEl("text", {
          class: "kb-label kb-black-label",
          x: x + 25,
          y: 113
        }, group);
        label.textContent = note.name;
        noteGroups.set(note.midi, group);
      }
    });

    const nameOut = $("#kbName");
    const freqOut = $("#kbFreq");
    const solfegeOut = $("#kbSolfege");
    const centsOut = $("#kbCents");

    const activate = (note, withSound) => {
      noteGroups.forEach((group) => group.classList.remove("is-active"));
      const group = noteGroups.get(note.midi);
      if (group) group.classList.add("is-active");
      if (nameOut) nameOut.textContent = note.name;
      if (freqOut) freqOut.textContent = `${note.frequency.toFixed(2)} Hz`;
      if (solfegeOut) solfegeOut.textContent = fixedSolfège[note.pc];
      if (centsOut) {
        const cents = Math.round(1200 * Math.log2(note.frequency / midiToFreq(60)));
        centsOut.textContent = `${cents >= 0 ? "+" : ""}${cents} 音分`;
      }
      if (withSound) {
        AudioKit.tone(note.frequency, 0.95, { type: "triangle", gain: 0.16 });
      }
    };

    notes.forEach((note) => {
      const group = noteGroups.get(note.midi);
      if (!group) return;
      group.addEventListener("click", () => activate(note, true));
      group.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          activate(note, true);
        }
      });
    });

    activate(notes[0], false);
  }

  function initOvertone() {
    const svg = $("#overtoneSvg");
    const grid = $("#harmonicGrid");
    if (!svg || !grid) return;

    const fundamental = 110;
    const selectedOut = $("#overHarm");
    const freqOut = $("#overFreq");
    const pitchOut = $("#overPitch");
    const centsOut = $("#overCents");
    const ratioOut = $("#overRatio");
    let current = 1;

    const render = (n) => {
      svg.textContent = "";
      const width = 660;
      const height = 224;
      const left = 48;
      const right = 612;
      const center = 112;
      const amplitude = 54;
      const length = right - left;
      svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
      svg.setAttribute("role", "img");
      svg.setAttribute("aria-label", `弦的第 ${n} 个振动模态，呈 ${n} 个半波`);

      const title = svgEl("text", {
        class: "svg-title",
        x: left,
        y: 28
      }, svg);
      title.textContent = `第 ${n} 模态 · ${n} 个半波`;

      svgEl("line", {
        class: "diagram-grid",
        x1: left,
        y1: center,
        x2: right,
        y2: center,
        "stroke-dasharray": "4 5"
      }, svg);

      svgEl("line", {
        class: "diagram-axis",
        x1: left,
        y1: 42,
        x2: left,
        y2: 174
      }, svg);
      svgEl("line", {
        class: "diagram-axis",
        x1: right,
        y1: 42,
        x2: right,
        y2: 174
      }, svg);

      const points = [];
      const steps = 240;
      for (let i = 0; i <= steps; i += 1) {
        const t = i / steps;
        const x = left + t * length;
        const y = center - amplitude * Math.sin(n * Math.PI * t);
        points.push(`${x.toFixed(2)},${y.toFixed(2)}`);
      }
      svgEl("polyline", {
        points: points.join(" "),
        fill: "none",
        stroke: "var(--coral)",
        "stroke-width": "2.4",
        "stroke-linejoin": "round",
        "stroke-linecap": "round"
      }, svg);

      for (let k = 0; k <= n; k += 1) {
        const x = left + (k / n) * length;
        svgEl("circle", {
          cx: x,
          cy: center,
          r: 4.6,
          fill: "var(--paper)",
          stroke: "var(--teal-soft)",
          "stroke-width": 1.6
        }, svg);
      }

      const leftLabel = svgEl("text", {
        class: "svg-note",
        x: left,
        y: 198,
        "text-anchor": "middle"
      }, svg);
      leftLabel.textContent = "0";
      const rightLabel = svgEl("text", {
        class: "svg-note",
        x: right,
        y: 198,
        "text-anchor": "middle"
      }, svg);
      rightLabel.textContent = "L";
      const midLabel = svgEl("text", {
        class: "svg-note",
        x: (left + right) / 2,
        y: 198,
        "text-anchor": "middle"
      }, svg);
      midLabel.textContent = `端点固定，中间形成 ${n - 1} 个波节` + (n > 1 ? "（不含两端）" : "");

      const frequency = fundamental * n;
      const pitch = nearestPitch(frequency);
      if (selectedOut) selectedOut.textContent = `第 ${n} 模态（谐波 ${n}f）`;
      if (freqOut) freqOut.textContent = `${frequency.toFixed(1)} Hz`;
      if (pitchOut) pitchOut.textContent = pitch.name;
      if (centsOut) centsOut.textContent = `${signed(pitch.cents)} 音分`;
      if (ratioOut) ratioOut.textContent = `${n} : 1`;
    };

    const buttons = [];
    for (let n = 1; n <= 16; n += 1) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "harmonic-btn";
      button.dataset.harmonic = String(n);
      button.textContent = n === 1 ? "f" : `${n}f`;
      button.setAttribute("aria-label", `第 ${n} 个谐波，频率 ${fundamental * n} 赫兹`);
      button.setAttribute("aria-pressed", "false");
      button.addEventListener("click", () => {
        current = n;
        buttons.forEach((item) => {
          const active = Number(item.dataset.harmonic) === current;
          item.classList.toggle("is-active", active);
          item.setAttribute("aria-pressed", String(active));
        });
        render(current);
        AudioKit.tone(fundamental * n, 0.9, {
          type: "sine",
          gain: Math.max(0.08, 0.16 - n * 0.003)
        });
      });
      grid.appendChild(button);
      buttons.push(button);
    }
    const first = buttons[0];
    if (first) {
      first.classList.add("is-active");
      first.setAttribute("aria-pressed", "true");
    }
    render(1);
    void current;
  }

  function initTuning() {
    const notesWrap = $("#tuningNotes");
    const cardsWrap = $("#tuningCards");
    const baseInput = $("#tuningBase");
    if (!notesWrap || !cardsWrap) return;

    const notes = [
      { label: "C", semis: 0, pyth: 1, just: 1 },
      { label: "D", semis: 2, pyth: 9 / 8, just: 9 / 8 },
      { label: "E", semis: 4, pyth: 81 / 64, just: 5 / 4 },
      { label: "F", semis: 5, pyth: 4 / 3, just: 4 / 3 },
      { label: "G", semis: 7, pyth: 3 / 2, just: 3 / 2 },
      { label: "A", semis: 9, pyth: 27 / 16, just: 5 / 3 },
      { label: "B", semis: 11, pyth: 243 / 128, just: 15 / 8 },
      { label: "C′", semis: 12, pyth: 2, just: 2 }
    ];
    const systems = [
      {
        id: "et",
        name: "十二平均律",
        cents: (note) => note.semis * 100,
        frequency: (note, base) => base * Math.pow(2, note.semis / 12)
      },
      {
        id: "pyth",
        name: "五度相生",
        cents: (note) => 1200 * Math.log2(note.pyth),
        frequency: (note, base) => base * note.pyth
      },
      {
        id: "just",
        name: "纯律",
        cents: (note) => 1200 * Math.log2(note.just),
        frequency: (note, base) => base * note.just
      }
    ];
    let selected = 2;
    let base = 261.63;

    const readBase = () => {
      const parsed = Number(baseInput ? baseInput.value : base);
      return Number.isFinite(parsed) && parsed > 30 && parsed < 2000 ? parsed : 261.63;
    };

    const render = () => {
      const note = notes[selected];
      const etCents = note.semis * 100;
      if (!cardsWrap) return;
      cardsWrap.innerHTML = systems
        .map((system) => {
          const cents = system.cents(note);
          const frequency = system.frequency(note, base);
          const diff = Math.round(cents - etCents);
          const diffClass = diff > 0 ? "is-pos" : diff < 0 ? "is-neg" : "is-zero";
          const diffText = diff === 0 ? "与平均律相同" : `较平均律 ${signed(diff)} 音分`;
          return `
            <div class="tuning-card">
              <h5>${system.name}</h5>
              <div class="tuning-name">${note.label} 音</div>
              <div class="tuning-value">${Math.round(cents)} 音分</div>
              <div class="tuning-sub">f = ${frequency.toFixed(2)} Hz</div>
              <span class="tuning-diff ${diffClass}">${diffText}</span>
              <div style="margin-top: 10px">
                <button type="button" class="lab-btn" data-play-tuning="${frequency.toFixed(3)}">▶ 试听这个音</button>
              </div>
            </div>
          `;
        })
        .join("");
    };

    const buttons = notes.map((note, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "tuning-note";
      button.textContent = note.label;
      button.setAttribute("aria-label", `${note.label}，${systems[0].name} ${note.semis * 100} 音分`);
      button.addEventListener("click", () => {
        selected = index;
        buttons.forEach((item, itemIndex) => {
          item.classList.toggle("is-active", itemIndex === selected);
          item.setAttribute("aria-pressed", String(itemIndex === selected));
        });
        render();
      });
      notesWrap.appendChild(button);
      return button;
    });
    buttons[selected].classList.add("is-active");
    buttons[selected].setAttribute("aria-pressed", "true");

    if (baseInput) {
      baseInput.value = String(base);
      baseInput.addEventListener("input", () => {
        base = readBase();
        render();
      });
    }

    cardsWrap.addEventListener("click", (event) => {
      const button = event.target.closest("[data-play-tuning]");
      if (!button) return;
      const frequency = Number(button.getAttribute("data-play-tuning"));
      if (Number.isFinite(frequency)) {
        AudioKit.tone(frequency, 1, { type: "sine", gain: 0.14 });
      }
    });
    render();
  }

  function initRhythmLab() {
    const svg = $("#rhythmSvg");
    const presetWrap = $("#rhythmPresets");
    if (!svg || !presetWrap) return;

    const presets = [
      { id: "son32", label: "颂乐 3–2", period: 16, onsets: [0, 3, 6, 10, 12] },
      { id: "son23", label: "颂乐 2–3", period: 16, onsets: [2, 4, 8, 11, 14] },
      { id: "fume", label: "Fume-fume", period: 12, onsets: [0, 2, 4, 7, 9] },
      { id: "habanera", label: "哈巴涅拉", period: 8, onsets: [0, 3, 4, 6] },
      { id: "bossa", label: "Bossa-Nova", period: 16, onsets: [0, 3, 6, 10, 13] },
      { id: "rumba", label: "Rumba", period: 16, onsets: [0, 3, 7, 10, 12] },
      { id: "even", label: "均匀 4/16", period: 16, onsets: [0, 4, 8, 12] }
    ];
    const state = {
      period: 16,
      onsets: new Set([0, 3, 6, 10, 12]),
      presetId: "son32",
      showShadow: true,
      bpm: 96,
      playing: false,
      timer: null,
      currentStep: -1
    };

    const propertiesOut = $("#rhythmProperties");
    const sequencesOut = $("#rhythmSequences");
    const playButton = $("#rhythmPlay");
    const periodSelect = $("#rhythmPeriod");
    const shadowToggle = $("#rhythmShadow");
    const tempoInput = $("#rhythmBpm");
    const tempoValue = $("#rhythmBpmValue");
    const rotateButton = $("#rhythmRotate");
    const currentLabel = $("#rhythmCurrent");

    const sortedOnsets = () => [...state.onsets].sort((a, b) => a - b);
    const sign = (value) => (Math.abs(value) < 1e-9 ? 0 : value > 0 ? 1 : -1);
    const formatValue = (value) => (Number.isInteger(value) ? String(value) : value.toFixed(1));

    const gapsFor = (positions, period) => {
      if (!positions.length) return [];
      if (positions.length === 1) return [period];
      const gaps = [];
      for (let i = 0; i < positions.length; i += 1) {
        const current = positions[i];
        const next = i === positions.length - 1 ? positions[0] + period : positions[i + 1];
        gaps.push(next - current);
      }
      return gaps;
    };

    const contourFor = (gaps) => {
      if (gaps.length <= 1) return [0];
      const out = [];
      for (let i = 1; i < gaps.length; i += 1) {
        out.push(sign(gaps[i] - gaps[i - 1]));
      }
      out.push(sign(gaps[0] - gaps[gaps.length - 1]));
      return out;
    };

    const shadowFor = (positions, period) => {
      if (!positions.length) return [];
      if (positions.length === 1) return [mod(positions[0] + period / 2, period)];
      const mids = [];
      for (let i = 0; i < positions.length; i += 1) {
        const next = i === positions.length - 1 ? positions[0] + period : positions[i + 1];
        mids.push(mod(positions[i] + (next - positions[i]) / 2, period));
      }
      return mids.sort((a, b) => a - b);
    };

    const contoursIsomorphic = (a, b) => {
      if (a.length !== b.length) return false;
      for (let shift = 0; shift < b.length; shift += 1) {
        let same = true;
        for (let i = 0; i < a.length; i += 1) {
          if (a[i] !== b[(i + shift) % b.length]) {
            same = false;
            break;
          }
        }
        if (same) return true;
      }
      return false;
    };

    const isMaxEven = (onsets, period) => {
      const count = onsets.length;
      if (!count) return false;
      if (count === 1) return true;
      for (let anchorIndex = 0; anchorIndex < onsets.length; anchorIndex += 1) {
        const anchor = onsets[anchorIndex];
        const shifted = onsets.map((value) => mod(value - anchor, period)).sort((a, b) => a - b);
        let valid = true;
        for (let i = 1; i < count; i += 1) {
          const ideal = (i * period) / count;
          const low = Math.floor(ideal);
          const high = Math.ceil(ideal);
          if (shifted[i] !== low && shifted[i] !== high) {
            valid = false;
            break;
          }
        }
        if (valid) return true;
      }
      return false;
    };

    const hasOddity = (onsets, period) => {
      if (!onsets.length || period % 2 !== 0) return false;
      const half = period / 2;
      return onsets.every((value) => !onsets.includes(mod(value + half, period)));
    };

    const renderPresets = () => {
      presetWrap.querySelectorAll(".preset-btn").forEach((button) => {
        const active = button.dataset.preset === state.presetId;
        button.classList.toggle("is-active", active);
        button.setAttribute("aria-pressed", String(active));
      });
      if (currentLabel) {
        const preset = presets.find((item) => item.id === state.presetId);
        currentLabel.textContent = preset ? preset.label : "自定义";
      }
    };

    const renderProperties = (positions) => {
      if (!propertiesOut) return;
      const onsets = positions;
      const maximal = isMaxEven(onsets, state.period);
      const oddity = hasOddity(onsets, state.period);
      const shadow = shadowFor(onsets, state.period);
      const gaps = gapsFor(onsets, state.period);
      const shadowGaps = gapsFor(shadow, state.period);
      const isomorphic = cornersIsomorphic(contourFor(gaps), contourFor(shadowGaps));
      const chips = [
        ["极大均衡（课件口径）", maximal, "理想起拍取相邻整数得到的课件 16 型模型"],
        ["节奏奇性", oddity, "不存在相隔半周期的两个起拍"],
        ["与影子轮廓同构", isomorphic, "轮廓经循环移位后相同"]
      ];
      propertiesOut.innerHTML = chips
        .map(([label, value, title]) => {
          const cls = value ? "is-yes" : "is-no";
          return `<span class="property ${cls}" title="${title}">${label}</span>`;
        })
        .join("");
    };

    const cornersIsomorphic = contoursIsomorphic;

    const renderSequences = (positions) => {
      if (!sequencesOut) return;
      const gaps = gapsFor(positions, state.period);
      const shadow = shadowFor(positions, state.period);
      const shadowGaps = gapsFor(shadow, state.period);
      const contour = contourFor(gaps);
      const shadowContour = contourFor(shadowGaps);
      const chip = (value) => `<span class="seq-chip">${escapeHtml(formatValue(value))}</span>`;
      const symbol = (value) => (value > 0 ? "+" : value < 0 ? "−" : "0");
      sequencesOut.innerHTML = `
        <div class="sequence-line"><span>间距</span>${gaps.slice(0, 12).map(chip).join("") || '<span class="seq-chip">—</span>'}</div>
        <div class="sequence-line"><span>轮廓</span>${contour.map((value) => `<span class="seq-chip">${symbol(value)}</span>`).join("")}</div>
        <div class="sequence-line"><span>影子间距</span>${shadowGaps.slice(0, 12).map(chip).join("") || '<span class="seq-chip">—</span>'}</div>
        <div class="sequence-line"><span>影子轮廓</span>${shadowContour.map((value) => `<span class="seq-chip">${symbol(value)}</span>`).join("")}</div>
      `;
    };

    const drawClock = (positions) => {
      const period = state.period;
      const center = 230;
      const radius = 150;
      const labelRadius = 194;
      svg.textContent = "";
      svg.setAttribute("viewBox", "0 0 460 460");
      svg.setAttribute("role", "img");
      svg.setAttribute("aria-label", `${period} 拍节奏圆周，当前有 ${positions.length} 个起拍`);

      svgEl("circle", { class: "rhythm-ring", cx: center, cy: center, r: radius }, svg);
      for (let i = 0; i < period; i += 1) {
        const angle = (-90 + (i * 360) / period) * (Math.PI / 180);
        svgEl("line", {
          class: "rhythm-spoke",
          x1: center,
          y1: center,
          x2: center + (radius - 20) * Math.cos(angle),
          y2: center + (radius - 20) * Math.sin(angle)
        }, svg);
      }

      if (positions.length >= 2) {
        const points = positions
          .map((step) => {
            const angle = (-90 + (step * 360) / period) * (Math.PI / 180);
            return `${(center + radius * Math.cos(angle)).toFixed(1)},${(center + radius * Math.sin(angle)).toFixed(1)}`;
          })
          .join(" ");
        svgEl("polygon", { class: "rhythm-poly", points }, svg);
      }

      if (state.showShadow) {
        const shadow = shadowFor(positions, period);
        shadow.forEach((step) => {
          const angle = (-90 + (step * 360) / period) * (Math.PI / 180);
          const group = svgEl("g", { class: "step-shadow" }, svg);
          svgEl("circle", {
            cx: center + radius * Math.cos(angle),
            cy: center + radius * Math.sin(angle),
            r: 6.5
          }, group);
        });
      }

      for (let step = 0; step < period; step += 1) {
        const angle = (-90 + (step * 360) / period) * (Math.PI / 180);
        const x = center + radius * Math.cos(angle);
        const y = center + radius * Math.sin(angle);
        const isOnset = state.onsets.has(step);
        const group = svgEl("g", {
          class: `step-node${isOnset ? " is-onset" : ""}${state.currentStep === step ? " is-playing" : ""}`,
          "data-step": step,
          role: "button",
          tabindex: "0",
          "aria-label": `第 ${step} 拍，${isOnset ? "起拍" : "休止"}`,
          "aria-pressed": String(isOnset)
        }, svg);
        svgEl("circle", { cx: x, cy: y, r: 15 }, group);
        const labelX = center + labelRadius * Math.cos(angle);
        const labelY = center + labelRadius * Math.sin(angle);
        const label = svgEl("text", {
          class: "step-label",
          x: labelX,
          y: labelY + 4
        }, group);
        label.textContent = String(step);
      }

      svgEl("circle", { class: "rhythm-centre", cx: center, cy: center, r: 71 }, svg);
      const centreValue = svgEl("text", {
        class: "rhythm-centre-value",
        x: center,
        y: center + 4
      }, svg);
      centreValue.textContent = String(positions.length);
      const centreLabel = svgEl("text", {
        class: "rhythm-centre-label",
        x: center,
        y: center + 27
      }, svg);
      centreLabel.textContent = `/ ${period} 拍`;
    };

    const updateAll = () => {
      const positions = sortedOnsets();
      drawClock(positions);
      renderProperties(positions);
      renderSequences(positions);
      renderPresets();
      if (periodSelect) periodSelect.value = String(state.period);
    };

    const highlight = (step) => {
      $$(".step-node", svg).forEach((node) => {
        node.classList.toggle("is-playing", Number(node.getAttribute("data-step")) === step);
      });
    };

    const stopPlayback = () => {
      if (state.timer) {
        window.clearInterval(state.timer);
        state.timer = null;
      }
      state.playing = false;
      state.currentStep = -1;
      highlight(-1);
      if (playButton) {
        playButton.textContent = "▶ 播放节奏";
        playButton.classList.remove("is-playing");
      }
    };

    const stepMs = () => 60000 / (state.bpm * 4);

    const playStep = (step) => {
      highlight(step);
      const soft = 0.026;
      const accent = 0.075;
      AudioKit.tone(920, 0.035, { type: "sine", gain: soft });
      if (state.onsets.has(step)) {
        AudioKit.tone(1260, 0.075, { type: "square", gain: accent });
      }
    };

    const startPlayback = () => {
      if (state.playing) return;
      AudioKit.ensure();
      state.playing = true;
      state.currentStep = 0;
      playStep(0);
      state.timer = window.setInterval(() => {
        state.currentStep = (state.currentStep + 1) % state.period;
        playStep(state.currentStep);
      }, stepMs());
      if (playButton) {
        playButton.textContent = "■ 停止";
        playButton.classList.add("is-playing");
      }
    };

    const toggleStep = (step) => {
      stopPlayback();
      if (state.onsets.has(step)) {
        if (state.onsets.size <= 1) return;
        state.onsets.delete(step);
      } else {
        state.onsets.add(step);
      }
      state.presetId = "";
      updateAll();
    };

    presets.forEach((preset) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "preset-btn";
      button.dataset.preset = preset.id;
      button.textContent = preset.label;
      button.setAttribute("aria-pressed", "false");
      button.addEventListener("click", () => {
        stopPlayback();
        state.period = preset.period;
        state.onsets = new Set(preset.onsets);
        state.presetId = preset.id;
        updateAll();
      });
      presetWrap.appendChild(button);
    });

    svg.addEventListener("click", (event) => {
      const node = event.target.closest(".step-node");
      if (node) toggleStep(Number(node.getAttribute("data-step")));
    });
    svg.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      const node = event.target.closest(".step-node");
      if (!node) return;
      event.preventDefault();
      toggleStep(Number(node.getAttribute("data-step")));
    });

    if (playButton) {
      playButton.addEventListener("click", () => {
        if (state.playing) stopPlayback();
        else startPlayback();
      });
    }
    if (periodSelect) {
      state.period = Number(periodSelect.value) || 16;
      periodSelect.addEventListener("change", () => {
        stopPlayback();
        const nextPeriod = Number(periodSelect.value);
        state.onsets = new Set([...state.onsets].filter((value) => value < nextPeriod));
        if (!state.onsets.size) state.onsets.add(0);
        state.period = nextPeriod;
        state.presetId = "";
        updateAll();
      });
    }
    if (shadowToggle) {
      state.showShadow = shadowToggle.checked;
      shadowToggle.addEventListener("change", () => {
        stopPlayback();
        state.showShadow = shadowToggle.checked;
        updateAll();
      });
    }
    if (tempoInput) {
      state.bpm = Number(tempoInput.value) || 96;
      if (tempoValue) tempoValue.textContent = `${state.bpm} BPM`;
      tempoInput.addEventListener("input", () => {
        const wasPlaying = state.playing;
        const nextBpm = clamp(Number(tempoInput.value) || 96, 40, 180);
        state.bpm = nextBpm;
        if (tempoValue) tempoValue.textContent = `${nextBpm} BPM`;
        if (wasPlaying) {
          stopPlayback();
          startPlayback();
        }
      });
    }
    if (rotateButton) {
      rotateButton.addEventListener("click", () => {
        stopPlayback();
        state.onsets = new Set([...state.onsets].map((value) => mod(value + 1, state.period)));
        state.presetId = "";
        updateAll();
      });
    }

    if (state.showShadow && shadowToggle) shadowToggle.checked = true;
    updateAll();
  }

  function initCircleOfFifths() {
    const svg = $("#circleSvg");
    const info = $("#circleInfo");
    if (!svg || !info) return;

    const keys = [
      {
        pc: 0,
        label: "C",
        entries: [{ name: "C 大调", sig: "0 个升降号", notes: "C D E F G A B", minor: "a 小调" }]
      },
      {
        pc: 1,
        label: "G",
        entries: [{ name: "G 大调", sig: "1 个升号：F♯", notes: "G A B C D E F♯", minor: "e 小调" }]
      },
      {
        pc: 2,
        label: "D",
        entries: [{ name: "D 大调", sig: "2 个升号：F♯ C♯", notes: "D E F♯ G A B C♯", minor: "b 小调" }]
      },
      {
        pc: 3,
        label: "A",
        entries: [{ name: "A 大调", sig: "3 个升号：F♯ C♯ G♯", notes: "A B C♯ D E F♯ G♯", minor: "f♯ 小调" }]
      },
      {
        pc: 4,
        label: "E",
        entries: [{ name: "E 大调", sig: "4 个升号：F♯ C♯ G♯ D♯", notes: "E F♯ G♯ A B C♯ D♯", minor: "c♯ 小调" }]
      },
      {
        pc: 5,
        label: "B",
        entries: [{ name: "B 大调", sig: "5 个升号：F♯ C♯ G♯ D♯ A♯", notes: "B C♯ D♯ E F♯ G♯ A♯", minor: "g♯ 小调" }]
      },
      {
        pc: 6,
        label: "F♯/G♭",
        entries: [
          { name: "F♯ 大调", sig: "6 个升号", notes: "F♯ G♯ A♯ B C♯ D♯ E♯", minor: "d♯ 小调" },
          { name: "G♭ 大调", sig: "6 个降号", notes: "G♭ A♭ B♭ C♭ D♭ E♭ F", minor: "e♭ 小调" }
        ]
      },
      {
        pc: 7,
        label: "D♭/C♯",
        entries: [
          { name: "D♭ 大调", sig: "5 个降号", notes: "D♭ E♭ F G♭ A♭ B♭ C", minor: "b♭ 小调" },
          { name: "C♯ 大调", sig: "7 个升号", notes: "C♯ D♯ E♯ F♯ G♯ A♯ B♯", minor: "a♯ 小调" }
        ]
      },
      {
        pc: 8,
        label: "A♭",
        entries: [{ name: "A♭ 大调", sig: "4 个降号：B♭ E♭ A♭ D♭", notes: "A♭ B♭ C D♭ E♭ F G", minor: "f 小调" }]
      },
      {
        pc: 9,
        label: "E♭",
        entries: [{ name: "E♭ 大调", sig: "3 个降号：B♭ E♭ A♭", notes: "E♭ F G A♭ B♭ C D", minor: "c 小调" }]
      },
      {
        pc: 10,
        label: "B♭",
        entries: [{ name: "B♭ 大调", sig: "2 个降号：B♭ E♭", notes: "B♭ C D E♭ F G A", minor: "g 小调" }]
      },
      {
        pc: 11,
        label: "F",
        entries: [{ name: "F 大调", sig: "1 个降号：B♭", notes: "F G A B♭ C D E", minor: "d 小调" }]
      }
    ];

    const center = 220;
    const radius = 146;
    const labelRadius = 194;
    let selected = 0;
    const nodeGroups = new Map();

    svg.textContent = "";
    svg.setAttribute("viewBox", "0 0 440 440");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "五度圈：十二个大调按顺时针纯五度排列");
    svgEl("circle", { class: "circle-ring", cx: center, cy: center, r: radius }, svg);
    svgEl("circle", { class: "rhythm-centre", cx: center, cy: center, r: 72 }, svg);
    const centreTitle = svgEl("text", {
      class: "clock-centre-name",
      x: center,
      y: center + 4
    }, svg);
    centreTitle.textContent = "五度圈";
    const centreNote = svgEl("text", {
      class: "clock-centre-label",
      x: center,
      y: center + 25
    }, svg);
    centreNote.textContent = "顺时针：纯五度";

    keys.forEach((key, index) => {
      const angle = (-90 + index * 30) * (Math.PI / 180);
      const x = center + radius * Math.cos(angle);
      const y = center + radius * Math.sin(angle);
      const group = svgEl("g", {
        class: "circle-node",
        "data-index": index,
        role: "button",
        tabindex: "0",
        "aria-label": `${key.label} 大调`
      }, svg);
      svgEl("circle", { cx: x, cy: y, r: 15 }, group);
      const label = svgEl("text", {
        class: "circle-label",
        x: center + labelRadius * Math.cos(angle),
        y: center + labelRadius * Math.sin(angle) + 4
      }, group);
      label.textContent = key.label;
      nodeGroups.set(index, group);
      const select = () => {
        selected = index;
        update();
      };
      group.addEventListener("click", select);
      group.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          select();
        }
      });
    });

    const update = () => {
      keys.forEach((key, index) => {
        const group = nodeGroups.get(index);
        const scalePositions = new Set();
        for (let offset = -1; offset <= 5; offset += 1) {
          scalePositions.add(mod(selected + offset, 12));
        }
        const isTonic = index === selected;
        const isScale = scalePositions.has(index);
        const inScale = isScale || isTonic;
        group.classList.toggle("is-tonic", isTonic);
        group.classList.toggle("is-scale", isScale);
        group.classList.toggle("is-complement", !inScale);
      });

      const key = keys[selected];
      info.innerHTML = key.entries
        .map((entry) => {
          return `
            <div class="key-entry">
              <h4>${escapeHtml(entry.name)}</h4>
              <div class="key-grid">
                <div class="key-fact">
                  <span>调号</span>
                  <strong>${escapeHtml(entry.sig)}</strong>
                </div>
                <div class="key-fact">
                  <span>关系小调</span>
                  <strong>${escapeHtml(entry.minor)}</strong>
                </div>
                <div class="key-fact" style="grid-column: 1 / -1">
                  <span>自然大调音阶</span>
                  <strong>${escapeHtml(entry.notes)}</strong>
                </div>
              </div>
            </div>
          `;
        })
        .join("");
    };

    update();
  }

  function initTwelveToneMatrix() {
    const presetSelect = $("#matrixPreset");
    const rowInput = $("#matrixRow");
    const generateButton = $("#matrixGenerate");
    const playButton = $("#matrixPlay");
    const tableWrap = $("#matrixTableWrap");
    const readout = $("#matrixReadout");
    const errorOut = $("#matrixError");
    if (!tableWrap || !rowInput) return;

    const presets = {
      op25: {
        label: "勋伯格《钢琴组曲》Op.25",
        row: [0, 1, 3, 9, 2, 11, 4, 10, 7, 8, 5, 6]
      },
      op42: {
        label: "勋伯格《钢琴协奏曲》Op.42",
        row: [0, 7, 11, 2, 1, 9, 3, 5, 10, 6, 8, 4]
      },
      webern: {
        label: "韦伯恩《交响曲》Op.21",
        row: [0, 9, 10, 11, 7, 8, 2, 1, 5, 4, 3, 6]
      },
      luo: {
        label: "罗忠镕《涉江采芙蓉》",
        row: [0, 2, 5, 7, 10, 3, 1, 4, 6, 9, 11, 8]
      },
      chromatic: {
        label: "全半音阶",
        row: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
      }
    };
    let currentRow = presets.op25.row.slice();

    const setError = (message) => {
      if (errorOut) errorOut.textContent = message || "";
    };

    const parseRow = (text) => {
      const pieces = text
        .trim()
        .split(/[\s,，;；]+/)
        .filter(Boolean);
      if (pieces.length !== 12) {
        throw new Error("需要恰好 12 个音级数字（0–11），当前为 " + pieces.length + " 个。");
      }
      const numbers = pieces.map((piece) => Number(piece));
      if (numbers.some((value) => !Number.isInteger(value) || value < 0 || value > 11)) {
        throw new Error("每个音级都必须是 0 到 11 的整数。");
      }
      if (new Set(numbers).size !== 12) {
        throw new Error("12 个音级必须互不相同。");
      }
      return numbers;
    };

    const render = (row, normalizedNotice) => {
      currentRow = row.slice();
      const inversion = row.map((value) => mod(-value, 12));
      const matrix = inversion.map((transposition) =>
        row.map((value) => mod(value + transposition, 12))
      );
      const topLabels = row.map((value) => `I${value}`);
      const bottomLabels = row.map((value) => `RI${value}`);
      const rowsHtml = matrix
        .map((matrixRow, rowIndex) => {
          const topValue = inversion[rowIndex];
          const cells = matrixRow
            .map(
              (value, columnIndex) =>
                `<td data-pc="${value}" aria-label="第 ${columnIndex + 1} 列，音级 ${value}">${value}</td>`
            )
            .join("");
          return `<tr><th scope="row" class="ttm-row-label">P${topValue}</th>${cells}<th class="ttm-reverse">R${topValue}</th></tr>`;
        })
        .join("");
      tableWrap.innerHTML = `
        <table class="ttm-table">
          <thead>
            <tr>
              <th class="ttm-corner">P \\ I</th>
              ${topLabels.map((label) => `<th>${label}</th>`).join("")}
              <th class="ttm-corner">R</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
          <tfoot>
            <tr>
              <th class="ttm-corner">RI</th>
              ${bottomLabels.map((label) => `<th class="ttm-col-label">${label}</th>`).join("")}
              <th class="ttm-corner">↕</th>
            </tr>
          </tfoot>
        </table>
      `;
      if (readout) {
        readout.innerHTML = `
          <strong>P₀</strong> = ${row.join(" ")}<br>
          <strong>I₀</strong> = ${inversion.join(" ")}<br>
          <span>${normalizedNotice || "首音为 0；行读作 P，列读作 I；自右向左得到 R，自下向上得到 RI。"}</span>
        `;
      }
      if (rowInput) rowInput.value = row.join(", ");
      setError("");
    };

    const applyText = (text) => {
      try {
        setError("");
        let row = parseRow(text);
        let notice = "";
        if (row[0] !== 0) {
          const base = row[0];
          row = row.map((value) => mod(value - base, 12));
          notice = `已将首音平移为 0（相对音级），便于按课件约定画矩阵。`;
        }
        render(row, notice);
      } catch (error) {
        setError(error.message);
      }
    };

    if (presetSelect) {
      presetSelect.addEventListener("change", () => {
        const preset = presets[presetSelect.value];
        if (!preset) return;
        if (rowInput) rowInput.value = preset.row.join(", ");
        applyText(preset.row.join(", "));
      });
    }
    if (rowInput) rowInput.value = presets.op25.row.join(", ");
    if (generateButton) {
      generateButton.addEventListener("click", () => applyText(rowInput ? rowInput.value : ""));
    }
    if (rowInput) {
      rowInput.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          applyText(rowInput.value);
        }
      });
    }
    if (playButton) {
      playButton.addEventListener("click", () => {
        const frequencies = currentRow.map((pc) => pcToFreq(pc));
        AudioKit.sequence(frequencies, 0.16, { type: "triangle", duration: 0.11, gain: 0.12 });
      });
    }
    tableWrap.addEventListener("click", (event) => {
      const cell = event.target.closest("td[data-pc]");
      if (!cell) return;
      const pc = Number(cell.getAttribute("data-pc"));
      AudioKit.tone(pcToFreq(pc), 0.55, { type: "triangle", gain: 0.14 });
      cell.classList.add("is-playing");
      window.setTimeout(() => cell.classList.remove("is-playing"), 260);
    });

    render(presets.op25.row.slice(), "");
  }

  const FORTE_BY_PRIME = {
    "0,1,2": "3-1",
    "0,1,3": "3-2",
    "0,1,4": "3-3",
    "0,1,5": "3-4",
    "0,1,6": "3-5",
    "0,2,4": "3-6",
    "0,2,5": "3-7",
    "0,2,6": "3-8",
    "0,2,7": "3-9",
    "0,3,6": "3-10",
    "0,3,7": "3-11",
    "0,4,8": "3-12",
    "0,1,5,8": "4-20",
    "0,2,5,8": "4-27",
    "0,3,6,9": "4-28",
    "0,1,4,6": "4-Z15",
    "0,1,3,7": "4-Z29",
    "0,2,4,7,9": "5-35",
    "0,2,4,6,8,10": "6-35",
    "0,1,2,3,4,5,6,7,8,9,10,11": "12-1"
  };

  function lexLess(a, b) {
    const length = Math.min(a.length, b.length);
    for (let i = 0; i < length; i += 1) {
      if (a[i] !== b[i]) return a[i] < b[i];
    }
    return a.length < b.length;
  }

  function normalOrder(pcs) {
    const sorted = [...new Set(pcs.map((value) => mod(value, 12)))].sort((a, b) => a - b);
    if (!sorted.length) return [];
    let best = null;
    let bestKey = null;
    for (let start = 0; start < sorted.length; start += 1) {
      const rotation = sorted
        .slice(start)
        .concat(sorted.slice(0, start).map((value) => value + 12));
      const vector = rotation.map((value) => value - rotation[0]);
      const key = [rotation[rotation.length - 1] - rotation[0], ...vector.slice(1)];
      if (!best || lexLess(key, bestKey)) {
        best = rotation;
        bestKey = key;
      }
    }
    return best.map((value) => mod(value, 12));
  }

  function primeForm(pcs) {
    if (!pcs.length) return [];
    const normal = normalOrder(pcs);
    const first = normal[0];
    const transposed = normal.map((value) => mod(value - first, 12));
    const inverted = pcs.map((value) => mod(-value, 12));
    const invertedNormal = normalOrder(inverted);
    const invertedFirst = invertedNormal[0];
    const invertedTransposed = invertedNormal.map((value) => mod(value - invertedFirst, 12));
    return lexLess(transposed, invertedTransposed) ? transposed : invertedTransposed;
  }

  function intervalVector(pcs) {
    const vector = [0, 0, 0, 0, 0, 0];
    const sorted = [...new Set(pcs.map((value) => mod(value, 12)))].sort((a, b) => a - b);
    for (let i = 0; i < sorted.length; i += 1) {
      for (let j = i + 1; j < sorted.length; j += 1) {
        const difference = Math.abs(sorted[j] - sorted[i]);
        const intervalClass = Math.min(difference, 12 - difference);
        vector[intervalClass - 1] += 1;
      }
    }
    return vector;
  }

  function initPitchClassAnalyzer() {
    const svg = $("#setClock");
    const presetWrap = $("#setPresets");
    const output = $("#setOutput");
    if (!svg || !output) return;

    const presets = [
      { id: "c-major", label: "C 大三和弦", pcs: [0, 4, 7] },
      { id: "a-minor", label: "a 小三和弦", pcs: [9, 0, 4] },
      { id: "g7", label: "G 属七和弦", pcs: [7, 11, 2, 5] },
      { id: "tristan", label: "特里斯坦和弦", pcs: [5, 11, 3, 8] },
      { id: "all-interval", label: "全音程四音集", pcs: [0, 1, 4, 6] },
      { id: "pentatonic", label: "五声音阶", pcs: [0, 2, 4, 7, 9] },
      { id: "whole-tone", label: "全音音阶", pcs: [0, 2, 4, 6, 8, 10] },
      { id: "chromatic", label: "半音阶", pcs: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] }
    ];
    const active = new Set([0, 4, 7]);
    const nodes = new Map();
    const center = 220;
    const radius = 148;
    const labelRadius = 192;
    const polygon = svgEl("polygon", { class: "pc-poly", points: "" });

    svg.textContent = "";
    svg.setAttribute("viewBox", "0 0 440 440");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "音类圆周：点击十二个音类选择集合");
    svgEl("circle", { class: "pc-ring", cx: center, cy: center, r: radius }, svg);
    for (let i = 0; i < 12; i += 1) {
      const angle = (-90 + i * 30) * (Math.PI / 180);
      svgEl("line", {
        class: "pc-spoke",
        x1: center,
        y1: center,
        x2: center + radius * Math.cos(angle),
        y2: center + radius * Math.sin(angle)
      }, svg);
    }
    svg.appendChild(polygon);
    for (let pc = 0; pc < 12; pc += 1) {
      const angle = (-90 + pc * 30) * (Math.PI / 180);
      const x = center + radius * Math.cos(angle);
      const y = center + radius * Math.sin(angle);
      const group = svgEl("g", {
        class: "pc-node",
        "data-pc": pc,
        role: "button",
        tabindex: "0",
        "aria-label": `${PC_LABEL[pc]}，音级 ${pc}`
      }, svg);
      svgEl("circle", { cx: x, cy: y, r: 16 }, group);
      const label = svgEl("text", {
        class: "pc-label",
        x: center + labelRadius * Math.cos(angle),
        y: center + labelRadius * Math.sin(angle) + 4
      }, group);
      label.textContent = PC_LABEL[pc];
      nodes.set(pc, group);
      group.addEventListener("click", () => {
        togglePc(pc);
      });
      group.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          togglePc(pc);
        }
      });
    }
    const centre = svgEl("circle", { class: "rhythm-centre", cx: center, cy: center, r: 70 }, svg);
    centre.setAttribute("aria-hidden", "true");
    const centerValue = svgEl("text", {
      class: "clock-centre-name",
      x: center,
      y: center + 4
    }, svg);
    const centerLabel = svgEl("text", {
      class: "clock-centre-label",
      x: center,
      y: center + 25
    }, svg);
    centerLabel.textContent = "个音类";

    const togglePc = (pc) => {
      if (active.has(pc)) active.delete(pc);
      else active.add(pc);
      clearPresetHighlight();
      update();
    };

    const clearPresetHighlight = () => {
      if (!presetWrap) return;
      presetWrap.querySelectorAll(".preset-btn").forEach((button) => {
        button.classList.remove("is-active");
        button.setAttribute("aria-pressed", "false");
      });
    };

    const setPreset = (preset) => {
      active.clear();
      preset.pcs.forEach((pc) => active.add(pc));
      if (presetWrap) {
        presetWrap.querySelectorAll(".preset-btn").forEach((button) => {
          const match = button.dataset.set === preset.id;
          button.classList.toggle("is-active", match);
          button.setAttribute("aria-pressed", String(match));
        });
      }
      update();
    };

    const update = () => {
      const pcs = [...active].sort((a, b) => a - b);
      const selected = pcs.length;
      nodes.forEach((group, pc) => {
        group.classList.toggle("is-on", active.has(pc));
      });
      if (pcs.length >= 2) {
        const points = pcs
          .map((pc) => {
            const angle = (-90 + pc * 30) * (Math.PI / 180);
            return `${(center + radius * Math.cos(angle)).toFixed(1)},${(center + radius * Math.sin(angle)).toFixed(1)}`;
          })
          .join(" ");
        polygon.setAttribute("points", points);
        polygon.style.display = "";
      } else {
        polygon.style.display = "none";
      }
      centerValue.textContent = pcs.length ? String(pcs.length) : "—";

      if (!pcs.length) {
        output.innerHTML = `
          <p class="lab-note" style="margin-top: 0">至少点击一个音类，才能计算集合的形态。</p>
        `;
        return;
      }

      const normal = normalOrder(pcs);
      const prime = primeForm(pcs);
      const vector = intervalVector(pcs);
      const forte = FORTE_BY_PRIME[prime.join(",")] || "—";
      const notesText = pcs.map((pc) => PC_LABEL[pc]).join(" · ");
      const normalNames = normal.map((pc) => PC_LABEL[pc]).join(" ");
      output.innerHTML = `
        <div class="pc-lines">
          <div class="pc-line"><span class="pc-key">音类集合</span><span class="pc-val">${escapeHtml(notesText)} · {${pcs.join(", ")}}</span></div>
          <div class="pc-line"><span class="pc-key">标准序</span><span class="pc-val is-big">${normal.join(" ")}</span></div>
          <div class="pc-line"><span class="pc-key">标准序音名</span><span class="pc-val">${escapeHtml(normalNames)}</span></div>
          <div class="pc-line"><span class="pc-key">原型</span><span class="pc-val is-big">[${prime.join(" ")}]</span></div>
          <div class="pc-line"><span class="pc-key">福特名称</span><span class="pc-val">${escapeHtml(forte)}</span></div>
          <div class="pc-line"><span class="pc-key">距离向量</span><span class="pc-val">(${vector.join(", ")})</span></div>
          <div class="pc-line"><span class="pc-key">基数 / 补集</span><span class="pc-val">${selected} / ${12 - selected}</span></div>
        </div>
      `;
    };

    if (presetWrap) {
      presets.forEach((preset) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "preset-btn";
        button.dataset.set = preset.id;
        button.textContent = preset.label;
        button.setAttribute("aria-pressed", "false");
        button.addEventListener("click", () => setPreset(preset));
        presetWrap.appendChild(button);
      });
    }

    setPreset(presets[0]);
  }

  function initPLRLab() {
    const svg = $("#plrClock");
    if (!svg) return;

    const state = {
      root: 0,
      quality: "major",
      history: [{ root: 0, quality: "major", op: null }]
    };
    const rootNames = PC_LABEL;
    const center = 220;
    const radius = 148;
    const labelRadius = 192;
    const nodes = new Map();
    const polygon = svgEl("polygon", { class: "pc-poly", points: "" });
    const chordNameOut = $("#plrChordName");
    const chordDetailOut = $("#plrChordDetail");
    const commonOut = $("#plrCommon");
    const historyOut = $("#plrHistory");
    const playOut = $("#plrPlay");
    const resetOut = $("#plrReset");

    svg.textContent = "";
    svg.setAttribute("viewBox", "0 0 440 440");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "新黎曼变换实验室：当前三和弦在音类圆周上的位置");
    svgEl("circle", { class: "pc-ring", cx: center, cy: center, r: radius }, svg);
    for (let pc = 0; pc < 12; pc += 1) {
      const angle = (-90 + pc * 30) * (Math.PI / 180);
      svgEl("line", {
        class: "pc-spoke",
        x1: center,
        y1: center,
        x2: center + radius * Math.cos(angle),
        y2: center + radius * Math.sin(angle)
      }, svg);
    }
    svg.appendChild(polygon);
    for (let pc = 0; pc < 12; pc += 1) {
      const angle = (-90 + pc * 30) * (Math.PI / 180);
      const x = center + radius * Math.cos(angle);
      const y = center + radius * Math.sin(angle);
      const group = svgEl("g", { class: "pc-node", "data-pc": pc }, svg);
      svgEl("circle", { cx: x, cy: y, r: 16 }, group);
      const label = svgEl("text", {
        class: "pc-label",
        x: center + labelRadius * Math.cos(angle),
        y: center + labelRadius * Math.sin(angle) + 4
      }, group);
      label.textContent = rootNames[pc];
      nodes.set(pc, group);
    }
    svgEl("circle", { class: "rhythm-centre", cx: center, cy: center, r: 70 }, svg);
    const centerName = svgEl("text", {
      class: "clock-centre-name",
      x: center,
      y: center + 4
    }, svg);
    const centerQuality = svgEl("text", {
      class: "clock-centre-label",
      x: center,
      y: center + 25
    }, svg);

    const chordFor = (root, quality) => ({
      root: mod(root, 12),
      quality,
      pcs: chordPcs(root, quality)
    });

    const currentChord = () => chordFor(state.root, state.quality);

    const applyOperation = (operation) => {
      const { root, quality } = state;
      let nextRoot = root;
      let nextQuality = quality;
      if (operation === "P") {
        nextQuality = quality === "major" ? "minor" : "major";
      } else if (operation === "L") {
        if (quality === "major") {
          nextRoot = mod(root + 4, 12);
          nextQuality = "minor";
        } else {
          nextRoot = mod(root + 8, 12);
          nextQuality = "major";
        }
      } else if (operation === "R") {
        if (quality === "major") {
          nextRoot = mod(root + 9, 12);
          nextQuality = "minor";
        } else {
          nextRoot = mod(root + 3, 12);
          nextQuality = "major";
        }
      }
      state.root = nextRoot;
      state.quality = nextQuality;
      state.history.push({ root: nextRoot, quality: nextQuality, op: operation });
      update();
    };

    const chordLabel = (chord) => {
      const root = rootNames[chord.root];
      return chord.quality === "minor" ? root.replace(/^[A-G]/, (letter) => letter.toLowerCase()) : root;
    };

    const update = () => {
      const chord = currentChord();
      nodes.forEach((group, pc) => group.classList.toggle("is-on", chord.pcs.includes(pc)));
      const points = chord.pcs
        .map((pc) => {
          const angle = (-90 + pc * 30) * (Math.PI / 180);
          return `${(center + radius * Math.cos(angle)).toFixed(1)},${(center + radius * Math.sin(angle)).toFixed(1)}`;
        })
        .join(" ");
      polygon.setAttribute("points", points);
      centerName.textContent = rootNames[chord.root];
      centerQuality.textContent = chord.quality === "major" ? "大三和弦" : "小三和弦";

      const name = chordLabel(chord);
      if (chordNameOut) chordNameOut.textContent = name;
      if (chordDetailOut) {
        chordDetailOut.textContent = `${chord.quality === "major" ? "大三和弦" : "小三和弦"} · {${chord.pcs.join(", ")}} · ${chord.pcs.map((pc) => PC_LABEL[pc]).join(" ")}`;
      }

      const previous = state.history.length > 1 ? state.history[state.history.length - 2] : null;
      if (commonOut) {
        if (!previous) {
          commonOut.textContent = "点击 P、R 或 L，观察哪两个音保持不变、哪一个音移动。";
        } else {
          const previousChord = chordFor(previous.root, previous.quality);
          const common = chord.pcs.filter((pc) => previousChord.pcs.includes(pc));
          const movedFrom = previousChord.pcs.filter((pc) => !chord.pcs.includes(pc));
          const movedTo = chord.pcs.filter((pc) => !previousChord.pcs.includes(pc));
          commonOut.innerHTML = `<strong>共同音</strong>：${common.map((pc) => PC_LABEL[pc]).join("、")}　<strong>变化</strong>：${movedFrom.map((pc) => PC_LABEL[pc]).join("、")} → ${movedTo.map((pc) => PC_LABEL[pc]).join("、")}`;
        }
      }
      if (historyOut) {
        const sequence = state.history
          .map((item, index) => {
            const label = chordLabel(item);
            return index === 0 ? label : `—${item.op}→ ${label}`;
          })
          .join(" ");
        historyOut.textContent = `轨迹：${sequence}`;
      }
    };

    $$("[data-plr]").forEach((button) => {
      button.addEventListener("click", () => applyOperation(button.getAttribute("data-plr")));
    });
    if (resetOut) {
      resetOut.addEventListener("click", () => {
        state.root = 0;
        state.quality = "major";
        state.history = [{ root: 0, quality: "major", op: null }];
        update();
      });
    }
    if (playOut) {
      playOut.addEventListener("click", () => {
        const chord = currentChord();
        const intervals = chord.quality === "major" ? [0, 4, 7] : [0, 3, 7];
        const frequencies = intervals.map((interval) => midiToFreq(60 + chord.root + interval));
        AudioKit.chord(frequencies, 1.3, { type: "sine", gain: 0.14 });
      });
    }
    update();
  }

  function initSearch() {
    const input = $("#searchInput");
    const results = $("#searchResults");
    if (!input || !results) return;

    const units = [];
    let headingCounter = 0;

    const overview = document.getElementById("overview");
    if (overview) {
      const hero = overview.querySelector(".hero");
      if (hero) {
        units.push({
          sectionId: "overview",
          title: "课程导览",
          kicker: "Start here",
          heading: "音乐与数学 · 2026–2027 第一学期",
          text: hero.innerText.replace(/\s+/g, " ").trim(),
          target: overview
        });
      }
      $$(".block", overview).forEach((block) => {
        const heading = block.querySelector("h2");
        if (!heading) return;
        if (!heading.id) {
          headingCounter += 1;
          heading.id = `overview-section-${headingCounter}`;
        }
        units.push({
          sectionId: "overview",
          title: "课程导览",
          kicker: "Start here",
          heading: heading.innerText.replace(/\s+/g, " ").trim(),
          text: block.innerText.replace(/\s+/g, " ").trim(),
          target: heading
        });
      });
    }

    $$(".chapter").forEach((section) => {
      const titleEl = section.querySelector(".chapter-title");
      const kickerEl = section.querySelector(".chapter-kicker");
      const body = section.querySelector(".chapter-body");
      if (!titleEl || !body) return;
      const sectionId = section.id || `section-${headingCounter}`;
      const title = sectionId === "review" ? "复习与自测" : titleEl.innerText.trim();
      const kicker = kickerEl ? kickerEl.innerText.trim() : "本章";
      const lead = section.querySelector(".chapter-lead");
      const tldr = section.querySelector(".tldr");
      const introText = [lead ? lead.innerText : "", tldr ? tldr.innerText : ""].filter(Boolean).join(" ");
      if (introText) {
        units.push({
          sectionId,
          title,
          kicker,
          heading: "本章导览",
          text: introText.replace(/\s+/g, " ").trim(),
          target: section
        });
      }

      let current = null;
      let index = 0;
      Array.from(body.children).forEach((child) => {
        if (child.tagName === "H3") {
          if (current) units.push(current);
          if (!child.id) {
            headingCounter += 1;
            child.id = `${sectionId}-section-${headingCounter}`;
          }
          current = {
            sectionId,
            title,
            kicker,
            heading: child.innerText.replace(/\s+/g, " ").trim(),
            text: "",
            target: child
          };
          index += 1;
        } else if (current) {
          const text = child.innerText ? child.innerText.replace(/\s+/g, " ").trim() : "";
          if (text) current.text += ` ${text}`;
        }
      });
      if (current) units.push(current);
      void index;
    });

    let currentResults = [];
    let selectedIndex = 0;

    const hide = () => {
      results.hidden = true;
      input.setAttribute("aria-expanded", "false");
    };

    const setSelected = (index) => {
      const buttons = $$(".search-hit", results);
      if (!buttons.length) return;
      selectedIndex = clamp(index, 0, buttons.length - 1);
      buttons.forEach((button, buttonIndex) => {
        const active = buttonIndex === selectedIndex;
        button.classList.toggle("is-selected", active);
        button.setAttribute("aria-selected", String(active));
        if (active) button.scrollIntoView({ block: "nearest" });
      });
    };

    const openResult = (index) => {
      const item = currentResults[index];
      if (!item) return;
      hide();
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      item.unit.target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
      item.unit.target.classList.remove("search-flash");
      void item.unit.target.offsetWidth;
      item.unit.target.classList.add("search-flash");
      window.setTimeout(() => item.unit.target.classList.remove("search-flash"), 1900);
      if (item.unit.target.id) {
        window.history.replaceState(null, "", `#${item.unit.target.id}`);
      }
    };

    const render = () => {
      const query = input.value.trim();
      if (!query) {
        currentResults = [];
        hide();
        return;
      }
      const lower = query.toLowerCase();
      const scored = [];
      units.forEach((unit, index) => {
        const heading = unit.heading.toLowerCase();
        const title = unit.title.toLowerCase();
        const text = unit.text.toLowerCase();
        let score = 0;
        if (heading === lower) score += 50;
        else if (heading.includes(lower)) score += 22;
        if (title.includes(lower)) score += 8;
        if (text.includes(lower)) {
          score += Math.min(12, (text.split(lower).length - 1) * 2);
        }
        if (score > 0) {
          scored.push({ unit, index, score });
        }
      });
      scored.sort((a, b) => b.score - a.score || a.index - b.index);
      currentResults = scored.slice(0, 12);
      if (!currentResults.length) {
        results.innerHTML = `<div class="search-empty">没有找到“${escapeHtml(query)}”。试试更短的关键词，或搜索术语的英文名。</div>`;
        results.hidden = false;
        input.setAttribute("aria-expanded", "true");
        return;
      }

      const hits = currentResults
        .map((item, index) => {
          const { unit } = item;
          const rawText = unit.text || "";
          const lowerText = rawText.toLowerCase();
          let found = lowerText.indexOf(lower);
          if (found < 0) found = 0;
          let start = Math.max(0, found - 30);
          let end = Math.min(rawText.length, start + 110);
          if (end === rawText.length) start = Math.max(0, end - 110);
          let snippet = rawText.slice(start, end);
          if (start > 0) snippet = `…${snippet}`;
          if (end < rawText.length) snippet = `${snippet}…`;
          return `
            <button type="button" class="search-hit" data-result-index="${index}" role="option">
              <span class="hit-chapter">${escapeHtml(unit.kicker)}</span>
              <span class="hit-title">${highlight(unit.heading, query)}</span>
              <span class="hit-snippet">${highlight(snippet || unit.title, query)}</span>
            </button>
          `;
        })
        .join("");
      results.innerHTML = `
        <div class="search-meta" role="status">找到 ${scored.length} 个相关内容${scored.length > currentResults.length ? `，显示前 ${currentResults.length} 个` : ""}</div>
        ${hits}
      `;
      results.hidden = false;
      input.setAttribute("aria-expanded", "true");
      selectedIndex = 0;
      setSelected(0);
    };

    input.addEventListener("input", render);
    input.addEventListener("focus", () => {
      if (input.value.trim()) render();
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        if (results.hidden) render();
        else setSelected(selectedIndex + 1);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setSelected(selectedIndex - 1);
      } else if (event.key === "Enter") {
        event.preventDefault();
        if (!results.hidden && currentResults.length) {
          openResult(selectedIndex);
        } else {
          render();
        }
      } else if (event.key === "Escape") {
        event.preventDefault();
        hide();
        input.blur();
      }
    });

    results.addEventListener("click", (event) => {
      const button = event.target.closest(".search-hit");
      if (!button) return;
      openResult(Number(button.getAttribute("data-result-index")));
    });

    document.addEventListener("click", (event) => {
      if (!event.target.closest(".search-shell")) hide();
    });

    document.addEventListener("keydown", (event) => {
      const target = event.target;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
      const isSlash = event.key === "/" && !typing && !event.ctrlKey && !event.metaKey && !event.altKey;
      const isCommandK = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k";
      if (isSlash || isCommandK) {
        event.preventDefault();
        input.focus();
        input.select();
        if (input.value.trim()) render();
      }
    });
  }

  function initQuiz() {
    const shell = $("#quizShell");
    if (!shell) return;

    const quizSize = 15;
    const bank = [
      {
        chapter: "第1章 · 声音与谱面",
        question: "音乐会音高 A4 的标准频率是多少？",
        options: ["220 Hz", "440 Hz", "523 Hz", "880 Hz"],
        answer: 1,
        explain: "1939 年国际会议正式确立 A4 = 440 Hz，1955 年国际标准化组织继续采用。频率翻倍对应高一个八度。"
      },
      {
        chapter: "第1章 · 声音与谱面",
        question: "音程 C–E 与 D–F 分别是？",
        options: ["大三度、小三度", "小三度、大三度", "纯四度、小三度", "大三度、小二度"],
        answer: 0,
        explain: "C–E 含 4 个半音，是大三度；D–F 含 3 个半音，是小三度。音程要同时看度数与半音数。"
      },
      {
        chapter: "第1章 · 声音与谱面",
        question: "两个单音频率分别为 440 Hz 和 443 Hz，同时发声时每秒产生多少个拍音？",
        options: ["1", "3", "6", "443"],
        answer: 1,
        explain: "拍音频率等于两频率之差：|443 − 440| = 3 Hz。"
      },
      {
        chapter: "第1章 · 声音与谱面",
        question: "关于五线谱与谱号，下列哪一项正确？",
        options: [
          "五线谱的横轴表示音高，纵轴表示时间",
          "高音谱号是 G 谱号，第二线对应 G4",
          "低音谱号是 C 谱号，第四线对应中央 C",
          "中音谱号的中心在三线，对应 G4"
        ],
        answer: 1,
        explain: "高音谱号的中心在第二线，指明 G4；低音谱号是 F 谱号，第四线是 F3；中音谱号是 C 谱号，中心第三线是 C4。"
      },
      {
        chapter: "第2章 · 振动与泛音",
        question: "一根弦的张力变为原来的 4 倍，长度与线密度不变，其基频将变为原来的？",
        options: ["不变", "变为 2 倍", "变为 4 倍", "变为 1/2"],
        answer: 1,
        explain: "梅森定律：f₁ = (1/2L)·√(T/ρ)。张力乘以 4，基频乘以 √4 = 2。"
      },
      {
        chapter: "第2章 · 振动与泛音",
        question: "均匀细弦上位移 u(x, t) 满足的一维振动方程是？",
        options: [
          "∂²u/∂t² = c² ∂²u/∂x²",
          "∂u/∂t = c ∂²u/∂x²",
          "∂²u/∂x² = c² ∂²u/∂t²",
          "∂u/∂t = c ∂u/∂x"
        ],
        answer: 0,
        explain: "一维波动方程是 ∂²u/∂t² = c²∂²u/∂x²，其中 c = √(T/ρ)。"
      },
      {
        chapter: "第2章 · 振动与泛音",
        question: "闭管的泛音列（谐波频率）是？",
        options: [
          "f, 2f, 3f, 4f, …",
          "f, 3f, 5f, 7f, …",
          "f, 4f, 7f, 10f, …",
          "2f, 4f, 6f, 8f, …"
        ],
        answer: 1,
        explain: "闭管一端是波节、一端是波腹，只能形成奇数倍频率：f, 3f, 5f, …。课件中的相应结论应理解为“只有奇次泛音”。"
      },
      {
        chapter: "第2章 · 振动与泛音",
        question: "在弦的中点 L/2 处拨弦，释放时初速度为 0，哪些模态会出现？",
        options: ["所有整数倍频率都会出现", "仅偶数倍频率", "仅奇数倍频率", "只有基频"],
        answer: 2,
        explain: "中点的振动始终保持关于 L/2 对称，因此反对称的偶数模态无法出现；傅里叶系数 a_n 在 n 偶数时为 0。"
      },
      {
        chapter: "第3章 · 律学",
        question: "三分损益法中，以宫的长度数值为 81，徵的长度数值是？",
        options: ["64", "72", "81", "108"],
        answer: 3,
        explain: "宫 81 乘以 4/3 得徵 108。数值越大，弦越长、音越低。"
      },
      {
        chapter: "第3章 · 律学",
        question: "十二平均律中，相邻半音的频率比是？",
        options: ["√2", "2^(1/12)", "3/2", "5/4"],
        answer: 1,
        explain: "把八度（频率比 2）等分为 12 个比值相等的半音，公比 r 满足 r¹² = 2，即 r = 2^(1/12) ≈ 1.05946。"
      },
      {
        chapter: "第3章 · 律学",
        question: "纯律中 C–E–G 大三和弦的频率比（最简整数比）是？",
        options: ["3 : 4 : 5", "4 : 5 : 6", "5 : 6 : 7", "6 : 8 : 9"],
        answer: 1,
        explain: "C=1、E=5/4、G=3/2，同乘以 4 得 4 : 5 : 6。"
      },
      {
        chapter: "第3章 · 律学",
        question: "两个频率 f₁ < f₂ 之间的音分数是？",
        options: [
          "1200 log₂(f₂/f₁)",
          "1200 log₁₀(f₂/f₁)",
          "100 log₂(f₂/f₁)",
          "log₂(f₂/f₁) ÷ 1200"
        ],
        answer: 0,
        explain: "音分以八度 1200 音分为基准，且频率比取以 2 为底的对数：c = 1200 log₂(f₂/f₁)。"
      },
      {
        chapter: "第3章 · 律学",
        question: "毕达哥拉斯音差（十二个纯五度与七个八度之差）约是多少音分？",
        options: ["约 2 音分", "约 21.5 音分", "约 23.5 音分", "约 100 音分"],
        answer: 2,
        explain: "(3/2)¹² / 2⁷ = 531441/524288 ≈ 1.01364，约为 23.46 音分。它与 81/80（约 21.5 音分）的谐调音差不同。"
      },
      {
        chapter: "第4章 · 节奏与模算术",
        question: "哈巴涅拉在 2/4 拍中，以十六分音符为时间单位，一个 8 单位周期内的起拍位置是？",
        options: ["{0, 2, 4, 6}", "{0, 3, 4, 6}", "{0, 2, 3, 5}", "{0, 4, 6, 7}"],
        answer: 1,
        explain: "课件把 2/4 小节分成 8 个十六分音符单位，哈巴涅拉的起拍在 0、3、4、6，对应 1-0-0-1-1-0-1-0 的 0–1 序列。"
      },
      {
        chapter: "第4章 · 节奏与模算术",
        question: "节奏奇性（rhythmic oddity）是指？",
        options: ["节奏没有休止符", "节奏中没有相隔半周期的对径起拍对", "所有相邻间距都相等", "起拍数目为奇数"],
        answer: 1,
        explain: "在圆周表示中把每个起拍与对径点相连：若起拍的对径点都不是起拍，就具有节奏奇性。"
      },
      {
        chapter: "第4章 · 节奏与模算术",
        question: "古巴颂乐 3–2 形式的距离序列是？",
        options: ["[2, 2, 3, 2, 3]", "[3, 3, 4, 2, 4]", "[3, 2, 2, 4, 5]", "[4, 3, 2, 3, 4]"],
        answer: 1,
        explain: "3–2 形式的起拍为 {0, 3, 6, 10, 12}，相邻间距依次为 3、3、4、2、4。"
      },
      {
        chapter: "第4章 · 节奏与模算术",
        question: "两个节奏型“轮廓同构”是指？",
        options: [
          "两个节奏型的起拍数相同",
          "一个轮廓序列经过循环移位可以得到另一个轮廓序列",
          "两个节奏型的间距序列完全相等",
          "两个节奏型的演奏速度相同"
        ],
        answer: 1,
        explain: "轮廓只记录相邻间距“增加、减少、不变”的模式；循环移位后相同，就称轮廓同构。"
      },
      {
        chapter: "第5章 · 调式与和弦",
        question: "C 大调的属七和弦包含哪些音？",
        options: ["C E G B", "G B D F", "F A C E", "A C E G"],
        answer: 1,
        explain: "C 大调的属音是 G，G 属七和弦为 G–B–D–F，其中 B–F 是三全音。"
      },
      {
        chapter: "第5章 · 调式与和弦",
        question: "三和弦的第一转位以哪个音为低音？",
        options: ["根音", "三音", "五音", "七音"],
        answer: 1,
        explain: "第一转位是三音在低音，三和弦的第一转位称“六和弦”，因为低音到高音形成六度。"
      },
      {
        chapter: "第5章 · 调式与和弦",
        question: "和声小调是把自然小调的哪一级升高半音？",
        options: ["第 VI 级", "第 VII 级", "第 III 级", "第 IV 级"],
        answer: 1,
        explain: "自然小调升高第 VII 级导音，得到和声小调；此时第 VI、VII 级之间形成增二度。"
      },
      {
        chapter: "第6章 · 旋律与对称",
        question: "十二音技术中，记号 R₂ 表示？",
        options: ["倒影音列", "移调音列", "逆行音列", "逆行倒影音列"],
        answer: 2,
        explain: "P 是移调（原形），I 是倒影，R 是逆行，RI 是逆行倒影；下标表示起始音级。"
      },
      {
        chapter: "第6章 · 旋律与对称",
        question: "在 C = 0 的音类编码下，把 D（音级 2）升高 10 个半音，得到的音类是？",
        options: ["C（0）", "B（11）", "D（2）", "E（4）"],
        answer: 0,
        explain: "T₁₀(D) = 2 + 10 = 12 ≡ 0 (mod 12)，即 C。"
      },
      {
        chapter: "第6章 · 旋律与对称",
        question: "由移调变换 T 与倒影变换 I 生成的群 D = ⟨T, I⟩ 的元素个数是？",
        options: ["12", "24", "48", "8"],
        answer: 1,
        explain: "D 包含 12 个移调 T₀…T₁₁ 和 12 个倒影 TₖI，共 24 个元素，同构于二面体群 D₂₄。"
      },
      {
        chapter: "第6章 · 旋律与对称",
        question: "从一个初始音列出发，移调、倒影、逆行、逆行倒影四类形式最多有多少个？",
        options: ["12", "24", "36", "48"],
        answer: 3,
        explain: "四类各 12 个：P₀…P₁₁、I₀…I₁₁、R₀…R₁₁、RI₀…RI₁₁，共 48 个，构成音列矩阵。"
      },
      {
        chapter: "第7章 · 音类集合与新黎曼",
        question: "C 大三和弦 {0, 4, 7} 的距离向量（音程向量）是？",
        options: ["(0, 0, 1, 1, 1, 0)", "(1, 1, 1, 0, 0, 0)", "(0, 1, 2, 1, 1, 1)", "(0, 0, 0, 3, 0, 0)"],
        answer: 0,
        explain: "三对音：C–E 距离 4，C–G 距离 5，E–G 距离 3，因此 δ = (0, 0, 1, 1, 1, 0)。"
      },
      {
        chapter: "第7章 · 音类集合与新黎曼",
        question: "福特名称 3-11 对应的集合类是？",
        options: ["大、小三和弦的集合类", "减三和弦的集合类", "五声音阶的集合类", "属七和弦的集合类"],
        answer: 0,
        explain: "大、小三和弦共有 24 个 pc 集，在 D = ⟨T, I⟩ 作用下处于同一条轨道，代表原型为 {0, 3, 7}。"
      },
      {
        chapter: "第7章 · 音类集合与新黎曼",
        question: "新黎曼平行变换 P 把 C 大三和弦变成？",
        options: ["c 小三和弦", "a 小三和弦", "e 小三和弦", "E♭ 大三和弦"],
        answer: 0,
        explain: "平行变换保持根音不变，把大三和弦的三音降低半音，得到同根音的小三和弦。R(C)=a、L(C)=e。"
      },
      {
        chapter: "第7章 · 音类集合与新黎曼",
        question: "新黎曼群 N = ⟨P, R, L⟩ 的结构是？",
        options: ["同构于 24 阶二面体群 D₂₄", "同构于 12 阶循环群 Z₁₂", "同构于对称群 S₁₂", "是无限群"],
        answer: 0,
        explain: "P、R、L 都是对合，且只用 R、L 就能生成整个群；N 与 D₂₄ 同构。"
      },
      {
        chapter: "第8章 · 整体序列与简约",
        question: "整体序列主义相对于勋伯格十二音技术的主要扩展是？",
        options: [
          "只对音高进行序列化",
          "把时值、力度、音区、音色等参数也纳入序列化",
          "只使用全音阶",
          "回到功能和声"
        ],
        answer: 1,
        explain: "整体序列主义把音高序列的原则推广至时值、力度、音区、音色等，代表人物包括巴比特、布列兹、韦伯恩、梅西安等。"
      },
      {
        chapter: "第8章 · 整体序列与简约",
        question: "在 12 拍循环模型中，恰有 4 个休止符且休止符不相邻，线性计数的节奏型共有多少个？",
        options: ["70", "105", "126", "495"],
        answer: 1,
        explain: "第一拍不是休止符时，余下 11 个拍位中选 4 个互不相邻，隔板压缩后为 C(8,4)=70 种；第一拍是休止符时，第 2、12 拍不能是休止符，3–11 的 9 个拍位中选 3 个互不相邻，压缩后为 C(7,3)=35 种；合计 105 种。"
      },
      {
        chapter: "第8章 · 整体序列与简约",
        question: "上述 12 拍节奏型在循环旋转下，用 Burnside 引理求得的等价类数是？",
        options: ["10", "12", "35", "105"],
        answer: 0,
        explain: "不动点数为 105 + 9 + 3 + 3 = 120，除以 12 得 10；即 10 条旋转等价类。"
      },
      {
        chapter: "第8章 · 整体序列与简约",
        question: "下列哪一组更符合简约主义音乐的特点？",
        options: [
          "序列化所有音乐参数",
          "有限的音高材料、重复、相位变化，并重新使用调性与自然音材料",
          "只使用无调性十二音列",
          "完全由偶然性决定每一个音"
        ],
        answer: 1,
        explain: "简约主义常被视为对整体序列主义复杂性及偶然音乐自由度的反拨，强调重复、相位、有限材料和调性回归。"
      },
      {
        chapter: "第9章 · 机器作曲",
        question: "马尔可夫性质的核心含义是？",
        options: [
          "下一个状态与所有过去状态都有关",
          "下一个状态的概率只依赖当前状态",
          "下一个状态一定等于当前状态",
          "各状态之间必须等概率"
        ],
        answer: 1,
        explain: "P(Xₙ₊₁ | Xₙ, …, X₀) = P(Xₙ₊₁ | Xₙ)；一阶马尔可夫链“遗忘过去，把握现在，影响将来”。"
      },
      {
        chapter: "第9章 · 机器作曲",
        question: "克恩伯格音乐骰子游戏中，两个骰子点数之和的概率分布是？",
        options: ["每个结果等概率 1/11", "呈三角形状，7 的概率最大", "正态分布，均值是 11", "只有 2 和 12 两种情况"],
        answer: 1,
        explain: "两个均匀骰子之和不是均匀分布：P(2)=1/36，P(4)=3/36，P(7)=6/36，P(12)=1/36。"
      },
      {
        chapter: "第9章 · 机器作曲",
        question: "遗传算法中，用来衡量每个个体“好坏”的函数叫作？",
        options: ["随机种子函数", "适应度函数", "转移概率矩阵", "音程向量"],
        answer: 1,
        explain: "适应度函数（fitness function）在音乐中可综合音程、节奏、调性等因素；算法据此选择亲本进行交叉、变异。"
      },
      {
        chapter: "第9章 · 机器作曲",
        question: "扩散模型生成新样本的基本思路是？",
        options: [
          "只在正向过程中加入噪声",
          "正向给数据加噪，并学习逆向去噪过程来生成样本",
          "只使用马尔可夫链来生成",
          "只通过规则作曲"
        ],
        answer: 1,
        explain: "扩散模型把数据逐步加噪，再训练模型从噪声逐步还原；生成时从噪声开始执行逆向去噪。"
      },
      {
        chapter: "历史与人物",
        question: "世界上较早通过精确计算提出十二平均律“新法密率”的中国学者是？",
        options: ["朱载堉", "蔡元定", "京房", "毕达哥拉斯"],
        answer: 0,
        explain: "朱载堉在《律吕精义》中给出 2 的 12 次方根（即 2^(1/12)≈1.059463）的 25 位有效数字，时间不晚于 1581 年。"
      },
      {
        chapter: "历史与人物",
        question: "课程中“Music is the arithmetic of sounds as optics is the geometry of light”这句话出自？",
        options: ["德彪西", "莱布尼茨", "西尔维斯特", "傅里叶"],
        answer: 0,
        explain: "这是法国作曲家德彪西的说法；莱布尼茨另有“音乐是不自觉的算术”的名言，西尔维斯特则把音乐比作感性中的数学。"
      },
      {
        chapter: "历史与人物",
        question: "巴赫《平均律钢琴曲集》标题中的“Wohltemperierte”更准确的含义是？",
        options: [
          "专指十二平均律",
          "指“良好的律制”，不一定等于十二平均律",
          "指纯律",
          "指毕达哥拉斯律"
        ],
        answer: 1,
        explain: "课件特别提醒：well-tempered 并无“平均”之意；今天常说的 equal temperament 是“等程律”，巴赫作品标题不能简单等同于现代十二平均律。"
      },
      {
        chapter: "历史与人物",
        question: "抽象群的定义最早出现在 1854 年哪位数学家的论文中？",
        options: ["伽罗瓦", "柯西", "凯莱", "泊松"],
        answer: 2,
        explain: "伽罗瓦、柯西等为群论奠定基础，1854 年凯莱的论文给出了抽象群的定义；因此更早的音乐家不可能自觉使用群论。"
      }
    ];

    const startPanel = $("#quizStart");
    const gamePanel = $("#quizGame");
    const resultPanel = $("#quizResult");
    const startButton = $("#quizStartBtn");
    const restartButton = $("#quizRestart");
    const nextButton = $("#quizNext");
    const optionsWrap = $("#quizOptions");
    const feedback = $("#quizFeedback");
    const questionOut = $("#quizQuestion");
    const tagOut = $("#quizTag");
    const counterOut = $("#quizCounter");
    const meter = $("#quizMeter");
    const progressText = $("#quizProgressText");
    const resultNumber = $("#quizResultNumber");
    const resultCopy = $("#quizResultCopy");
    const review = $("#quizReview");
    const bestOut = $("#quizBest");
    const bankSizeOuts = $$("[data-quiz-bank-size]");

    bankSizeOuts.forEach((element) => {
      element.textContent = String(bank.length);
    });
    const bestScore = store.get("mm-quiz-best", null);
    if (bestOut) bestOut.textContent = typeof bestScore === "number" ? `历史最佳：${bestScore} / ${quizSize}` : "历史最佳：—";

    const shuffle = (array) => {
      const copy = array.slice();
      for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    };

    let state = null;

    const showPanel = (panel) => {
      [startPanel, gamePanel, resultPanel].forEach((item) => {
        if (item) item.hidden = item !== panel;
        if (item === resultPanel) item.classList.toggle("is-visible", panel === resultPanel);
      });
    };

    const startQuiz = () => {
      const questions = shuffle(bank)
        .slice(0, quizSize)
        .map((item) => {
          const correctText = item.options[item.answer];
          return {
            ...item,
            correctText,
            shuffledOptions: shuffle(item.options.map((text) => ({ text, correct: text === correctText })))
          };
        });
      state = { questions, current: 0, answered: false, answers: [] };
      showPanel(gamePanel);
      renderQuestion();
    };

    const renderQuestion = () => {
      const item = state.questions[state.current];
      state.answered = false;
      if (tagOut) tagOut.textContent = item.chapter;
      if (questionOut) questionOut.textContent = item.question;
      if (counterOut) counterOut.textContent = `第 ${state.current + 1} / ${state.questions.length} 题`;
      if (progressText) progressText.textContent = `进度 ${state.current + 1} / ${state.questions.length}`;
      if (meter) meter.style.width = `${(state.current / state.questions.length) * 100}%`;
      if (feedback) {
        feedback.classList.remove("is-visible");
        feedback.innerHTML = "";
      }
      if (nextButton) nextButton.hidden = true;
      if (optionsWrap) {
        const letters = ["A", "B", "C", "D", "E"];
        optionsWrap.innerHTML = item.shuffledOptions
          .map(
            (option, index) =>
              `<button type="button" class="quiz-option" data-option="${index}"><span class="opt-letter">${letters[index]}</span><span>${escapeHtml(option.text)}</span></button>`
          )
          .join("");
      }
    };

    const finishQuiz = () => {
      const correctCount = state.answers.filter((answer) => answer.correct).length;
      if (resultNumber) resultNumber.textContent = String(correctCount);
      if (resultCopy) {
        resultCopy.textContent = `共 ${state.questions.length} 题，答对 ${correctCount} 题。`;
      }
      if (meter) meter.style.width = "100%";
      if (review) {
        review.innerHTML = state.questions
          .map((item, index) => {
            const answer = state.answers[index];
            const ok = answer && answer.correct;
            const chosen = answer ? answer.chosenText : "未作答";
            return `
              <div class="review-item${ok ? " is-correct" : ""}">
                <strong>${index + 1}. ${escapeHtml(item.question)}</strong>
                <span>你的答案：${escapeHtml(chosen)}　正确答案：${escapeHtml(item.correctText)}</span><br>
                <span>${escapeHtml(item.explain)}</span>
              </div>
            `;
          })
          .join("");
      }
      const previousBest = store.get("mm-quiz-best", null);
      if (typeof previousBest !== "number" || correctCount > previousBest) {
        store.set("mm-quiz-best", correctCount);
        if (bestOut) bestOut.textContent = `历史最佳：${correctCount} / ${quizSize}`;
      }
      showPanel(resultPanel);
    };

    if (optionsWrap) {
      optionsWrap.addEventListener("click", (event) => {
        const button = event.target.closest(".quiz-option");
        if (!button || !state || state.answered) return;
        const selected = Number(button.getAttribute("data-option"));
        const item = state.questions[state.current];
        const chosen = item.shuffledOptions[selected];
        const correctIndex = item.shuffledOptions.findIndex((option) => option.correct);
        state.answered = true;
        const isCorrect = chosen.correct;
        state.answers.push({
          chosenText: chosen.text,
          correctText: item.correctText,
          correct: isCorrect
        });
        $$(".quiz-option", optionsWrap).forEach((optionButton, index) => {
          optionButton.disabled = true;
          if (index === correctIndex) optionButton.classList.add("is-correct");
          if (index === selected && !isCorrect) optionButton.classList.add("is-wrong");
        });
        if (feedback) {
          feedback.innerHTML = `<strong>${isCorrect ? "答对了。" : "正确答案是：" + escapeHtml(item.correctText) + "。"}</strong> ${escapeHtml(item.explain)}`;
          feedback.classList.add("is-visible");
        }
        if (nextButton) {
          nextButton.hidden = false;
          nextButton.textContent = state.current === state.questions.length - 1 ? "查看结果" : "下一题";
          nextButton.focus({ preventScroll: true });
        }
      });
    }

    if (nextButton) {
      nextButton.addEventListener("click", () => {
        if (!state) return;
        if (state.current === state.questions.length - 1) {
          finishQuiz();
        } else {
          state.current += 1;
          renderQuestion();
          const firstOption = $("#quizOptions .quiz-option");
          if (firstOption) firstOption.focus({ preventScroll: true });
        }
      });
    }
    if (startButton) startButton.addEventListener("click", startQuiz);
    if (restartButton) {
      restartButton.addEventListener("click", () => {
        showPanel(startPanel);
        if (startButton) startButton.focus({ preventScroll: true });
      });
    }
  }

  function initGlossary() {
    const filter = $("#glossaryFilter");
    const rows = $$(".glossary-row");
    const count = $("#glossaryCount");
    const empty = $("#glossaryEmpty");
    if (!filter || !rows.length) return;

    const update = () => {
      const query = filter.value.trim().toLowerCase();
      let visible = 0;
      rows.forEach((row) => {
        const match = !query || row.textContent.toLowerCase().includes(query);
        row.hidden = !match;
        if (match) visible += 1;
      });
      if (count) count.textContent = query ? `显示 ${visible} / ${rows.length} 条` : `共 ${rows.length} 条术语`;
      if (empty) empty.hidden = visible > 0;
    };
    filter.addEventListener("input", update);
    filter.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        filter.value = "";
        update();
        filter.blur();
      }
    });
    update();
  }

  function initAll() {
    const modules = [
      ["navigation", initNavigation],
      ["keyboard", initKeyboard],
      ["overtone", initOvertone],
      ["tuning", initTuning],
      ["rhythm", initRhythmLab],
      ["circle-of-fifths", initCircleOfFifths],
      ["twelve-tone-matrix", initTwelveToneMatrix],
      ["pitch-class-analyzer", initPitchClassAnalyzer],
      ["neo-riemannian-lab", initPLRLab],
      ["quiz", initQuiz],
      ["glossary", initGlossary],
      ["search", initSearch]
    ];
    modules.forEach(([name, initializer]) => {
      try {
        initializer();
      } catch (error) {
        console.error(`[音乐与数学] ${name} 初始化失败`, error);
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAll);
  } else {
    initAll();
  }
})();
