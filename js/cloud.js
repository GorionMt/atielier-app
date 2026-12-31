import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore,
  doc,
  setDoc,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyCg3eYKIFIYkFMXNHRvc5ZnMqUW35GikoI",
  authDomain: "atelie-casa-269fc.firebaseapp.com",
  projectId: "atelie-casa-269fc",
  storageBucket: "atelie-casa-269fc.firebasestorage.app",
  messagingSenderId: "844543321296",
  appId: "1:844543321296:web:f867f80772979b52adaad5"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const docRef = doc(db, "app_data", "atelie_principal");
const provider = new GoogleAuthProvider();

let ignoreNextSnapshot = false;
let currentUser = null;

export function getCloudUser() {
  return currentUser;
}

export async function loginWithGoogle() {
  return signInWithPopup(auth, provider);
}

export async function logoutCloud() {
  return signOut(auth);
}

export function onCloudAuthChange(callback) {
  return onAuthStateChanged(auth, (user) => {
    currentUser = user || null;
    callback(currentUser);
  });
}

export async function pushStateToCloud(state) {
  if (!navigator.onLine || !currentUser) return;
  try {
    ignoreNextSnapshot = true;
    await setDoc(docRef, {
      payload: JSON.stringify(state),
      updatedAt: Date.now()
    });
  } catch (err) {
    console.warn("Falha ao enviar para nuvem:", err);
  } finally {
    setTimeout(() => { ignoreNextSnapshot = false; }, 800);
  }
}

export function listenCloudState(onRemoteState) {
  if (!currentUser) return () => {};
  return onSnapshot(docRef, (snap) => {
    if (ignoreNextSnapshot || !snap.exists()) return;
    const data = snap.data();
    if (!data?.payload) return;
    try {
      const parsed = JSON.parse(data.payload);
      onRemoteState(parsed, data.updatedAt || 0);
    } catch (err) {
      console.warn("Erro ao ler dados da nuvem:", err);
    }
  }, (err) => {
    console.warn("Erro na escuta da nuvem (verifique e-mail autorizado):", err);
  });
}