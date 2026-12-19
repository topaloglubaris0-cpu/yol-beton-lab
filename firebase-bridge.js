/* YOL & BETON - Firebase ortak kayıt ve giriş köprüsü */
(() => {
  const firebaseConfig = {
    apiKey: "AIzaSyCTjwR67VK0pXv3wmTji8-OkF1gLLb3wr0",
    authDomain: "yol-beton-yonetim.firebaseapp.com",
    projectId: "yol-beton-yonetim",
    storageBucket: "yol-beton-yonetim.firebasestorage.app",
    messagingSenderId: "125823619599",
    appId: "1:125823619599:web:537ee33c5e25304c75097a"
  };
  const ADMIN_UID = "rBr7GmBMUKh4lX9gHjh3JE7C54k2";
  const STAFF_UID = "7xON7ngXqjQYo8Iwp5blxFJvJQd2";
  const keys = {
    crushing: "yb_crushing_records",
    field: "yb_field_records",
    pours: "yb_pour_records",
    transport: "yb_transport_records",
    asphalt: "yb_asphalt_records",
    fleetVehicles: "yb_fleet_vehicles",
    fleetLogs: "yb_fleet_logs",
    finance: "yb_finance_records",
    stock: "yb_stock_records",
    personnel: "yb_personnel_records",
    attendance: "yb_attendance_records",
    purchase: "yb_purchase_records",
    safety: "yb_safety_records",
    documents: "yb_document_records"
  };
  const gate = document.getElementById("yb-auth-gate");
  const appShell = document.getElementById("yb-app-shell");
  const loginForm = document.getElementById("yb-login-form");
  const loginError = document.getElementById("yb-login-error");
  const loginButton = document.getElementById("yb-login-button");
  let auth, db, currentUser = null, syncing = false, readyResolve, stopListening = null;
  const previousRecords = {};
  const ready = new Promise(resolve => { readyResolve = resolve; });
  window.ybFirebaseReady = ready;
  window.ybCanDelete = () => !!currentUser && currentUser.uid === ADMIN_UID;
  window.ybCurrentRole = () => currentUser && currentUser.uid === ADMIN_UID ? "Yönetici" : "Şef";
  const setMessage = message => { if (loginError) loginError.textContent = message || ""; };
  const showGate = () => { if (gate) gate.classList.remove("hidden"); if (appShell) appShell.classList.add("hidden"); };
  const showApp = () => { if (gate) gate.classList.add("hidden"); if (appShell) appShell.classList.remove("hidden"); };
  const docId = (type, id) => type + "__" + encodeURIComponent(String(id));
  const parseLocal = key => { try { const v = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(v) ? v : []; } catch (_) { return []; } };

  // Filo modülü için açık ve doğrulanabilir Firestore yazımı.
  window.ybSyncFleetRecords = async key => {
    if (!currentUser || !db) throw new Error("Firebase oturumu hazır değil.");
    const type = Object.keys(keys).find(t => keys[t] === key);
    if (!["fleetVehicles", "fleetLogs"].includes(type)) throw new Error("Geçersiz filo kayıt türü.");
    const records = parseLocal(key);
    await Promise.all(records.filter(rec => rec && rec.id != null).map(rec =>
      db.collection("sharedRecords").doc(docId(type, rec.id)).set({
        type, record: rec, updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      })
    ));
    previousRecords[key] = records;
    return true;
  };

  async function syncInitialData() {
    syncing = true;
    try {
      const bootstrapRef = db.collection("sharedMeta").doc("bootstrap");
      const bootstrap = await bootstrapRef.get();
      const snap = await db.collection("sharedRecords").get();
      const remote = { crushing: [], field: [], pours: [], transport: [], asphalt: [], fleetVehicles: [], fleetLogs: [], finance: [], stock: [], personnel: [], attendance: [], purchase: [], safety: [], documents: [] };
      snap.forEach(doc => {
        const data = doc.data();
        if (remote[data.type] && data.record && data.record.id != null) remote[data.type].push(data.record);
      });
      if (!bootstrap.exists) {
        // One-time migration only. After bootstrap, Firestore is authoritative so deleted
        // records on another device cannot be accidentally resurrected from stale local storage.
        for (const [type, key] of Object.entries(keys)) {
          const local = parseLocal(key);
          const remoteIds = new Set(remote[type].map(r => String(r.id)));
          for (const rec of local) {
            if (rec && rec.id != null && !remoteIds.has(String(rec.id))) {
              remote[type].push(rec);
              await db.collection("sharedRecords").doc(docId(type, rec.id)).set({ type, record: rec, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
            }
          }
        }
        await bootstrapRef.set({ initializedAt: firebase.firestore.FieldValue.serverTimestamp(), version: 1 });
      }
      // Yeni modüller için bu cihazdaki eski yerel kayıtları bir kez ortak alana aktar.
      for (const type of ["transport", "asphalt", "fleetVehicles", "fleetLogs", "finance", "stock", "personnel", "attendance", "purchase", "safety", "documents"]) {
        const marker = "yb_migrated_" + type + "_v1";
        if (localStorage.getItem(marker) !== "1") {
          const remoteIds = new Set(remote[type].map(r => String(r.id)));
          for (const rec of parseLocal(keys[type])) {
            if (rec && rec.id != null && !remoteIds.has(String(rec.id))) {
              remote[type].push(rec);
              await db.collection("sharedRecords").doc(docId(type, rec.id)).set({ type, record: rec, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
            }
          }
          localStorage.setItem(marker, "1");
        }
      }
      for (const [type, key] of Object.entries(keys)) {
        localStorage.setItem(key, JSON.stringify(remote[type]));
      }
    } finally { syncing = false; }
  }

  const nativeSetItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function(key, value) {
    nativeSetItem.call(this, key, value);
    if (this !== localStorage || syncing || !currentUser) return;
    const type = Object.keys(keys).find(t => keys[t] === key);
    if (!type) return;
    let next;
    try { next = JSON.parse(value); } catch (_) { return; }
    if (!Array.isArray(next)) return;
    const previous = previousRecords[key] || [];
    const prevMap = new Map(previous.map(r => [String(r.id), r]));
    const nextMap = new Map(next.filter(r => r && r.id != null).map(r => [String(r.id), r]));
    previousRecords[key] = next;
    (async () => {
      for (const [id, rec] of nextMap) {
        if (JSON.stringify(prevMap.get(id)) !== JSON.stringify(rec)) {
          await db.collection("sharedRecords").doc(docId(type, id)).set({ type, record: rec, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
        }
      }
      for (const id of prevMap.keys()) {
        if (!nextMap.has(id)) await db.collection("sharedRecords").doc(docId(type, id)).delete();
      }
    })().catch(err => {
      console.error("Firebase kayıt eşitleme hatası:", err);
      if (typeof window.showToast === "function") window.showToast("Ortak kayıt eşitlenemedi. İnternet ve yetkileri kontrol et.", "error");
    });
  };

  loginForm.addEventListener("submit", async event => {
    event.preventDefault();
    const email = document.getElementById("yb-login-email").value.trim();
    const password = document.getElementById("yb-login-password").value;
    loginButton.disabled = true; loginButton.textContent = "Giriş yapılıyor..."; setMessage("");
    try { await auth.signInWithEmailAndPassword(email, password); }
    catch (err) {
      const messages = {
        "auth/invalid-credential": "E-posta veya şifre hatalı.",
        "auth/user-not-found": "Bu e-posta ile kullanıcı bulunamadı.",
        "auth/wrong-password": "Şifre hatalı.",
        "auth/too-many-requests": "Çok fazla deneme yapıldı. Bir süre sonra tekrar dene."
      };
      setMessage(messages[err.code] || "Giriş yapılamadı. Bilgileri ve internet bağlantısını kontrol et.");
    } finally { loginButton.disabled = false; loginButton.textContent = "Giriş Yap"; }
  });

  document.getElementById("yb-logout-button").addEventListener("click", () => auth.signOut());
  document.getElementById("yb-login-password").addEventListener("keydown", event => { if (event.key === "Enter") loginForm.requestSubmit(); });

  try {
    firebase.initializeApp(firebaseConfig);
    auth = firebase.auth();
    db = firebase.firestore();
    auth.onAuthStateChanged(async user => {
      if (!user) { currentUser = null; if (stopListening) { stopListening(); stopListening = null; } showGate(); return; }
      if (![ADMIN_UID, STAFF_UID].includes(user.uid)) {
        setMessage("Bu hesap için uygulama yetkisi tanımlı değil.");
        await auth.signOut(); showGate(); return;
      }
      currentUser = user;
      try {
        await syncInitialData();
        Object.values(keys).forEach(key => { previousRecords[key] = parseLocal(key); });
        if (stopListening) stopListening();
        stopListening = db.collection("sharedRecords").onSnapshot(snapshot => {
          const latest = { crushing: [], field: [], pours: [], transport: [], asphalt: [], fleetVehicles: [], fleetLogs: [], finance: [], stock: [], personnel: [], attendance: [], purchase: [], safety: [], documents: [] };
          snapshot.forEach(doc => {
            const data = doc.data();
            if (latest[data.type] && data.record && data.record.id != null) latest[data.type].push(data.record);
          });
          syncing = true;
          for (const [type, key] of Object.entries(keys)) {
            localStorage.setItem(key, JSON.stringify(latest[type]));
            previousRecords[key] = latest[type];
          }
          syncing = false;
          if (window.__mainAppReady) window.dispatchEvent(new CustomEvent("yb:remote-updated"));
        }, err => console.error("Canlı kayıt dinleme hatası:", err));
        const who = document.getElementById("yb-current-user");
        if (who) who.textContent = (user.uid === ADMIN_UID ? "YÖNETİCİ" : "ŞEF") + " • " + (user.email || "");
        showApp();
        readyResolve(true);
      } catch (err) {
        console.error("Firebase ilk eşitleme hatası:", err);
        setMessage("Ortak kayıtlar yüklenemedi. Firestore kurallarını kontrol et.");
        showGate();
        await auth.signOut();
      }
    });
  } catch (err) {
    console.error(err); setMessage("Firebase başlatılamadı. İnternet bağlantısını kontrol et."); showGate();
  }
})();
