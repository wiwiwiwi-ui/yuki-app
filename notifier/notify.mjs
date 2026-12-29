// Sends Yuki's turn reminders. Started every 5 minutes by cron-job.org (plus GitHub's hourly backup); sends once a day, at each home's reminder time.
import admin from "firebase-admin";

let sa = {};
try { sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || "{}"); } catch (e) {}
if (!sa.project_id) { console.log("No FIREBASE_SERVICE_ACCOUNT secret yet, nothing to send."); process.exit(0); }
admin.initializeApp({ credential: admin.credential.cert(sa) });
const db = admin.firestore(), msg = admin.messaging();

const [owner = "", repo = ""] = (process.env.GITHUB_REPOSITORY || "").split("/");
const SITE = process.env.SITE_URL || `https://${owner.toLowerCase()}.github.io/${repo}/`;
const TEST = process.env.TEST === "true";
const NOTE_TO = (process.env.NOTE_TO || "").trim().toLowerCase(), NOTE_TEXT = (process.env.NOTE_TEXT || "").trim().slice(0, 300);
const BASE_TASKS = ["feed", "litter", "change"], DEFE = { feed: 1, litter: 1, change: 7 };

const W = {
  en: { feed: "feeding", litter: "scooping the litter", change: "the deep clean", last: "last day for", and: " and ",
    title: (n, t) => `${n}, today you have: ${t} ♡`,
    bodies: [c => `Tap to check it off when it's done ✿`, c => `${c} says thank you in advance ♡`, c => `${c} is doing a slow blink at you.`],
    testT: "Hi from Yuki ♡", testB: "Notifications work! I'll ping you on your turn." },
  fr: { feed: "le repas", litter: "ramasser la litière", change: "le grand ménage", last: "dernier jour pour", and: " et ",
    title: (n, t) => `${n}, aujourd'hui tu as : ${t} ♡`,
    bodies: [c => `Touche pour cocher quand c'est fait ✿`, c => `${c} te dit merci d'avance ♡`, c => `${c} te fait un clignement d'yeux tout doux.`],
    testT: "Coucou de Yuki ♡", testB: "Les notifications marchent ! Je te ferai signe à ton tour." }
};

const dnum = s => { const [y, m, d] = s.split("-").map(Number); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };
const fromNum = n => new Date(n * 864e5).toISOString().slice(0, 10);
function localNow(tz) {
  let parts;
  try { parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date()); }
  catch (e) { return localNow("America/Toronto"); }
  const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: +p.hour, minute: +p.minute };
}

async function send(tok, title, body) {
  try {
    await msg.send({ token: tok.id, data: { title, body, url: SITE }, webpush: { headers: { Urgency: "high", TTL: "43200" }, fcmOptions: { link: SITE } } });
    return true;
  } catch (e) {
    console.log("A send failed:", e.code || e.message);
    if (["messaging/registration-token-not-registered", "messaging/invalid-registration-token", "messaging/invalid-argument"].includes(e.code)) await tok.ref.delete();
    return false;
  }
}

let sent = 0;
const homes = await db.collection("households").listDocuments();
console.log(`Homes: ${homes.length}`);
for (const h of homes) {
  const sSnap = await h.collection("app").doc("settings").get();
  if (!sSnap.exists) continue;
  const S = sSnap.data();
  const people = Array.isArray(S.people) ? S.people.map(String) : [];
  if (!people.length || !/^\d{4}-\d{2}-\d{2}$/.test(S.start || "")) continue;
  const toks = await h.collection("tokens").get();
  console.log(`Home found: ${people.length} people, ${toks.size} phone(s) with notifications on, reminder ${S.remind || "08:00"} (${S.tz || "America/Toronto"})`);
  if (toks.empty) continue;
  if (NOTE_TO && NOTE_TEXT) {
    // One-off note to one person only (matched by name), nothing else is sent.
    const idx = people.map((n, i) => n.trim().toLowerCase() === NOTE_TO ? i : -1).filter(i => i >= 0);
    let phones = 0;
    for (const t of toks.docs) {
      const v = t.data();
      if (NOTE_TO !== "everyone" && !idx.includes(+v.who) && String(v.name || "").trim().toLowerCase() !== NOTE_TO) continue;
      phones++;
      if (await send(t, `${S.cat || "Yuki"} ♡`, NOTE_TEXT)) sent++;
    }
    console.log(`One-off note: person matched ${idx.length ? "yes" : "no"}, phones for that person: ${phones}.`);
    continue;
  }
  if (TEST) {
    for (const t of toks.docs) { const L = W[t.data().lang === "fr" ? "fr" : "en"]; if (await send(t, L.testT, L.testB)) sent++; }
    continue;
  }
  const { date, hour, minute } = localNow(S.tz || "America/Toronto");
  const nowM = hour * 60 + minute, hm = v => { const [a, b] = String(v).split(":").map(n => parseInt(n, 10) || 0); return a * 60 + b; };
  const t1 = hm(/^\d{2}:\d{2}$/.test(S.remind || "") ? S.remind : "08:00");   // feeding, litter, deep clean
  const t2 = hm(/^\d{2}:\d{2}$/.test(S.remind2 || "") ? S.remind2 : "13:00"); // your own chores
  const metaRef = h.collection("app").doc("sent");
  const meta = (await metaRef.get()).data() || {};
  const doBase = nowM >= t1 && meta.date !== date, doCust = nowM >= t2 && meta.dateC !== date;
  console.log(`Local ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}: main reminder ${meta.date === date ? "already sent" : nowM >= t1 ? "due now" : "not yet"}, own-chores reminder ${meta.dateC === date ? "already sent" : nowM >= t2 ? "due now" : "not yet"}.`);
  if (!doBase && !doCust) continue;

  const custom = (Array.isArray(S.custom) ? S.custom : []).filter(c => c && /^c_[a-z0-9]{3,12}$/.test(c.id) && String(c.name || "").trim()).slice(0, 20);
  const CN = Object.fromEntries(custom.map(c => [c.id, String(c.name).trim().slice(0, 40)]));
  const N = people.length, every = S.every || {};
  const dueB = {}, dueC = {};
  const dayOf = iso => { try { return new Intl.DateTimeFormat("en-CA", { timeZone: S.tz || "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso)); } catch (e) { return String(iso).slice(0, 10); } };
  // Turn-swapping chores (deep clean + own chores): whoever was covered does the next one; the helper skips their next turn once.
  async function rotNext(task, q0) {
    const logs = (await h.collection("log").where("task", "==", task).get()).docs.map(x => x.data()).filter(v => v.at).sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const st = { q: q0, m: null, skip: {} };
    const who = () => { if (st.m !== null) return st.m; for (let i = 0; i < 3 * N && st.skip[st.q] > 0; i++) { st.skip[st.q]--; st.q = (st.q + 1) % N; } return st.q; };
    let lastD = null;
    for (const v of logs) {
      let d = Number.isInteger(v.who) && v.who >= 0 && v.who < N ? v.who : people.indexOf(String(v.by || ""));
      if (String(v.at) < "2026-12-29T00:00:00Z") { if (d < 0) d = st.q; st.q = (d + 1) % N; st.m = null; st.skip = {}; } // older check-offs: next = person after whoever did it
      else {
        const a = who(); if (d < 0) d = a;
        if (st.m !== null) st.m = null; else st.q = (st.q + 1) % N;
        if (d !== a) { st.m = a; st.skip[d] = (st.skip[d] || 0) + 1; }
      }
      let D = dayOf(v.at); if (/^\d{4}-\d{2}-\d{2}$/.test(v.s || "") && dnum(D) < dnum(v.s)) D = v.s; lastD = D;
    }
    return { any: logs.length > 0, lastD, who: who() };
  }
  if (doBase) for (const task of BASE_TASKS) {
    const e = Math.max(1, Math.min(365, Math.round(+every[task] || DEFE[task] || 7)));
    if (task === "change") { const r = await rotNext("change", 0); if (r.any) { if (dnum(r.lastD) + e <= dnum(date)) (dueB[r.who] = dueB[r.who] || []).push({ task, last: false }); continue; } }
    const k = Math.floor((dnum(date) - dnum(S.start)) / e);
    const s = fromNum(dnum(S.start) + k * e), end = fromNum(dnum(s) + e - 1);
    if (s !== date && end !== date) continue;
    if ((await h.collection("log").doc(`${task}-${s}`).get()).exists) continue;
    const who = ((k % N) + N) % N;
    (dueB[who] = dueB[who] || []).push({ task, last: e > 1 && end === date && s !== date });
  }
  if (doCust) for (const [idx, c] of custom.entries()) {
    const e = Math.max(1, Math.min(365, Math.round(+c.every) || 7));
    const r = await rotNext(c.id, ((idx % N) + N) % N);
    const s = r.any ? fromNum(dnum(r.lastD) + e) : (/^\d{4}-\d{2}-\d{2}$/.test(c.start || "") && c.start <= date ? c.start : date);
    if (dnum(s) > dnum(date)) continue;
    (dueC[r.who] = dueC[r.who] || []).push({ task: c.id, last: false });
  }
  const upd = {};
  if (doBase) { upd.date = date; upd.at = new Date().toISOString(); }
  if (doCust) { upd.dateC = date; upd.atC = new Date().toISOString(); }
  await metaRef.set(upd, { merge: true });
  for (const [label, due] of [["main", dueB], ["own chores", dueC]]) {
    if (!Object.keys(due).length) { if ((label === "main" && doBase) || (label !== "main" && doCust)) console.log(`${label}: nothing left to do for anyone.`); continue; }
    console.log(`${label}: due for ` + Object.entries(due).map(([w, l]) => `${people[w] ? "slot " + (+w + 1) : "?"} (${l.map(x => x.task.startsWith("c_") ? "own chore" : x.task).join(", ")})`).join("; "));
    for (const t of toks.docs) {
      const v = t.data(), who = +v.who;
      if (Number.isNaN(who) || !due[who]) continue;
      const L = W[v.lang === "fr" ? "fr" : "en"];
      const list = due[who].map(x => (x.last ? L.last + " " : "") + (L[x.task] || CN[x.task] || x.task));
      const txt = list.length > 1 ? list.slice(0, -1).join(", ") + L.and + list[list.length - 1] : list[0];
      const r = Math.floor(Math.random() * L.bodies.length);
      if (await send(t, L.title(people[who], txt), L.bodies[r](S.cat || "Yuki"))) sent++;
    }
  }
}
console.log(`Done. Notifications sent: ${sent}`);
