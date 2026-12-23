// Connects Yuki's rota to Firebase (Firestore for shared data, anonymous sign-in, and Cloud Messaging for notifications).
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getFirestore, doc as fdoc, collection as fcol, getDoc, getDocs, setDoc, updateDoc, deleteDoc, addDoc, onSnapshot as fsnap, query, where as fwhere, orderBy as forder, limit as flimit } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getMessaging, getToken, onMessage, isSupported } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging.js";

const C = self.YUKI_CONFIG || {};
const out = { configured: false };

if (C.firebase && C.firebase.apiKey && C.firebase.projectId) {
  const app = initializeApp(C.firebase);
  const fs = getFirestore(app);
  const auth = getAuth(app);
  out.configured = true;
  const authed = new Promise((res, rej) => {
    onAuthStateChanged(auth, u => { if (u) res(u); });
    signInAnonymously(auth).catch(rej);
  });

  const snapW = s => ({ id: s.id, exists: s.exists(), data: () => s.data(), metadata: { fromCache: s.metadata.fromCache } });
  const docW = r => ({
    id: r.id, path: r.path,
    get: async () => snapW(await getDoc(r)),
    set: v => setDoc(r, v),
    update: v => updateDoc(r, v),
    delete: () => deleteDoc(r),
    onSnapshot: (n, e) => fsnap(r, s => n(snapW(s)), e)
  });
  const qW = (c, cons) => ({
    where: (a, o, v) => qW(c, [...cons, fwhere(a, o, v)]),
    orderBy: (f, d) => qW(c, [...cons, forder(f, d || "asc")]),
    limit: n => qW(c, [...cons, flimit(n)]),
    add: v => addDoc(c, v),
    doc: id => docW(id ? fdoc(c, id) : fdoc(c)),
    get: async () => { const s = await getDocs(query(c, ...cons)); return { docs: s.docs.map(snapW) }; },
    onSnapshot: (n, e) => fsnap(query(c, ...cons), s => n({ docs: s.docs.map(snapW), metadata: { fromCache: s.metadata.fromCache } }), e)
  });
  const mk = base => ({ doc: p => docW(fdoc(fs, base + p)), collection: p => qW(fcol(fs, base + p), []) });

  const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const genCode = () => { const a = new Uint32Array(8); crypto.getRandomValues(a); const c = [...a].map(n => ALPHA[n % ALPHA.length]).join(""); return c.slice(0, 4) + "-" + c.slice(4); };

  out.home = async code => {
    await authed;
    const s = await getDoc(fdoc(fs, "households/" + code));
    return s.exists() ? mk(`households/${code}/`) : null;
  };
  out.create = async defaults => {
    await authed;
    const code = genCode();
    await setDoc(fdoc(fs, "households/" + code), { created: new Date().toISOString() });
    const db = mk(`households/${code}/`);
    await db.doc("app/settings").set(defaults);
    return { code, db };
  };
  out.push = async (info, db) => {
    if (!(await isSupported())) throw new Error("unsupported");
    if (!C.vapidKey) throw new Error("no vapid key");
    const reg = await navigator.serviceWorker.register("./firebase-messaging-sw.js");
    await navigator.serviceWorker.ready;
    const token = await getToken(getMessaging(app), { vapidKey: C.vapidKey, serviceWorkerRegistration: reg });
    if (!token) throw new Error("no token");
    await db.doc("tokens/" + token).set({ ...info, at: new Date().toISOString() });
    try { localStorage.setItem("yuki.tok", token); } catch (e) {}
    return token;
  };
  out.onMessage = cb => { isSupported().then(ok => { if (ok) onMessage(getMessaging(app), p => cb(p.data || {})); }).catch(() => {}); };
} else {
  out.onMessage = () => {};
}

window.YDB = out;
dispatchEvent(new Event("ydb-ready"));
