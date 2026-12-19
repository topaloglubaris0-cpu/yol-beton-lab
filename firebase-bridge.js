/* YOL & BETON - Firma bazlı Firebase veri sistemi */
(() => {
  const firebaseConfig = {
    apiKey: "AIzaSyCTjwR67VK0pXv3wmTji8-OkF1gLLb3wr0",
    authDomain: "yol-beton-yonetim.firebaseapp.com",
    projectId: "yol-beton-yonetim",
    storageBucket: "yol-beton-yonetim.firebasestorage.app",
    messagingSenderId: "125823619599",
    appId: "1:125823619599:web:537ee33c5e25304c75097a"
  };
  const LEGACY_ADMIN = "rBr7GmBMUKh4lX9gHjh3JE7C54k2";
  const LEGACY_STAFF = "7xON7ngXqjQYo8Iwp5blxFJvJQd2";
  const LEGACY_COMPANY = "legacy-yol-beton";
  const keys = {
    crushing:"yb_crushing_records",field:"yb_field_records",pours:"yb_pour_records",
    transport:"yb_transport_records",asphalt:"yb_asphalt_records",fleetVehicles:"yb_fleet_vehicles",
    fleetLogs:"yb_fleet_logs",finance:"yb_finance_records",stock:"yb_stock_records",
    personnel:"yb_personnel_records",attendance:"yb_attendance_records",purchase:"yb_purchase_records",
    safety:"yb_safety_records",documents:"yb_document_records"
  };
  const gate=document.getElementById("yb-auth-gate"),shell=document.getElementById("yb-app-shell");
  const login=document.getElementById("yb-login-form"),reg=document.getElementById("yb-register-form");
  const loginError=document.getElementById("yb-login-error"),regError=document.getElementById("yb-register-error");
  let auth,db,userProfile=null,companyId=null,companyName="",currentUser=null,stop=null,syncing=false;
  let pendingRegistration=false,finishRegistration=null,resolveReady;
  const previous={};
  window.ybFirebaseReady=new Promise(resolve=>resolveReady=resolve);
  window.ybCanDelete=()=>userProfile?.role==="owner";
  window.ybCurrentRole=()=>userProfile?.role==="owner"?"Firma Yöneticisi":"Personel";
  const msg=(el,s)=>{if(el)el.textContent=s||"";};
  const showGate=()=>{gate?.classList.remove("hidden");shell?.classList.add("hidden");};
  const showApp=()=>{gate?.classList.add("hidden");shell?.classList.remove("hidden");};
  const local=key=>{try{const x=JSON.parse(localStorage.getItem(key)||"[]");return Array.isArray(x)?x:[];}catch(_){return[];}};
  const tenantRecords=()=>db.collection("companies").doc(companyId).collection("records");
  const ref=(type,id)=>tenantRecords().doc(type+"__"+encodeURIComponent(String(id)));
  async function makeLegacyProfile(user){
    if(![LEGACY_ADMIN,LEGACY_STAFF].includes(user.uid))return null;
    const company=db.collection("companies").doc(LEGACY_COMPANY);
    if(user.uid===LEGACY_ADMIN && !(await company.get()).exists){
      await company.set({name:"YOL & BETON (Mevcut Hesap)",ownerUid:LEGACY_ADMIN,legacy:true,createdAt:firebase.firestore.FieldValue.serverTimestamp()});
    }
    const profile={uid:user.uid,companyId:LEGACY_COMPANY,role:user.uid===LEGACY_ADMIN?"owner":"staff",email:user.email||""};
    await db.collection("users").doc(user.uid).set(profile);
    return profile;
  }
  async function importOldData(){
    if(currentUser.uid!==LEGACY_ADMIN)return;
    const company=db.collection("companies").doc(LEGACY_COMPANY),cs=await company.get();
    if(cs.exists&&cs.data().legacyImported)return;
    const snap=await db.collection("sharedRecords").get();
    let batch=db.batch(),n=0;
    for(const d of snap.docs){
      const v=d.data();if(!keys[v.type]||!v.record||v.record.id==null)continue;
      batch.set(ref(v.type,v.record.id),{type:v.type,record:v.record,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
      if(++n%400===0){await batch.commit();batch=db.batch();}
    }
    // Also carry across any unsynced records still present on the original admin device.
    for(const [type,key] of Object.entries(keys)){
      for(const record of local(key)){
        if(!record||record.id==null)continue;
        batch.set(ref(type,record.id),{type,record,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
        if(++n%400===0){await batch.commit();batch=db.batch();}
      }
    }
    if(n%400)await batch.commit();
    await company.set({legacyImported:true},{merge:true});
  }
  async function loadRecords(){
    syncing=true;
    try{
      const snap=await tenantRecords().get(),data={};Object.keys(keys).forEach(k=>data[k]=[]);
      snap.forEach(d=>{const v=d.data();if(data[v.type]&&v.record)data[v.type].push(v.record);});
      for(const [type,key] of Object.entries(keys)){localStorage.setItem(key,JSON.stringify(data[type]));previous[key]=data[type];}
    }finally{syncing=false;}
  }
  const nativeSet=Storage.prototype.setItem;
  Storage.prototype.setItem=function(key,value){
    nativeSet.call(this,key,value);
    if(this!==localStorage||syncing||!currentUser||!companyId)return;
    const type=Object.keys(keys).find(k=>keys[k]===key);if(!type)return;
    let next;try{next=JSON.parse(value);}catch(_){return;}if(!Array.isArray(next))return;
    const before=new Map((previous[key]||[]).filter(x=>x&&x.id!=null).map(x=>[String(x.id),x]));
    const after=new Map(next.filter(x=>x&&x.id!=null).map(x=>[String(x.id),x]));
    previous[key]=next;
    (async()=>{
      for(const [id,record] of after)if(JSON.stringify(before.get(id))!==JSON.stringify(record))
        await ref(type,id).set({type,record,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
      for(const id of before.keys())if(!after.has(id))await ref(type,id).delete();
    })().catch(e=>{console.error("Firma kayıt eşitleme hatası:",e);if(window.showToast)window.showToast("Kayıt buluta eşitlenemedi.","error");});
  };
  async function openUser(user){
    currentUser=user;
    let snap=await db.collection("users").doc(user.uid).get();
    if(!snap.exists){const legacy=await makeLegacyProfile(user);if(!legacy)throw new Error("Bu hesap için firma üyeliği bulunamadı.");userProfile=legacy;}
    else userProfile=snap.data();
    if(!userProfile.companyId||!["owner","staff"].includes(userProfile.role))throw new Error("Firma üyeliği geçersiz.");
    companyId=userProfile.companyId;
    const cs=await db.collection("companies").doc(companyId).get();
    if(!cs.exists)throw new Error("Firma kaydı bulunamadı.");
    companyName=cs.data().name||"YOL & BETON";
    await importOldData();await loadRecords();
    if(stop)stop();
    stop=tenantRecords().onSnapshot(s=>{
      const data={};Object.keys(keys).forEach(k=>data[k]=[]);
      s.forEach(d=>{const v=d.data();if(data[v.type]&&v.record)data[v.type].push(v.record);});
      syncing=true;for(const [type,key] of Object.entries(keys)){localStorage.setItem(key,JSON.stringify(data[type]));previous[key]=data[type];}syncing=false;
      if(window.__mainAppReady)window.dispatchEvent(new CustomEvent("yb:remote-updated"));
    },e=>console.error("Firma kayıtları dinlenemedi:",e));
    const who=document.getElementById("yb-current-user");
    if(who)who.textContent=companyName+" • "+(userProfile.role==="owner"?"FİRMA YÖNETİCİSİ":"PERSONEL")+" • "+(user.email||"");
    showApp();resolveReady(true);
  }
  login?.addEventListener("submit",async e=>{
    e.preventDefault();msg(loginError,"");
    try{await auth.signInWithEmailAndPassword(document.getElementById("yb-login-email").value.trim(),document.getElementById("yb-login-password").value);}
    catch(err){msg(loginError,err.code==="auth/invalid-credential"?"E-posta veya şifre hatalı.":"Giriş yapılamadı. Bilgileri kontrol et.");}
  });
  reg?.addEventListener("submit",async e=>{
    e.preventDefault();msg(regError,"");
    const company=document.getElementById("yb-register-company").value.trim();
    const name=document.getElementById("yb-register-name").value.trim();
    const email=document.getElementById("yb-register-email").value.trim();
    const password=document.getElementById("yb-register-password").value;
    if(company.length<2||name.length<2||password.length<8){msg(regError,"Firma adı, ad soyad ve en az 8 karakterli şifre gerekli.");return;}
    const button=document.getElementById("yb-register-button");button.disabled=true;
    pendingRegistration=true;
    let newAccount=null;
    try{
      const credential=await auth.createUserWithEmailAndPassword(email,password);
      newAccount=credential.user;
      const companyRef=db.collection("companies").doc(),batch=db.batch();
      batch.set(companyRef,{name:company,ownerUid:credential.user.uid,ownerName:name,plan:"free",status:"active",createdAt:firebase.firestore.FieldValue.serverTimestamp()});
      batch.set(db.collection("users").doc(credential.user.uid),{uid:credential.user.uid,companyId:companyRef.id,role:"owner",name,email,createdAt:firebase.firestore.FieldValue.serverTimestamp()});
      await batch.commit();msg(regError,"Hesabın oluşturuldu, uygulama açılıyor.");
    }catch(err){
      console.error(err);
      if(newAccount){try{await newAccount.delete();}catch(_){}}
      msg(regError,err.code==="auth/email-already-in-use"?"Bu e-posta zaten kayıtlı.":"Üyelik oluşturulamadı: "+(err.message||err));
      try{await auth.signOut();}catch(_){}
    }
    finally{pendingRegistration=false;if(finishRegistration)finishRegistration();button.disabled=false;}
  });
  document.getElementById("yb-show-register")?.addEventListener("click",()=>{login.classList.add("hidden");reg.classList.remove("hidden");});
  document.getElementById("yb-show-login")?.addEventListener("click",()=>{reg.classList.add("hidden");login.classList.remove("hidden");});
  document.getElementById("yb-logout-button")?.addEventListener("click",()=>auth.signOut());
  try{
    firebase.initializeApp(firebaseConfig);auth=firebase.auth();db=firebase.firestore();
    auth.onAuthStateChanged(async user=>{
      if(pendingRegistration)await new Promise(resolve=>finishRegistration=resolve);
      if(!user){currentUser=null;userProfile=null;companyId=null;if(stop){stop();stop=null;}showGate();return;}
      try{await openUser(user);}
      catch(err){console.error(err);msg(loginError,err.message||"Hesap açılamadı. Güvenlik kurallarını kontrol et.");showGate();resolveReady(false);try{await auth.signOut();}catch(_){}}
    });
  }catch(err){console.error(err);msg(loginError,"Firebase başlatılamadı.");showGate();resolveReady(false);}
})();