// =========================================================
// 自分で作る問題のデータ操作
//   users/{uid}/myGroups/{groupId}              … カテゴリ（単語帳・4択それぞれ）
//   users/{uid}/myCategories/{catId}            … サブカテゴリ（groupId で親カテゴリを指す）
//   users/{uid}/myCategories/{catId}/items/{id} … 問題
//   groupId がない以前のサブカテゴリは「未分類」として扱う（データは書き換えない）
//   学習記録は今までと同じ users/{uid}/progress に保存
// =========================================================
import { db } from "./firebase.js";
import { keyOf } from "./store.js";
import {
  collection, doc, getDoc, getDocs, query, where,
  writeBatch, updateDoc, increment, serverTimestamp, setDoc
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

const BATCH_LIMIT = 400; // 1回のまとめ書き込みは500件まで（余裕をもって400）

const groupsCol = (uid) => collection(db, "users", uid, "myGroups");
const groupRef = (uid, gid) => doc(db, "users", uid, "myGroups", gid);
const decksCol = (uid) => collection(db, "users", uid, "myCategories");
const deckRef = (uid, catId) => doc(db, "users", uid, "myCategories", catId);
const itemsCol = (uid, catId) => collection(db, "users", uid, "myCategories", catId, "items");
const itemRef = (uid, catId, itemId) => doc(db, "users", uid, "myCategories", catId, "items", itemId);
const progressRef = (uid, catId, itemId) => doc(db, "users", uid, "progress", keyOf(catId, itemId));

// 配信された問題のIDと重ならないように "my_" を付けた自動ID
const newDeckId = (uid) => "my_" + doc(decksCol(uid)).id;
const newItemId = (uid, catId) => "m_" + doc(itemsCol(uid, catId)).id;

// 前後の空白を取り、改行コードをそろえる
export const clean = (v) => String(v ?? "").replace(/\r\n?/g, "\n").trim();

// ---------- カテゴリ ----------
export async function listGroups(uid, type) {
  const snap = await getDocs(query(groupsCol(uid), where("type", "==", type)));
  const list = [];
  snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
  // 作成順
  list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  return list;
}

export async function createGroup(uid, name, type) {
  const id = "g_" + doc(groupsCol(uid)).id;
  await setDoc(groupRef(uid, id), {
    name: clean(name), type, order: Date.now(),
    createdAt: serverTimestamp(), updatedAt: serverTimestamp()
  });
  return id;
}

export function renameGroup(uid, gid, name) {
  return updateDoc(groupRef(uid, gid), { name: clean(name), updatedAt: serverTimestamp() });
}

// カテゴリを削除（中のサブカテゴリ・問題・学習記録もすべて削除）
export async function deleteGroup(uid, gid, type) {
  const decks = await listDecks(uid, type);
  for (const d of decks.filter((d) => d.groupId === gid)) await deleteDeck(uid, d.id);
  const batch = writeBatch(db);
  batch.delete(groupRef(uid, gid));
  await batch.commit();
}

// カテゴリ → サブカテゴリの形にまとめる（groupId がない・親が消えたものは「未分類」）
export const UNGROUPED = "";
export function groupDecks(groups, decks) {
  const ids = new Set(groups.map((g) => g.id));
  const out = groups.map((g) => ({ ...g, decks: [] }));
  const byId = new Map(out.map((g) => [g.id, g]));
  const rest = [];
  for (const d of decks) {
    if (d.groupId && ids.has(d.groupId)) byId.get(d.groupId).decks.push(d);
    else rest.push(d);
  }
  for (const g of out) g.decks.sort((a, b) => (a.createdAt?.toMillis?.() ?? 0) - (b.createdAt?.toMillis?.() ?? 0));
  if (rest.length) out.push({ id: UNGROUPED, name: "未分類", virtual: true, decks: rest });
  return out;
}

// ---------- サブカテゴリ ----------
export async function listDecks(uid, type) {
  const snap = await getDocs(query(decksCol(uid), where("type", "==", type)));
  const list = [];
  snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
  // 更新日の新しい順
  list.sort((a, b) => (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0));
  return list;
}

export async function getDeck(uid, catId) {
  const snap = await getDoc(deckRef(uid, catId));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

export async function createDeck(uid, name, type, groupId = UNGROUPED) {
  const id = newDeckId(uid);
  const batch = writeBatch(db);
  batch.set(deckRef(uid, id), {
    name: clean(name), type, count: 0, groupId: groupId || null,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp()
  });
  await batch.commit();
  return id;
}

export function renameDeck(uid, catId, name) {
  return updateDoc(deckRef(uid, catId), { name: clean(name), updatedAt: serverTimestamp() });
}

// 名前と所属カテゴリを変更（IDは変えないので、問題・学習記録・栞はそのまま）
export function updateDeck(uid, catId, { name, groupId }) {
  return updateDoc(deckRef(uid, catId), { name: clean(name), groupId: groupId || null, updatedAt: serverTimestamp() });
}

// サブカテゴリを削除（問題・学習記録もすべて削除）
export async function deleteDeck(uid, catId) {
  const snap = await getDocs(itemsCol(uid, catId));
  const refs = [];
  snap.forEach((d) => {
    refs.push(d.ref);
    refs.push(progressRef(uid, catId, d.id));
  });
  for (let i = 0; i < refs.length; i += BATCH_LIMIT) {
    const batch = writeBatch(db);
    refs.slice(i, i + BATCH_LIMIT).forEach((r) => batch.delete(r));
    await batch.commit();
  }
  const last = writeBatch(db);
  last.delete(deckRef(uid, catId));
  await last.commit();
}

// ---------- 問題 ----------
export async function listItems(uid, catId) {
  const snap = await getDocs(itemsCol(uid, catId));
  const list = [];
  snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
  list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  return list;
}

export const MAX_CHOICES = 8; // 選択肢の上限
export const MIN_CHOICES = 2; // 選択肢の下限

// 保存済みの問題から正解の一覧を取り出す（以前の形式 answer だけの問題にも対応）
export const answersOf = (it) => (it.answers?.length ? it.answers : (it.answer ? [it.answer] : []));

// 入力内容を保存用の形にそろえる
//  4択：choices = [{ text, correct }]（空欄の選択肢は捨てる）
export function normalizeItem(type, input) {
  if (type === "card") {
    return { word: clean(input.word), meaning: clean(input.meaning) };
  }
  const choices = (input.choices || [])
    .map((c) => ({ text: clean(c.text), correct: !!c.correct }))
    .filter((c) => c.text);
  const answers = choices.filter((c) => c.correct).map((c) => c.text);
  return {
    question: clean(input.question),
    answer: answers[0] ?? "",   // 以前の形式・結果画面との互換用
    answers,
    wrong: choices.filter((c) => !c.correct).map((c) => c.text),
    explanation: clean(input.explanation)
  };
}

// 入力チェック（エラーがなければ空のオブジェクト）
export function validateItem(type, data) {
  const errors = {};
  if (type === "card") {
    if (!data.word) errors.word = "単語を入力してください";
    if (!data.meaning) errors.meaning = "意味を入力してください";
    return errors;
  }
  if (!data.question) errors.question = "問題文を入力してください";
  const all = [...data.answers, ...data.wrong];
  if (all.length < MIN_CHOICES) errors.choices = `選択肢を${MIN_CHOICES}つ以上入力してください`;
  else if (data.answers.length === 0) errors.choices = "正解の選択肢を1つ以上選んでください（左の○をタップ）";
  else if (data.wrong.length === 0) errors.choices = "すべてが正解になっています。不正解の選択肢を1つ以上入れてください";
  else if (new Set(all).size !== all.length) errors.choices = "同じ内容の選択肢があります";
  return errors;
}

export async function addItem(uid, catId, data) {
  const id = newItemId(uid, catId);
  const batch = writeBatch(db);
  batch.set(itemRef(uid, catId, id), { ...data, order: Date.now(), updatedAt: serverTimestamp() });
  batch.update(deckRef(uid, catId), { count: increment(1), updatedAt: serverTimestamp() });
  await batch.commit();
  return id;
}

// IDは変えないので、学習記録・栞はそのまま残る
export async function updateItem(uid, catId, itemId, data) {
  const batch = writeBatch(db);
  batch.update(itemRef(uid, catId, itemId), { ...data, updatedAt: serverTimestamp() });
  batch.update(deckRef(uid, catId), { updatedAt: serverTimestamp() });
  await batch.commit();
}

// 問題を削除（学習記録も一緒に削除）
export async function deleteItems(uid, catId, itemIds) {
  for (let i = 0; i < itemIds.length; i += BATCH_LIMIT / 2) {
    const part = itemIds.slice(i, i + BATCH_LIMIT / 2);
    const batch = writeBatch(db);
    part.forEach((id) => {
      batch.delete(itemRef(uid, catId, id));
      batch.delete(progressRef(uid, catId, id));
    });
    batch.update(deckRef(uid, catId), { count: increment(-part.length), updatedAt: serverTimestamp() });
    await batch.commit();
  }
}
// =========================================================
// 以前のExcel取り込み（配信された問題）を、自分の問題集へ1回だけ移す
//  - 問題の内容・並び順・学習記録（正解数・復習・栞）も引き継ぐ
//  - 4択で誤答が3つに足りない問題は、以前と同じく同じカテゴリの他の正解で補う
//  - 移し終えたら users/{uid}/meta/migration に印を付け、2回目以降は何もしない
// =========================================================
const migrationRef = (uid) => doc(db, "users", uid, "meta", "migration");
let migrating = null;

export function migrateSharedOnce(uid) {
  if (!migrating) migrating = runMigration(uid).catch((err) => {
    console.error("以前の問題の移行に失敗しました", err);
    migrating = null;
    return 0;
  });
  return migrating;
}

async function runMigration(uid) {
  const flag = await getDoc(migrationRef(uid));
  if (flag.exists()) return 0;

  const [catSnap, progSnap] = await Promise.all([
    getDocs(collection(db, "categories")),
    getDocs(collection(db, "users", uid, "progress"))
  ]);
  const progress = new Map();
  progSnap.forEach((d) => progress.set(d.id, d.data()));

  let moved = 0;
  for (const cat of catSnap.docs) {
    const c = cat.data();
    const itemSnap = await getDocs(collection(db, "categories", cat.id, "items"));
    if (itemSnap.empty) continue;
    const items = itemSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const pool = [...new Set(items.map((it) => it.answer).filter(Boolean))];

    const deckId = newDeckId(uid);
    const writes = [];
    writes.push([deckRef(uid, deckId), {
      name: c.name || cat.id, type: c.type === "quiz" ? "quiz" : "card", count: items.length,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    }]);

    items.forEach((it, i) => {
      const itemId = "m_" + it.id;
      let data;
      if (c.type === "quiz") {
        const answers = it.answers?.length ? it.answers : [it.answer].filter(Boolean);
        const wrong = [...(it.wrong || [])];
        for (const p of pool) {
          if (wrong.length >= 3) break;
          if (!answers.includes(p) && !wrong.includes(p)) wrong.push(p);
        }
        data = { question: it.question ?? "", answer: answers[0] ?? "", answers, wrong, explanation: it.explanation ?? "" };
      } else {
        data = { word: it.word ?? "", meaning: it.meaning ?? "" };
      }
      writes.push([itemRef(uid, deckId, itemId), { ...data, order: it.order ?? i, updatedAt: serverTimestamp() }]);

      const old = progress.get(keyOf(cat.id, it.id));
      if (old) writes.push([progressRef(uid, deckId, itemId), { ...old, catId: deckId, itemId }]);
    });

    for (let i = 0; i < writes.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      writes.slice(i, i + BATCH_LIMIT).forEach(([ref, data]) => batch.set(ref, data));
      await batch.commit();
    }
    moved++;
  }

  await setDoc(migrationRef(uid), { done: true, decks: moved, at: serverTimestamp() });
  return moved;
}
