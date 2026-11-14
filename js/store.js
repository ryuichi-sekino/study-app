import { db } from "./firebase.js";
import {
  collection, doc, getDocs, setDoc, increment, serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

// 学習記録のキー（カテゴリID__問題ID）
export const keyOf = (catId, itemId) => `${catId}__${itemId}`;

// 自分の学習記録をすべて取得 → Map(key → データ)
export async function getProgressMap(uid) {
  const snap = await getDocs(collection(db, "users", uid, "progress"));
  const map = new Map();
  snap.forEach((d) => map.set(d.id, d.data()));
  return map;
}

// 回答結果を保存（正解数・不正解数を加算、直近の結果を記録）
export function saveResult(uid, catId, itemId, ok) {
  return setDoc(doc(db, "users", uid, "progress", keyOf(catId, itemId)), {
    catId,
    itemId,
    lastResult: ok ? "ok" : "ng",
    correct: increment(ok ? 1 : 0),
    wrong: increment(ok ? 0 : 1),
    updatedAt: serverTimestamp()
  }, { merge: true });
}

// 栞のON/OFFを保存
export function setBookmark(uid, catId, itemId, flag) {
  return setDoc(doc(db, "users", uid, "progress", keyOf(catId, itemId)), {
    catId,
    itemId,
    bookmarked: flag,
    updatedAt: serverTimestamp()
  }, { merge: true });
}

// ---------- 出題中のデータ（この端末に保存：中断・再開用） ----------
const sessionKey = (uid) => `studySession:${uid}`;

export function saveSession(uid, s) {
  try {
    localStorage.setItem(sessionKey(uid), JSON.stringify(s));
  } catch (err) {
    console.error(err);
  }
}

export function loadSession(uid) {
  try {
    return JSON.parse(localStorage.getItem(sessionKey(uid)));
  } catch {
    return null;
  }
}

export function clearSession(uid) {
  try {
    localStorage.removeItem(sessionKey(uid));
  } catch {
    /* 何もしない */
  }
}

// 途中のセッションか（まだ最後まで解いていない）
export function isUnfinished(s) {
  return !!s && Array.isArray(s.items) && s.items.length > 0 && s.index < s.items.length;
}

// 配列をシャッフル
export function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
