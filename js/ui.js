// =========================================================
// 画面部品：シート・確認・スワイプ・メニュー・お知らせ
// =========================================================

// ---------- シート（下から出る入力画面） ----------
export function openSheet(el) {
  el.classList.remove("hidden");
  requestAnimationFrame(() => el.classList.add("show"));
  document.body.classList.add("no-scroll");
  const first = el.querySelector("[data-autofocus]");
  if (first) setTimeout(() => first.focus(), 260);
}

export function closeSheet(el) {
  el.classList.remove("show");
  document.body.classList.remove("no-scroll");
  setTimeout(() => el.classList.add("hidden"), 260);
}

// 背景をタップしたら閉じる
export function setupSheet(el, onClose) {
  el.addEventListener("click", (e) => {
    if (e.target === el) (onClose ? onClose() : closeSheet(el));
  });
}

// ---------- 確認（削除など） ----------
// 戻り値：OKなら true
export function confirmSheet({ title, message = "", okLabel = "削除", danger = true }) {
  return new Promise((resolve) => {
    const wrap = document.createElement("div");
    wrap.className = "sheet-backdrop action";
    wrap.innerHTML = `
      <div class="action-sheet" role="alertdialog" aria-modal="true">
        <div class="as-group">
          <div class="as-head"><p class="as-title"></p><p class="as-msg"></p></div>
          <button type="button" class="as-btn ok"></button>
        </div>
        <button type="button" class="as-btn cancel">キャンセル</button>
      </div>`;
    wrap.querySelector(".as-title").textContent = title;
    const msg = wrap.querySelector(".as-msg");
    if (message) msg.textContent = message; else msg.remove();
    const ok = wrap.querySelector(".ok");
    ok.textContent = okLabel;
    if (danger) ok.classList.add("danger");

    const done = (v) => {
      wrap.classList.remove("show");
      document.body.classList.remove("no-scroll");
      setTimeout(() => wrap.remove(), 260);
      resolve(v);
    };
    ok.addEventListener("click", () => done(true));
    wrap.querySelector(".cancel").addEventListener("click", () => done(false));
    wrap.addEventListener("click", (e) => { if (e.target === wrap) done(false); });

    document.body.appendChild(wrap);
    document.body.classList.add("no-scroll");
    requestAnimationFrame(() => wrap.classList.add("show"));
    wrap.querySelector(".cancel").focus();
  });
}

// ---------- 操作の選択（…ボタンから） ----------
// actions: [{ label, value, danger }]  戻り値：選んだ value（キャンセルは null）
export function actionSheet({ title = "", actions = [] }) {
  return new Promise((resolve) => {
    const wrap = document.createElement("div");
    wrap.className = "sheet-backdrop action";
    wrap.innerHTML = `
      <div class="action-sheet" role="dialog" aria-modal="true">
        <div class="as-group">${title ? '<div class="as-head"><p class="as-title"></p></div>' : ""}</div>
        <button type="button" class="as-btn cancel">キャンセル</button>
      </div>`;
    if (title) wrap.querySelector(".as-title").textContent = title;
    const group = wrap.querySelector(".as-group");
    const done = (v) => {
      wrap.classList.remove("show");
      document.body.classList.remove("no-scroll");
      setTimeout(() => wrap.remove(), 260);
      resolve(v);
    };
    for (const a of actions) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "as-btn" + (a.danger ? " danger" : "");
      b.textContent = a.label;
      b.addEventListener("click", () => done(a.value));
      group.appendChild(b);
    }
    wrap.querySelector(".cancel").addEventListener("click", () => done(null));
    wrap.addEventListener("click", (e) => { if (e.target === wrap) done(null); });
    document.body.appendChild(wrap);
    document.body.classList.add("no-scroll");
    requestAnimationFrame(() => wrap.classList.add("show"));
  });
}

// ---------- スワイプ（左にずらすと操作ボタンが出る） ----------
// 構造：.swipe > .swipe-actions（ボタン） + .swipe-content（行の本体）
let openRow = null;

export function closeSwipe() {
  if (!openRow) return;
  openRow.querySelector(".swipe-content").style.transform = "";
  openRow.classList.remove("open");
  openRow = null;
}

document.addEventListener("pointerdown", (e) => {
  if (openRow && !openRow.contains(e.target)) closeSwipe();
});

export function attachSwipe(row) {
  const content = row.querySelector(".swipe-content");
  const width = () => row.querySelector(".swipe-actions").offsetWidth;
  let sx = 0, sy = 0, dx = 0, base = 0;
  let tracking = false, decided = false, moved = false, timer = null;

  const open = () => {
    if (openRow && openRow !== row) closeSwipe();
    content.style.transform = `translateX(${-width()}px)`;
    row.classList.add("open");
    openRow = row;
  };
  const close = () => {
    content.style.transform = "";
    row.classList.remove("open");
    if (openRow === row) openRow = null;
  };

  content.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    sx = e.clientX; sy = e.clientY; dx = 0;
    tracking = true; decided = false; moved = false;
    base = row.classList.contains("open") ? -width() : 0;
    // 長押しでも開く
    clearTimeout(timer);
    timer = setTimeout(() => { tracking = false; moved = true; open(); }, 550);
  });

  content.addEventListener("pointermove", (e) => {
    if (!tracking) return;
    const mx = e.clientX - sx, my = e.clientY - sy;
    if (!decided) {
      if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
      clearTimeout(timer);
      decided = true;
      if (Math.abs(my) > Math.abs(mx)) { tracking = false; return; } // 縦スクロール
      moved = true;
      row.classList.add("swiping");
      content.setPointerCapture?.(e.pointerId);
      content.style.transition = "none";
      if (openRow && openRow !== row) closeSwipe();
    }
    dx = Math.min(0, Math.max(-width() - 24, base + mx));
    content.style.transform = `translateX(${dx}px)`;
  });

  const end = () => {
    clearTimeout(timer);
    if (!tracking) return;
    tracking = false;
    content.style.transition = "";
    row.classList.remove("swiping");
    if (!moved) return;
    if (dx < -width() / 2) open(); else close();
  };
  content.addEventListener("pointerup", end);
  content.addEventListener("pointercancel", end);

  // ずらした直後・開いているときのタップは「閉じる」だけ
  content.addEventListener("click", (e) => {
    if (moved || row.classList.contains("open")) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!moved) close();
      moved = false;
    }
  }, true);

  // PC：右クリックで開く
  content.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    row.classList.contains("open") ? close() : open();
  });
}

// ---------- メニュー（…ボタン） ----------
const menus = new Set();

export function closeMenus() {
  for (const { btn, menu } of menus) {
    menu.classList.add("hidden");
    btn.setAttribute("aria-expanded", "false");
  }
}

document.addEventListener("click", closeMenus);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenus(); });

export function setupMenu(btn, menu) {
  menus.add({ btn, menu });
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    const willShow = menu.classList.contains("hidden");
    closeMenus();
    if (willShow) {
      menu.classList.remove("hidden");
      btn.setAttribute("aria-expanded", "true");
    }
  });
}

// ---------- お知らせ（数秒で消える） ----------
export function toast(text) {
  const el = document.createElement("div");
  el.className = "toast";
  el.setAttribute("role", "status");
  el.textContent = text;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add("show"));
  setTimeout(() => {
    el.classList.remove("show");
    setTimeout(() => el.remove(), 300);
  }, 2200);
}

// 日付（11月14日）
export function shortDate(ts) {
  const d = ts?.toDate?.();
  return d ? d.toLocaleDateString("ja-JP", { month: "long", day: "numeric" }) : "";
}