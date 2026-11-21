import { db } from "./firebase.js";
import { requireLogin } from "./guard.js";
import { getProgressMap, keyOf, saveSession, shuffle } from "./store.js";
import { listDecks } from "./mystore.js";
import {
  collection, getDocs, query, where
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

const $ = (id) => document.getElementById(id);
const catList = $("catList");
const myCatList = $("myCatList");
const message = $("message");
const startBtn = $("startBtn");
const shuffleEl = $("shuffle");

// ---------- 状態（先に定義） ----------
const mode = new URLSearchParams(location.search).get("mode") === "quiz" ? "quiz" : "card";
const unit = mode === "card" ? "枚" : "問";
let user = null;
let cats = new Map();       // catId → カテゴリ情報（mine: true はオリジナル問題）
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
  const [catSnap, myDecks, prog] = await Promise.all([
    getDocs(query(collection(db, "categories"), where("type", "==", mode))),
    listDecks(user.uid, mode),
    getProgressMap(user.uid)
  ]);
  progress = prog;
  catSnap.forEach((d) => cats.set(d.id, d.data()));
  myDecks.forEach((d) => cats.set(d.id, { ...d, mine: true }));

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

function renderCategories() {
  catList.innerHTML = "";
  myCatList.innerHTML = "";

  const all = [...cats];
  const shared = all.filter(([, c]) => !c.mine).sort((a, b) => a[1].name.localeCompare(b[1].name, "ja"));
  const mine = all.filter(([, c]) => c.mine && (c.count || 0) > 0);

  // 最初に選んでおくカテゴリ（指定がなければ一覧の先頭）
  const first = (preselect && cats.has(preselect)) ? preselect : (shared[0] || mine[0])?.[0];

  $("sharedLabel").classList.toggle("hidden", shared.length === 0 && mine.length > 0);
  catList.classList.toggle("hidden", shared.length === 0 && mine.length > 0);
  $("myLabel").classList.toggle("hidden", mine.length === 0);
  myCatList.classList.toggle("hidden", mine.length === 0);

  if (shared.length === 0 && mine.length === 0) {
    const p = document.createElement("p");
    p.className = "sub";
    p.style.padding = "18px 16px";
    p.textContent = "カテゴリがありません。管理者にExcelの取り込みを依頼するか、「オリジナル問題」から問題を作成してください。";
    catList.appendChild(p);
    return;
  }

  shared.forEach(([catId, cat]) => catList.appendChild(makeRow(catId, cat, catId === first)));
  mine.forEach(([catId, cat]) => myCatList.appendChild(makeRow(catId, cat, catId === first)));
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
  [...document.querySelectorAll("#catList input:checked, #myCatList input:checked")].map((i) => i.value);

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

  if (selected.length === 0) message.textContent = "カテゴリを1つ以上選んでください";
  else if (n === 0 && filter === "review") message.textContent = "復習する問題はありません";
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
      const itemsRef = cats.get(catId).mine
        ? collection(db, "users", user.uid, "myCategories", catId, "items")
        : collection(db, "categories", catId, "items");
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
