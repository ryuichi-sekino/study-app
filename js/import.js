import { db } from "./firebase.js";
import { requireLogin, isAdmin } from "./guard.js";
import * as XLSX from "https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs";
import {
  collection, doc, getDocs, writeBatch, serverTimestamp, deleteDoc
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

const $ = (id) => document.getElementById(id);
const fileInput = $("file");
const fileLabel = $("fileLabel");
const previewBox = $("previewBox");
const preview = $("preview");
const message = $("message");
const importBtn = $("importBtn");

// 必須の列名
const REQUIRED = { card: ["単語", "意味"], quiz: ["問題", "正解"] };
const LABEL = { card: "単語帳", quiz: "4択問題" };

// ---------- 状態（先に定義） ----------
let kind = "card";
let parsed = []; // [{ catId, name, type, items:[{id, data}], skipped }]
let allCats = []; // 登録済みのカテゴリ（全種類）

main().catch((err) => {
  console.error(err);
  message.textContent = "エラー：" + err.message;
});

async function main() {
  const user = await requireLogin();
  if (!(await isAdmin(user.uid))) {
    alert("管理者のみ利用できます");
    location.replace("home.html");
    return;
  }

  const seg = $("kindSeg");
  seg.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      seg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", String(b === btn)));
      kind = btn.dataset.value;
      renderCategories();
      if (fileInput.files[0]) handleFile();
    });
  });
  fileInput.addEventListener("change", handleFile);
  importBtn.addEventListener("click", doImport);

  await loadCategories();
}

// ---------- 登録済みのカテゴリ（一覧・削除） ----------
// Firestoreから全カテゴリを読み込む
async function loadCategories() {
  try {
    const snap = await getDocs(collection(db, "categories"));
    allCats = [];
    snap.forEach((d) => allCats.push({ id: d.id, ...d.data() }));
    allCats.sort((a, b) => (a.name || "").localeCompare(b.name || "", "ja"));
    renderCategories();
  } catch (err) {
    console.error(err);
    const box = $("catManage");
    box.innerHTML = "";
    const p = document.createElement("p");
    p.className = "error";
    p.style.padding = "16px 18px";
    p.textContent = "カテゴリを読み込めませんでした：" + err.message;
    box.appendChild(p);
  }
}

// 選択中のタブ（単語帳／4択問題）のカテゴリだけ表示
function renderCategories() {
  const box = $("catManage");
  const list = allCats.filter((c) => c.type === kind);

  box.innerHTML = "";
  if (list.length === 0) {
    const p = document.createElement("p");
    p.className = "sub";
    p.style.padding = "16px 18px";
    p.textContent = `${LABEL[kind]}のカテゴリはまだありません。`;
    box.appendChild(p);
    return;
  }

  for (const c of list) {
    const row = document.createElement("div");
    row.className = "manage-row";

    const texts = document.createElement("div");
    texts.className = "texts";
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = c.name || c.id;
    const info = document.createElement("span");
    info.className = "caption";
    info.textContent = `${c.count ?? 0}件`;
    texts.append(name, info);

    const del = document.createElement("button");
    del.type = "button";
    del.className = "btn-delete";
    del.textContent = "削除";
    del.setAttribute("aria-label", `${c.name || c.id}を削除`);
    del.addEventListener("click", () => deleteCategory(c, del));

    row.append(texts, del);
    box.appendChild(row);
  }
}

async function deleteCategory(cat, btn) {
  const label = `「${cat.name || cat.id}」（${LABEL[cat.type] || ""}・${cat.count ?? 0}件）`;
  if (!confirm(`${label}を削除しますか？\n全利用者のアプリから消えます。この操作は元に戻せません。`)) return;

  const manageMessage = $("manageMessage");
  manageMessage.className = "sub";
  manageMessage.textContent = "削除中…";
  btn.disabled = true;

  try {
    const catRef = doc(db, "categories", cat.id);
    const items = await getDocs(collection(catRef, "items"));
    const refs = [];
    items.forEach((d) => refs.push(d.ref));

    // 問題データを400件ずつ削除
    for (let i = 0; i < refs.length; i += 400) {
      const batch = writeBatch(db);
      refs.slice(i, i + 400).forEach((r) => batch.delete(r));
      await batch.commit();
    }
    // カテゴリ本体を削除
    await deleteDoc(catRef);

    manageMessage.className = "error success";
    manageMessage.textContent = `✓ ${label}を削除しました`;
    await loadCategories();
  } catch (err) {
    console.error(err);
    manageMessage.className = "error";
    manageMessage.textContent = "削除に失敗しました：" + err.message;
    btn.disabled = false;
  }
}

const text = (v) => String(v ?? "").trim();
const normKey = (k) => String(k).replace(/[\s\u3000]/g, ""); // 見出しの空白（全角含む）を除去

// 文字列から安定したIDを作る（16文字の英数字。どの環境でも同じ結果になる）
function makeId(source) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < source.length; i++) {
    const ch = source.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}

// ---------- Excel読み込み → プレビュー ----------
async function handleFile() {
  message.className = "error";
  message.textContent = "";
  parsed = [];
  importBtn.disabled = true;
  previewBox.classList.add("hidden");
  const file = fileInput.files[0];
  if (!file) return;
  fileLabel.textContent = file.name;

  try {
    const wb = XLSX.read(await file.arrayBuffer());
    const type = kind;
    const otherType = type === "card" ? "quiz" : "card";
    const problems = [];
    let looksLikeOther = false;

    for (const sheetName of wb.SheetNames) {
      const ws = wb.Sheets[sheetName];

      const headerRow = (XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" })[0] || [])
        .map(normKey).filter(Boolean);

      const missing = REQUIRED[type].filter((h) => !headerRow.includes(h));
      if (missing.length) {
        if (REQUIRED[otherType].every((h) => headerRow.includes(h))) looksLikeOther = true;
        problems.push(`シート「${sheetName}」：必要な列「${missing.join("・")}」がありません（見出し：${headerRow.join(", ") || "空"}）`);
        continue;
      }

      const rows = XLSX.utils.sheet_to_json(ws, { defval: "", raw: false }).map((r) =>
        Object.fromEntries(Object.entries(r).map(([k, v]) => [normKey(k), v]))
      );

      const map = new Map(); // ID重複時は後の行を優先
      let skipped = 0;

      for (const r of rows) {
        let key, data;
        if (type === "card") {
          const word = text(r["単語"]);
          const meaning = text(r["意味"]);
          if (!word || !meaning) { skipped++; continue; }
          key = word;
          data = { word, meaning };
        } else {
          const question = text(r["問題"]);
          const answer = text(r["正解"]);
          if (!question || !answer) { skipped++; continue; }
          const wrong = [r["誤答1"], r["誤答2"], r["誤答3"]].map(text).filter(Boolean);
          key = question;
          data = { question, answer, wrong, explanation: text(r["解説"]) };
        }
        const manualId = text(r["ID"]).replace(/\//g, "_");
        const id = manualId ? "id_" + manualId : makeId(key);
        map.set(id, data);
      }

      if (map.size === 0) {
        problems.push(`シート「${sheetName}」：データ行がありません（2行目以降が空、または必須列が空欄）`);
        continue;
      }

      parsed.push({
        catId: `${type}-${sheetName}`,
        name: sheetName,
        type,
        items: [...map].map(([id, data]) => ({ id, data })),
        skipped
      });
    }

    preview.innerHTML = "";
    for (const c of parsed) {
      const li = document.createElement("li");
      li.textContent = `${c.name}：${c.items.length} 件` + (c.skipped ? `（空欄でスキップ ${c.skipped} 行）` : "");
      preview.appendChild(li);
    }
    for (const p of problems) {
      const li = document.createElement("li");
      li.className = "ng";
      li.textContent = "取り込まない → " + p;
      preview.appendChild(li);
    }
    if (parsed.length || problems.length) previewBox.classList.remove("hidden");

    if (parsed.length === 0) {
      message.textContent = looksLikeOther
        ? `このファイルは「${LABEL[otherType]}」用の形式です。取り込み先を「${LABEL[otherType]}」に切り替えてください。`
        : `取り込めるデータがありません（必要な列：${REQUIRED[type].join("・")}）。`;
      return;
    }
    importBtn.disabled = false;
  } catch (err) {
    console.error(err);
    message.textContent = "ファイルを読み込めませんでした：" + err.message;
  }
}

// ---------- Firestoreへ書き込み（同名カテゴリは上書き） ----------
async function doImport() {
  importBtn.disabled = true;
  message.className = "sub";
  message.textContent = "取り込み中…";

  try {
    for (const cat of parsed) {
      const catRef = doc(db, "categories", cat.catId);
      const itemsCol = collection(catRef, "items");

      const existing = await getDocs(itemsCol);
      const newIds = new Set(cat.items.map((i) => i.id));
      const ops = [];

      existing.forEach((d) => {
        if (!newIds.has(d.id)) ops.push((b) => b.delete(d.ref));
      });
      cat.items.forEach((it, idx) =>
        ops.push((b) => b.set(doc(itemsCol, it.id), { ...it.data, order: idx }))
      );
      ops.push((b) => b.set(catRef, {
        name: cat.name,
        type: cat.type,
        count: cat.items.length,
        updatedAt: serverTimestamp()
      }));

      // 1回の書き込みは最大500件のため、400件ずつ分割
      for (let i = 0; i < ops.length; i += 400) {
        const batch = writeBatch(db);
        ops.slice(i, i + 400).forEach((f) => f(batch));
        await batch.commit();
      }
    }
    message.className = "error success";
    message.textContent = "✓ 取り込みが完了しました";
    await loadCategories();
  } catch (err) {
    console.error(err);
    message.className = "error";
    message.textContent = "取り込みに失敗しました：" + err.message;
  } finally {
    importBtn.disabled = false;
  }
}