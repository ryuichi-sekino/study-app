import { auth, db } from "./firebase.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

// 未ログインならログイン画面へ戻す
export function requireLogin() {
  return new Promise((resolve) => {
    const unsub = onAuthStateChanged(auth, (user) => {
      unsub();
      if (!user) {
        location.replace("index.html");
        return;
      }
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
  location.replace("index.html");
}
