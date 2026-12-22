// cloud.js — وضع الاستضافة: نفس حسابات صفحة الحضور والإجازات (Firebase) ونفس قاعدة البيانات،
// وكل بيانات هذي الصفحة في مجموعات تبدأ بـ qs_ وما تلمس بيانات الحضور.
// الحماية الحقيقية في firestore.rules (الجزء الخاص بـ qs_)، والكود هنا يطبق نفس القواعد في الواجهة.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  initializeAuth, inMemoryPersistence, signInWithEmailAndPassword, signOut,
  updatePassword, reauthenticateWithCredential, EmailAuthProvider, connectAuthEmulator,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  getFirestore, doc, getDoc, getDocs, collection, query, where, orderBy, limit, documentId,
  writeBatch, serverTimestamp, FieldPath, Timestamp, connectFirestoreEmulator,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import * as C from './core.js?v=0.8';
import { firebaseConfig, ALLOWED_EMAIL_DOMAIN } from './config.js?v=0.8';

const app = initializeApp(firebaseConfig, 'qsampling');
// مثل صفحة الحضور: الدخول ما ينحفظ في المتصفح (لو قفلت الصفحة تدخل من جديد)
const auth = initializeAuth(app, { persistence: inMemoryPersistence });
const db = getFirestore(app);
// للاختبار على المحاكي فقط (ما يشتغل في الصفحة المنشورة)
const EMU = globalThis.__QS_EMULATOR__;
if (EMU) { connectAuthEmulator(auth, `http://${EMU.auth}`, { disableWarnings: true }); connectFirestoreEmulator(db, EMU.host, EMU.port); }

const LOAD_DAYS = 45;           // كم يوم نحمّل من العينات والمراجعات أول ما تفتح الصفحة
const POOL_CHUNK = 400;         // أقصى عدد طلبات في مستند مخزون واحد
const LOG_LIMIT = 3000;

// مكان كل جدول في Firestore
const MAPDOC = { samples: 's', pool: 'r', reviews: 'r', records: 'r', employees: 'v' };
const part = (id) => String(id).charCodeAt(String(id).length - 1) % 4;
// العينات: ملف اليوم الكامل (qs_samples) يقراه الإداريين بس، وكل مقيّم له نسخة من طلباته بس في qs_mine/{إيميله}/d/{اليوم}
const SAMPLE_STAFF = ['admin', 'supervisor', 'distributor', 'leader', 'excellence', 'excLead'];
const mainId = (id, row) => `${row.drawDate || C.todayRiyadh()}_${part(id)}`;
const tsIso = (v) => (v instanceof Timestamp ? v.toDate().toISOString() : v || '');

function friendly(e) {
  if (e?.status) return e;
  const code = e?.code || '';
  let msg = e?.message || String(e);
  if (code === 'permission-denied') msg = 'ما عندك صلاحية لهذا الإجراء (حسب دورك في الصفحة).';
  else if (['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/invalid-email'].includes(code)) msg = 'الإيميل أو كلمة المرور غلط. هي نفس كلمة مرور صفحة الحضور.';
  else if (code === 'auth/too-many-requests') msg = 'محاولات كثيرة. انتظر شوي وجرب.';
  else if (code === 'unavailable') msg = 'ما فيه اتصال بالإنترنت. جرّب بعد شوي.';
  else if (code === 'resource-exhausted') msg = 'وصلنا حد الاستخدام اليومي للقاعدة. جرّب بكرة أو كلم تقنية المعلومات.';
  const err = new Error(msg); err.code = code; return err;
}

export function cloudStore() {
  let me = null;           // { id, name, role, employeeId, active }
  let data = null;         // نفس شكل قاعدة البيانات في core.js
  let where_ = {};         // مكان كل صف: `${tbl}:${id}` -> docId
  let lastSync = null;     // آخر updatedAt شفناه من الخادم
  let att = { roster: {}, sections: {} };
  let fromDate = C.addDays(C.todayRiyadh(), -LOAD_DAYS);

  const canRead = {
    pool: () => C.can(me, 'importPool'),
    batches: () => C.can(me, 'importPool'),
    reviews: () => me.role !== 'evaluator',
    logs: () => ['admin', 'supervisor', 'leader', 'assistant', 'excellence', 'excLead'].includes(me.role),
    users: () => ['admin', 'supervisor'].includes(me.role),
    records: () => true,
  };
  const mineOnly = () => !SAMPLE_STAFF.includes(me.role);
  const mineColl = () => collection(db, 'qs_mine', me.id, 'd');

  // ---------------- قراءة
  function buildEmployees(overrides) {
    const scope = (data.settings.teamSheets && data.settings.teamSheets.length) ? data.settings.teamSheets : ['QA'];
    const sec = att.sections || {};
    const out = {};
    for (const [email, e] of Object.entries(att.roster || {})) {
      if (!scope.includes(e.sheet)) continue;
      const s = sec[e.sheet] || {};
      const jobRole = (s.supervisors || []).includes(email) ? 'Supervisor' : (s.leads || []).includes(email) ? 'Leader' : (e.role || 'Agent');
      out[email] = { id: email, email, name: e.nameAr || e.nameEn || email, nameEn: e.nameEn || '', team: e.team || '', sheet: e.sheet, jobRole,
        active: true, evaluates: !['Supervisor'].includes(jobRole), fromAttendance: true };
    }
    // تعديلات الصفحة (يقيّم؟ مفعّل؟) + موظفين مضافين يدوي
    for (const [email, o] of Object.entries(overrides || {})) {
      if (out[email]) { if (o.evaluates !== undefined) out[email].evaluates = o.evaluates; if (o.active !== undefined) out[email].active = o.active; }
      else if (o.manual) out[email] = { ...o, id: email, email, fromAttendance: false };
    }
    return out;
  }

  function applyDoc(coll, id, d) {
    const up = d.updatedAt;
    if (up instanceof Timestamp && (!lastSync || up.toMillis() > lastSync.toMillis())) lastSync = up;
    if (coll === 'qs_samples') for (const [k, v] of Object.entries(d.s || {})) { data.samples[k] = v; where_['samples:' + k] = id; }
    else if (coll === 'qs_mine') for (const [k, v] of Object.entries(d.s || {})) { data.samples[k] = v; where_['samples:' + k] = mainId(k, v); }
    else if (coll === 'qs_pool') for (const [k, v] of Object.entries(d.r || {})) { data.pool[k] = v; where_['pool:' + k] = id; }
    else if (coll === 'qs_reviews') for (const [k, v] of Object.entries(d.r || {})) { data.reviews[k] = v; where_['reviews:' + k] = id; }
    else if (coll === 'qs_records') for (const [k, v] of Object.entries(d.r || {})) { data.records[k] = v; where_['records:' + k] = id; }
    else if (coll === 'qs_batches') data.batches[id] = d.v;
    else if (coll === 'qs_logs') data.logs[id] = { ...d, id, at: tsIso(d.at) };
    else if (coll === 'qs_users') data.users[id] = { ...d, id, updatedAt: undefined };
    else if (coll === 'qs_meta') {
      if (id === 'settings') data.settings = { ...C.defaultSettings(), ...(d.v || {}) };
      else if (id === 'lists') data.lists = { ...C.defaultLists(), ...(d.v || {}) };
      else if (id === 'presence') data.presence = d.v || {};
      else if (id === 'meta') data.meta = { ...data.meta, ...(d.v || {}) };
      else if (id === 'employees') data._empOverrides = d.v || {};
      else if (id === 'dtypes') data.dtypes = d.v || [];
      else if (id === 'mirror') data.mirrorDone = !!d.v?.done;
    }
  }
  async function readQuery(coll, q) {
    const snap = await getDocs(q);
    snap.forEach((x) => applyDoc(coll, x.id, x.data()));
    return snap.size;
  }

  async function loadAll() {
    data = { ...C.emptyDb(), _empOverrides: {} }; where_ = {}; lastSync = null;
    const [roster, sections] = await Promise.all([getDoc(doc(db, 'config', 'roster')), getDoc(doc(db, 'config', 'sections'))]);
    att = { roster: roster.exists() ? roster.data().emps || {} : {}, sections: sections.exists() ? sections.data().sections || {} : {} };
    await readQuery('qs_meta', collection(db, 'qs_meta'));
    const jobs = [];
    // الطلبات من أول يوم محمّل، والمفتوحة من أيام أقدم (موزعة وما تقيّمت، أو عدم مطابقة مفتوحة)
    if (mineOnly()) {
      jobs.push(readQuery('qs_mine', query(mineColl(), where(documentId(), '>=', fromDate))));
      jobs.push(readQuery('qs_mine', query(mineColl(), where('open', '==', true))));
    } else {
      jobs.push(readQuery('qs_samples', query(collection(db, 'qs_samples'), where(documentId(), '>=', fromDate))));
      jobs.push(readQuery('qs_samples', query(collection(db, 'qs_samples'), where('open', '==', true))));
    }
    if (canRead.records()) jobs.push(readQuery('qs_records', collection(db, 'qs_records')));
    if (canRead.reviews()) jobs.push(readQuery('qs_reviews', query(collection(db, 'qs_reviews'), where(documentId(), '>=', fromDate))));
    if (canRead.pool()) jobs.push(readQuery('qs_pool', query(collection(db, 'qs_pool'), where('open', '==', true))));
    if (canRead.batches()) jobs.push(readQuery('qs_batches', query(collection(db, 'qs_batches'), where('day', '>=', fromDate))));
    if (canRead.logs()) jobs.push(readQuery('qs_logs', query(collection(db, 'qs_logs'), orderBy('at', 'desc'), limit(LOG_LIMIT))));
    if (canRead.users()) jobs.push(readQuery('qs_users', collection(db, 'qs_users')));
    await Promise.all(jobs);
    data.employees = buildEmployees(data._empOverrides);
    for (const u of Object.values(data.users)) if (!u.name) u.name = data.employees[u.id]?.name || u.id;
  }

  // يجيب بس اللي تغير من آخر مرة (قليل القراءات)
  async function sync() {
    if (!lastSync) return loadAll();
    const since = lastSync;
    const colls = ['qs_meta', mineOnly() ? 'qs_mine' : 'qs_samples'];
    if (canRead.records()) colls.push('qs_records');
    if (canRead.reviews()) colls.push('qs_reviews');
    if (canRead.pool()) colls.push('qs_pool');
    if (canRead.batches()) colls.push('qs_batches');
    if (canRead.users()) colls.push('qs_users');
    await Promise.all(colls.map((c) => readQuery(c, query(c === 'qs_mine' ? mineColl() : collection(db, c), where('updatedAt', '>', since)))));
    if (canRead.logs()) await readQuery('qs_logs', query(collection(db, 'qs_logs'), where('at', '>', since), orderBy('at', 'desc'), limit(LOG_LIMIT)));
    data.employees = buildEmployees(data._empOverrides);
  }

  // ---------------- الدور: من qs_users، وإذا ما له صف وهو أدمن في صفحة الحضور يصير أدمن هنا
  async function resolveMe(email, uid) {
    const ud = await getDoc(doc(db, 'users', email)).catch(() => null);
    if (!ud?.exists() || ud.data().active !== true || ud.data().uid !== uid) throw friendly(new Error('حسابك غير مفعّل في صفحة الحضور والإجازات. كلّم الأدمن.'));
    if (ud.data().mustChange) throw friendly(new Error('أول دخول: غيّر كلمة المرور من صفحة الحضور والإجازات، بعدين ارجع هنا.'));
    const qd = await getDoc(doc(db, 'qs_users', email)).catch(() => null);
    let role = '';
    let acting = {};
    if (qd?.exists() && qd.data().active === true && C.ROLES[qd.data().role]) { role = qd.data().role; const q = qd.data(); acting = { actingRole: q.actingRole || '', actingFrom: q.actingFrom || '', actingUntil: q.actingUntil || '' }; }
    else if (ud.data().role === 'admin') role = 'admin';
    if (!role) throw friendly(new Error('ما عندك صلاحية على صفحة توزيع العينات. كلّم رئيس الوحدة يضيفك.'));
    // النيابة (نفس الحساب في قواعد الحماية)
    return C.effectiveUser({ id: email, role, employeeId: email, active: true, name: ud.data().name || '', ...acting });
  }

  // ---------------- الكتابة: كل مستند يتعدل مع سطر في السجل بنفس العملية
  function docRef(tbl, id, row, ctx) {
    if (tbl === 'samples') return ['qs_samples', mainId(id, row)];
    if (tbl === 'reviews') return ['qs_reviews', row.forDate || C.todayRiyadh()];
    if (tbl === 'records') return ['qs_records', `${row.type}_${String(row.at || C.nowIso()).slice(0, 4)}`];
    if (tbl === 'pool') {
      const known = where_['pool:' + id]; if (known) return ['qs_pool', known];
      const n = (ctx.poolCount[row.batchId] = (ctx.poolCount[row.batchId] || 0) + 1) - 1;
      return ['qs_pool', `${row.batchId}_${Math.floor(n / POOL_CHUNK)}`];
    }
    if (tbl === 'batches') return ['qs_batches', id];
    if (tbl === 'users') return ['qs_users', id];
    if (tbl === 'employees') return ['qs_meta', 'employees'];
    return ['qs_meta', tbl]; // settings, lists, presence, meta
  }

  async function write(changes, actionName) {
    const logs = changes.filter((c) => c.tbl === 'logs').map((c) => c.row);
    const groups = new Map(); const ctx = { poolCount: {} };
    for (const c of changes) {
      if (c.tbl === 'logs') continue;
      const [coll, id] = docRef(c.tbl, c.id, c.row, ctx);
      const key = coll + '/' + id;
      if (!groups.has(key)) groups.set(key, { coll, id, tbl: c.tbl, rows: [], whole: null });
      const g = groups.get(key);
      if (MAPDOC[c.tbl]) g.rows.push([c.id, c.row]); else g.whole = c.row;
    }
    // العداد (أرقام عدم المطابقة) أول شي عشان لو تعارض مع أحد ثاني ما ينكتب شي
    const order = [...groups.values()].sort((a, b) => (a.id === 'meta' ? -1 : b.id === 'meta' ? 1 : 0));
    const actionId = C.uid();
    const mainLog = logs[0] || { kind: actionName, note: actionName };
    let first = true;
    const doneLogs = new Set();
    for (const g of order) {
      const batch = writeBatch(db);
      const ref = doc(db, g.coll, g.id);
      // سطر السجل لهذا المستند
      const own = first ? logs.filter((l) => !doneLogs.has(l.id)) : [];
      const primary = own[0] || null;
      const logId = primary ? primary.id : C.uid();
      const logRow = primary
        ? { ...cleanLog(primary), actionId, path: `${g.coll}/${g.id}` }
        : { kind: 'part', note: `${mainLog.note || ''} (تابع)`, parent: mainLog.id || '', actionId, path: `${g.coll}/${g.id}` };
      batch.set(doc(db, 'qs_logs', logId), { ...logRow, by: me.id, byName: me.name || '', at: serverTimestamp(), iso: primary?.at || C.nowIso() });
      for (const extra of own.slice(1)) batch.set(doc(db, 'qs_logs', extra.id), { ...cleanLog(extra), actionId, path: `${g.coll}/${g.id}`, by: me.id, byName: me.name || '', at: serverTimestamp(), iso: extra.at });
      own.forEach((l) => doneLogs.add(l.id));
      const stamp = { updatedBy: me.id, updatedAt: serverTimestamp(), lastLogId: logId };
      if (MAPDOC[g.tbl]) {
        const m = MAPDOC[g.tbl];
        const exists = g.rows.some(([id]) => where_[g.tbl + ':' + id] === g.id) || knownDoc(g);
        const cells = g.rows.map(([id]) => id);
        const extra = {};
        if (g.coll === 'qs_samples' || g.coll === 'qs_pool') extra.open = openFlag(g);
        // المقيّم يشوف طلباته بس، فما يقفل ملف اليوم (يمكن فيه طلبات غيره مفتوحة)
        if (g.coll === 'qs_samples' && mineOnly() && !extra.open) delete extra.open;
        if (g.coll === 'qs_samples') extra.day = g.id.slice(0, 10);
        if (exists) {
          const args = [];
          for (const [id, row] of g.rows) args.push(new FieldPath(m, id), clean(row));
          for (const [k, v] of Object.entries({ cells, ...extra, ...stamp })) args.push(k, v);
          batch.update(ref, ...args);
        } else {
          batch.set(ref, { [m]: Object.fromEntries(g.rows.map(([id, row]) => [id, clean(row)])), cells, ...extra, ...stamp }, { merge: true });
        }
      } else {
        const extra = g.coll === 'qs_batches' ? { day: String(g.whole?.date || g.whole?.at || '').slice(0, 10) || C.todayRiyadh() } : {};
        const body = g.coll === 'qs_users' ? { role: g.whole.role, name: g.whole.name || '', active: g.whole.active !== false, actingRole: g.whole.actingRole || '', actingFrom: g.whole.actingFrom || '', actingUntil: g.whole.actingUntil || '', actingBy: g.whole.actingBy || '' } : { v: clean(g.whole) };
        batch.set(ref, { ...body, ...extra, ...stamp });
      }
      if (g.coll === 'qs_samples') mirrorWrites(batch, g, stamp);
      await batch.commit();
      for (const [id] of g.rows) where_[g.tbl + ':' + id] = g.id;
      first = false;
    }
    // إجراء بدون تغيير بيانات (نادر): نكتب السجل لحاله
    const left = logs.filter((l) => !doneLogs.has(l.id));
    if (left.length) {
      const batch = writeBatch(db);
      for (const l of left) batch.set(doc(db, 'qs_logs', l.id), { ...cleanLog(l), actionId, path: '', by: me.id, byName: me.name || '', at: serverTimestamp(), iso: l.at });
      await batch.commit();
    }
  }
  // نسخة كل مقيّم: نفس الطلب حرف بحرف في ملفه، بنفس العملية ونفس سطر السجل
  function mirrorWrites(batch, g, stamp) {
    const by = new Map();
    for (const [id, row] of g.rows) {
      if (!row.evaluatorId) continue;
      const k = row.evaluatorId + '|' + (row.drawDate || g.id.slice(0, 10));
      if (!by.has(k)) by.set(k, []);
      by.get(k).push([id, row]);
    }
    for (const [k, rows] of by) {
      const [owner, day] = k.split('|');
      const ref = doc(db, 'qs_mine', owner, 'd', day);
      const cells = rows.map(([id]) => id);
      const known = Object.values(data.samples).filter((s) => s.evaluatorId === owner && s.drawDate === day);
      const all = [...known.filter((s) => !cells.includes(s.id)), ...rows.map(([, r]) => r)];
      const open = all.some((s) => s.status !== 'evaluated' || ['open', 'sent'].includes(s.ncState) || s.needsApproval === 'pending' || s.locked);
      if (mineOnly()) {
        const args = [];
        for (const [id, row] of rows) args.push(new FieldPath('s', id), clean(row));
        for (const [f, v] of Object.entries({ cells, open, day, src: g.id, ...stamp })) args.push(f, v);
        batch.update(ref, ...args);
      } else {
        batch.set(ref, { s: Object.fromEntries(rows.map(([id, row]) => [id, clean(row)])), cells, open, day, src: g.id, ...stamp }, { merge: true });
      }
    }
  }
  // مرة وحدة: نسخ الطلبات الموزعة من قبل 0.8 لملف كل مقيّم
  async function migrateMirrors() {
    if (me.role !== 'admin' || data.mirrorDone) return;
    const rows = Object.values(data.samples).filter((s) => s.evaluatorId);
    const logId = C.uid();
    const changes = rows.map((s) => ({ tbl: 'samples', id: s.id, row: s }));
    changes.push({ tbl: 'mirror', id: 'mirror', row: { done: true, at: C.nowIso(), count: rows.length } });
    changes.push({ tbl: 'logs', id: logId, row: { id: logId, kind: 'settings', note: `نسخ ${rows.length} طلب موزع لملف كل مقيّم (تحديث 0.8)`, at: C.nowIso() } });
    await write(changes, 'mirror');
    data.mirrorDone = true;
  }
  function knownDoc(g) { return Object.entries(where_).some(([k, v]) => v === g.id && k.startsWith(g.tbl + ':')); }
  function openFlag(g) {
    // المستند «مفتوح» إذا فيه طلب ما خلص (يتحمل دايم حتى لو قديم)
    const rows = Object.entries(where_).filter(([k, v]) => v === g.id && k.startsWith(g.tbl + ':')).map(([k]) => data[g.tbl][k.split(':')[1]]);
    for (const [id, row] of g.rows) if (!rows.includes(row)) rows.push(data[g.tbl][id] || row);
    if (g.tbl === 'pool') return rows.some((p) => p && p.state === 'available');
    return rows.some((s) => s && (s.status !== 'evaluated' || ['open', 'sent'].includes(s.ncState) || s.needsApproval === 'pending' || s.locked));
  }
  // Firestore ما يقبل undefined
  function clean(v) { return JSON.parse(JSON.stringify(v ?? null)); }
  function cleanLog(l) { const { at, by, byName, ...rest } = l; return clean(rest); }

  async function logOnly(kind, note) {
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'qs_logs', C.uid()), { kind, note, path: '', by: me.id, byName: me.name || '', at: serverTimestamp(), iso: C.nowIso() });
      await batch.commit();
    } catch { /* ما يوقف الدخول */ }
  }

  return {
    mode: 'cloud',
    domain: ALLOWED_EMAIL_DOMAIN || '',
    async login(email, password) {
      email = String(email || '').trim().toLowerCase();
      if (ALLOWED_EMAIL_DOMAIN && !email.endsWith('@' + ALLOWED_EMAIL_DOMAIN)) throw friendly(new Error(`استخدم إيميل @${ALLOWED_EMAIL_DOMAIN}`));
      try { await signInWithEmailAndPassword(auth, email, password); } catch (e) { throw friendly(e); }
      try { me = await resolveMe(email, auth.currentUser.uid); }
      catch (e) { await signOut(auth); throw e; }
      await loadAll();
      me.name = data.employees[me.id]?.name || me.name || me.id;
      try { await migrateMirrors(); } catch (e) { console.warn('mirror', e); }
      await logOnly('login', 'دخول الصفحة');
      return me;
    },
    async logout() { if (me) await logOnly('logout', 'خروج'); me = null; data = null; await signOut(auth); },
    async changePassword(oldPassword, newPassword) {
      if (String(newPassword).length < 8) throw new Error('كلمة المرور الجديدة لازم 8 خانات أو أكثر');
      try {
        await reauthenticateWithCredential(auth.currentUser, EmailAuthProvider.credential(auth.currentUser.email, oldPassword));
        await updatePassword(auth.currentUser, newPassword);
      } catch (e) { throw friendly(e.code === 'auth/invalid-credential' ? Object.assign(new Error('كلمة المرور الحالية غلط'), {}) : e); }
      await logOnly('self', 'تغيير كلمة المرور');
    },
    async state() {
      if (!me || !auth.currentUser) { const e = new Error('سجّل دخولك'); e.status = 401; throw e; }
      return C.viewFor(data, me);
    },
    async reload() { try { await sync(); } catch (e) { throw friendly(e); } },
    async loadFrom(ymd) { fromDate = ymd; try { await loadAll(); } catch (e) { throw friendly(e); } },
    get fromDate() { return fromDate; },
    attendance: () => att,
    async act(name, payload) {
      if (!me) { const e = new Error('سجّل دخولك'); e.status = 401; throw e; }
      // نجيب آخر التحديثات قبل أي إجراء عشان ما نكتب على شي تغير
      try { await sync(); } catch (e) { throw friendly(e); }
      const out = C.act(data, me, name, payload);
      if (!out.changes.length) return out.result;
      try { await write(out.changes, name); }
      catch (e) { await loadAll().catch(() => {}); throw friendly(e); }
      for (const c of out.changes) if (c.tbl === 'employees') data._empOverrides[c.id] = c.row;
      if (out.changes.some((c) => c.tbl === 'employees')) data.employees = buildEmployees(data._empOverrides);
      return out.result;
    },
  };
}
