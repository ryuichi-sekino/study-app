import { auth, db } from "./firebase.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";
import { doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

// ---------- 操作がない時間が続いたら自動でログアウト ----------
export const IDLE_LIMIT_MS = 60 * 60 * 1000;   // 1時間
const ACTIVE_KEY = "lastActiveAt";

// 最後に操作した時刻を記録（ログイン直後にも呼ぶ）
export function markActive() {
  try { localStorage.setItem(ACTIVE_KEY, String(Date.now())); } catch { /* 何もしない */ }
}
function lastActive() {
  try { return Number(localStorage.getItem(ACTIVE_KEY)) || 0; } catch { return 0; }
}
const isExpired = () => {
  const t = lastActive();
  return t > 0 && Date.now() - t > IDLE_LIMIT_MS;
};

let watching = false;
let lastWrite = 0;
function watchIdle() {
  if (watching) return;
  watching = true;
  // 操作のたびに記録（書き込みは最大10秒に1回）
  const touch = () => {
    if (isExpired()) { expire(); return; }
    const now = Date.now();
    if (now - lastWrite > 10000) { lastWrite = now; markActive(); }
  };
  ["pointerdown", "keydown", "wheel", "touchstart", "scroll"].forEach((ev) =>
    addEventListener(ev, touch, { passive: true, capture: true }));
  // 画面に戻ってきたとき・開きっぱなしのときも確認
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && isExpired()) expire(); });
  setInterval(() => { if (isExpired()) expire(); }, 60 * 1000);
}

let expiring = false;
async function expire() {
  if (expiring) return;
  expiring = true;
  try { await signOut(auth); } catch { /* 何もしない */ }
  try { localStorage.removeItem(ACTIVE_KEY); } catch { /* 何もしない */ }
  // 途中の学習データ（この端末の保存分）は消さない → 再ログイン後に続きから再開できる
  location.replace("index.html?expired=1");
}

// 管理者のユーザー一覧用に、自分のメールアドレスを users/{uid} に登録（起動ごとに1回・裏で実行）
function registerProfile(user) {
  try {
    if (sessionStorage.getItem("profileSaved") === user.uid) return;
    sessionStorage.setItem("profileSaved", user.uid);
  } catch { /* 何もしない */ }
  setDoc(doc(db, "users", user.uid), { email: user.email || "", lastLoginAt: serverTimestamp() }, { merge: true })
    .catch((err) => console.warn("ユーザー情報を保存できませんでした", err));
}

// 未ログインならログイン画面へ戻す
export function requireLogin() {
  return new Promise((resolve) => {
    const unsub = onAuthStateChanged(auth, (user) => {
      unsub();
      if (!user) {
        location.replace("index.html");
        return;
      }
      if (isExpired()) { expire(); return; }
      markActive();
      watchIdle();
      registerProfile(user);
      resolve(user);
    });
  });
}

// 管理者かどうか（admins/{uid} が存在するか）
export async function isAdmin(uid) {
  try {
    const snap = await getDoc(doc(db, "admins", uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function logout() {
  await signOut(auth);
  try { localStorage.removeItem(ACTIVE_KEY); } catch { /* 何もしない */ }
  location.replace("index.html");
}
