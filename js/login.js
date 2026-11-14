import { auth } from "./firebase.js";
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";

const form = document.getElementById("form");
const email = document.getElementById("email");
const password = document.getElementById("password");
const submit = document.getElementById("submit");
const error = document.getElementById("error");
const tabLogin = document.getElementById("tabLogin");
const tabSignup = document.getElementById("tabSignup");

let mode = "login"; // "login" or "signup"

// すでにログイン済みならホームへ（ページを開いたときの1回だけ確認）
const unsubscribe = onAuthStateChanged(auth, (user) => {
  unsubscribe();
  if (user) location.replace("home.html");
});

// ブラウザのパスワード保存機能に、ログイン情報を伝える（対応ブラウザのみ）
async function storeCredential() {
  if (!window.PasswordCredential || !navigator.credentials) return;
  try {
    const cred = new PasswordCredential({ id: email.value, password: password.value });
    await navigator.credentials.store(cred);
  } catch {
    /* 保存されなくてもログインには影響しない */
  }
}

function setMode(next) {
  mode = next;
  const isLogin = mode === "login";
  tabLogin.setAttribute("aria-checked", String(isLogin));
  tabSignup.setAttribute("aria-checked", String(!isLogin));
  submit.textContent = isLogin ? "ログイン" : "登録してはじめる";
  password.autocomplete = isLogin ? "current-password" : "new-password";
  error.textContent = "";
}
tabLogin.addEventListener("click", () => setMode("login"));
tabSignup.addEventListener("click", () => setMode("signup"));

// エラーメッセージを日本語に
function toMessage(code) {
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "メールアドレスまたはパスワードが違います";
    case "auth/email-already-in-use":
      return "このメールアドレスは登録済みです";
    case "auth/weak-password":
      return "パスワードは6文字以上にしてください";
    case "auth/invalid-email":
      return "メールアドレスの形式が正しくありません";
    case "auth/too-many-requests":
      return "試行回数が多すぎます。しばらくしてからお試しください";
    case "auth/network-request-failed":
      return "通信に失敗しました。接続を確認してください";
    default:
      return "エラーが発生しました（" + code + "）";
  }
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  error.textContent = "";
  submit.disabled = true;
  try {
    if (mode === "login") {
      await signInWithEmailAndPassword(auth, email.value, password.value);
    } else {
      await createUserWithEmailAndPassword(auth, email.value, password.value);
    }
    await storeCredential();
    location.replace("home.html");
  } catch (err) {
    error.textContent = toMessage(err.code);
  } finally {
    submit.disabled = false;
  }
});
