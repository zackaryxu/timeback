'use strict';

// The draft and the usage counters have separate schemas. Only the latter may
// be sent to /progress. Persistent storage is optional, including in webviews.
window.openWinterProgress = async function openWinterProgress(join, api) {
  const encoder = new TextEncoder();
  const derive = label => crypto.subtle.digest('SHA-256',encoder.encode(label + ':' + join));
  const tag = Array.from(new Uint8Array(await derive('winter-browser-v1')).slice(0,12), b=>b.toString(16).padStart(2,'0')).join('');
  const prefix = 'tb-winter-v1-' + tag;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const lifetime = 7 * 86400000;
  function get(area, suffix) {
    try { return JSON.parse(window[area].getItem(prefix + suffix)); }
    catch { return null; }
  }
  function set(area, suffix, value) {
    try {
      if (value === null) window[area].removeItem(prefix + suffix);
      else window[area].setItem(prefix + suffix, JSON.stringify(value));
      return true;
    } catch { return false; }
  }
  const local = 'localStorage', tab = 'sessionStorage';
  let journey = get(local,'-browser') || get(tab,'-browser');
  if (!uuid.test(journey)) journey = crypto.randomUUID();
  const persistent = set(local,'-browser',journey);
  if (!persistent) set(tab,'-browser',journey);
  const area = persistent ? local : tab;
  // Keep one start per browser and cohort. The goal has no bearing on
  // invitation validity, verification, playback or eligibility to submit.
  function goalStart(begin = false) {
    const saved = get(area,'-goal');
    if (saved?.id === journey && Number.isSafeInteger(saved.at) && saved.at > 0 && saved.at <= Date.now()) return saved.at;
    if (!begin) return null;
    const at = Date.now();
    set(area,'-goal',{id:journey,at});
    return at;
  }

  // Only someone opening this cohort link in this browser can resume. The
  // link itself, OTP and consent checkboxes never go into durable storage.
  const key = await crypto.subtle.importKey('raw',await derive('winter-draft-v1'),{name:'AES-GCM'},false,['encrypt','decrypt']);
  const encode = bytes => {
    let s = '';
    for (let i=0;i<bytes.length;i+=8192) s += String.fromCharCode(...bytes.subarray(i,i+8192));
    return btoa(s);
  };
  const decode = text => Uint8Array.from(atob(text),c=>c.charCodeAt(0));
  let revision = 0;
  async function readDraft() {
    const saved = get(area,'-draft');
    if (!saved) return null;
    try {
      if (!Number.isSafeInteger(saved.expires) || saved.expires <= Date.now()) throw Error();
      const plain = await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(saved.iv)},key,decode(saved.data));
      const value = JSON.parse(new TextDecoder().decode(plain));
      if (value.expires !== saved.expires || value.journey !== journey) throw Error();
      return value.draft;
    } catch {
      set(area,'-draft',null);
      return null;
    }
  }
  async function saveDraft(draft) {
    const version = ++revision;
    if (draft.done) set(area,'-draft',null);
    try {
      const expires = Date.now()+lifetime;
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const plain = encoder.encode(JSON.stringify({journey,expires,draft}));
      const cipher = await crypto.subtle.encrypt({name:'AES-GCM',iv},key,plain);
      if (revision !== version) return;
      if (!draft.done && get(area,'-draft')?.done) return;
      if (!set(area,'-draft',{expires,iv:encode(iv),data:encode(new Uint8Array(cipher)),done:Boolean(draft.done)}))
        throw Error();
    } catch {
      if (revision === version) document.getElementById('save-warning').hidden = false;
    }
  }

  // A refresh keeps the visit. A new navigation gets a fresh visit ID while
  // retaining the same cohort-scoped browser ID. Never send field values.
  const permitted = new Set(['open','start','training','play','halfway','unlock','early','playError',
    'activity','profile','setup','request','codeField','slowCode','resend','submitCode','badCode','codeError',
    'personalize','photo','skip','photoError','review','submit','submitError','receipt']);
  const previous = get(tab,'-visit');
  const reload = performance.getEntriesByType('navigation')[0]?.type === 'reload';
  const reuse = reload && previous?.journey === journey && uuid.test(previous.visit)
    && previous.marks?.open === 0 && Number.isInteger(previous.seq) && Number.isInteger(previous.watched)
    && Number.isFinite(previous.writing?.activity) && Number.isFinite(previous.writing?.profile)
    && Number.isFinite(previous.began) && Date.now()-previous.began < lifetime;
  const state = reuse ? previous : {
    journey, visit:crypto.randomUUID(), began:Date.now(), seq:0, marks:{open:0}, watched:0, writing:{activity:0,profile:0}
  };
  const age = () => Math.max(0,Math.min(604800,Math.floor((Date.now()-state.began)/1000)));
  let current = '', since = 0, timer = null, dirty = false, started = false, checkpoint = null;
  // Mobile browsers can discard a closing request. Keep only a bounded
  // set of unacknowledged counters and retry them on the next visible visit.
  function pending() {
    const saved = get(area,'-pending');
    return Array.isArray(saved) ? saved.filter(item=>item?.report?.journey === journey &&
      uuid.test(item.report.visit) && Date.now()-item.at >= 0 && Date.now()-item.at < lifetime).slice(-8) : [];
  }
  function send(item) {
    // Rebuild from the numeric allowlist, including on retry from storage.
    const {visit,seq,age,marks,watched,writing} = item.report;
    if (![seq,age,watched,writing?.activity,writing?.profile].every(Number.isInteger)
        || marks?.open !== 0 || !Object.entries(marks).every(([k,v])=>permitted.has(k) && Number.isInteger(v))) return;
    const report = {journey,visit,seq,age,marks,watched,writing:{activity:writing.activity,profile:writing.profile}};
    const lag = Math.min(604800,Math.max(0,Math.floor((Date.now()-item.at)/1000)));
    try {
      fetch(api + '/progress',{
        method:'POST',cache:'no-store',credentials:'omit',redirect:'error',keepalive:true,
        referrerPolicy:'no-referrer',headers:{Authorization:'Bearer '+join,'Content-Type':'application/json'},
        body:JSON.stringify({...report,lag})
      }).then(response=>{
        if (!response.ok) return;
        const remaining = pending().filter(row=>row.report.visit !== report.visit || row.report.seq > report.seq);
        set(area,'-pending',remaining.length ? remaining : null);
      }).catch(()=>{});
    } catch { /* A failed counter is retried independently from the form. */ }
  }
  function account() {
    const now = Date.now();
    if (since && (current === 'activity' || current === 'profile')) {
      // Exclude background time and long idle stretches.
      state.writing[current] += Math.min(60000,Math.max(0,now-since));
    }
    since = !document.hidden ? now : 0;
  }
  function update() {
    if (!started) return;
    state.seq++;
    dirty = true;
    set(tab,'-visit',state);
    const elapsed = age();
    const seconds = key => Math.min(elapsed,86400,Math.floor(state.writing[key]/1000));
    checkpoint = {at:Date.now(),report:{journey,visit:state.visit,seq:state.seq,age:elapsed,marks:{...state.marks},
      watched:state.watched,writing:{activity:seconds('activity'),profile:seconds('profile')}}};
    set(area,'-pending',[...pending().filter(item=>item.report.visit !== state.visit).slice(-7),checkpoint]);
    if (!timer) timer = setTimeout(flush,state.seq===1 ? 1800 : 30000);
  }
  function flush() {
    clearTimeout(timer);
    timer = null;
    if (!dirty || !started) return;
    dirty = false;
    send(checkpoint);
  }
  function mark(name) {
    if (!started) return;
    if (!Object.hasOwn(state.marks,name)) state.marks[name] = age();
    account();
    update();
  }
  function step(name) {
    account();
    current = name;
    if (!started && !document.hidden) {
      started = true;
      for (const item of pending()) if (item.report.visit !== state.visit) send(item);
    }
    if (started) {
      const firstStart = name === 'start' && !Object.hasOwn(state.marks,'start');
      mark(name === 'cover' ? 'open' : name);
      if (firstStart || name === 'receipt') flush();
    }
  }
  function watch(seconds) {
    const watched = Math.min(7200,Math.floor(seconds));
    if (watched <= state.watched || !started) return;
    state.watched = watched;
    if (watched >= 30 && !Object.hasOwn(state.marks,'halfway')) mark('halfway');
    else if (watched % 5 === 0) update();
  }
  function leave() {
    if (!started || !since) return;
    account();
    since = 0;
    update();
    flush();
  }
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden) leave();
    else if (current) step(current);
  });
  window.addEventListener('pagehide',leave);
  window.addEventListener('pageshow',event=>{if (event.persisted && current && !document.hidden) step(current);});
  return {id:journey, persistent, readDraft, saveDraft, goalStart, step, mark, watch,
    input(){
      account();
      // No per-keystroke counters. Snapshot elapsed time at most every five seconds.
      if (!checkpoint || Date.now()-checkpoint.at>=5000) update();
    }};
};
