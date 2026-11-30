"use strict";

(() => {
  const $ = (selector, scope = document) => scope.querySelector(selector);
  const $$ = (selector, scope = document) => Array.from(scope.querySelectorAll(selector));

  const API = "api/postcards";
  const STORAGE_KEY = "lizhenghao-19-postcards-v1";
  const AUTHOR_KEY_STORAGE = "lizhenghao-19-author-key-v1";
  const BGM_MUTED_KEY = "lizhenghao-19-bgm-muted-v1";
  const BGM_VOLUME = 1;
  const MAX_MESSAGE_LENGTH = 100;
  const MAX_CARDS = 60;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const authorKey = getOrCreateAuthorKey();

  const FALLBACK_CARDS = [
    {
      id: "seed-post-office",
      name: "生日邮局",
      message: "正浩，19岁生日快乐。愿新的一岁，所求皆如愿，所行皆坦途。",
      variant: 0,
      createdAt: "2026-11-30T00:00:00.000Z",
      updatedAt: "2026-11-30T00:00:00.000Z",
    },
    {
      id: "seed-the-wind",
      name: "今天的风",
      message: "愿你永远有蛋糕吃，有觉睡，有人爱，也永远有勇气去过想要的生活。",
      variant: 1,
      createdAt: "2026-11-30T00:00:01.000Z",
      updatedAt: "2026-11-30T00:00:01.000Z",
    },
    {
      id: "seed-a-star",
      name: "一颗星星",
      message: "19岁的你，请继续闪闪发光。我们会一直在你看得见的地方。",
      variant: 2,
      createdAt: "2026-11-30T00:00:02.000Z",
      updatedAt: "2026-11-30T00:00:02.000Z",
    },
  ];

  const state = {
    cards: [],
    active: 0,
    storage: "loading",
    editingId: null,
    saving: false,
    open: false,
    suppressClickUntil: 0,
    lastFocus: null,
    toastTimer: 0,
  };

  const stageShell = $(".stage-shell");
  const birthdayHead = $("#birthdayHead");
  const postcardHead = $("#postcardHead");
  const postcardStage = $("#postcardStage");
  const cake = $("#cake");
  const candlesEl = $("#candles");
  const blowButton = $("#blowButton");
  const preActions = $("#preActions");
  const skipToPostcards = $("#skipToPostcards");
  const replayButton = $("#replayButton");
  const deck = $("#deck");
  const deckShell = $(".deck-shell");
  const deckCount = $("#deckCount");
  const editCardButton = $("#editCard");
  const addCardButton = $("#addCard");
  const storageStatus = $("#storageStatus");
  const deckStatus = $(".deck-status");
  const footerStorage = $("#footerStorage");
  const toast = $("#toast");
  const bgm = $("#bgm");
  const soundToggle = $("#soundToggle");
  const editor = $("#editor");
  const editorForm = $("#editorForm");
  const editorTitle = $("#editorTitle");
  const editorSub = $("#editorSub");
  const editorNote = $("#editorNote");
  const editorCloseButton = $("#editorClose");
  const cancelEdit = $("#cancelEdit");
  const nameInput = $("#nameInput");
  const messageInput = $("#messageInput");
  const charCount = $("#charCount");
  const charHint = $("#charHint");
  const previewMount = $("#previewMount");
  const saveButton = $("#saveCard");
  const saveButtonLabel = $("span", saveButton);
  const confettiCanvas = $("#confettiCanvas");
  const celebrationFlash = $("#celebrationFlash");

  let openTimer = 0;
  let confettiTimer = 0;
  let flashTimer = 0;
  let confettiAnimation = 0;
  let confettiPieces = [];
  let confettiStartedAt = 0;
  let jukeboxTimer = 0;
  let dragState = null;
  let bgmEnabled = readBgmPreference();
  let bgmFadeFrame = 0;
  let bgmPauseTimer = 0;

  function createAuthorKey() {
    const bytes = new Uint8Array(32);
    if (window.crypto && typeof window.crypto.getRandomValues === "function") {
      window.crypto.getRandomValues(bytes);
    } else {
      for (let index = 0; index < bytes.length; index += 1) {
        bytes[index] = Math.floor(Math.random() * 256);
      }
    }
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  function getOrCreateAuthorKey() {
    try {
      const stored = window.localStorage.getItem(AUTHOR_KEY_STORAGE);
      if (stored && /^[a-f0-9]{64}$/i.test(stored)) return stored.toLowerCase();
    } catch {
      // Private browsing can refuse localStorage; fall through to a session key.
    }

    const generated = createAuthorKey();
    try {
      window.localStorage.setItem(AUTHOR_KEY_STORAGE, generated);
    } catch {
      // The key still works for this session even if it cannot be persisted.
    }
    return generated;
  }

  function canEditCard(card) {
    if (!card) return false;
    return state.storage === "local" || card.owned === true;
  }

  function readBgmPreference() {
    try {
      return window.localStorage.getItem(BGM_MUTED_KEY) !== "1";
    } catch {
      return true;
    }
  }

  function saveBgmPreference(enabled) {
    try {
      window.localStorage.setItem(BGM_MUTED_KEY, enabled ? "0" : "1");
    } catch {
      // The toggle still works for this session without persistence.
    }
  }

  function setSoundButton(playing) {
    if (!soundToggle) return;
    soundToggle.setAttribute("aria-pressed", String(playing));
    soundToggle.setAttribute(
      "aria-label",
      playing ? "关闭背景音乐" : bgmEnabled ? "播放背景音乐" : "开启背景音乐"
    );
    soundToggle.title = playing
      ? "背景音乐：瑞幸咖啡 · 点击暂停"
      : "背景音乐：瑞幸咖啡 · 点击播放";
  }

  function cancelBgmFade() {
    if (bgmFadeFrame) {
      window.cancelAnimationFrame(bgmFadeFrame);
      bgmFadeFrame = 0;
    }
  }

  function fadeBgm(target, duration = 700, onDone = null) {
    if (!bgm) return;
    cancelBgmFade();
    const from = bgm.volume;
    const startedAt = performance.now();

    const step = (now) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      bgm.volume = Math.min(1, Math.max(0, from + (target - from) * progress));
      if (progress < 1) {
        bgmFadeFrame = window.requestAnimationFrame(step);
      } else {
        bgmFadeFrame = 0;
        if (onDone) onDone();
      }
    };

    bgmFadeFrame = window.requestAnimationFrame(step);
  }

  function playBgm() {
    if (!bgm) return;

    window.clearTimeout(bgmPauseTimer);
    cancelBgmFade();
    bgm.volume = 0;

    let attempt;
    try {
      attempt = bgm.play();
    } catch {
      setSoundButton(false);
      return;
    }

    if (attempt && typeof attempt.then === "function") {
      attempt
        .then(() => {
          setSoundButton(true);
          fadeBgm(BGM_VOLUME, 1200);
        })
        .catch(() => {
          setSoundButton(false);
          showToast("背景音乐暂时无法播放，点右上角的音符可以再试一次。");
        });
    } else {
      setSoundButton(true);
      fadeBgm(BGM_VOLUME, 1200);
    }
  }

  function pauseBgm() {
    if (!bgm) return;
    setSoundButton(false);
    fadeBgm(0, 380, () => {
      if (!bgm.paused) bgm.pause();
    });
  }

  function toggleBgm() {
    if (!bgm) return;
    window.clearTimeout(bgmPauseTimer);

    if (bgm.paused) {
      bgmEnabled = true;
      saveBgmPreference(true);
      playBgm();
    } else {
      bgmEnabled = false;
      saveBgmPreference(false);
      pauseBgm();
    }
  }

  function startBgmFromGesture() {
    if (!bgm || !bgmEnabled || !bgm.paused) return;
    playBgm();
  }

  function pad(number) {
    return String(number).padStart(2, "0");
  }

  function charLength(value) {
    return Array.from(String(value || "")).length;
  }

  function makeId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return `local-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function safeString(value, max = Infinity) {
    return Array.from(String(value == null ? "" : value)).slice(0, max).join("");
  }

  function normalizeCard(card) {
    if (!card || typeof card !== "object") return null;

    const message = safeString(card.message, MAX_MESSAGE_LENGTH).trim();
    if (!message) return null;

    const variantNumber = Number(card.variant);
    const now = new Date().toISOString();

    return {
      id: card.id ? String(card.id) : makeId(),
      name: safeString(card.name, 16).trim() || "一位朋友",
      message,
      variant: [0, 1, 2, 3].includes(variantNumber) ? variantNumber : 0,
      createdAt: card.createdAt || now,
      updatedAt: card.updatedAt || card.createdAt || now,
      owned: card.owned === true,
    };
  }

  function formatCardDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "12.04";
    return `${pad(date.getMonth() + 1)}.${pad(date.getDate())}`;
  }

  function cloneFallbackCards() {
    return FALLBACK_CARDS.map((card) => ({ ...card }));
  }

  /* -------------------------------------------------------
     Decor: stars & candle field
     ------------------------------------------------------- */
  function buildStars() {
    const field = $("#starField");
    if (!field) return;

    const amount = window.innerWidth < 700 ? 38 : 68;
    const fragment = document.createDocumentFragment();

    for (let i = 0; i < amount; i += 1) {
      const star = document.createElement("span");
      const gold = Math.random() > 0.76;
      star.className = `star${gold ? " star-gold" : ""}`;
      star.style.setProperty("--size", `${(Math.random() * 1.6 + 0.8).toFixed(2)}px`);
      star.style.setProperty("--alpha", (Math.random() * 0.4 + 0.18).toFixed(2));
      star.style.setProperty("--duration", `${(Math.random() * 5 + 3).toFixed(2)}s`);
      star.style.setProperty("--delay", `${(-Math.random() * 7).toFixed(2)}s`);
      star.style.left = `${(Math.random() * 100).toFixed(2)}%`;
      star.style.top = `${(Math.random() * 100).toFixed(2)}%`;
      fragment.appendChild(star);
    }

    field.appendChild(fragment);
  }

  function buildCandles() {
    if (!candlesEl) return;

    candlesEl.setAttribute("aria-hidden", "true");

    const rows = [
      { y: 14, xs: [14, 29, 44, 59, 74, 88] },
      { y: 26, xs: [10, 25, 40, 55, 70, 85] },
      { y: 39, xs: [17, 29, 41, 53, 65, 77, 89] },
    ];

    let index = 0;
    const fragment = document.createDocumentFragment();

    rows.forEach((row, rowIndex) => {
      row.xs.forEach((x) => {
        const candle = document.createElement("span");
        const height = 25 + ((index * 3) % 9);
        const delay = index * 32 + (rowIndex * 17);
        candle.className = "candle";
        candle.style.setProperty("--x", `${x}%`);
        candle.style.setProperty("--y", `${row.y}%`);
        candle.style.setProperty("--h", `${height}px`);
        candle.style.setProperty("--delay", `${delay}ms`);
        candle.style.zIndex = String(rowIndex + 1);
        candle.innerHTML = '<i class="flame"></i><i class="smoke"></i>';
        fragment.appendChild(candle);
        index += 1;
      });
    });

    candlesEl.appendChild(fragment);
  }

  function buildFruitGarland() {
    const holder = $("#fruitGarland");
    if (!holder) return;

    const clusters = [
      { x: 10, b: 7.7, s: 1.03, r: -7 },
      { x: 36, b: 7.1, s: 0.9, r: 5 },
      { x: 64, b: 7.3, s: 0.97, r: -3 },
      { x: 90, b: 7.8, s: 1.06, r: 6 },
      { x: 23, b: 32.7, s: 0.86, r: 5 },
      { x: 50, b: 32.1, s: 0.98, r: -4 },
      { x: 77, b: 32.8, s: 0.88, r: 4 },
      { x: 34, b: 53.5, s: 0.72, r: -5 },
      { x: 66, b: 53.5, s: 0.74, r: 5 },
    ];

    const fragment = document.createDocumentFragment();

    clusters.forEach((position) => {
      const cluster = document.createElement("span");
      cluster.className = "fruit-cluster";
      cluster.style.setProperty("--x", `${position.x}%`);
      cluster.style.setProperty("--b", `${position.b}%`);
      cluster.style.setProperty("--s", position.s);
      cluster.style.setProperty("--r", `${position.r}deg`);
      cluster.innerHTML = `
        <i class="fruit-cherry cherry-a"></i>
        <i class="fruit-cherry cherry-b"></i>
        <i class="fruit-cherry cherry-c"></i>
        <i class="fruit-blue blue-a"></i>
        <i class="fruit-blue blue-b"></i>
        <b class="fruit-leaf leaf-a"></b>
        <b class="fruit-leaf leaf-b"></b>
      `;
      fragment.appendChild(cluster);
    });

    holder.appendChild(fragment);
  }

  /* -------------------------------------------------------
     Storage badge + card data
     ------------------------------------------------------- */
  function setStorage(mode) {
    state.storage = mode;

    deckStatus.classList.toggle("is-shared", mode === "shared");
    deckStatus.classList.toggle("is-local", mode === "local");

    if (mode === "shared") {
      storageStatus.textContent = "共享留言墙 · 保存后所有访客可见";
      footerStorage.textContent = "共享留言墙 · 只有作者可修改";
    } else if (mode === "local") {
      storageStatus.textContent = "本机模式 · 留言只保存在这台设备";
      footerStorage.textContent = "本机模式 · 共享留言请启动本地服务";
    } else {
      storageStatus.textContent = "正在连接留言墙…";
      footerStorage.textContent = "留言墙正在准备";
    }
  }

  function readLocalCards() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return null;
      return parsed
        .map((card) => normalizeCard({ ...card, owned: true }))
        .filter(Boolean)
        .slice(0, MAX_CARDS);
    } catch {
      return null;
    }
  }

  function saveLocalCards() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state.cards));
      return true;
    } catch {
      return false;
    }
  }

  function useLocalCards() {
    const stored = readLocalCards();
    state.cards =
      stored && stored.length
        ? stored
        : cloneFallbackCards()
            .map((card) => normalizeCard({ ...card, owned: true }))
            .filter(Boolean);

    if (!stored) saveLocalCards();
    setStorage("local");
    renderDeck();
    updateSkipLink();
  }

  async function requestJson(url, options = {}) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);

    try {
      const response = await fetch(url, {
        ...options,
        cache: "no-store",
        signal: controller.signal,
        headers: {
          Accept: "application/json",
          "X-Author-Key": authorKey,
          ...(options.body ? { "Content-Type": "application/json" } : {}),
          ...(options.headers || {}),
        },
      });

      let data = null;
      try {
        data = await response.json();
      } catch {
        // A static server may return HTML for unknown paths.
      }

      if (!response.ok) {
        throw new Error(data?.error || `留言墙没有回应（${response.status}）`);
      }

      return data;
    } catch (error) {
      if (error.name === "AbortError") {
        throw new Error("连接留言墙超时，请稍后再试。");
      }
      throw error;
    } finally {
      window.clearTimeout(timeout);
    }
  }

  async function loadCards() {
    setStorage("loading");

    if (window.location.protocol === "file:") {
      useLocalCards();
      return;
    }

    try {
      const data = await requestJson(API);
      if (!data || !Array.isArray(data.postcards)) {
        throw new Error("留言墙返回了奇怪的格式。");
      }

      state.cards = data.postcards
        .map((card) => normalizeCard(card))
        .filter(Boolean)
        .slice(0, MAX_CARDS);

      const firstOwnedIndex = state.cards.findIndex((card) => card.owned);
      if (firstOwnedIndex >= 0) state.active = firstOwnedIndex;

      setStorage("shared");
      renderDeck();
      updateSkipLink();
    } catch (error) {
      console.warn("Shared postcard data unavailable; falling back to local storage.", error);
      useLocalCards();
    }
  }

  function updateSkipLink() {
    if (!skipToPostcards) return;
    const show = state.cards.length > 0 && !state.open;
    skipToPostcards.hidden = !show;
    skipToPostcards.textContent = show
      ? `已有 ${state.cards.length} 张明信片，直接去看看`
      : "已有明信片，直接去看看";
  }

  /* -------------------------------------------------------
     Postcard rendering
     ------------------------------------------------------- */
  function buildPostcard(card, { preview = false, track = 0, locked = false } = {}) {
    const element = document.createElement(preview ? "div" : "button");
    if (!preview) element.type = "button";

    const isLong = charLength(card.message) > 64;
    element.className = [
      "postcard",
      `variant-${card.variant}`,
      isLong ? "is-long" : "",
      preview ? "is-preview" : "",
      locked ? "is-locked" : "",
    ]
      .filter(Boolean)
      .join(" ");

    if (preview) {
      element.setAttribute("aria-hidden", "true");
    } else {
      element.dataset.cardId = card.id;
      element.title = locked ? "这张明信片由原作者保留，只有本人可以修改" : "点开编辑这张明信片";
      element.setAttribute(
        "aria-label",
        locked ? `明信片，来自${card.name}。${card.message}` : `编辑明信片，来自${card.name}。${card.message}`
      );
    }

    element.innerHTML = `
      <span class="pc-stamp" aria-hidden="true"><b>19</b><small>POST</small></span>
      <span class="pc-postmark" aria-hidden="true">BIRTHDAY<br>12.04<br>2026</span>
      <span class="pc-kicker">
        ${track ? `<span class="pc-track">TRACK ${pad(track)}</span>` : ""}
        <span>POSTCARD · TO ZHENGHAO</span>
        ${locked ? "" : '<span class="pc-edit-mark">✎</span>'}
      </span>
      <span class="pc-message-wrap"><span class="pc-message"></span></span>
      <span class="pc-flower" aria-hidden="true">
        <svg viewBox="0 0 32 32">
          <path d="M16 27V12M16 18c-5 0-8-2-9-6 5-1 8 1 9 6ZM16 14c4-1 6-3 7-7-4 0-6 2-7 7Z"/>
          <path d="M9 28h14"/>
        </svg>
      </span>
      <span class="pc-sheen" aria-hidden="true"></span>
      <span class="pc-footer">
        <span class="pc-name"></span>
        <span class="pc-meta">
          <span class="pc-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
          <span class="pc-date"></span>
        </span>
      </span>
    `;

    $(".pc-message", element).textContent = card.message;
    $(".pc-name", element).textContent = card.name;
    $(".pc-date", element).textContent = formatCardDate(card.updatedAt || card.createdAt);

    return element;
  }

  function buildEmptyDeckCard() {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "postcard variant-0 is-front empty-postcard";
    button.innerHTML = `
      <span class="pc-stamp" aria-hidden="true"><b>19</b><small>POST</small></span>
      <span class="pc-postmark" aria-hidden="true">BIRTHDAY<br>12.04<br>2026</span>
      <span class="pc-kicker"><span>POSTCARD · TO ZHENGHAO</span></span>
      <span class="pc-message-wrap"><span class="pc-message">第一张明信片，等你来写。</span></span>
      <span class="pc-sheen" aria-hidden="true"></span>
      <span class="pc-footer">
        <span class="pc-name">还没有人落笔</span>
        <span class="pc-meta">
          <span class="pc-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
          <span class="pc-date">12.04</span>
        </span>
      </span>
    `;
    button.title = "写第一张明信片";
    return button;
  }

  function spawnJukeboxNotes() {
    if (!deckShell) return;

    const symbols = ["♪", "♫", "✦", "·", "♬", "♩"];
    const colors = ["#f4d79b", "#edc18b", "#e7ae91"];

    for (let index = 0; index < 10; index += 1) {
      const note = document.createElement("span");
      note.className = "juke-note";
      note.setAttribute("aria-hidden", "true");
      note.textContent = symbols[index % symbols.length];
      note.style.left = `${33 + Math.random() * 34}%`;
      note.style.top = `${40 + Math.random() * 16}%`;
      note.style.color = colors[index % colors.length];
      note.style.setProperty("--note-size", `${10 + Math.random() * 8}px`);
      note.style.setProperty("--note-dx", `${Math.round(Math.random() * 130 - 65)}px`);
      note.style.setProperty("--note-rot", `${Math.round(Math.random() * 54 - 27)}deg`);
      note.style.setProperty("--note-delay", `${index * 24}ms`);
      deckShell.appendChild(note);
      window.setTimeout(() => note.remove(), 1600);
    }
  }

  function playJukeboxEffect() {
    if (!postcardStage || !state.open) return;

    postcardStage.classList.remove("is-playing");
    // Restart the CSS light sequence even when the same track is chosen twice.
    void postcardStage.offsetWidth;
    postcardStage.classList.add("is-playing");
    window.clearTimeout(jukeboxTimer);
    jukeboxTimer = window.setTimeout(() => {
      postcardStage.classList.remove("is-playing");
    }, 1000);
    if (!reduceMotion) spawnJukeboxNotes();
  }

  function renderDeck({ focusFront = false } = {}) {
    const total = state.cards.length;
    deck.innerHTML = "";

    if (!total) {
      const empty = buildEmptyDeckCard();
      empty.addEventListener("click", () => openEditor(null, empty));
      deck.appendChild(empty);
      deckCount.textContent = "等待第一张明信片";
      editCardButton.disabled = true;
      editCardButton.textContent = "等待第一张明信片";
      addCardButton.disabled = state.storage === "loading" || total >= MAX_CARDS;
      if (focusFront) empty.focus({ preventScroll: true });
      return;
    }

    state.active = ((state.active % total) + total) % total;
    const activeIndex = state.active;
    const activeCard = state.cards[activeIndex];

    if (state.cards.length >= 3) {
      const leftIndex = (activeIndex - 1 + total) % total;
      const rightIndex = (activeIndex + 1) % total;
      const leftCard = buildPostcard(state.cards[leftIndex], { track: leftIndex + 1 });
      const rightCard = buildPostcard(state.cards[rightIndex], { track: rightIndex + 1 });

      leftCard.classList.add("is-left");
      rightCard.classList.add("is-right");
      leftCard.tabIndex = -1;
      rightCard.tabIndex = -1;
      leftCard.setAttribute("aria-hidden", "true");
      rightCard.setAttribute("aria-hidden", "true");

      leftCard.addEventListener("click", () => {
        if (Date.now() < state.suppressClickUntil) return;
        setActive(leftIndex, true);
      });
      rightCard.addEventListener("click", () => {
        if (Date.now() < state.suppressClickUntil) return;
        setActive(rightIndex, true);
      });

      deck.appendChild(leftCard);
      deck.appendChild(rightCard);
    }

    const activeEditable = canEditCard(activeCard);
    const front = buildPostcard(activeCard, {
      track: activeIndex + 1,
      locked: !activeEditable,
    });
    front.classList.add("is-front");
    front.addEventListener("click", () => {
      if (Date.now() < state.suppressClickUntil) return;
      if (!activeEditable) {
        showToast(`这张明信片是 ${activeCard.name} 写下的，只有原作者可以修改。`);
        return;
      }
      openEditor(activeCard, front);
    });
    deck.appendChild(front);

    deckCount.textContent = `${pad(activeIndex + 1)} / ${pad(total)} 张明信片`;
    editCardButton.disabled = !activeEditable;
    editCardButton.textContent = activeEditable ? "编辑这张明信片" : "仅原作者可编辑";
    editCardButton.title = activeEditable ? "" : "这张明信片由原作者保留，只有本人可以修改";
    addCardButton.disabled = state.storage === "loading" || total >= MAX_CARDS;

    if (focusFront) {
      window.requestAnimationFrame(() => {
        const frontElement = $(".postcard.is-front", deck);
        if (frontElement) frontElement.focus({ preventScroll: true });
      });
    }
  }

  function setActive(index, focusFront = false) {
    if (!state.cards.length) return;
    const total = state.cards.length;
    state.active = ((index % total) + total) % total;
    stageShell.classList.add("is-interacted");
    renderDeck({ focusFront });
    playJukeboxEffect();
  }

  function moveActive(direction) {
    if (state.cards.length < 2) return;
    setActive(state.active + direction, false);
  }

  /* -------------------------------------------------------
     Editor
     ------------------------------------------------------- */
  function getSelectedVariant() {
    const checked = $('input[name="variant"]:checked', editorForm);
    return checked ? Number(checked.value) : 0;
  }

  function setSelectedVariant(variant) {
    const input = $(`input[name="variant"][value="${variant}"]`, editorForm);
    if (input) input.checked = true;
  }

  function currentDraft() {
    const name = nameInput.value.trim() || "一位朋友";
    const message = messageInput.value.trim() || "你的祝福会出现在这里。";
    const variant = getSelectedVariant();

    return {
      id: state.editingId || "preview",
      name,
      message,
      variant,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }

  function updatePreview() {
    previewMount.innerHTML = "";
    previewMount.appendChild(buildPostcard(currentDraft(), { preview: true }));

    const length = charLength(messageInput.value);
    charCount.textContent = String(length);
    if (length === 0) {
      charHint.textContent = "写一句就好";
    } else if (length < 20) {
      charHint.textContent = "再多一点？";
    } else if (length > 80) {
      charHint.textContent = "心意已经很长了";
    } else {
      charHint.textContent = "刚刚好";
    }
  }

  function setSaving(saving) {
    state.saving = saving;
    saveButton.disabled = saving;
    editorCloseButton.disabled = saving;
    cancelEdit.disabled = saving;
    saveButtonLabel.textContent = saving ? "正在贴上去…" : state.editingId ? "保存这张明信片" : "把它贴到蛋糕上";
  }

  function openEditor(card = null, trigger = null) {
    if (state.storage === "loading") {
      showToast("留言墙还在连线，请稍等一下。");
      return;
    }

    if (card && !canEditCard(card)) {
      showToast(`这张明信片是 ${card.name} 写下的，只有原作者可以修改。`);
      return;
    }

    state.editingId = card ? card.id : null;
    state.lastFocus = trigger || document.activeElement;

    const isEditing = Boolean(card);
    editorTitle.textContent = isEditing ? "编辑这张明信片" : "写一张明信片";
    editorSub.textContent = isEditing
      ? "这是你写下的明信片。保存后，只有你可以再次修改它。"
      : "把想对正浩说的话写在这里，它会出现在蛋糕上。";
    editorNote.textContent = isEditing
      ? "保存后会替换原来的内容；其他访客可以阅读，但只有你能修改。"
      : state.storage === "shared"
        ? "保存后会立刻出现在所有访客的蛋糕上；之后只有当前浏览器可以修改它。"
        : "当前为本机模式，留言只保存在这台设备上。";
    editorNote.classList.toggle("is-warning", isEditing);
    saveButtonLabel.textContent = isEditing ? "保存这张明信片" : "把它贴到蛋糕上";

    nameInput.value = card && card.name !== "一位朋友" ? card.name : "";
    messageInput.value = card ? card.message : "";
    setSelectedVariant(card ? card.variant : 0);
    messageInput.setAttribute("aria-invalid", "false");
    charHint.classList.remove("is-error");
    updatePreview();

    if (typeof editor.showModal === "function" && !editor.open) {
      editor.showModal();
    } else if (!editor.open) {
      editor.setAttribute("open", "");
    }

    document.body.classList.add("is-editor-open");

    window.setTimeout(() => {
      if (isEditing) {
        messageInput.focus({ preventScroll: true });
        messageInput.setSelectionRange(messageInput.value.length, messageInput.value.length);
      } else {
        nameInput.focus({ preventScroll: true });
      }
    }, 60);
  }

  function closeEditor() {
    if (!editor.open) return;
    if (typeof editor.close === "function") editor.close();
    else editor.removeAttribute("open");
    document.body.classList.remove("is-editor-open");
  }

  async function savePostcard(event) {
    event.preventDefault();
    if (state.saving) return;

    const name = nameInput.value.trim() || "一位朋友";
    const message = messageInput.value.trim();
    const variant = getSelectedVariant();

    if (!message) {
      messageInput.setAttribute("aria-invalid", "true");
      messageInput.focus();
      charHint.textContent = "先写一句话吧";
      charHint.classList.add("is-error");
      return;
    }

    if (charLength(message) > MAX_MESSAGE_LENGTH) {
      showToast(`最多写 ${MAX_MESSAGE_LENGTH} 个字。`);
      return;
    }

    if (!state.editingId && state.cards.length >= MAX_CARDS) {
      showToast("蛋糕上的明信片已经很多啦。");
      return;
    }

    setSaving(true);
    const editingId = state.editingId;

    try {
      let savedCard;

      if (state.storage === "shared") {
        const url = editingId ? `${API}/${encodeURIComponent(editingId)}` : API;
        const method = editingId ? "PUT" : "POST";
        const data = await requestJson(url, {
          method,
          body: JSON.stringify({ name, message, variant }),
        });
        savedCard = normalizeCard(data?.postcard);
        if (!savedCard) throw new Error("留言墙没有返回这张明信片。");
        if (!editingId) savedCard.owned = true;
      } else {
        const timestamp = new Date().toISOString();
        if (editingId) {
          const existing = state.cards.find((card) => card.id === editingId);
          savedCard = normalizeCard({
            ...(existing || {}),
            id: editingId,
            name,
            message,
            variant,
            updatedAt: timestamp,
            owned: true,
          });
        } else {
          savedCard = normalizeCard({
            id: makeId(),
            name,
            message,
            variant,
            createdAt: timestamp,
            updatedAt: timestamp,
            owned: true,
          });
        }
        if (!savedCard) throw new Error("这张明信片的内容还不完整。");
      }

      if (editingId) {
        const index = state.cards.findIndex((card) => card.id === editingId);
        if (index >= 0) {
          state.cards[index] = savedCard;
          state.active = index;
        } else {
          state.cards.push(savedCard);
          state.active = state.cards.length - 1;
        }
      } else {
        state.cards.push(savedCard);
        state.active = state.cards.length - 1;
      }

      if (state.storage === "local") {
        const stored = saveLocalCards();
        if (!stored) showToast("已添加，但浏览器没有保存成功。");
      }

      renderDeck();
      closeEditor();
      updateSkipLink();

      window.requestAnimationFrame(() => {
        const front = $(".postcard.is-front", deck);
        if (front) front.focus({ preventScroll: true });
      });

      if (state.storage === "shared") {
        showToast(editingId ? "明信片已经更新。" : "明信片已经贴到蛋糕上。");
      } else {
        showToast(editingId ? "已更新，保存在这台设备上。" : "已保存，保存在这台设备上。");
      }
    } catch (error) {
      showToast(error.message || "明信片没有贴上去，请再试一次。");
    } finally {
      setSaving(false);
    }
  }

  /* -------------------------------------------------------
     Experience: candles, confetti, deck reveal
     ------------------------------------------------------- */
  function setExperienceOpen(open) {
    state.open = open;
    stageShell.classList.toggle("is-open", open);
    postcardHead.setAttribute("aria-hidden", String(!open));
    postcardStage.setAttribute("aria-hidden", String(!open));
    birthdayHead.setAttribute("aria-hidden", String(open));
    replayButton.hidden = !open;
    updateSkipLink();

    if (open) {
      preActions.setAttribute("aria-hidden", "true");
    } else {
      preActions.removeAttribute("aria-hidden");
    }
  }

  function startExperience(celebrate = true) {
    if (state.open && !state.saving) return;
    if (stageShell.classList.contains("is-blowing")) return;

    startBgmFromGesture();
    stageShell.classList.add("is-blowing");
    blowButton.disabled = true;
    blurActiveElement();

    if (celebrate && !reduceMotion) {
      confettiTimer = window.setTimeout(() => {
        celebrationFlash.classList.add("is-flashing");
        flashTimer = window.setTimeout(() => celebrationFlash.classList.remove("is-flashing"), 900);
        launchConfetti();
      }, 220);
    }

    const delay = reduceMotion ? 80 : celebrate ? 1750 : 220;

    openTimer = window.setTimeout(() => {
      setExperienceOpen(true);
      window.requestAnimationFrame(() => {
        const front = $(".postcard.is-front", deck);
        if (front) front.focus({ preventScroll: true });
        else addCardButton.focus({ preventScroll: true });
      });
    }, delay);
  }

  function resetExperience() {
    window.clearTimeout(openTimer);
    window.clearTimeout(confettiTimer);
    window.clearTimeout(flashTimer);
    window.clearTimeout(jukeboxTimer);
    stopConfetti();

    stageShell.classList.remove("is-open", "is-blowing", "is-interacted");
    postcardStage.classList.remove("is-playing");
    deckShell.querySelectorAll(".juke-note").forEach((note) => note.remove());
    celebrationFlash.classList.remove("is-flashing");
    setExperienceOpen(false);
    blowButton.disabled = false;
    saveButton.disabled = false;
    preActions.removeAttribute("aria-hidden");
    updateSkipLink();
    window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });

    window.setTimeout(() => {
      blowButton.focus({ preventScroll: true });
    }, reduceMotion ? 30 : 450);
  }

  function blurActiveElement() {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }

  /* -------------------------------------------------------
     Confetti canvas
     ------------------------------------------------------- */
  const CONFETTI_COLORS = ["#f5d58e", "#e6b365", "#e88d75", "#f6ead3", "#b6cba9", "#b9a6d1", "#ce8c9a"];

  function resizeConfettiCanvas() {
    if (!confettiCanvas) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = window.innerWidth;
    const height = window.innerHeight;
    confettiCanvas.width = Math.round(width * dpr);
    confettiCanvas.height = Math.round(height * dpr);
    const context = confettiCanvas.getContext("2d");
    if (!context) return null;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { context, width, height };
  }

  function makeConfettiPiece(x, y, origin) {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.25 + (origin === "left" ? 0.22 : origin === "right" ? -0.22 : 0);
    const speed = 6 + Math.random() * 12;
    const shapeRoll = Math.random();

    return {
      x,
      y,
      vx: Math.cos(angle) * speed + (Math.random() - 0.5) * 2.2,
      vy: Math.sin(angle) * speed - Math.random() * 3,
      width: 3 + Math.random() * 8,
      height: 5 + Math.random() * 12,
      color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
      rotation: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.24,
      shape: shapeRoll > 0.82 ? "circle" : shapeRoll > 0.68 ? "ribbon" : "rect",
      drift: (Math.random() - 0.5) * 0.055,
      life: 1,
    };
  }

  function launchConfetti() {
    if (!confettiCanvas || reduceMotion) return;

    const resized = resizeConfettiCanvas();
    if (!resized) return;
    const { context, width, height } = resized;
    confettiPieces = [];

    const origins = [
      { type: "center", x: width * 0.5, y: height * 0.6, count: width < 640 ? 105 : 175 },
      { type: "left", x: width * 0.08, y: height * 0.78, count: width < 640 ? 45 : 72 },
      { type: "right", x: width * 0.92, y: height * 0.78, count: width < 640 ? 45 : 72 },
    ];

    origins.forEach((origin) => {
      for (let i = 0; i < origin.count; i += 1) {
        confettiPieces.push(makeConfettiPiece(origin.x, origin.y, origin.type));
      }
    });

    // A gentle curtain from the top makes the first frame feel full-screen.
    for (let i = 0; i < (width < 640 ? 20 : 38); i += 1) {
      const piece = makeConfettiPiece(Math.random() * width, -20 - Math.random() * height * 0.3, "center");
      piece.vy = 2 + Math.random() * 4;
      piece.vx = (Math.random() - 0.5) * 1.4;
      piece.spin = (Math.random() - 0.5) * 0.18;
      confettiPieces.push(piece);
    }

    confettiStartedAt = performance.now();
    window.cancelAnimationFrame(confettiAnimation);

    function draw(now) {
      const elapsed = now - confettiStartedAt;
      context.clearRect(0, 0, width, height);

      confettiPieces.forEach((piece) => {
        piece.vy += 0.16;
        piece.vx += piece.drift;
        piece.vx *= 0.994;
        piece.vy *= 0.995;
        piece.x += piece.vx;
        piece.y += piece.vy;
        piece.rotation += piece.spin;

        const fade = elapsed < 4700 ? 1 : Math.max(0, 1 - (elapsed - 4700) / 1900);
        if (fade <= 0) return;

        context.save();
        context.globalAlpha = fade;
        context.translate(piece.x, piece.y);
        context.rotate(piece.rotation);
        context.fillStyle = piece.color;
        context.strokeStyle = piece.color;

        if (piece.shape === "circle") {
          context.beginPath();
          context.arc(0, 0, piece.width * 0.55, 0, Math.PI * 2);
          context.fill();
        } else if (piece.shape === "ribbon") {
          context.lineWidth = Math.max(2, piece.width * 0.55);
          context.lineCap = "round";
          context.beginPath();
          context.moveTo(-piece.width, -piece.height * 0.5);
          context.bezierCurveTo(
            piece.width * 0.8,
            -piece.height * 0.2,
            -piece.width * 0.8,
            piece.height * 0.2,
            piece.width,
            piece.height * 0.5
          );
          context.stroke();
        } else {
          context.fillRect(-piece.width / 2, -piece.height / 2, piece.width, piece.height);
        }

        context.restore();
      });

      if (elapsed < 6800) {
        confettiAnimation = window.requestAnimationFrame(draw);
      } else {
        context.clearRect(0, 0, width, height);
        confettiPieces = [];
      }
    }

    confettiAnimation = window.requestAnimationFrame(draw);
  }

  function stopConfetti() {
    window.cancelAnimationFrame(confettiAnimation);
    confettiPieces = [];
    if (confettiCanvas) {
      const context = confettiCanvas.getContext("2d");
      if (context) context.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
    }
  }

  /* -------------------------------------------------------
     Toast & misc
     ------------------------------------------------------- */
  function showToast(message, duration = 2800) {
    window.clearTimeout(state.toastTimer);
    toast.textContent = message;
    toast.classList.add("is-visible");
    state.toastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), duration);
  }

  function updateControlsAvailability() {
    const total = state.cards.length;
    const activeCard = state.cards[state.active];
    const activeEditable = canEditCard(activeCard);
    addCardButton.disabled = state.storage === "loading" || total >= MAX_CARDS;
    editCardButton.disabled = total === 0 || state.storage === "loading" || !activeEditable;
    editCardButton.textContent = total === 0
      ? "等待第一张明信片"
      : activeEditable
        ? "编辑这张明信片"
        : "仅原作者可编辑";
  }

  /* -------------------------------------------------------
     Events
     ------------------------------------------------------- */
  function bindEvents() {
    if (soundToggle) {
      soundToggle.addEventListener("click", toggleBgm);
    }

    if (bgm) {
      bgm.addEventListener("play", () => setSoundButton(true));
      bgm.addEventListener("pause", () => setSoundButton(false));
      bgm.addEventListener("error", () => setSoundButton(false));
    }

    blowButton.addEventListener("click", () => startExperience(true));

    skipToPostcards.addEventListener("click", () => {
      if (state.cards.length) startExperience(false);
    });

    replayButton.addEventListener("click", resetExperience);

    editCardButton.addEventListener("click", () => {
      if (state.storage === "loading") return;
      const card = state.cards[state.active];
      if (!card) {
        openEditor(null, editCardButton);
        return;
      }
      if (!canEditCard(card)) {
        showToast(`这张明信片是 ${card.name} 写下的，只有原作者可以修改。`);
        return;
      }
      const front = $(".postcard.is-front", deck);
      openEditor(card, front || editCardButton);
    });

    addCardButton.addEventListener("click", () => {
      if (state.cards.length >= MAX_CARDS) {
        showToast("蛋糕上的明信片已经很多啦。");
        return;
      }
      openEditor(null, addCardButton);
    });

    function finishCardDrag(event, cancelled = false) {
      if (!dragState) return;
      if (event && event.pointerId !== dragState.id) return;

      const dx = event ? event.clientX - dragState.x : 0;
      const dy = event ? event.clientY - dragState.y : 0;
      const moved = dragState.moved;

      dragState = null;
      deck.classList.remove("is-dragging");
      deck.style.setProperty("--drag-x", "0px");

      if (!moved) return;

      state.suppressClickUntil = Date.now() + 420;
      if (!cancelled && Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.35) {
        moveActive(dx > 0 ? -1 : 1);
      }
    }

    deck.addEventListener("pointerdown", (event) => {
      if (!state.open || dragState) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;

      dragState = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        moved: false,
        captured: false,
      };
    });

    deck.addEventListener("pointermove", (event) => {
      if (!dragState || event.pointerId !== dragState.id) return;

      const dx = event.clientX - dragState.x;
      const dy = event.clientY - dragState.y;

      if (!dragState.moved && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
        dragState.moved = true;
        deck.classList.add("is-dragging");
        try {
          deck.setPointerCapture(event.pointerId);
          dragState.captured = true;
        } catch {
          // Pointer capture is a nicety; dragging still works without it.
        }
      }
      if (!dragState.moved) return;

      event.preventDefault();
      const shift = Math.max(-95, Math.min(95, dx * 0.34));
      deck.style.setProperty("--drag-x", `${shift}px`);
    }, { passive: false });

    deck.addEventListener("pointerup", (event) => finishCardDrag(event, false));
    deck.addEventListener("pointercancel", (event) => finishCardDrag(event, true));
    window.addEventListener("pointerup", (event) => finishCardDrag(event, false));
    window.addEventListener("pointercancel", (event) => finishCardDrag(event, true));

    document.addEventListener("keydown", (event) => {
      if (editor.open || !state.open) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;

      if (event.key === "ArrowLeft") {
        event.preventDefault();
        moveActive(-1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        moveActive(1);
      }
    });

    editorForm.addEventListener("submit", savePostcard);

    [nameInput, messageInput].forEach((input) => {
      input.addEventListener("input", () => {
        messageInput.setAttribute("aria-invalid", "false");
        charHint.classList.remove("is-error");
        updatePreview();
      });
    });

    $$('input[name="variant"]', editorForm).forEach((input) => {
      input.addEventListener("change", updatePreview);
    });

    editorCloseButton.addEventListener("click", closeEditor);
    cancelEdit.addEventListener("click", closeEditor);

    editor.addEventListener("cancel", (event) => {
      if (state.saving) {
        event.preventDefault();
      }
    });

    editor.addEventListener("click", (event) => {
      if (event.target === editor && !state.saving) closeEditor();
    });

    editor.addEventListener("close", () => {
      document.body.classList.remove("is-editor-open");
      state.editingId = null;
      state.saving = false;
      saveButton.disabled = false;
      editorCloseButton.disabled = false;
      cancelEdit.disabled = false;
      saveButtonLabel.textContent = "把它贴到蛋糕上";
    });

    messageInput.addEventListener("keydown", (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        editorForm.requestSubmit();
      }
    });

    window.addEventListener("resize", () => {
      if (!reduceMotion && confettiPieces.length) {
        resizeConfettiCanvas();
      }
    });
  }

  function init() {
    buildStars();
    buildCandles();
    buildFruitGarland();
    setSoundButton(false);
    setStorage("loading");
    bindEvents();
    renderDeck();
    loadCards();
  }

  init();
})();
