import { db } from "./firebase.js";
import { requireLogin } from "./guard.js";
import { getProgressMap, keyOf, saveSession, shuffle } from "./store.js";
import { listDecks, listGroups, groupDecks, migrateSharedOnce } from "./mystore.js";
import { ownerOf, withOwner, setupOwnerPicker } from "./admin.js";
import {
  collection, getDocs
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

const $ = (id) => document.getElementById(id);
const catList = $("catList");
const message = $("message");
const startBtn = $("startBtn");
const shuffleEl = $("shuffle");

// ---------- 状態（先に定義） ----------
const mode = new URLSearchParams(location.search).get("mode") === "quiz" ? "quiz" : "card";
const unit = mode === "card" ? "枚" : "問";
let user = null;
let owner = null;          // 表示している問題の持ち主（通常は自分。管理者は他の人も選べる）
let cats = new Map();       // catId → サブカテゴリの情報
let groups = [];            // カテゴリ（decks にサブカテゴリ）
const preselect = new URLSearchParams(location.search).get("cat"); // 最初から選んでおくカテゴリ
let progress = new Map();   // key → 学習記録
let filter = "all";         // all / review / marked
let direction = "front";    // front / back
let limit = "20";           // 10 / 20 / 50 / all

main().catch((err) => {
  console.error(err);
  catList.innerHTML = "";
  const p = document.createElement("p");
  p.className = "error";
  p.style.padding = "18px 16px";
  p.textContent = "読み込みに失敗しました：" + err.message;
  catList.appendChild(p);
});

async function main() {
  $("title").textContent = mode === "card" ? "単語帳" : "4択問題";
  if (mode !== "card") $("dirRow").classList.add("hidden");

  setupSeg("filterSeg", (v) => { filter = v; updateStart(); });
  $("dirBtn").addEventListener("click", () => {
    direction = direction === "front" ? "back" : "front";
    const btn = $("dirBtn");
    btn.dataset.dir = direction;
    btn.setAttribute("aria-label", direction === "front"
      ? "出題の向き：単語から意味（タップで切り替え）"
      : "出題の向き：意味から単語（タップで切り替え）");
  });
  setupSeg("limitSeg", (v) => { limit = v; updateStart(); });
  startBtn.addEventListener("click", start);

  user = await requireLogin();
  owner = ownerOf(user);
  $("manageLink").href = withOwner(`my.html?type=${mode}`, user, owner);
  setupOwnerPicker($("ownerBar"), user, owner);
  if (owner === user.uid) await migrateSharedOnce(user.uid);   // 以前のExcel取り込み分があれば、初回だけ移す
  // 問題は持ち主のもの、学習記録はいつも自分のもの
  const [myGroups, myDecks, prog] = await Promise.all([
    listGroups(owner, mode),
    listDecks(owner, mode),
    getProgressMap(user.uid)
  ]);
  progress = prog;
  myDecks.forEach((d) => cats.set(d.id, d));
  groups = groupDecks(myGroups, myDecks);

  renderCategories();
  updateStart();
}

// ---------- 切り替えボタン ----------
function setupSeg(id, onChange) {
  const seg = $(id);
  seg.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      seg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", String(b === btn)));
      onChange(btn.dataset.value);
    });
  });
}

// ---------- カテゴリ一覧 ----------
function statsOf(catId) {
  let correct = 0, wrong = 0, review = 0, marked = 0;
  for (const p of progress.values()) {
    if (p.catId !== catId) continue;
    correct += p.correct || 0;
    wrong += p.wrong || 0;
    if (p.lastResult === "ng") review++;
    if (p.bookmarked) marked++;
  }
  const total = correct + wrong;
  return { total, rate: total ? Math.round((correct / total) * 100) : null, review, marked };
}

const ICON_DOWN = '<svg class="cat-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"></path></svg>';

// カテゴリをタップするとサブカテゴリが開く（アコーディオン）
function renderCategories() {
  catList.innerHTML = "";
  const shown = groups
    .map((g) => ({ ...g, decks: g.decks.filter((d) => (d.count || 0) > 0) }))
    .filter((g) => g.decks.length);

  if (shown.length === 0) {
    const box = document.createElement("div");
    box.className = "group";
    const inner = document.createElement("div");
    inner.className = "empty";
    if (owner !== user.uid) {
      inner.textContent = "このユーザーの問題はまだありません。";
    } else {
      inner.innerHTML = `問題がまだありません。<br>カテゴリを作って、間違えた問題や<br>覚えたい単語を追加していきましょう。`;
      const a = document.createElement("a");
      a.className = "btn btn-primary btn-small";
      a.style.marginTop = "14px";
      a.href = `my.html?type=${mode}`;
      a.textContent = "カテゴリを作る";
      inner.appendChild(a);
    }
    box.appendChild(inner);
    catList.appendChild(box);
    return;
  }

  // 最初から開いておくカテゴリ：指定されたサブカテゴリのカテゴリ（カテゴリが1つだけならそれ）
  const pre = preselect && cats.has(preselect) ? preselect : null;

  for (const g of shown) {
    const open = pre ? g.decks.some((d) => d.id === pre) : shown.length === 1;
    const block = document.createElement("section");
    block.className = "acc group" + (open ? " open" : "");

    const head = document.createElement("button");
    head.type = "button";
    head.className = "acc-head";
    head.setAttribute("aria-expanded", String(open));
    head.innerHTML = `<span class="texts"><span class="name"></span><span class="caption"></span></span><span class="acc-badge hidden"></span>${ICON_DOWN}`;
    head.querySelector(".name").textContent = g.name;
    const total = g.decks.reduce((n, d) => n + (d.count || 0), 0);
    head.querySelector(".caption").textContent = `サブカテゴリ ${g.decks.length} ・ ${total}${unit}`;

    const body = document.createElement("div");
    body.className = "acc-body";
    const tools = document.createElement("div");
    tools.className = "acc-tools";
    tools.innerHTML = `<button type="button" class="cat-toggle">すべて選択</button>`;
    body.appendChild(tools);
    g.decks.forEach((d) => body.appendChild(makeRow(d.id, d, d.id === pre)));

    const toggle = tools.querySelector(".cat-toggle");
    const badge = head.querySelector(".acc-badge");
    const sync = () => {
      const boxes = [...body.querySelectorAll("input")];
      const n = boxes.filter((b) => b.checked).length;
      toggle.textContent = n === boxes.length ? "選択を解除" : "すべて選択";
      badge.textContent = `${n}件選択`;
      badge.classList.toggle("hidden", n === 0);
    };
    toggle.addEventListener("click", () => {
      const boxes = [...body.querySelectorAll("input")];
      const all = boxes.every((b) => b.checked);
      boxes.forEach((b) => { b.checked = !all; });
      sync();
      updateStart();
    });
    body.addEventListener("change", sync);
    head.addEventListener("click", () => {
      const isOpen = block.classList.toggle("open");
      head.setAttribute("aria-expanded", String(isOpen));
    });
    sync();

    block.append(head, body);
    catList.appendChild(block);
  }
}

function makeRow(catId, cat, checked) {
  const s = statsOf(catId);

  const label = document.createElement("label");
  label.className = "check-row";

  const input = document.createElement("input");
  input.type = "checkbox";
  input.value = catId;
  input.checked = checked;
  input.addEventListener("change", updateStart);

  const mark = document.createElement("span");
  mark.className = "checkmark";
  mark.setAttribute("aria-hidden", "true");
  mark.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"></path></svg>';

  const texts = document.createElement("span");
  texts.className = "texts";
  const name = document.createElement("span");
  name.className = "name";
  name.textContent = cat.name;
  const info = document.createElement("span");
  info.className = "caption";
  info.textContent = s.total
    ? `正答率 ${s.rate}% ・ 復習 ${s.review} ・ 栞 ${s.marked}`
    : (s.marked ? `まだ学習していません ・ 栞 ${s.marked}` : "まだ学習していません");
  texts.append(name, info);

  const num = document.createElement("span");
  num.className = "num";
  num.textContent = cat.count ?? "";

  label.append(input, mark, texts, num);
  return label;
}

const selectedCats = () =>
  [...document.querySelectorAll("#catList input:checked")].map((i) => i.value);

// ---------- スタートボタンの表示（出題数） ----------
function availableCount(selected) {
  if (filter === "all") {
    return selected.reduce((n, id) => n + (cats.get(id)?.count || 0), 0);
  }
  let n = 0;
  for (const p of progress.values()) {
    if (!selected.includes(p.catId)) continue;
    if (filter === "review" && p.lastResult === "ng") n++;
    if (filter === "marked" && p.bookmarked) n++;
  }
  return n;
}

function updateStart() {
  message.textContent = "";
  const selected = selectedCats();
  // 出題方法とスタートは、サブカテゴリを選んでから表示
  const any = selected.length > 0;
  $("settingsBox").classList.toggle("hidden", !any);
  startBtn.classList.toggle("hidden", !any);
  const avail = availableCount(selected);
  const n = limit === "all" ? avail : Math.min(avail, Number(limit));

  startBtn.innerHTML = "";
  startBtn.append("スタート");
  if (selected.length && n > 0) {
    const c = document.createElement("span");
    c.className = "count";
    c.textContent = `${n}${unit}`;
    startBtn.append(c);
  }
  startBtn.disabled = selected.length === 0 || n === 0;

  if (!any) return;
  if (n === 0 && filter === "review") message.textContent = "復習する問題はありません";
  else if (n === 0 && filter === "marked") message.textContent = "栞をつけた問題はありません";
}

// ---------- スタート ----------
async function start() {
  const selected = selectedCats();
  if (selected.length === 0) return;

  startBtn.disabled = true;
  startBtn.textContent = "準備中…";
  try {
    let items = [];
    const pools = {}; // 4択の誤答自動生成用（カテゴリ内の全正解）

    for (const catId of selected) {
      const itemsRef = collection(db, "users", owner, "myCategories", catId, "items");
      const snap = await getDocs(itemsRef);
      const list = [];
      snap.forEach((d) => {
        const p = progress.get(keyOf(catId, d.id)) || {};
        list.push({
          catId,
          catName: cats.get(catId).name,
          id: d.id,
          ...d.data(),
          bookmarked: !!p.bookmarked,
          lastResult: p.lastResult || null
        });
      });
      list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      if (mode === "quiz") pools[catId] = [...new Set(list.map((it) => it.answer))];
      items.push(...list);
    }

    if (filter === "review") items = items.filter((it) => it.lastResult === "ng");
    if (filter === "marked") items = items.filter((it) => it.bookmarked);

    if (items.length === 0) {
      updateStart();
      message.textContent = filter === "review" ? "復習する問題はありません"
        : filter === "marked" ? "栞をつけた問題はありません" : "問題がありません";
      return;
    }

    if (shuffleEl.checked) shuffle(items);
    if (limit !== "all") items = items.slice(0, Number(limit));

    const label = selected.map((id) => cats.get(id).name).join("、");
    saveSession(user.uid, { mode, direction, items, pools, index: 0, results: [], label, startedAt: Date.now() });
    location.href = mode === "card" ? "card.html" : "quiz.html";
  } catch (err) {
    console.error(err);
    updateStart();
    message.textContent = "読み込みに失敗しました：" + err.message;
  }
}
