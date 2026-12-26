// app.js — واجهة صفحة توزيع العينات وأرشفة التقييم
import * as C from './core.js?v=0.19';
import { detectMode, serverStore, demoStore, cloudStore } from './store.js?v=0.19';
import { buildXlsx, download } from './xlsx.js?v=0.19';
import { demoPaste } from './demo.js?v=0.19';
import { readTableFile, rowsToTsv } from './xlsxread.js?v=0.19';

const $ = (s, el = document) => el.querySelector(s);
const S = { store: null, view: null, tab: '', filters: {} };

// ------------------------------------------------ أداة بناء العناصر
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v; // تستخدم فقط مع نص ثابت من الكود
    else if (k in el && k !== 'list') try { el[k] = v; } catch { el.setAttribute(k, v); }
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
}
function toast(msg, bad = false) { const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false; clearTimeout(t._t); t._t = setTimeout(() => (t.hidden = true), bad ? 6000 : 3000); }
async function run(fn, okMsg, { reload = true } = {}) {
  try { const r = await fn(); if (okMsg) toast(typeof okMsg === 'function' ? okMsg(r) : okMsg); if (reload) await refresh(); return r; }
  catch (e) { toast(e.message || String(e), true); if (e.status === 401) location.reload(); return null; }
}
const act = (name, payload) => S.store.act(name, payload);
const today = () => C.todayRiyadh();
const fmtPct = (x) => (x == null ? '—' : Math.round(x * 100) + '%');
const empName = (id) => S.view.employees[id]?.name || id || '—';
const can = (w) => C.can(S.view.me, w);
const decPill = (d) => d ? h('span', { class: 'pill ' + ({ [C.DECISIONS.OK]: 'ok', [C.DECISIONS.NC]: 'nc', [C.DECISIONS.WAIT]: 'wait', [C.DECISIONS.NA]: 'na' }[d] || '') }, d) : h('span', { class: 'muted' }, '—');
const svcName = (code) => C.SERVICES.find((s) => s.code === code)?.name || code;

// ------------------------------------------------ سطر التاريخ (ميلادي · هجري) مثل صفحة الحضور
function todayLine() {
  try {
    const now = new Date();
    $('#todayLine').textContent = now.toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Riyadh' })
      + ' · ' + now.toLocaleDateString('ar-SA-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Riyadh' });
  } catch { /* المتصفح ما يدعم التقويم الهجري */ }
}

// ------------------------------------------------ البداية
async function boot() {
  const mode = await detectMode();
  if (!S.store) S.store = mode === 'server' ? serverStore() : mode === 'cloud' ? await cloudStore() : demoStore();
  if (mode === 'demo' && !S._demoSel) demoBar();
  todayLine();
  try { await refresh(); }
  catch (e) { if (e.status === 401) return loginScreen(); if (e.mustChange) return changePwScreen(true); $('#main').textContent = e.message; }
}
function demoBar() {
  const bar = $('#demoBar'); bar.hidden = false;
  const sel = h('select', { onchange: (e) => { S.store.setUser(e.target.value); S.tab = ''; refresh(); } },
    S.store.users().map((u) => h('option', { value: u.id }, `${C.ROLES[u.role]} — ${u.name}`)));
  bar.append(h('b', {}, 'وضع التجربة:'), ' بيانات وهمية في هذا المتصفح فقط (إذا ما نزل ملف Excel فهذا من المعاينة، وينزل في النسخة المستضافة). جرّب كأنك:', sel,
    h('button', { class: 'btn sec', onclick: async () => { if (await ask('ترجع البيانات التجريبية من الصفر؟')) { S.store.reset(); S.tab = ''; await refresh(); } } }, 'إعادة البيانات التجريبية'));
  S._demoSel = sel;
}
function loginScreen(msg = '') {
  $('#tabs').innerHTML = ''; $('#who').innerHTML = '';
  const id = h('input', { type: 'email', autocomplete: 'username', placeholder: 'الإيميل', dir: 'ltr' });
  const pw = h('input', { type: 'password', autocomplete: 'current-password', placeholder: 'كلمة المرور' });
  const go = async () => { try { await S.store.login(id.value, pw.value); await boot(); } catch (e) { toast(e.message, true); } };
  pw.addEventListener('keydown', (e) => e.key === 'Enter' && go());
  const hint = S.store?.mode === 'cloud' ? h('div', { class: 'muted' }, 'نفس الإيميل وكلمة المرور حقت صفحة الحضور والإجازات.') : null;
  $('#main').replaceChildren(h('div', { class: 'login' }, h('div', { class: 'card' }, h('h2', {}, 'تسجيل الدخول'), hint, msg && h('div', { class: 'note' }, msg), id, pw, h('button', { class: 'btn', onclick: go }, 'دخول'))));
}
function changePwScreen(forced) {
  const o = h('input', { type: 'password', autocomplete: 'current-password', placeholder: 'كلمة المرور الحالية' });
  const n = h('input', { type: 'password', autocomplete: 'new-password', placeholder: S.store?.mode === 'cloud' ? 'كلمة المرور الجديدة (8 خانات أو أكثر)' : 'كلمة المرور الجديدة (10 أحرف، حروف وأرقام)' });
  const n2 = h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'أعد كتابتها' });
  const go = async () => { if (n.value !== n2.value) return toast('الكلمتين مو نفس الشي', true); try { await S.store.changePassword(o.value, n.value); toast('تم التغيير'); await boot(); } catch (e) { toast(e.message, true); } };
  $('#main').replaceChildren(h('div', { class: 'login' }, h('div', { class: 'card' }, h('h2', {}, forced ? 'أول دخول: غيّر كلمة المرور' : 'تغيير كلمة المرور'), o, n, n2, h('button', { class: 'btn', onclick: go }, 'حفظ'))));
}

async function refresh() {
  S.view = await S.store.state();
  if (!S.view) return;
  $('#unitName').textContent = S.view.settings.unitName;
  const me = S.view.me;
  const who = $('#who'); who.replaceChildren(h('span', {}, `${me.name} · ${C.ROLES[me.role]}${me.acting ? ` (بالنيابة لين ${me.acting.until})` : ''}`));
  if (S.store.mode === 'cloud') {
    who.append(h('button', { class: 'btn sec', title: 'يجيب آخر التحديثات من الفريق', onclick: () => run(() => S.store.reload(), 'تحدّثت البيانات') }, 'تحديث'),
      h('button', { class: 'btn sec', onclick: () => changePwScreen(false) }, 'تغيير كلمة المرور'), h('button', { class: 'btn sec', onclick: async () => { await S.store.logout(); location.reload(); } }, 'خروج'));
  } else if (S.store.mode === 'server') {
    who.append(h('button', { class: 'btn sec', onclick: () => changePwScreen(false) }, 'كلمة المرور'), h('button', { class: 'btn sec', onclick: async () => { await S.store.logout(); location.reload(); } }, 'خروج'));
  } else if (S._demoSel) S._demoSel.value = me.id;
  renderTabs(); renderTab();
}

// ------------------------------------------------ التبويبات
function tabsFor() {
  const t = [];
  const role = S.view.me.role;
  if (role !== 'evaluator') t.push(['today', 'لوحة اليوم']);
  if (can('importPool')) t.push(['draw', 'التوزيع']);
  if (can('evaluate')) t.push(['mine', 'تقييماتي']);
  if (can('archiveAll') || role === 'evaluator') t.push(['archive', 'الأرشيف']);
  if (can('ncNotify') || can('archiveAll')) t.push(['nc', 'عدم المطابقة']);
  if (can('review') || can('reviewDraw')) t.push(['review', 'المراجعة الثانية']);
  t.push(['excellence', can('excellence') ? 'تميز العمليات' : 'الاستفسارات والمكتبة']);
  if (can('reports')) { t.push(['daily', 'التقرير اليومي']); t.push(['reports', 'التقارير']); }
  if (can('findingsReport')) t.push(['findings', 'تقرير الملاحظات']);
  if (can('settings') || can('employees') || can('editReasons')) t.push(['settings', 'الإعدادات']);
  if (can('viewLog')) t.push(['log', 'سجل العمليات']);
  return t;
}
function renderTabs() {
  const t = tabsFor();
  if (!t.find(([k]) => k === S.tab)) S.tab = t[0]?.[0] || '';
  const mineOpen = Object.values(S.view.samples).filter((s) => s.evaluatorId === S.view.me.employeeId && ['assigned', 'waiting'].includes(s.status)).length;
  const revOpen = Object.values(S.view.reviews).filter((r) => r.state === 'open' && canReview(r)).length
    + (can('disputeDecide') ? openDisputes().filter(canDecide).length : 0);
  const replies = Object.values(S.view.samples).filter((s) => s.evaluatorId === S.view.me.employeeId && C.replyState(s, today()) === 'pending').length;
  $('#tabs').replaceChildren(...t.map(([k, label]) => h('button', { class: k === S.tab ? 'on' : '', onclick: () => { S.tab = k; renderTabs(); renderTab(); } }, label,
    k === 'mine' && (mineOpen + replies) ? h('span', { class: 'badge' }, mineOpen + replies) : null, k === 'review' && revOpen ? h('span', { class: 'badge' }, revOpen) : null)));
}
function renderTab() {
  const m = $('#main');
  const fn = { today: tabToday, draw: tabDraw, mine: tabMine, archive: tabArchive, nc: tabNc, review: tabReview, reports: tabReports, daily: tabDaily, findings: tabFindings, settings: tabSettings, log: tabLog, excellence: tabExcellence }[S.tab];
  m.replaceChildren(fn ? fn() : h('div', { class: 'card' }, 'ما فيه شي لدورك هنا.'));
}

// ------------------------------------------------ لوحة اليوم
function tabToday() {
  const d = today();
  const all = Object.values(S.view.samples);
  const drawnToday = all.filter((s) => s.drawDate === d && s.sampleType !== C.SAMPLE_TYPES.RESERVE);
  const doneToday = all.filter((s) => s.status === 'evaluated' && s.closedDate === d && s.counted !== false);
  const R = C.dailyReport(S.view, d);
  const waiting = all.filter((s) => s.status === 'waiting');
  const naPending = all.filter((s) => s.needsApproval === 'pending');
  const holdsOpen = all.filter((s) => s.sampleType === C.SAMPLE_TYPES.HOLD && s.status !== 'evaluated');
  return h('div', {},
    h('div', { class: 'grid' },
      kpi('المنجز اليوم', doneToday.length), kpi(`من المستهدف (${R.total})`, pctOf(R.done, R.total)),
      kpi('وصلوا المستهدف', `${R.met} من ${R.present}`), kpi(R.rate.pending ? 'عدم المطابقة (مبدئية)' : 'نسبة عدم المطابقة', fmtRate(R.rate)), kpi('المسحوب اليوم', drawnToday.length),
      kpi('معلقة ما تقيّمت', holdsOpen.length), kpi('بانتظار مستند', waiting.length), kpi('غير قابل بانتظار اعتماد', naPending.length)),
    h('div', { class: 'card' }, h('div', { class: 'row' }, h('h2', { style: 'flex:1' }, 'إنجاز المقيّمين اليوم'), can('reports') ? h('button', { class: 'btn sec', onclick: () => { S.tab = 'daily'; S.dailyDay = d; renderTabs(); renderTab(); } }, 'التقرير اليومي') : null), peopleTable(R)),
    specAlert(d),
    confirmCard(d),
    reviewCounts(), reasonsAlert(),
    (waiting.length || naPending.length) && can('decidePending') ? h('div', { class: 'card' }, h('h2', {}, 'يحتاج قرار القائد'), h('div', { class: 'muted' }, 'القائد هو المسؤول عن القرار، والمشرف المحاسب عليه ويقدر يعدّل.'),
      waiting.length ? h('div', {}, h('h3', {}, `بانتظار مستند (المهلة ${st.pendingDocDays} يوم عمل)`), table(['رقم الحالة', 'المقيّم', 'من', 'آخر موعد', ''],
        waiting.map((s) => [s.caseNo, empName(s.evaluatorId), s.waitSince, h('span', { class: s.waitDue < d ? 'err' : '' }, s.waitDue), h('button', { class: 'btn sec', onclick: () => pendingDialog(s) }, 'قرار')]))) : null,
      naPending.length ? h('div', {}, h('h3', {}, '«غير قابل للتقييم» — يحتاج اعتماد'), table(['رقم الحالة', 'المقيّم', 'نتيجة الطلب', 'السبب', 'الملاحظة', ''],
        naPending.map((s) => [s.caseNo, empName(s.evaluatorId), s.naOutcome || C.fileOutcome(s) || '—', s.naReason, s.notes, h('span', {}, h('button', { class: 'btn', onclick: () => run(() => act('approveNA', { id: s.id, approve: true }), 'تم الاعتماد') }, 'اعتماد'), ' ',
          h('button', { class: 'btn sec', onclick: () => run(() => act('approveNA', { id: s.id, approve: false }), 'رجع للمقيّم') }, 'إرجاع'))]))) : null) : null);
}
// ------------------------------------------------ المستهدف اليومي (0.18)
const pctOf = (a, b) => { if (!b) return '—'; const p = Math.round((a / b) * 100); return (a < b && p >= 100 ? 99 : p) + '%'; };
const fmtRate = (r) => (r.rate == null ? '—' : (Math.round(r.rate * 1000) / 10) + '%');
const TLEVEL = { met: 'وصل المستهدف', below: 'تحت المستهدف' };
function targetBar(n) {
  const a = S.view.settings.perEvaluator, max = Math.max(a * 1.1, n), lv = C.targetLevel(n, S.view.settings), x = (v) => Math.min(100, (v / max) * 100) + '%';
  return h('div', { class: 'tbar ' + lv, role: 'img', 'aria-label': `${n} طلب من ${a}` }, h('i', { style: `width:${x(n)}` }), h('s', { style: `inset-inline-start:${x(a)}` }, a), h('b', {}, n));
}
function peopleTable(R) {
  return R.people.length ? table(['المقيّم', 'الموزع له', 'المنجز مقابل المستهدف', 'الحالة', 'الباقي', 'مطابق', 'غير مطابق', 'نسبة عدم المطابقة', 'بانتظار مستند'],
    R.people.map((p) => [p.name + (p.present ? '' : ' (مو مسجل حاضر)'), p.given, targetBar(p.done), h('span', { class: 'lv ' + p.level }, TLEVEL[p.level]), p.left || '', p.ok, p.nc, p.rate.base ? `${fmtRate(p.rate)} (${p.rate.nc} من ${p.rate.base})` : '—', p.wait || '']))
    : h('div', { class: 'muted' }, 'ما فيه حضور ولا توزيع لهاليوم.');
}
function dailyText(R) {
  const L = [`التقرير اليومي لتقييم العينات، ${R.day}`, `المنجز: ${R.done} طلب من ${R.present} مقيّم.${R.unmarked ? ` منهم ${R.unmarked} أنجز وما انسجل حضوره.` : ''}`, `المستهدف ${R.target} للمقيّم: ${pctOf(R.done, R.total)} (${R.done} من ${R.total})، ووصله ${R.met} من ${R.present}.`,
    `نسبة عدم المطابقة${R.rate.pending ? ' المبدئية' : ''}: ${fmtRate(R.rate)} (${R.rate.nc} من ${R.rate.base})، بدون العينة الموجهة.${R.rate.pending ? ` منها ${R.rate.pending} تنتظر مصادقة القائد، فالرقم ممكن يتغير.` : ''}`];
  if (R.reasons.length) L.push(`أكثر الأسباب: ${R.reasons.slice(0, 3).map(([k, n]) => `${k} (${n})`).join('، ')}.`);
  const low = R.people.filter((p) => (p.present || p.done) && p.level === 'below'); if (R.hidden) L.push(`${R.hidden} طلب عليها مراجعة ثانية مفتوحة: محسوبة في الإجمالي، وصاحبها مخفي. فإنجاز المقيّمين أقل من الفعلي لين تنتهي المراجعة.`); else if (low.length) L.push(`تحت المستهدف: ${low.map((p) => `${p.name} (${p.done})`).join('، ')}.`);
  L.push(`المفتوح الحين: ${R.holds} معلقة ما تقيّمت، و${R.waiting} بانتظار مستند.`); return L.join('\n');
}
function tabDaily() {
  // يفتح على آخر يوم فيه تقييم (مفيد يوم الجمعة والسبت)
  const d = (S.dailyDay ||= Object.values(S.view.samples).reduce((m, s) => (s.status === 'evaluated' && s.closedDate > m && s.closedDate <= today() ? s.closedDate : m), '') || today()), R = C.dailyReport(S.view, d);
  const go = (v) => { S.dailyDay = v; if (S.store.mode === 'cloud' && v < S.store.fromDate) run(() => S.store.loadFrom(v)); else renderTab(); };
  const sheets = () => [
    { name: 'الملخص', headers: ['البند', 'القيمة'], rows: [['التاريخ', R.day], ['المقيّمين المحسوبين', R.present], ['منهم ما انسجل حضوره', R.unmarked], ['عليها مراجعة ثانية (بدون اسم)', R.hidden], ['المنجز', R.done], [`المستهدف (${R.target} للمقيّم)`, R.total], ['نسبة المستهدف', pctOf(R.done, R.total)], ['وصلوا المستهدف', R.met], ['غير مطابق', R.rate.nc], ['المقيّم (مطابق + غير مطابق)', R.rate.base], [R.rate.pending ? 'نسبة عدم المطابقة (مبدئية)' : 'نسبة عدم المطابقة', fmtRate(R.rate)], ['منها بانتظار مصادقة القائد', R.rate.pending], ['معلقة ما تقيّمت (الحين)', R.holds], ['بانتظار مستند (الحين)', R.waiting]] },
    { name: 'المقيّمين', headers: ['المقيّم', 'حاضر', 'الموزع له', 'المنجز', 'الحالة', 'الباقي', 'مطابق', 'غير مطابق', 'غير قابل', 'نسبة عدم المطابقة', 'بانتظار مستند'], rows: R.people.map((p) => [p.name, p.present ? 'نعم' : 'لا', p.given, p.done, TLEVEL[p.level], p.left, p.ok, p.nc, p.na, fmtRate(p.rate), p.wait]) },
    { name: 'الخدمات', headers: ['الخدمة', 'المنجز', 'غير مطابق', 'نسبة عدم المطابقة'], rows: R.services.map((x) => [svcName(x.k), x.done, x.nc, fmtRate(x)]) },
    { name: 'أسباب عدم المطابقة', headers: ['السبب', 'العدد'], rows: R.reasons }];
  return h('div', { class: 'daily' },
    h('div', { class: 'card noprint' }, h('div', { class: 'row' }, h('button', { class: 'btn sec', onclick: () => go(C.prevWorkDay(d)) }, 'يوم العمل السابق'), h('label', {}, 'اليوم', h('input', { type: 'date', value: d, max: today(), onchange: (e) => e.target.value && go(e.target.value) })), h('button', { class: 'btn sec', onclick: () => go(today()) }, 'روح لليوم'),
      h('button', { class: 'btn', onclick: async () => { try { await navigator.clipboard.writeText(dailyText(R)); toast('انسخ التقرير، الصقه في الإيميل'); } catch { toast('المتصفح منع النسخ', true); } } }, 'نسخ النص'), h('button', { class: 'btn', onclick: () => exportDialog(sheets(), `التقرير اليومي ${d}.xlsx`) }, 'تصدير Excel'), h('button', { class: 'btn sec', onclick: () => print() }, 'طباعة أو PDF'))),
    h('div', { class: 'card' }, h('h2', {}, `التقرير اليومي، ${d}`), globalThis.__LOCAL__ ? h('div', { class: 'note' }, 'بيانات تجريبية: الأسماء والأرقام مخترعة.') : null, h('div', { class: 'dtext' }, dailyText(R).split('\n').slice(1).map((t) => h('p', {}, t)))),
    h('div', { class: 'grid' }, kpi('المنجز', R.done), kpi(`من المستهدف (${R.total})`, pctOf(R.done, R.total)), kpi('وصلوا المستهدف', `${R.met} من ${R.present}`), kpi(R.rate.pending ? 'عدم المطابقة (مبدئية)' : 'نسبة عدم المطابقة', fmtRate(R.rate))),
    h('div', { class: 'card' }, h('h2', {}, 'المقيّمين'), peopleTable(R)),
    h('div', { class: 'card' }, h('h2', {}, 'حسب الخدمة'), R.services.length ? table(['الخدمة', 'المنجز', 'غير مطابق', 'نسبة عدم المطابقة'], R.services.map((x) => [svcName(x.k), x.done, x.nc, fmtRate(x)])) : h('div', { class: 'muted' }, 'ما فيه تقييم بهاليوم.'), R.reasons.length ? [h('h3', {}, 'أسباب عدم المطابقة'), table(['السبب', 'العدد'], R.reasons)] : null));
}
const kpi = (l, v) => h('div', { class: 'kpi' }, h('div', { class: 'v' }, v), h('div', { class: 'l' }, l));
function table(heads, rows, opts = {}) {
  return h('div', { class: 'tbl-wrap' }, h('table', {},
    h('thead', {}, h('tr', {}, heads.map((x, i) => h('th', { class: opts.colors?.[i] || '' }, x)))),
    h('tbody', {}, rows.map((r, ri) => h('tr', { class: opts.onRow ? 'click' : '', onclick: opts.onRow ? () => opts.onRow(ri) : null }, r.map((c, i) => h('td', { class: opts.cellColors?.[i] || '' }, c)))))));
}

// المختصين (0.10): علامة ثابتة عند الموظف، والمعلقة أو الانتقائية تروح لهم بالأول
const SPEC = { holdSpec: 'مختصين المعلقة', dirSpec: 'مختصين العينة الموجهة' };
function specBox(e, k) {
  return h('input', { type: 'checkbox', checked: !!e[k], disabled: !can('employees'), title: SPEC[k],
    onchange: (ev) => run(() => act('saveEmployee', { emp: { email: e.email || e.id, [k]: ev.target.checked } }), ev.target.checked ? `انضاف لـ${SPEC[k]}` : `انشال من ${SPEC[k]}`) });
}
// تنبيه: لو الحاضر من المختصين واحد أو ما فيه أحد، أو فيه طلبات تنتظر مختص
function specAlert(d) {
  const emps = Object.values(S.view.employees).filter((e) => e.active !== false);
  const pres = new Set(S.view.presence?.[d] || []);
  const lines = [];
  for (const [k, name] of Object.entries(SPEC)) {
    const all = emps.filter((e) => e[k]); if (!all.length) continue;
    const here = all.filter((e) => pres.has(e.id));
    if (here.length <= 1) lines.push(`${name}: الحاضر اليوم ${here.length ? 'واحد بس (' + here[0].name + ')' : 'ولا أحد'}. أعطِ الخيار لشخص ثاني من الإعدادات.`);
  }
  // اللي ما توزع من سحب انوزع (يعني ينتظر مختص)
  const done = new Set(Object.values(S.view.samples).filter((s) => s.drawDate === d && s.evaluatorId).map((s) => s.drawId));
  const waiting = Object.values(S.view.samples).filter((s) => s.drawDate === d && !s.evaluatorId && done.has(s.drawId) && s.sampleType !== C.SAMPLE_TYPES.RESERVE);
  const wH = waiting.filter((s) => s.sampleType === C.SAMPLE_TYPES.HOLD).length; const wD = waiting.filter((s) => s.sampleType === C.SAMPLE_TYPES.DIRECTED).length;
  if (wH) lines.push(`${wH} طلب معلق ينتظر مختص. أضف مختص حاضر ووزّع مرة ثانية.`);
  if (wD) lines.push(`${wD} طلب انتقائي ينتظر مختص. أضف مختص حاضر ووزّع مرة ثانية.`);
  return lines.length && (can('assign') || can('employees')) ? h('div', { class: 'note warn' }, h('b', {}, 'تنبيه المختصين: '), lines.map((l) => h('div', {}, l))) : null;
}
// مصادقة القائد على «غير مطابق»: تقييمه هو يروح للمشرف
function confirmCard(d) {
  if (!can('confirmNC')) return null;
  const me = S.view.me; const boss = ['admin', 'supervisor'].includes(me.role);
  const list = Object.values(S.view.samples).filter((s) => s.ncConfirm === 'pending' && (boss || !((me.employeeId && s.evaluatorId === me.employeeId) || s.evaluatedBy === me.id)))
    .sort((a, b) => (a.ncConfirmDue || '').localeCompare(b.ncConfirmDue || ''));
  if (!list.length) return null;
  return h('div', { class: 'card' }, h('h2', {}, `غير مطابق بانتظار المصادقة (${list.length})`),
    h('div', { class: 'muted' }, `المهلة ${S.view.settings.ncConfirmDays || 1} يوم عمل. إذا ما اقتنعت رجّعه للمقيّم مع السبب. تقييم القائد نفسه يصادق عليه المشرف.`),
    table(['رقم الحالة', 'المقيّم', 'السبب', 'النوع', 'الدرجة', 'المرجع', 'قابل للتصحيح', 'آخر موعد', ''], list.map((s) => [s.caseNo, empName(s.evaluatorId), s.ncReason, s.errorType || '—', s.severity || '—', refText(s), s.correctable || '—',
      h('span', { class: s.ncConfirmDue < d ? 'err' : '' }, s.ncConfirmDue || ''), h('button', { class: 'btn sec', onclick: () => confirmDialog(s) }, 'راجع')])));
}
function confirmDialog(s) {
  const why = h('select', { name: 'returnReason' }, h('option', { value: '' }, '— سبب الإرجاع —'), C.RETURN_REASONS.map((r) => h('option', { value: r }, r)));
  const field = (l, v) => h('div', {}, h('div', { class: 'muted' }, l), h('div', {}, v || '—'));
  openDialog(`مصادقة عدم المطابقة: ${s.caseNo}`, [
    h('div', { class: 'muted' }, `${svcName(s.service)} — ${empName(s.evaluatorId)} — ${s.evalDate || ''}`),
    h('div', { class: 'form-grid' }, field('سبب عدم المطابقة', s.ncReason), field('نوع الخطأ', s.errorType), field('الدرجة', s.severity), field('نوع المرجع', s.refType), field('رقم المرجع', s.refId), field('قابل للتصحيح', s.correctable),
      field('وصف عدم المطابقة', s.ncDesc), field('البيانات المراد تصحيحها', s.toCorrect), field('ملاحظات المقيّم', s.notes)),
    h('h3', {}, 'إذا بترجعه للمقيّم'), h('label', {}, 'سبب الإرجاع', why)],
    [['مصادقة', async () => !!await run(() => act('confirmNC', { id: s.id, approve: true }), 'تمت المصادقة، وراح لعدم المطابقة')],
      ['إرجاع للمقيّم', async () => !!await run(() => act('confirmNC', { id: s.id, approve: false, reason: why.value }), 'رجع للمقيّم مع السبب')]]);
}
function pendingDialog(s) {
  const naF = naFields(s, { cur: '', curOut: '' }); const reason = naF.reason;
  const note = h('textarea', { class: 'ar', placeholder: 'ملاحظة' });
  openDialog(`بانتظار مستند: ${s.caseNo}`, [h('p', {}, 'إذا وصل المستند يرجع الطلب للمقيّم يكمل تقييمه. إذا ما وصل يصير «غير قابل للتقييم» مع السبب.'), h('div', { class: 'form-grid' }, naF.parts), note],
    [['وصل المستند', async () => !!await run(() => act('decidePending', { id: s.id, outcome: 'received' }), 'رجع للمقيّم')],
      ['غير قابل للتقييم', async () => !!await run(() => act('decidePending', { id: s.id, outcome: 'na', naReason: reason.value, naOutcome: naF.outSel?.value || '', note: note.value }), 'تم')]]);
}

// ------------------------------------------------ اللصق والسحب
function tabDraw() {
  const st = S.view.settings; const d = today();
  const avail = Object.values(S.view.pool).filter((p) => p.state === 'available');
  const ta = h('textarea', { placeholder: 'لصق العينة هنا' });
  let fileName = '';
  const fileInfo = h('div', { class: 'muted' });
  const sheetSel = h('select', { hidden: true });
  let lastFile = null;
  const loadFile = async (file, sheet = null) => {
    try {
      fileInfo.textContent = 'جاري قراءة الملف…';
      const r = await readTableFile(file, sheet);
      if (!r.rows.length) throw new Error('الورقة فاضية');
      const { map, unmapped } = C.mapHeaders(r.rows[0]);
      if (map.caseNo === undefined) throw new Error('ما لقيت عمود «رقم الحالة» في أول سطر من الورقة' + (r.sheets.length > 1 ? '. جرّب ورقة ثانية.' : ''));
      ta.value = rowsToTsv(r.rows); fileName = file.name;
      sheetSel.replaceChildren(...r.sheets.map((n, i) => h('option', { value: i, selected: i === r.sheet }, n)));
      sheetSel.hidden = r.sheets.length < 2;
      const known = C.SN_FIELDS.filter((f) => map[f.key] !== undefined).map((f) => f.label);
      const holdsN = map.snStatus === undefined ? 0 : r.rows.slice(1).filter((x) => C.isHoldStatus(x[map.snStatus])).length;
      fileInfo.replaceChildren(h('b', {}, `قريت ${r.rows.length - 1} طلب من «${file.name}»${r.sheets.length > 1 ? ` (ورقة ${r.sheets[r.sheet]})` : ''}: ${r.rows.length - 1 - holdsN} للعشوائية و ${holdsN} معلقة.`), ' الأعمدة المعروفة: ', known.join('، '), unmapped.length ? `. وتنتجاهل: ${unmapped.join('، ')}` : '', '. راجع واضغط «إضافة للمخزون».');
    } catch (e) { fileInfo.replaceChildren(h('span', { class: 'err' }, e.message || String(e))); }
  };
  const fileIn = h('input', { type: 'file', accept: '.xlsx,.csv,.txt', onchange: (e) => { lastFile = e.target.files?.[0]; if (lastFile) loadFile(lastFile); } });
  sheetSel.addEventListener('change', () => lastFile && loadFile(lastFile, Number(sheetSel.value)));
  const kind = h('select', {}, h('option', { value: 'random' }, 'عشوائية'), h('option', { value: 'hold' }, 'معلقة'), h('option', { value: 'directed' }, 'عينة انتقائية موجهة'));
  const dtypes = (S.view.dtypes || []).filter((t) => t.active !== false);
  const sName = h('select', {}, h('option', { value: '' }, dtypes.length ? '— اختر النوع —' : '— أضف نوع أول —'), dtypes.map((t) => h('option', { value: t.name }, t.name)));
  const newType = h('input', { placeholder: 'نوع جديد: مثل اسم حملة أو نوع خطأ نركز عليه' });
  const newNote = h('input', { placeholder: 'وصف (اختياري)' });
  const typesCard = () => h('div', { class: 'card' }, h('h2', {}, `أنواع العينة الانتقائية (${(S.view.dtypes || []).length})`),
    h('div', { class: 'muted' }, 'فريق التوزيع يضيف نوع جديد، وبعدها يختاره وقت رفع ملف العينة الانتقائية، ويقدر يحدد المقيّمين اللي تروح لهم بالاسم وقت التوزيع.'),
    h('div', { class: 'row', style: 'margin-top:8px' }, h('label', {}, 'اسم النوع', newType), h('label', {}, 'الوصف', newNote),
      h('button', { class: 'btn', onclick: () => run(() => act('saveDirectedType', { name: newType.value, note: newNote.value }), 'انضاف النوع') }, 'إضافة نوع')),
    (S.view.dtypes || []).length ? table(['النوع', 'الوصف', 'أضيف', 'مفعّل؟'], S.view.dtypes.map((t) => [t.name, t.note || '', (t.at || '').slice(0, 10),
      h('input', { type: 'checkbox', checked: t.active !== false, onchange: (e) => run(() => act('saveDirectedType', { name: t.name, note: t.note, active: e.target.checked }), 'انحفظ') })])) : null);
  const byCell = {};
  for (const p of avail) { const k = (p.kind === 'directed' ? 'انتقائية: ' + (p.sampleName || '') : p.isHold ? 'معلقة' : p.service + ' - ' + (p.channel || '؟')); byCell[k] = (byCell[k] || 0) + 1; }
  // الحضور
  const evaluators = Object.values(S.view.employees).filter((e) => e.active !== false && e.evaluates);
  const pres = new Set(S.view.presence?.[d] || []);
  const boxes = evaluators.map((e) => h('label', { class: 'chk' }, h('input', { type: 'checkbox', value: e.id, checked: pres.has(e.id) }), e.name, h('span', { class: 'muted' }, e.jobRole ? ` (${e.jobRole})` : '')));
  const ratioIn = {};
  const ratios = evaluators.map((e) => { ratioIn[e.id] = h('input', { type: 'number', min: 0, max: 100, style: 'width:70px', placeholder: '٪' }); return h('label', { class: 'chk' }, e.name, ratioIn[e.id]); });
  const chosen = () => boxes.map((b) => b.querySelector('input')).filter((i) => i.checked).map((i) => i.value);
  const total = h('input', { type: 'number', min: 0, style: 'width:110px' });
  const dirN = h('input', { type: 'number', min: 0, style: 'width:110px', placeholder: 'كل المتاح' });
  const dirVal = () => (dirN.value === '' ? null : Number(dirN.value));
  const syncTotal = () => { total.value = chosen().length * st.perEvaluator; };
  boxes.forEach((b) => b.querySelector('input').addEventListener('change', syncTotal)); syncTotal();
  const out = h('div');
  const preview = async () => {
    const r = await run(() => act('draw', { date: d, evaluators: chosen(), total: Number(total.value), directed: dirVal(), preview: true }), null, { reload: false });
    if (!r) return;
    out.replaceChildren(h('div', { class: 'note' }, `المعلقة: ${r.holds} — العامة: ${r.random} — الانتقائية الموجهة: ${r.directed} — الاحتياط: ${r.reserve}`, r.shortfall ? h('b', { class: 'err' }, ` — نقص ${r.shortfall} (المخزون ما يكفي)`) : ''),
      table(['الخدمة والقناة', 'الوزن', 'المخطط', 'ينسحب', 'المتوفر'], r.cells.map((c) => { const [s, ch] = c.cell.split('|'); return [`${svcName(s)} ${ch === '*' ? '' : '— ' + ch}`, c.pct + '%', c.planned, c.drawn, c.available]; })));
  };
  const autoDrawIntro = () => h('div', { class: 'note' }, `الترتيب: المعلقة كلها (الأقدم أول) ← الانتقائية الموجهة المعتمدة ← العينة العامة بالأوزان للباقي ← احتياط ${st.reservePerEvaluator} لكل مقيّم. ما فيه نسبة ثابتة، وكله داخل المستهدف. الطلب ما يدخل العينة أكثر من ${st.maxPerYear} مرات بالسنة.`);
  const autoDrawRow = () => h('div', {}, h('div', { class: 'row' }, h('label', {}, `العدد الكلي (الحاضرين × ${st.perEvaluator})`, total), h('label', {}, 'عدد الانتقائية الموجهة (فاضي = كل المتاح)', dirN),
      h('button', { class: 'btn sec', onclick: preview }, 'معاينة'),
      h('button', { class: 'btn gold', onclick: async () => (await ask('تسحب العينة الحين؟')) && run(() => act('draw', { date: d, evaluators: chosen(), total: Number(total.value), directed: dirVal() }), (r) => `انسحب ${r.total - r.shortfall} + احتياط ${r.reserve}`) }, 'سحب العينة')), out);
  const lastDraw = Object.values(S.view.batches).filter((b) => b.kind === 'draw' && b.date === d).sort((a, b) => b.at.localeCompare(a.at))[0];
  const unassigned = lastDraw ? Object.values(S.view.samples).filter((s) => s.drawId === lastDraw.id && !s.evaluatorId).length : 0;
  const dirSamples = lastDraw ? Object.values(S.view.samples).filter((s) => s.drawId === lastDraw.id && !s.evaluatorId && s.sampleType === C.SAMPLE_TYPES.DIRECTED) : [];
  const dirUnassigned = dirSamples.length;
  const dirTypes = [...new Set(dirSamples.map((s) => s.sampleName || 'انتقائية'))];
  const dirPick = {};
  const dirBoxes = dirTypes.map((t) => { dirPick[t] = evaluators.map((e) => h('label', { class: 'chk' }, h('input', { type: 'checkbox', value: e.id }), e.name));
    return h('div', {}, h('h3', {}, `${t} (${dirSamples.filter((s) => (s.sampleName || 'انتقائية') === t).length})`), h('div', { class: 'emp-list' }, dirPick[t])); });
  const dirTo = () => Object.fromEntries(Object.entries(dirPick).map(([t, bs]) => [t, bs.map((b) => b.querySelector('input')).filter((i) => i.checked).map((i) => i.value)]).filter(([, ids]) => ids.length));
  return h('div', {},
    distTeamCard(),
    h('div', { class: 'card' }, h('h2', {}, '١) طلبات السيرفس: رفع ملف Excel أو لصق'),
      h('div', { class: 'legend' }, h('span', { class: 'lb' }, 'الأعمدة الزرقاء تجي من السيرفس وقت اللصق'), h('span', { class: 'lg' }, 'الأعمدة الخضراء يعبيها المقيّم')),
      h('div', { class: 'muted' }, 'العناوين المعروفة: ', C.SN_FIELDS.map((f) => f.label).join('، '), '. أي عمود ثاني ينتجاهل.'),
      h('div', { class: 'row', style: 'margin:8px 0' }, h('label', {}, 'ملف Excel أو CSV من السيرفس', fileIn), h('label', {}, 'الورقة', sheetSel)), fileInfo,
      ta, h('div', { class: 'row' }, h('label', {}, 'النوع', kind), h('label', {}, 'نوع العينة الانتقائية', sName),
        h('button', { class: 'btn', onclick: () => run(() => act('importPool', { text: ta.value, kind: kind.value, sampleName: sName.value, fileName }), (b) => `انضاف ${b.count} طلب ${b.mode === 'random' ? 'للعشوائية' : b.mode === 'hold' ? 'معلقة' : b.mode === 'directed' ? 'للانتقائية' : `: ${b.general} للعشوائية و ${b.holds} معلقة`}${b.skippedHold ? `، و ${b.skippedHold} حالتها معلقة ما انضافت (ارفعها بنوع «معلقة»)` : ''}${b.dup ? `، ${b.dup} مكرر` : ''}${b.unknown ? `، ${b.unknown} خدمته غير معروفة` : ''}`) }, 'إضافة للمخزون'),
        S.store.mode === 'demo' ? h('button', { class: 'btn sec', onclick: () => { ta.value = demoPaste(900, Date.now() % 1000, { holds: true }); } }, 'لصق بيانات وهمية') : null)),
    h('div', { class: 'card' }, h('h2', {}, `المخزون المتاح للسحب (${avail.length})`),
      avail.length ? table(['الخدمة والقناة', 'العدد'], Object.entries(byCell).sort().map(([k, n]) => [k, n])) : h('div', { class: 'muted' }, 'المخزون فاضي.'),
      avail.length ? h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { class: 'btn danger', onclick: async () => (await ask('تفرّغ المخزون المتاح؟ (اللي ما انسحب)')) && run(() => act('clearPool', {}), 'تم التفريغ') }, 'تفريغ المخزون')) : null),
    typesCard(),
    h('div', { class: 'card' }, h('h2', {}, `٢) الحاضرين اليوم (${d})`),
      h('div', { class: 'muted' }, 'الأسماء من قائمة الموظفين (تجي من صفحة الحضور). أشّر على الحاضرين.'),
      h('div', { class: 'emp-list' }, boxes),
      h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { class: 'btn sec', onclick: () => run(() => act('setPresence', { date: d, present: chosen() }), 'انحفظ الحضور') }, 'حفظ الحضور'))),
    h('div', { class: 'card' }, h('h2', {}, '٣) السحب'),
      h('div', { class: 'row', style: 'margin-bottom:8px' }, h('label', {}, 'طريقة السحب', h('select', { onchange: (e) => { S.drawMode = e.target.value; renderTab(); } },
        h('option', { value: 'auto', selected: S.drawMode !== 'manual' }, 'تلقائي عشوائي بأوزان الخطة'), h('option', { value: 'manual', selected: S.drawMode === 'manual' }, 'نفس طريقة الملف (نسبة لكل خدمة + فلاتر)')))),
      S.drawMode === 'manual' ? manualDraw(avail, d) : h('div', {}, autoDrawIntro(), autoDrawRow())),
    h('div', { class: 'card' }, h('h2', {}, '٤) التوزيع على المقيّمين'), specAlert(d),
      lastDraw ? h('div', {}, h('div', { class: 'muted' }, `آخر سحب اليوم: ${lastDraw.total} + احتياط ${lastDraw.reserve}. الباقي بدون توزيع: ${unassigned}`),
        h('details', {}, h('summary', {}, 'نسبة خاصة لموظف (اختياري، الباقي يتوزع بالتساوي)'), h('div', { class: 'emp-list' }, ratios)),
        dirUnassigned ? h('details', {}, h('summary', {}, `العينة الانتقائية (${dirUnassigned}) لأسماء محددة (اختياري، لو انطلب). اللي ما تحدد له أسماء يتوزع مع الباقي`), dirBoxes) : null,
        h('button', { class: 'btn gold', disabled: !unassigned, onclick: () => run(() => { const r = {}; for (const [id, i] of Object.entries(ratioIn)) if (i.value) r[id] = Number(i.value); return act('assign', { drawId: lastDraw.id, evaluators: chosen(), ratios: r, directedTo: dirTo() }); }, (g) => `تم التوزيع${g?._heldBack?.hold ? `، و${g._heldBack.hold} معلقة تنتظر مختص` : ''}${g?._heldBack?.directed ? `، و${g._heldBack.directed} انتقائية تنتظر مختص` : ''}`) }, 'توزيع'))
        : h('div', { class: 'muted' }, 'اسحب العينة أول.')));
}

// السحب بنفس طريقة ملف Excel القديم
function manualDraw(avail, d) {
  const uniq = (k) => [...new Set(avail.map((p) => p[k]).filter(Boolean))].sort();
  const M = (S.manual ||= { services: {}, statuses: [], sources: [], propTypes: [], archiveRest: false });
  const svcRows = C.SERVICES.map((sv) => {
    const n = avail.filter((p) => p.service === sv.code).length;
    return [h('label', { class: 'chk' }, sv.name, ` (${sv.code})`), n,
      h('input', { type: 'number', min: 0, max: 100, style: 'width:80px', value: M.services[sv.code] ?? '', placeholder: '٪', onchange: (e) => { M.services[sv.code] = e.target.value; } })];
  });
  const boxes = (key, label, values) => values.length ? h('div', {}, h('h3', {}, label + ' (بدون اختيار = الكل)'), h('div', { class: 'row' }, values.map((v) => h('label', { class: 'chk' },
    h('input', { type: 'checkbox', checked: M[key].includes(v), onchange: (e) => { M[key] = e.target.checked ? [...M[key], v] : M[key].filter((x) => x !== v); } }), v)))) : null;
  const out = h('div');
  const payload = (extra) => ({ date: d, services: M.services, statuses: M.statuses, sources: M.sources, propTypes: M.propTypes, archiveRest: M.archiveRest, ...extra });
  const prev = async () => {
    const r = await run(() => act('drawManual', payload({ preview: true })), null, { reload: false }); if (!r) return;
    out.replaceChildren(h('div', { class: 'note' }, `ينسحب ${r.total} طلب${r.archivedRest ? ` والباقي (${r.archivedRest}) يروح الأرشيف` : ''}`),
      table(['الخدمة', 'النسبة', 'المطابق للفلتر', 'ينسحب', 'كل المتوفر'], r.cells.map((c) => [svcName(c.cell.split('|')[0]), c.pct + '%', c.matching, c.drawn, c.available])));
  };
  return h('div', {},
    h('div', { class: 'note' }, 'مثل ملف السحب القديم: لكل خدمة نسبة من الطلبات اللي تطابق الفلتر، والعدد يتقرب لأعلى. ما فيه معلقة أولاً ولا احتياط في هذي الطريقة.'),
    table(['الخدمة', 'المتوفر', 'النسبة ٪'], svcRows),
    boxes('statuses', 'حالة الطلب', uniq('snStatus')), boxes('sources', 'أنشئ بواسطة', uniq('source')), boxes('propTypes', 'نوع العقار', uniq('propertyType')),
    h('label', { class: 'chk', style: 'margin-top:8px' }, h('input', { type: 'checkbox', checked: M.archiveRest, onchange: (e) => { M.archiveRest = e.target.checked; } }), 'الباقي اللي ما انسحب يروح الأرشيف (ما يتكرر في سحب ثاني)'),
    h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { class: 'btn sec', onclick: prev }, 'معاينة'),
      h('button', { class: 'btn gold', onclick: async () => (await ask('تسحب العينة بهذي النسب؟')) && run(() => act('drawManual', payload({})), (r) => `انسحب ${r.total}${r.archivedRest ? `، وانأرشف ${r.archivedRest}` : ''}`) }, 'سحب العينة')),
    out);
}

// ------------------------------------------------ تقييماتي
function tabMine() {
  const me = S.view.me;
  const rows = Object.values(S.view.samples).filter((s) => s.evaluatorId === me.employeeId && !s.blind);
  const open = rows.filter((s) => ['assigned', 'waiting'].includes(s.status)).sort(sortWork);
  const done = rows.filter((s) => s.status === 'evaluated' && s.closedDate === today());
  const results = rows.filter((s) => s.reviewReply && (C.replyState(s, today()) === 'pending' || (s.reviewReply === 'object' && !s.disputeOutcome) || (s.reviewAt || '') >= C.addDays(today(), -30)))
    .sort((a, b) => (b.reviewAt || '').localeCompare(a.reviewAt || ''));
  return h('div', {}, results.length ? myReviewCard(results) : null,
    h('div', { class: 'grid' }, kpi('باقي علي', open.filter((s) => s.sampleType !== C.SAMPLE_TYPES.RESERVE).length), kpi('خلصت اليوم (ينحسب)', done.filter((s) => s.counted !== false).length), kpi('المستهدف', S.view.settings.perEvaluator), kpi('احتياط', open.filter((s) => s.sampleType === C.SAMPLE_TYPES.RESERVE).length)),
    h('div', { class: 'card' }, h('h2', {}, 'إنجازي اليوم'), targetBar(done.filter((s) => s.counted !== false).length)),
    h('div', { class: 'card' }, h('h2', {}, 'الطلبات الموزعة لي'), h('div', { class: 'muted' }, 'المعلقة أول. الاحتياط آخر شي، تفتحه بس إذا خلصت أو طلب ما ينفع.'),
      open.length ? table(['النوع', 'رقم الحالة', 'الخدمة', 'القناة', 'حالة الطلب', 'رقم العقار', 'القرار', ''], open.map((s) => [s.sampleType, s.caseNo, svcName(s.service), s.channel, s.snStatus, s.propertyNo, decPill(s.decision), s.status === 'waiting' ? h('span', { class: 'muted' }, 'بانتظار مستند لين ' + s.waitDue) : s.ncConfirm === 'returned' ? h('span', { class: 'err' }, 'رجّعه القائد: ' + s.returnReason) : '']), { onRow: (i) => evalDialog(open[i]) })
        : h('div', { class: 'muted' }, 'ما عليك شي حالياً.')),
    done.length ? h('div', { class: 'card' }, h('h2', {}, 'اللي خلصته اليوم (تقدر تعدله اليوم بس)'), table(['رقم الحالة', 'الخدمة', 'القرار', 'السبب', 'قابل للتصحيح', 'المصادقة'], done.map((s) => [s.caseNo, svcName(s.service), decPill(s.decision), s.ncReason || s.naReason || '', s.correctable || '', ({ pending: 'بانتظار القائد', confirmed: 'صادق القائد' })[s.ncConfirm] || '']), { onRow: (i) => evalDialog(done[i]) })) : null);
}
const ORDER = { [C.SAMPLE_TYPES.HOLD]: 0, [C.SAMPLE_TYPES.RANDOM]: 1, [C.SAMPLE_TYPES.DIRECTED]: 2, [C.SAMPLE_TYPES.RESERVE]: 3 };
const sortWork = (a, b) => (ORDER[a.sampleType] ?? 9) - (ORDER[b.sampleType] ?? 9) || a.caseNo.localeCompare(b.caseNo);

// 0.16: «غير قابل للتقييم» للطلب المكتمل: النتيجة (من ملف السيرفس، أو يختارها المقيّم) تحدد الأسباب المسموحة
function naFields(s, { cur = s.naReason, curOut = s.naOutcome } = {}) {
  const done = C.isDone(s); const fo = C.fileOutcome(s);
  const reason = h('select', { name: 'naReason' });
  const outSel = done && !fo ? h('select', { name: 'naOutcome' }, h('option', { value: '' }, '— نتيجة الطلب —'), C.OUTCOMES.map((o) => h('option', { selected: curOut === o }, o))) : null;
  const fill = () => {
    const out = fo || outSel?.value || '';
    const list = !done ? C.NA_REASONS : out ? C.NA_BY_OUTCOME[out] : [];
    const keep = reason.value || cur; reason.replaceChildren(h('option', { value: '' }, done && !out ? '— اختر نتيجة الطلب أول —' : '— السبب —'), ...list.map((r) => h('option', { selected: keep === r }, r)));
  };
  outSel?.addEventListener('change', fill); fill();
  const parts = [];
  if (done) parts.push(fo ? h('label', { class: 'field-blue' }, 'نتيجة الطلب (من السيرفس)', h('div', { class: 'ro' }, fo)) : h('label', { class: 'field-green' }, 'نتيجة الطلب (إلزامي)', outSel));
  parts.push(h('label', { class: 'field-green' }, 'سبب عدم القابلية للتقييم', reason));
  if (done) parts.push(h('div', { class: 'muted' }, 'الطلب مكتمل: الملغي يقبل الأسباب الأربعة، والمقبول والمرفوض «بيانات ناقصة» أو «تعذّر فتح الطلب تقنياً» بس.'));
  parts.push(h('div', { class: 'muted' }, '«غير قابل» يحتاج اعتماد القائد، وما ينحسب من مستهدفك: خذ بداله طلب من الاحتياط.'));
  return { parts, reason, outSel };
}

function evalDialog(s, { archiveEdit = false } = {}) {
  const L = S.view.lists;
  const blue = C.SN_FIELDS.filter((f) => s[f.key]).map((f) => h('label', { class: 'field-blue' }, f.label, archiveEdit ? h('input', { name: f.key, value: s[f.key] }) : h('div', { class: 'ro' }, s[f.key])));
  const dec = h('select', { name: 'decision' }, h('option', { value: '' }, '— اختر —'), C.DECISION_LIST.map((d) => h('option', { selected: s.decision === d }, d)));
  const naF = naFields(s);
  const cats = (L.categories || []).filter((c) => c.active !== false && !c.pending);
  const reason = h('select', { name: 'ncReason' }, h('option', { value: '' }, '— سبب عدم المطابقة —'),
    [...new Set(cats.map((c) => c.group))].map((g) => h('optgroup', { label: g }, cats.filter((c) => c.group === g).map((c) => h('option', { value: catKey(c), selected: s.ncReason === catKey(c) }, c.item)))),
    s.ncReason && !cats.some((c) => catKey(c) === s.ncReason) ? h('option', { selected: true }, s.ncReason) : null);
  const etype = h('select', { name: 'errorType' }, h('option', { value: '' }, '— نوع الخطأ —'), C.ERROR_TYPES.map((t) => h('option', { selected: s.errorType === t }, t)));
  const sev = h('select', { name: 'severity' }, h('option', { value: '' }, '—'), C.SEVERITIES.map((t) => h('option', { selected: s.severity === t }, t)));
  reason.addEventListener('change', () => { const c = cats.find((c) => catKey(c) === reason.value); if (c) { if (C.ERROR_TYPES.includes(c.type)) etype.value = c.type; if (c.severity) sev.value = c.severity; } });
  const inp = (name, ph = '') => h('input', { name, value: s[name] || '', placeholder: ph });
  const ta = (name) => h('textarea', { class: 'ar', name }, s[name] || '');
  const ncBox = h('div', { class: 'form-grid' },
    h('label', { class: 'field-green' }, 'سبب عدم المطابقة', reason), h('label', { class: 'field-green' }, 'نوع الخطأ', etype), h('label', { class: 'field-green' }, 'الدرجة', sev),
    h('label', { class: 'field-green' }, 'نوع المرجع (إلزامي)', h('select', { name: 'refType' }, h('option', { value: '' }, '— تعميم أو تعليمات العمل —'), C.REF_TYPES.map((t) => h('option', { selected: s.refType === t }, t)))),
    h('label', { class: 'field-green' }, 'رقم المرجع (إلزامي)', (() => { const i = inp('refId', 'رقم التعميم أو تعليمات العمل، أو «لا يوجد»'); i.setAttribute('list', 'libList'); return i; })(),
      h('div', { class: 'muted' }, 'إذا الخطأ ما له تعميم ولا تعليمات عمل اكتب «لا يوجد»، ويكون نوع الخطأ «إجرائي». والخطأ الإجرائي يُحال لدعم الإجراءات.'),
      h('datalist', { id: 'libList' }, h('option', { value: C.NO_REF }, 'ما له مرجع'), Object.values(S.view.records || {}).filter((r) => r.type === 'library' && r.state === 'ساري').map((r) => h('option', { value: r.refId }, r.title || '')))),
    h('label', { class: 'field-green' }, 'قابل للتصحيح (إلزامي)', h('select', { name: 'correctable' }, h('option', { value: '' }, '— نعم أو لا —'), C.CORRECTABLE.map((t) => h('option', { selected: s.correctable === t }, t))), h('div', { class: 'muted' }, 'هل الجهة المعالجة تقدر تصحح الخطأ في الطلب؟ التصحيح نفسه عندهم.')),
    h('label', { class: 'field-green' }, 'وصف عدم المطابقة', ta('ncDesc')), h('label', { class: 'field-green' }, 'البيانات المراد تصحيحها', ta('toCorrect')));
  const naBox = h('div', { class: 'form-grid' }, naF.parts);
  const sync = () => { ncBox.hidden = dec.value !== C.DECISIONS.NC; naBox.hidden = dec.value !== C.DECISIONS.NA; };
  dec.addEventListener('change', sync); sync();
  const editWhy = archiveEdit ? h('div', { class: 'form-grid' }, h('label', {}, 'سبب التعديل (إلزامي)', h('select', { name: 'editReason' }, h('option', { value: '' }, '— اختر السبب —'), C.EDIT_REASONS.map((r) => h('option', { value: r }, r))))) : null;
  const green = h('div', {}, editWhy, h('div', { class: 'form-grid' }, h('label', { class: 'field-green' }, 'قرار مقيم الجودة', dec), h('label', { class: 'field-green' }, 'عدد العمليات', inp('evalOps'))),
    ncBox, naBox, h('label', { class: 'field-green' }, 'الملاحظات والمقترحات', ta('notes')));
  const collect = (root) => { const o = {}; root.querySelectorAll('[name]').forEach((el) => { o[el.name] = el.value; }); return o; };
  const back = s.ncConfirm === 'returned' ? h('div', { class: 'note' }, `رجّعه القائد للمراجعة: ${s.returnReason}`) : null;
  const meta = h('div', { class: 'muted' }, `${s.sampleType} — ${svcName(s.service)} ${s.channel ? '— ' + s.channel : ''} ${s.sampleName ? '— ' + s.sampleName : ''} — سحب ${s.drawDate}${s.evaluatorId ? ' — ' + empName(s.evaluatorId) : ''}${s.locked ? ' — مقفل للمراجعة الثانية' : ''}`);
  const hist = Object.values(S.view.logs || {}).filter((l) => l.sampleId === s.id).sort((a, b) => a.at.localeCompare(b.at));
  const histBox = hist.length ? h('details', {}, h('summary', {}, `سجل هذا الطلب (${hist.length})`), table(['الوقت', 'من', 'وش صار'], hist.map((l) => [new Date(l.at).toLocaleString('ar-SA-u-nu-latn', { timeZone: 'Asia/Riyadh' }), l.byName || l.by, l.note]))) : null;
  openDialog(`تقييم الطلب ${s.caseNo}`, [meta, back, histBox, h('div', { class: 'legend' }, h('span', { class: 'lb' }, 'من السيرفس'), h('span', { class: 'lg' }, 'يعبيها المقيّم')), h('div', { class: 'form-grid' }, blue), h('h3', {}, 'التقييم'), green],
    [[archiveEdit ? 'حفظ التعديل' : 'حفظ وأرشفة', async (form) => {
      const data = collect(form);
      const r = await run(() => act(archiveEdit ? 'editArchive' : 'saveEval', { id: s.id, data }), archiveEdit ? 'انحفظ التعديل وانسجل' : (x) => (x?.ncConfirm === 'pending' ? 'انحفظ، وينتظر مصادقة القائد' : 'انحفظ وانأرشف'));
      return !!r;
    }]]);
}

// التصدير: تنزيل Excel، أو نسخ الجدول للصقه في Excel (لو التنزيل مقفل في المتصفح)
function exportDialog(sheets, name) {
  const tsv = (sh) => [sh.headers, ...sh.rows].map((r) => r.map((v) => String(v ?? '').replace(/[\t\n\r]+/g, ' ')).join('\t')).join('\n');
  const copy = async (sh) => { try { await navigator.clipboard.writeText(tsv(sh)); toast(`انسخ «${sh.name}» (${sh.rows.length} سطر). الصقه في Excel`); } catch { toast('المتصفح منع النسخ', true); } };
  openDialog('تصدير البيانات', [h('p', {}, `${sheets.length > 1 ? sheets.length + ' أوراق' : 'ورقة وحدة'}: ${sheets.map((x) => `${x.name} (${x.rows.length})`).join('، ')}`),
    h('div', { class: 'row' }, sheets.map((sh) => h('button', { class: 'btn sec', type: 'button', onclick: () => copy(sh) }, `نسخ «${sh.name}»`)))],
  [['تنزيل ملف Excel', () => { download(buildXlsx(sheets), name); return false; }]]);
}

// سؤال تأكيد داخل الصفحة (بدل confirm)
function ask(msg) {
  return new Promise((ok) => {
    const dlg = $('#dlg'); const f = $('#dlgBody');
    const done = (v) => { dlg.close(); ok(v); };
    f.replaceChildren(h('p', { style: 'font-size:15px' }, msg), h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: () => done(true) }, 'نعم'), h('button', { class: 'btn sec', type: 'button', onclick: () => done(false) }, 'لا')));
    dlg.addEventListener('cancel', () => ok(false), { once: true });
    dlg.showModal();
  });
}
function openDialog(title, body, buttons) {
  const dlg = $('#dlg'); const f = $('#dlgBody');
  f.replaceChildren(h('h2', { style: 'margin-top:0;color:var(--navy)' }, title), ...body.filter((x) => x != null && x !== false),
    h('div', { class: 'actions' }, buttons.map(([label, fn], i) => h('button', { class: 'btn' + (i ? ' sec' : ''), type: 'button', onclick: async () => { const keep = (await fn(f)) === false; if (!keep) dlg.close(); } }, label)),
      h('button', { class: 'btn sec', type: 'button', onclick: () => dlg.close() }, 'إغلاق')));
  dlg.showModal();
}

// ------------------------------------------------ الأرشيف
const ARCH_COLS = [
  ['caseNo', 'رقم الحالة', 'blue'], ['service', 'الخدمة', ''], ['channel', 'القناة', ''], ['sampleType', 'نوع العينة', ''], ['sampleName', 'اسم العينة', ''],
  ['createdAt', 'تاريخ الإنشاء', 'blue'], ['source', 'أنشئ بواسطة', 'blue'], ['snStatus', 'حالة الطلب', 'blue'], ['snOutcome', 'نتيجة الطلب', 'blue'], ['completedAt', 'تاريخ اكتمال الطلب', 'blue'],
  ['propertyNo', 'رقم العقار', 'blue'], ['propertyType', 'نوع العقار', 'blue'], ['opsCount', 'عدد العمليات', 'blue'], ['auditor', 'المدقق', 'blue'], ['registrar', 'المسجل', 'blue'],
  ['registrarLicense', 'رخصة المسجل', 'blue'], ['qcMonitor', 'مراقب الجودة', 'blue'], ['holdReason', 'سبب التعليق', 'blue'],
  ['evaluatorName', 'مقيم الجودة', ''], ['drawDate', 'تاريخ السحب', ''],
  ['evalDate', 'تاريخ التقييم', 'green'], ['decision', 'قرار مقيم الجودة', 'green'], ['naReason', 'سبب عدم القابلية', 'green'], ['naOutcome', 'نتيجة الطلب (غير قابل)', 'green'], ['ncReason', 'سبب عدم المطابقة', 'green'],
  ['ncDesc', 'وصف عدم المطابقة', 'green'], ['errorType', 'نوع الخطأ', 'green'], ['severity', 'الدرجة', 'green'], ['refType', 'نوع المرجع', 'green'], ['refId', 'رقم المرجع', 'green'], ['correctable', 'قابل للتصحيح', 'green'], ['evalOps', 'عدد العمليات (المقيّم)', 'green'],
  ['toCorrect', 'البيانات المراد تصحيحها', 'green'], ['notes', 'الملاحظات والمقترحات', 'green'],
  ['ncNo', 'رقم الملاحظة', ''], ['ncState', 'حالة عدم المطابقة', ''],
  ['reviewDecision', 'قرار المراجعة الثانية', ''], ['reviewAgree', 'متفق؟', ''], ['reviewReply', 'رد المقيّم على المراجعة', ''], ['disputeNote', 'نتيجة المعايرة', ''],
];
const refText = (s, dash = '—') => (s.refType || s.refId ? `${s.refType || ''} ${s.refId || ''}`.trim() : dash);
const NC_STATE = { open: 'مفتوحة', sent: 'مبلّغة', closed: 'مقفلة', cancelled: 'ملغاة' };
const cellVal = (s, k) => k === 'service' ? svcName(s.service) : k === 'ncState' ? (NC_STATE[s.ncState] || '') : k === 'reviewAgree' ? (s.reviewAgree === true ? 'نعم' : s.reviewAgree === false ? 'لا' : '') : k === 'reviewReply' ? (REPLY[C.replyState(s, today())] || '') : k === 'corrected' ? ({ yes: 'نعم', no: 'لا' }[s.corrected] || '') : s[k] ?? '';
function tabArchive() {
  const F = (S.filters.archive ||= { from: C.addDays(today(), -30), to: today(), service: '', decision: '', evaluator: '', type: '', q: '' });
  const all = Object.values(S.view.samples).filter((s) => !s.blind && s.status === 'evaluated');
  const rows = all.filter((s) => (!F.from || s.closedDate >= F.from) && (!F.to || s.closedDate <= F.to) && (!F.service || s.service === F.service) && (!F.decision || s.decision === F.decision)
    && (!F.evaluator || s.evaluatorId === F.evaluator) && (!F.type || s.sampleType === F.type) && (!F.q || [s.caseNo, s.propertyNo, s.ncReason, s.notes].join(' ').includes(F.q)))
    .sort((a, b) => (b.closedDate || '').localeCompare(a.closedDate || '') || a.caseNo.localeCompare(b.caseNo));
  const set = (k) => (e) => { F[k] = e.target.value; if (k === 'from' && S.store.mode === 'cloud' && F.from && F.from < S.store.fromDate) run(() => S.store.loadFrom(F.from), 'انحملت الأيام الأقدم'); else renderTab(); };
  const sel = (k, opts) => h('select', { onchange: set(k) }, h('option', { value: '' }, 'الكل'), opts.map(([v, t]) => h('option', { value: v, selected: F[k] === v }, t)));
  const cols = ARCH_COLS;
  const shown = rows.slice(0, 500);
  const exportX = () => exportDialog([{ name: 'الأرشيف', headers: cols.map((c) => c[1]), colors: cols.map((c) => c[2]), rows: rows.map((s) => cols.map(([k]) => cellVal(s, k))) }], `أرشيف-التقييم-${F.from}-${F.to}.xlsx`);
  return h('div', {},
    h('div', { class: 'card' }, h('h2', {}, `الأرشيف (${rows.length})`),
      h('div', { class: 'row' },
        h('label', {}, 'من', h('input', { type: 'date', value: F.from, onchange: set('from') })), h('label', {}, 'إلى', h('input', { type: 'date', value: F.to, onchange: set('to') })),
        h('label', {}, 'الخدمة', sel('service', C.SERVICES.map((s) => [s.code, s.name]))), h('label', {}, 'القرار', sel('decision', C.DECISION_LIST.map((d) => [d, d]))),
        h('label', {}, 'المقيّم', sel('evaluator', Object.values(S.view.employees).filter((e) => e.evaluates).map((e) => [e.id, e.name]))),
        h('label', {}, 'نوع العينة', sel('type', Object.values(C.SAMPLE_TYPES).map((t) => [t, t]))),
        h('label', {}, 'بحث', h('input', { value: F.q, placeholder: 'رقم الحالة أو العقار', onchange: set('q') })),
        h('button', { class: 'btn', onclick: exportX }, 'تصدير Excel')),
      h('div', { class: 'legend' }, h('span', { class: 'lb' }, 'من السيرفس'), h('span', { class: 'lg' }, 'المقيّم')),
      rows.length > 500 ? h('div', { class: 'muted' }, 'يظهر أول 500 سطر. Excel فيه الكل.') : null,
      table(cols.map((c) => c[1]), shown.map((s) => cols.map(([k]) => k === 'decision' ? decPill(s.decision) : cellVal(s, k))),
        { colors: cols.map((c) => c[2]), onRow: can('editArchive') ? (i) => evalDialog(shown[i], { archiveEdit: true }) : null })));
}

// ------------------------------------------------ عدم المطابقة
function tabNc() {
  const all = Object.values(S.view.samples).filter((s) => s.ncState && s.ncState !== 'cancelled');
  const F = (S.filters['nc' + S.view.me.role] ||= { state: 'open' });
  const rows = all.filter((s) => !F.state || s.ncState === F.state).sort((a, b) => (a.ncNo || '').localeCompare(b.ncNo || ''));
  const picks = new Set();
  return h('div', {},
    h('div', { class: 'grid' }, ...Object.entries(NC_STATE).filter(([k]) => k !== 'cancelled').map(([k, t]) => kpi(t, all.filter((s) => s.ncState === k).length))),
    h('div', { class: 'card' }, h('h2', {}, 'حالات عدم المطابقة'),
      h('div', { class: 'row' }, h('label', {}, 'الحالة', h('select', { onchange: (e) => { F.state = e.target.value; renderTab(); } }, h('option', { value: '' }, 'الكل'), Object.entries(NC_STATE).map(([k, t]) => h('option', { value: k, selected: F.state === k }, t)))),
        can('ncNotify') ? h('button', { class: 'btn gold', onclick: () => picks.size ? run(() => act('ncNotify', { ids: [...picks] }), (r) => `تبلّغ ${r.sent}`) : toast('أشّر على الحالات أول', true) }, 'تبليغ عدم المطابقة بالمؤشر عليه') : null,
        h('button', { class: 'btn sec', onclick: () => exportDialog([{ name: 'عدم المطابقة', headers: ['رقم الملاحظة', 'رقم الحالة', 'رقم العقار', 'الخدمة', 'تاريخ التقييم', 'سبب عدم المطابقة', 'الوصف', 'التصحيح المطلوب', 'نوع الخطأ', 'الدرجة', 'نوع المرجع', 'رقم المرجع', 'قابل للتصحيح', 'يُحال لدعم الإجراءات', 'الحالة', 'تاريخ التبليغ'],
          rows: rows.map((s) => [s.ncNo, s.caseNo, s.propertyNo, svcName(s.service), s.evalDate, s.ncReason, s.ncDesc, s.toCorrect, s.errorType, s.severity, s.refType || '', s.refId || '', s.correctable || '', s.errorType === 'إجرائي' ? 'نعم' : '', NC_STATE[s.ncState], s.ncSentAt]) }], 'عدم-المطابقة.xlsx') }, 'تصدير Excel')),
      table(['', 'رقم الملاحظة', 'رقم الحالة', 'رقم العقار', 'الخدمة', 'تاريخ التقييم', 'السبب', 'التصحيح المطلوب', 'النوع', 'المرجع', 'قابل للتصحيح', 'الحالة', 'التبليغ'],
        rows.map((s) => [can('ncNotify') && s.ncState === 'open' ? h('input', { type: 'checkbox', onchange: (e) => (e.target.checked ? picks.add(s.id) : picks.delete(s.id)) }) : '',
          s.ncNo, s.caseNo, s.propertyNo, svcName(s.service), s.evalDate, s.ncReason, s.toCorrect || s.ncDesc, s.errorType, refText(s), s.correctable || '—', NC_STATE[s.ncState], s.ncSentAt || '']))));
}

// ------------------------------------------------ المراجعة الثانية
function canReview(r) { const role = S.view.me.role; return r.level === 'supervisor' ? ['supervisor', 'admin'].includes(role) : ['leader', 'assistant', 'supervisor', 'admin'].includes(role); }
function tabReview() {
  const st = S.view.settings;
  const revs = Object.values(S.view.reviews);
  const open = revs.filter((r) => r.state === 'open' && canReview(r));
  const done = revs.filter((r) => r.state === 'done');
  const drawnDays = new Set(revs.filter((r) => r.kind !== 'targeted').map((r) => r.forDate));
  const evalDays = [...new Set(Object.values(S.view.samples).filter((s) => s.status === 'evaluated' && s.closedDate).map((s) => s.closedDate))].sort().reverse();
  const day = h('input', { type: 'date', value: evalDays.find((d) => !drawnDays.has(d)) || C.prevWorkDay(today()) });
  const byEval = {};
  for (const r of done) { if (!r.evaluatorId || S.view.samples[r.sampleId]?.inquirySince) continue; const e = (byEval[r.evaluatorId] ||= { n: 0, a: 0, t: 0, ta: 0 });
    if (r.kind === 'targeted') { e.t++; if (r.agree || r.finalAgree) e.ta++; } else { e.n++; if (r.agree || r.finalAgree) e.a++; } }
  return h('div', {},
    can('reviewDraw') ? h('div', { class: 'card' }, h('h2', {}, 'سحب المراجعة الثانية'),
      h('div', { class: 'note' }, `الصبح على تقييمات أمس: القائد ${st.reviewLeaderPct}% والمشرف ${st.reviewSupervisorPct}%، بدون تكرار. الطلب المسحوب ينقفل لين تخلص مراجعته، والمراجع ما يشوف قرار المقيّم ولا اسمه.`),
      h('div', { class: 'row' }, h('label', {}, 'تقييمات يوم', day), h('button', { class: 'btn gold', onclick: () => run(() => act('reviewDraw', { date: day.value }), (r) => `انسحب: قائد ${r.leader}، مشرف ${r.supervisor} من ${r.total}`) }, 'سحب'))) : null,
    can('reviewDraw') ? targetCard() : null,
    can('review') ? disputeCard() : null,
    h('div', { class: 'card' }, h('h2', {}, `بانتظار مراجعتي (${open.length})`),
      open.length ? table(['يوم التقييم', 'رقم الحالة', 'المستوى', 'النوع', ''], open.map((r) => [r.forDate, r.caseNo, r.level === 'leader' ? 'القائد' : 'المشرف', r.kind === 'targeted' ? 'موجهة لمقيّم' : 'عشوائية', h('button', { class: 'btn', onclick: () => reviewDialog(r) }, 'راجع')])) : h('div', { class: 'muted' }, 'ما فيه شي.')),
    ['admin', 'supervisor'].includes(S.view.me.role) ? h('div', { class: 'card' }, h('h2', {}, 'نسبة الاتفاق لكل مقيّم'),
      h('div', { class: 'muted' }, 'النسبة من المراجعة العشوائية بس. المراجعة الموجهة لمقيّم معين تنعرض لحالها.'),
      Object.keys(byEval).length ? table(['المقيّم', 'المراجَع (عشوائي)', 'متفق', 'النسبة', 'موجهة', 'متفق (موجهة)'], Object.entries(byEval).map(([id, e]) => [empName(id), e.n, e.a, e.n ? Math.round(e.a / e.n * 100) + '%' : '—', e.t, e.t ? e.ta : '—'])) : h('div', { class: 'muted' }, 'ما فيه مراجعات مكتملة.')) : null);
}
// 0.14: مراجعة موجهة: القائد أو المشرف يختار مقيّم معين ويراجع طلباته
function targetCard() {
  const me = S.view.me;
  const evs = Object.values(S.view.employees).filter((e) => e.active !== false && e.evaluates && e.id !== me.employeeId).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  const who = h('select', {}, h('option', { value: '' }, '— اختر المقيّم —'), evs.map((e) => h('option', { value: e.id }, e.name)));
  const day = h('input', { type: 'date', value: C.prevWorkDay(today()) });
  const cnt = h('input', { type: 'number', min: 1, value: 5, style: 'width:80px' });
  const all = h('input', { type: 'checkbox' });
  return h('div', { class: 'card' }, h('h2', {}, 'مراجعة مقيّم معين'),
    h('div', { class: 'note' }, 'تختار مقيّم ويوم، وتنسحب لك طلباته اللي قيّمها ذاك اليوم وتراجعها بنفسك (قراره يبقى مخفي عنك لين تحفظ). تنحسب من ضمن حصتك (القائد 10% والمشرف 5%)، والسحب العشوائي ياخذ الباقي. يفضل تسويها قبل سحب المراجعة العشوائية. إذا اختلفت معه يمشي نفس مسار الاعتراض.'),
    h('div', { class: 'row' }, h('label', {}, 'المقيّم', who), h('label', {}, 'تقييمات يوم', day), h('label', {}, 'كم طلب', cnt), h('label', { class: 'chk' }, all, ' كل طلباته'),
      h('button', { class: 'btn gold', onclick: () => { if (!who.value) return toast('اختر المقيّم', true); run(() => act('reviewTarget', { evaluatorId: who.value, date: day.value, count: Number(cnt.value), all: all.checked }), (r) => `انسحب ${r.count} من ${r.of} للمراجعة${r.capped ? '، ووقف عند حصتك لهاليوم' : ''}. الباقي من حصتك: ${r.left}`); } }, 'سحب طلباته للمراجعة')));
}
function reviewDialog(r) {
  const s = S.view.samples[r.sampleId] || {};
  const L = S.view.lists; const cats = (L.categories || []).filter((c) => c.active !== false && !c.pending);
  const dec = h('select', {}, h('option', { value: '' }, '— قرارك —'), [C.DECISIONS.OK, C.DECISIONS.NC, C.DECISIONS.NA].map((d) => h('option', {}, d)));
  const reason = h('select', { name: 'ncReason' }, h('option', { value: '' }, '— سبب عدم المطابقة —'),
    [...new Set(cats.map((c) => c.group))].map((g) => h('optgroup', { label: g }, cats.filter((c) => c.group === g).map((c) => h('option', { value: catKey(c) }, c.item)))));
  const etype = h('select', { name: 'errorType' }, h('option', { value: '' }, '— نوع الخطأ —'), C.ERROR_TYPES.map((t) => h('option', {}, t)));
  const sev = h('select', { name: 'severity' }, h('option', { value: '' }, '—'), C.SEVERITIES.map((t) => h('option', {}, t)));
  reason.addEventListener('change', () => { const c = cats.find((c) => catKey(c) === reason.value); if (c) { if (C.ERROR_TYPES.includes(c.type)) etype.value = c.type; if (c.severity) sev.value = c.severity; } });
  const rtype = h('select', { name: 'refType' }, h('option', { value: '' }, '— تعميم أو تعليمات العمل —'), C.REF_TYPES.map((t) => h('option', {}, t)));
  const rid = h('input', { name: 'refId', placeholder: 'رقم التعميم أو تعليمات العمل، أو «لا يوجد»' });
  const corr = h('select', { name: 'correctable' }, h('option', { value: '' }, '— نعم أو لا —'), C.CORRECTABLE.map((t) => h('option', {}, t)));
  const naF = naFields(s, { cur: '', curOut: '' }); const naR = naF.reason;
  const ncBox = h('div', { class: 'form-grid' }, h('label', { class: 'field-green' }, 'سبب عدم المطابقة', reason), h('label', { class: 'field-green' }, 'نوع الخطأ', etype), h('label', { class: 'field-green' }, 'الدرجة', sev),
    h('label', { class: 'field-green' }, 'نوع المرجع (إلزامي)', rtype), h('label', { class: 'field-green' }, 'رقم المرجع (إلزامي)', rid), h('label', { class: 'field-green' }, 'قابل للتصحيح (إلزامي)', corr));
  const naBox = h('div', { class: 'form-grid' }, naF.parts);
  const sync = () => { ncBox.hidden = dec.value !== C.DECISIONS.NC; naBox.hidden = dec.value !== C.DECISIONS.NA; }; dec.addEventListener('change', sync); sync();
  const note = h('textarea', { class: 'ar', placeholder: 'سبب قرارك (يوصل للمقيّم إذا اختلفتوا)' });
  openDialog(`مراجعة ثانية: ${r.caseNo}`, [h('div', { class: 'muted' }, 'قيّم الطلب بنفسك. قرار المقيّم الأول مخفي. إذا اختلفتوا، قرارك يصير النهائي، ويوصل المقيّم إشعار يرد عليه خلال يوم عمل.'),
    h('div', { class: 'form-grid' }, C.SN_FIELDS.filter((f) => s[f.key]).map((f) => h('label', { class: 'field-blue' }, f.label, h('div', { class: 'ro' }, s[f.key])))),
    h('label', { class: 'field-green' }, 'قرارك', dec), ncBox, naBox, note],
  [['حفظ', async () => !!(await run(() => act('reviewSave', { id: r.id, decision: dec.value, note: note.value,
    data: { ncReason: reason.value, errorType: etype.value, severity: sev.value, refType: rtype.value, refId: rid.value, correctable: corr.value, naReason: naR.value, naOutcome: naF.outSel?.value || '' } }),
    (x) => (x.agree ? 'متفق مع المقيّم' : 'مختلف مع المقيّم: صار قرارك، وراح للمقيّم إشعار')))]]);
}

// ------------------------------------------------ مسار الاعتراض على المراجعة الثانية (0.11)
const LEVEL = { leader: 'القائد', supervisor: 'المشرف' };
const REPLY = { pending: 'ينتظر رد المقيّم', agree: 'وافق المقيّم', auto: 'ما رد، انحسبت موافقة', object: 'اعترض المقيّم' };
const origDec = (s) => s.evalOriginal?.decision || '—';
const revF = (s) => s.reviewFields || s; // قرار المراجع وسببه ومرجعه (يبقى ظاهر حتى لو انقلب القرار للمقيّم)
function disputeState(s) {
  if (s.disputeOutcome) return s.disputeOutcome === 'evaluator' ? 'انحسم: الحق مع المقيّم' : 'انحسم: قرار المراجع ثابت';
  if (s.disputeInquiry === 'open') return (today() > s.inquiryDue ? 'متأخر: ' : '') + 'بانتظار اكتمال المستند (دعم الإجراءات) لين ' + s.inquiryDue;
  if (s.reviewReply === 'object') return 'ينتظر جلسة المعايرة';
  return REPLY[C.replyState(s, today())] || '';
}
const openDisputes = () => Object.values(S.view.samples).filter((s) => s.reviewReply === 'object' && !s.disputeOutcome && !s.blind);
const canDecide = (s) => can('disputeDecide') && !(S.view.me.role === 'leader' && s.reviewLevel === 'leader');
function myReviewCard(list) {
  return h('div', { class: 'card' }, h('h2', {}, 'نتائج المراجعة الثانية'),
    h('div', { class: 'muted' }, 'هذي طلبات قيّمتها واختلف معك فيها المراجع. ترد خلال يوم عمل: موافق، أو أعترض مع السبب. إذا ما رديت تنحسب موافقة.'),
    table(['رقم الحالة', 'قراري', 'قرار المراجع', 'السبب', 'المرجع', 'الحالة', ''], list.map((s) => [s.caseNo, origDec(s), `${s.reviewDecision} (${LEVEL[s.reviewLevel] || ''})`,
      [revF(s).ncReason, revF(s).naReason, s.reviewNote].filter(Boolean).join(' — ') || '—', refText(revF(s)), disputeState(s),
      C.replyState(s, today()) === 'pending' ? h('button', { class: 'btn', onclick: () => replyDialog(s) }, 'رد') : (s.disputeNote ? h('span', { class: 'muted' }, s.disputeNote) : '')])));
}
function replyDialog(s) {
  const why = h('textarea', { class: 'ar', placeholder: 'سبب الاعتراض (إلزامي إذا بتعترض)' });
  const field = (l, v) => h('div', {}, h('div', { class: 'muted' }, l), h('div', {}, v || '—'));
  openDialog(`نتيجة المراجعة الثانية: ${s.caseNo}`, [
    h('div', { class: 'form-grid' }, field('قرارك', origDec(s)), field('مرجعك', refText(s.evalOriginal || {})), field('قرار المراجع', `${s.reviewDecision} (${LEVEL[s.reviewLevel] || ''})`),
      field('السبب', [revF(s).ncReason, revF(s).naReason].filter(Boolean).join(' — ')), field('مرجع المراجع', refText(revF(s))), field('قابل للتصحيح (المراجع)', revF(s).correctable), field('ملاحظة المراجع', s.reviewNote), field('آخر موعد للرد', s.reviewReplyDue)),
    h('label', {}, 'إذا بتعترض', why)],
    [['موافق', async () => !!await run(() => act('replyReview', { id: s.id, agree: true }), 'انسجلت موافقتك')],
      ['أعترض', async () => !!await run(() => act('replyReview', { id: s.id, agree: false, reason: why.value }), 'انسجل اعتراضك، ويوصل للقائد والمشرف')]]);
}
function reasonsAlert() {
  const pend = (S.view.lists.categories || []).filter((c) => c.pending).length;
  const reqs = Object.values(S.view.records || {}).filter((r) => r.type === 'reasonReq' && r.state === 'جديد').length;
  const msgs = [];
  if (pend && can('approveReason')) msgs.push(`${pend} سبب عدم مطابقة جديد ينتظر موافقتك (الإعدادات ← قائمة أسباب عدم المطابقة).`);
  if (reqs && can('addReason')) msgs.push(`${reqs} طلب سبب جديد من قائد التقييم ينتظر الإضافة (تميز العمليات ← طلبات أسباب عدم المطابقة).`);
  return msgs.length ? h('div', { class: 'note warn' }, msgs.join(' ')) : null;
}
function reviewCounts() {
  if (!can('review') && !can('disputeInquiry')) return null;
  const all = Object.values(S.view.samples).filter((s) => s.reviewReply && !s.blind);
  const waitReply = all.filter((s) => C.replyState(s, today()) === 'pending').length;
  const obj = openDisputes();
  const inq = obj.filter((s) => s.disputeInquiry === 'open');
  const late = inq.filter((s) => today() > s.inquiryDue).length;
  const week = all.filter((s) => (s.reviewAt || '') >= C.addDays(today(), -6)).length;
  if (!week && !waitReply && !obj.length) return null;
  return h('div', { class: 'card' }, h('h2', {}, 'المراجعة الثانية: الخلافات'),
    h('div', { class: 'grid' }, kpi('خلافات آخر 7 أيام', week), kpi('تنتظر رد المقيّم', waitReply), kpi('اعتراضات مفتوحة', obj.length), kpi('عند دعم الإجراءات', inq.length + (late ? ` (${late} متأخر)` : ''))),
    obj.length ? h('div', { class: 'note warn' }, `فيه ${obj.length} اعتراض ينتظر جلسة المعايرة. التفاصيل في «${can('review') ? 'المراجعة الثانية' : 'تميز العمليات'}».`) : null);
}
function disputeCard() {
  const list = openDisputes().sort((a, b) => (a.reviewAt || '').localeCompare(b.reviewAt || ''));
  const past = Object.values(S.view.samples).filter((s) => s.disputeOutcome && (s.disputeAt || '') >= C.addDays(today(), -30));
  if (!list.length && !past.length) return null;
  return h('div', { class: 'card' }, h('h2', {}, `الاعتراضات وجلسات المعايرة (${list.length})`),
    h('div', { class: 'muted' }, 'تميز العمليات ينظم جلسة المعايرة، والمشرف مع قائد التقييم يحسمون (وإذا المراجع هو القائد، المشرف يحسم). خلاف تفسير الإجراء يروح استفسار لدعم الإجراءات بمهلة يومين، وما ينحسب على المقيّم.'),
    list.length ? table(['رقم الحالة', 'المقيّم', 'قرار المقيّم', 'قرار المراجع', 'سبب الاعتراض', 'الحالة', ''], list.map((s) => [s.caseNo, empName(s.evaluatorId), origDec(s), `${s.reviewDecision} (${LEVEL[s.reviewLevel] || ''})`,
      s.reviewReplyReason, h('span', { class: s.disputeInquiry === 'open' && today() > s.inquiryDue ? 'err' : '' }, disputeState(s)),
      h('span', {}, can('disputeInquiry') && s.disputeInquiry !== 'open' ? h('button', { class: 'btn sec', onclick: () => inquiryDialog(s) }, 'استفسار لدعم الإجراءات') : null, ' ',
        canDecide(s) ? h('button', { class: 'btn', onclick: () => decideDialog(s) }, 'قرار المعايرة') : null)])) : h('div', { class: 'muted' }, 'ما فيه اعتراضات مفتوحة.'),
    past.length ? h('details', {}, h('summary', {}, `اللي انحسم آخر 30 يوم (${past.length})`), table(['رقم الحالة', 'المقيّم', 'النتيجة', 'السبب', 'التاريخ'],
      past.map((s) => [s.caseNo, empName(s.evaluatorId), disputeState(s), s.disputeNote, s.disputeAt]))) : null);
}
function inquiryDialog(s) {
  const q = h('textarea', { class: 'ar' }, `اعتراض على المراجعة الثانية للطلب ${s.caseNo}: المقيّم «${origDec(s)}» والمراجع «${s.reviewDecision}». سبب الاعتراض: ${s.reviewReplyReason}`);
  openDialog(`استفسار لدعم الإجراءات: ${s.caseNo}`, [h('div', { class: 'muted' }, `الطلب يصير «بانتظار اكتمال المستند» بمهلة ${S.view.settings.inquiryDays || 2} يوم عمل للقياس، وما ينحسب على المقيّم. الاستفسار ينحفظ في «الاستفسارات».`), q],
    [['رفع الاستفسار', async () => !!await run(() => act('disputeInquiry', { id: s.id, question: q.value }), 'انرفع الاستفسار')]]);
}
function decideDialog(s) {
  const out = h('select', {}, h('option', { value: '' }, '— النتيجة —'), h('option', { value: 'reviewer' }, 'قرار المراجع ثابت'), h('option', { value: 'evaluator' }, 'الحق مع المقيّم (يرجع قراره)'));
  const note = h('textarea', { class: 'ar', placeholder: 'نتيجة الجلسة وسببها (توصل المقيّم وتنكتب في السجل)' });
  const faq = h('input', { type: 'checkbox' });
  openDialog(`قرار جلسة المعايرة: ${s.caseNo}`, [
    h('div', { class: 'muted' }, `المقيّم: ${empName(s.evaluatorId)} — قراره «${origDec(s)}» ${refText(s.evalOriginal || {}, '')} — المراجع (${LEVEL[s.reviewLevel] || ''}) «${s.reviewDecision}» ${refText(revF(s), '')}`),
    h('div', { class: 'note' }, `سبب الاعتراض: ${s.reviewReplyReason}`), h('label', {}, 'النتيجة', out), note, h('label', { class: 'row' }, faq, ' تنضاف للأسئلة الشائعة')],
    [['حفظ القرار', async () => !!await run(() => act('decideDispute', { id: s.id, outcome: out.value, note: note.value, faq: faq.checked }), 'انسجل القرار ووصل المقيّم')]]);
}

// ------------------------------------------------ تميز العمليات
function tabExcellence() {
  const isExc = can('excellence');
  const recs = Object.values(S.view.records || {});
  const types = isExc ? Object.keys(C.RECORD_TYPES) : ['inquiry', 'incident', 'library', ...(S.view.me.role === 'leader' ? ['reasonReq'] : [])];
  const cur = types.includes(S.excType) ? S.excType : (S.excType = types[0]);
  const def = C.RECORD_TYPES[cur];
  const list = recs.filter((r) => r.type === cur).sort((a, b) => b.at.localeCompare(a.at));
  // المؤشرات (من الخطة): رفع تقرير الحادثة خلال يوم عمل، وسرعة التبليغ عن عدم المطابقة
  const inc = recs.filter((r) => r.type === 'incident' && r.raisedAt && r.detectedAt);
  const inTime = inc.filter((r) => r.raisedAt <= C.addWorkDays(r.detectedAt, 1)).length;
  const ncs = Object.values(S.view.samples).filter((x) => x.ncSentAt && x.closedDate);
  const avgN = ncs.length ? (ncs.reduce((a, x) => a + C.daysBetween(x.closedDate, x.ncSentAt), 0) / ncs.length).toFixed(1) : '—';
  const ncOpen = Object.values(S.view.samples).filter((x) => x.ncState === 'open').length;
  const showFields = def.fields.filter(([, , t]) => t !== 'text').slice(0, 5);
  const canAdd = isExc || ['inquiry', 'incident'].includes(cur) || (cur === 'reasonReq' && S.view.me.role === 'leader');
  return h('div', {}, isExc && !can('review') ? disputeCard() : null,
    isExc ? h('div', { class: 'grid' }, kpi('تقارير الحادثة خلال يوم عمل', inc.length ? Math.round(inTime / inc.length * 100) + '%' : '—'), kpi('متوسط أيام التبليغ عن عدم المطابقة', avgN),
      kpi('عدم مطابقة ما تبلّغت', ncOpen), kpi('استفسارات جديدة', recs.filter((r) => r.type === 'inquiry' && r.state === 'جديد').length),
      kpi('حوادث مفتوحة', recs.filter((r) => r.type === 'incident' && r.state === 'مفتوح').length), kpi('مراجع سارية', recs.filter((r) => r.type === 'library' && r.state === 'ساري').length)) : null,
    h('div', { class: 'card' },
      h('div', { class: 'row' }, types.map((t) => h('button', { class: 'btn ' + (t === cur ? '' : 'sec'), onclick: () => { S.excType = t; renderTab(); } }, C.RECORD_TYPES[t].name))),
      isExc ? h('div', { class: 'note' }, ({
        incident: 'المقيّم يرصد الحادثة، وتميز العمليات يرفع التقرير. المؤشر: الرفع خلال يوم عمل من الرصد.',
        ncReport: 'تقارير عدم المطابقة الدورية. التبليغ اليومي من تبويب «عدم المطابقة».',
        sectionReport: 'تقارير القسم (تقرير العينات وغيره). الأرقام من تبويب «التقارير».',
        challenge: 'تسجيل تحديات العدل ومتابعتها. ما تدخل في مراجعة ولا عينة.',
        inquiry: 'استفسارات الفريق. اللي يتأشر «يضاف للأسئلة الشائعة» يشوفه الكل.',
        library: 'المكتبة المرجعية مشروع مشترك مع فريق دعم الإجراءات. المقيّم يختار رقم المرجع منها وقت «غير مطابق».',
        reasonReq: 'قائد التقييم يرفع السبب الجديد، وقائد تميز العمليات يضيفه بزر «إضافة للقائمة»، والمشرف يوافق. إذا المشرف بإجازة ينقبل مباشرة.',
      })[cur]) : cur === 'reasonReq' ? h('div', { class: 'note' }, 'ارفع السبب الجديد هنا، ويوصل لقائد تميز العمليات يضيفه، وبعدها يوافق المشرف.') : null,
      h('div', { class: 'row', style: 'margin:8px 0' }, canAdd ? h('button', { class: 'btn gold', onclick: () => recordDialog(cur) }, 'إضافة') : null,
        h('button', { class: 'btn sec', onclick: () => exportDialog([{ name: def.name, headers: ['الحالة', ...def.fields.map((f) => f[1]), 'أضافه', 'التاريخ'], rows: list.map((r) => [r.state, ...def.fields.map(([k]) => r[k] || ''), r.byName || r.by, r.at.slice(0, 10)]) }], def.name + '.xlsx') }, 'تصدير')),
      list.length ? table(['الحالة', ...showFields.map((f) => f[1]), cur === 'inquiry' ? 'الاستفسار' : 'الوصف', 'أضافه', ...(cur === 'reasonReq' ? [''] : [])],
        list.map((r) => [r.state, ...showFields.map(([k]) => r[k] || ''), (r.question || r.description || r.subject || r.summary || r.note || r.rejectNote || '').slice(0, 80), r.byName || '',
          ...(cur === 'reasonReq' ? [r.state === 'جديد' && can('addReason') ? h('button', { class: 'btn', onclick: (e) => { e.stopPropagation(); run(() => act('addReason', { recordId: r.id }), (x) => (x.state === 'معتمد' ? 'انضاف للقائمة' : 'انضاف وينتظر موافقة المشرف')); } }, 'إضافة للقائمة') : (r.rejectNote ? 'سبب الرفض: ' + r.rejectNote : r.approvedNote || '')] : [])]),
        { onRow: (i) => recordDialog(cur, list[i]) }) : h('div', { class: 'muted' }, 'ما فيه شي للحين.')));
}
function recordDialog(type, r = null) {
  const def = C.RECORD_TYPES[type]; const isExc = can('excellence');
  const mine = !r || r.by === S.view.me.id;
  const editable = type === 'reasonReq' ? (!r ? S.view.me.role === 'leader' || isExc : r.state === def.states[0] && (isExc || mine))
    : isExc || (mine && (!r || r.state === def.states[0]) && ['inquiry', 'incident'].includes(type));
  const pick = { severity: C.SEVERITIES, errType: C.ERROR_TYPES };
  const locked = (k) => !isExc && ['answer', 'answeredAt', 'faq', 'reportNo', 'raisedAt', 'sentTo'].includes(k);
  const fields = def.fields.map(([k, label, t]) => {
    const v = r?.[k] || '';
    const el = type === 'reasonReq' && pick[k] ? h('select', { name: k }, h('option', { value: '' }, '—'), pick[k].map((x) => h('option', { selected: v === x }, x)))
      : t === 'text' ? h('textarea', { class: 'ar', name: k }, v) : t === 'yesno' ? h('select', { name: k }, h('option', { value: '' }, '—'), ['نعم', 'لا'].map((x) => h('option', { selected: v === x }, x)))
      : h('input', { name: k, type: t === 'date' ? 'date' : 'text', value: v });
    if (!editable || locked(k)) el.disabled = true;
    return h('label', {}, label, el);
  });
  const state = h('select', { name: 'state', disabled: !isExc || type === 'reasonReq' }, def.states.map((x) => h('option', { selected: (r?.state || def.states[0]) === x }, x)));
  openDialog(`${def.name}${r ? '' : ' — إضافة'}`, [h('div', { class: 'form-grid' }, h('label', {}, 'الحالة', state), fields), r ? h('div', { class: 'muted' }, `أضافه ${r.byName || r.by} في ${r.at.slice(0, 10)}`) : null],
    editable ? [['حفظ', async (f) => { const rec = { id: r?.id }; f.querySelectorAll('[name]').forEach((el) => { if (!el.disabled) rec[el.name] = el.value; }); return !!(await run(() => act('saveRecord', { type, rec }), 'انحفظ')); }]] : []);
}

// ------------------------------------------------ التقارير
function tabReports() {
  const F = (S.filters.rep ||= { from: C.addDays(today(), -6), to: today(), kind: '' });
  const R = C.report(S.view, F);
  const set = (k) => (e) => { F[k] = e.target.value; renderTab(); };
  const exportX = () => exportDialog([
    { name: 'المقيّمين', headers: ['المقيّم', 'المنجز', 'مطابق', 'غير مطابق', 'غير قابل', 'أيام العمل', 'المتوسط اليومي', 'نسبة المستهدف'], rows: R.evaluators.map((e) => [e.name, e.done, e.ok, e.nc, e.na, e.days, e.avg, e.pct + '%']) },
    { name: 'الخدمات', headers: ['الخدمة والقناة', 'المقيّم', 'مطابق', 'غير مطابق', 'نسبة المطابقة'], rows: R.byService.map((x) => [x.k, x.done, x.ok, x.nc, x.rate + '%']) },
    { name: 'أسباب عدم المطابقة', headers: ['السبب', 'العدد'], rows: R.byReason },
    { name: 'قابل للتصحيح', headers: ['قابل للتصحيح', 'العدد'], rows: R.byCorrectable },
    { name: 'باليوم', headers: ['اليوم', 'المقيّم'], rows: R.byDay },
    { name: 'الاعتراضات', headers: ['رقم الحالة', 'المقيّم', 'قرار المقيّم', 'مرجع المقيّم', 'قرار المراجع', 'مرجع المراجع', 'الرد', 'سبب الاعتراض', 'الحالة', 'نتيجة المعايرة'],
      rows: Object.values(S.view.samples).filter((s) => s.reviewReply && !s.blind && s.reviewAt >= F.from && s.reviewAt <= F.to).map((s) => [s.caseNo, empName(s.evaluatorId), origDec(s), refText(s.evalOriginal || {}, ''),
        s.reviewDecision, refText(revF(s), ''), REPLY[C.replyState(s, today())] || '', s.reviewReplyReason || '', disputeState(s), s.disputeNote || '']) },
  ], `تقرير-${F.from}-${F.to}${F.kind === 'hold' ? '-المعلقة' : F.kind === 'nohold' ? '-بدون-المعلقة' : ''}.xlsx`);
  return h('div', {},
    h('div', { class: 'card' }, h('div', { class: 'row' }, h('label', {}, 'من', h('input', { type: 'date', value: F.from, onchange: set('from') })), h('label', {}, 'إلى', h('input', { type: 'date', value: F.to, onchange: set('to') })),
      h('label', {}, 'المعلقة', h('select', { onchange: set('kind') }, [['', 'الكل'], ['nohold', 'بدون المعلقة'], ['hold', 'المعلقة بس']].map(([v, t]) => h('option', { value: v, selected: F.kind === v }, t)))),
      h('button', { class: 'btn sec', onclick: () => { F.from = C.addDays(today(), -6); F.to = today(); renderTab(); } }, 'آخر 7 أيام'),
      h('button', { class: 'btn sec', onclick: () => { F.from = today().slice(0, 8) + '01'; F.to = today(); renderTab(); } }, 'هذا الشهر'),
      h('button', { class: 'btn', onclick: exportX }, 'تصدير Excel'))),
    h('div', { class: 'grid' }, kpi('المقيّم', R.evaluated), kpi('نسبة المطابقة (بدون الانتقائية)', fmtPct(R.conformRate)), kpi('حالات عدم المطابقة', R.nc.total), kpi('ما تبلّغت', R.nc.open),
      kpi('متوسط أيام التبليغ', R.nc.avgNotifyDays ?? '—'), kpi('معلقة ما تقيّمت', R.holdsOpen), kpi('اتفاق المراجعة الثانية', R.review.rate == null ? '—' : R.review.rate + '%'), kpi('بانتظار مستند', R.waiting.length),
      kpi('خلافات المراجعة الثانية', R.review.differ), kpi('مراجعة موجهة (متفق)', `${R.review.targeted} (${R.review.targetedAgree})`), kpi('اعتراضات (مفتوحة)', `${R.review.objections} (${R.review.objectionsOpen})`), kpi('انقلبت لصالح المقيّم', R.review.overturned),
      kpi('استفسارات دعم الإجراءات (متأخرة)', `${R.review.inquiries} (${R.review.inquiriesLate})`), kpi('غير مطابق بدون مرجع («لا يوجد»)', R.noRef)),
    h('div', { class: 'card' }, h('h2', {}, 'المقيّمين (أخضر ≥ ' + S.view.settings.statusGreen + '%، أصفر ≥ ' + S.view.settings.statusYellow + '%، أحمر أقل)'),
      table(['', 'المقيّم', 'المنجز', 'مطابق', 'غير مطابق', 'غير قابل', 'أيام', 'المتوسط اليومي', 'من المستهدف'], R.evaluators.map((e) => [h('span', { class: 'light ' + e.light }), e.name, e.done, e.ok, e.nc, e.na, e.days, e.avg, e.pct + '%']))),
    h('div', { class: 'card' }, h('h2', {}, 'المطابقة حسب الخدمة والقناة'), table(['الخدمة والقناة', 'المقيّم', 'مطابق', 'غير مطابق', 'النسبة'], R.byService.map((x) => [x.k, x.done, x.ok, x.nc, x.rate + '%']))),
    h('div', { class: 'card' }, h('h2', {}, 'أسباب عدم المطابقة'), table(['السبب', 'العدد'], R.byReason), h('h3', {}, 'نوع الخطأ'), table(['النوع', 'العدد'], R.byType), h('h3', {}, 'قابل للتصحيح'), table(['قابل للتصحيح', 'العدد'], R.byCorrectable)));
}

// ------------------------------------------------ 0.18: تقرير الملاحظات المخصص
// يختار الفترة والقرار والأسباب والفلاتر، ويطلع التقرير Excel أو PDF يرسله للتحسين المستمر (هم ما يدخلون الصفحة)
const FIND_COLS = [['caseNo', 'رقم الحالة'], ['service', 'الخدمة'], ['channel', 'الجهة المعالجة'], ['sampleType', 'نوع العينة'], ['evalDate', 'تاريخ التقييم'], ['decision', 'القرار'],
  ['ncReason', 'سبب عدم المطابقة'], ['ncDesc', 'وصف عدم المطابقة'], ['errorType', 'نوع الخطأ'], ['severity', 'الدرجة'], ['refType', 'نوع المرجع'], ['refId', 'رقم المرجع'],
  ['correctable', 'قابل للتصحيح'], ['toCorrect', 'البيانات المراد تصحيحها'], ['naReason', 'سبب عدم القابلية'], ['notes', 'الملاحظات والمقترحات']];
const NAME_COLS = [['auditor', 'المدقق'], ['registrar', 'المسجل']];
function multiPick(F, key, label, options, show = (x) => x) {
  const sel = F[key] ||= [];
  const sum = sel.length ? (sel.length === 1 ? show(sel[0]) : `${sel.length} مختارة`) : 'الكل';
  const boxes = options.map((o) => h('label', { class: 'mp-opt', 'data-t': show(o) }, h('input', { type: 'checkbox', checked: sel.includes(o), onchange: (e) => {
    F[key] = e.target.checked ? [...sel, o] : sel.filter((x) => x !== o); F._open = key; renderTab(); } }), ' ', show(o)));
  const search = options.length > 8 ? h('input', { type: 'search', class: 'mp-search', placeholder: 'ابحث…', oninput: (e) => {
    const q = e.target.value.trim(); boxes.forEach((b) => { b.hidden = !!q && !b.dataset.t.includes(q); }); } }) : null;
  return h('details', { class: 'mpick', open: F._open === key, ontoggle: (e) => { if (e.target.open) F._open = key; else if (F._open === key) F._open = ''; } },
    h('summary', {}, h('b', {}, label + ': '), sum),
    h('div', { class: 'mp-body' }, search, h('div', { class: 'row' },
      h('button', { class: 'btn sec', type: 'button', onclick: () => { F[key] = []; F._open = key; renderTab(); } }, 'الكل (بدون تحديد)')), h('div', { class: 'mp-list' }, boxes)));
}
function findingsSheets(R, F) {
  const cols = [...FIND_COLS, ...(F.names ? NAME_COLS : [])];
  const filt = C.FINDINGS_FILTERS.filter(([k]) => k !== 'decisions' && (F[k] || []).length).map(([k, l]) => [l, F[k].map((v) => (k === 'services' ? svcName(v) : v)).join('، ')]);
  return [
    { name: 'الملخص', headers: ['البند', 'القيمة'], rows: [['الفترة', `${F.from} إلى ${F.to}`], ['القرار', R.decisions.join('، ')], ...filt,
      ['المقيّم في الفترة (حسب الفلاتر)', R.evaluated], ['مطابق + غير مطابق', R.assessed], ['غير مطابق', R.ncAll], ['نسبة عدم المطابقة', fmtPct(R.ncRate)], ['حالات التقرير', R.found]] },
    { name: 'الحالات', headers: cols.map((c) => c[1]), rows: R.rows.map((r) => cols.map(([k]) => r[k])) },
    { name: 'حسب السبب', headers: ['السبب', 'العدد'], rows: R.byReason },
    { name: 'حسب الخدمة والجهة', headers: ['الخدمة - الجهة المعالجة', 'المقيّم (مطابق + غير مطابق)', 'غير مطابق', 'نسبة عدم المطابقة', 'حالات التقرير'], rows: R.byService.map((x) => [x.k, x.assessed, x.nc, x.rate + '%', x.found]) },
    { name: 'نوع الخطأ والدرجة', headers: ['البند', 'القيمة', 'العدد'], rows: [...R.byType.map(([k, v]) => ['نوع الخطأ', k, v]), ...R.bySeverity.map(([k, v]) => ['الدرجة', k, v]), ...R.byCorrectable.map(([k, v]) => ['قابل للتصحيح', k, v]), ...R.byRef.map(([k, v]) => ['المرجع', k, v])] },
    { name: 'حسب الشهر', headers: ['الشهر', 'العدد'], rows: R.byMonth },
  ];
}
function printFindings(R, F, title) {
  const sheets = findingsSheets(R, F);
  const tbl = (sh, cls = '') => h('table', { class: cls }, h('thead', {}, h('tr', {}, sh.headers.map((x) => h('th', {}, x)))), h('tbody', {}, sh.rows.map((r) => h('tr', {}, r.map((c) => h('td', {}, c ?? ''))))));
  const area = h('div', { id: 'printArea' }, h('h1', {}, title), h('p', {}, `${S.view.settings.unitName || 'وحدة جودة التصرفات'} · أُعد في ${today()}`),
    sheets.filter((sh) => sh.rows.length).map((sh) => h('section', {}, h('h2', {}, sh.name), tbl(sh, sh.name === 'الحالات' ? 'wide' : ''))));
  document.getElementById('printArea')?.remove();
  document.body.append(area); document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); area.remove(); };
  try { window.addEventListener('afterprint', done, { once: true }); window.print(); setTimeout(() => { if (document.body.classList.contains('printing')) done(); }, 60000); }
  catch { done(); toast('المتصفح منع الطباعة', true); }
}
function tabFindings() {
  const F = (S.filters.find ||= { from: today().slice(0, 8) + '01', to: today(), decisions: [C.DECISIONS.NC], names: false, title: '' });
  const O = C.findingsOptions(S.view);
  const R = C.findingsReport(S.view, F);
  const title = F.title || `تقرير الملاحظات المرصودة ${F.from} إلى ${F.to}`;
  const set = (k) => (e) => { F[k] = e.target.value; renderTab(); };
  const show = { services: svcName };
  const preview = R.rows.slice(0, 50);
  return h('div', {},
    h('div', { class: 'card new18' }, h('h2', {}, 'تقرير الملاحظات'),
      h('div', { class: 'muted' }, 'اختر الفترة والفلاتر، وطلّع التقرير Excel أو PDF وأرسله للتحسين المستمر. التقرير ما فيه اسم المقيّم، والتحسين ما يدخل الصفحة. «غير مطابق» اللي ينتظر مصادقة القائد ما يدخل.'),
      h('div', { class: 'row' }, h('label', {}, 'من', h('input', { type: 'date', value: F.from, onchange: set('from') })), h('label', {}, 'إلى', h('input', { type: 'date', value: F.to, onchange: set('to') })),
        h('button', { class: 'btn sec', onclick: () => { F.from = today().slice(0, 8) + '01'; F.to = today(); renderTab(); } }, 'هذا الشهر'),
        h('button', { class: 'btn sec', onclick: () => { const d = C.addDays(today().slice(0, 8) + '01', -1); F.from = d.slice(0, 8) + '01'; F.to = d; renderTab(); } }, 'الشهر الماضي'),
        h('button', { class: 'btn sec', onclick: () => { const m = Number(today().slice(5, 7)); const q = String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, '0'); F.from = today().slice(0, 5) + q + '-01'; F.to = today(); renderTab(); } }, 'هذا الربع')),
      h('div', { class: 'mp-grid' }, C.FINDINGS_FILTERS.map(([k, l]) => multiPick(F, k, l, O[k], show[k]))),
      h('div', { class: 'row' }, h('label', {}, 'عنوان التقرير', h('input', { type: 'text', value: F.title, placeholder: title, style: 'min-width:280px', onchange: set('title') })),
        h('label', {}, h('input', { type: 'checkbox', checked: F.names, onchange: (e) => { F.names = e.target.checked; renderTab(); } }), ' أضف اسم المدقق والمسجل'),
        h('button', { class: 'btn sec', onclick: () => { S.filters.find = null; renderTab(); } }, 'تصفير الفلاتر')),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => exportDialog(findingsSheets(R, F), `${title}.xlsx`.replace(/[\\/:*?"<>|]/g, '-')) }, 'تصدير Excel'),
        h('button', { class: 'btn', onclick: () => printFindings(R, F, title) }, 'طباعة أو حفظ PDF'))),
    h('div', { class: 'grid' }, kpi('حالات التقرير', R.found), kpi('منها غير مطابق', R.ncFound), kpi('المقيّم في الفترة', R.evaluated), kpi('نسبة عدم المطابقة', fmtPct(R.ncRate))),
    h('div', { class: 'card' }, h('h2', {}, 'حسب السبب'), R.byReason.length ? table(['السبب', 'العدد'], R.byReason) : h('div', { class: 'muted' }, 'ما فيه غير مطابق بهالفلاتر')),
    h('div', { class: 'card' }, h('h2', {}, 'حسب الخدمة والجهة المعالجة'), table(['الخدمة - الجهة', 'المقيّم', 'غير مطابق', 'النسبة', 'حالات التقرير'], R.byService.map((x) => [x.k, x.assessed, x.nc, x.rate + '%', x.found]))),
    h('div', { class: 'card' }, h('h2', {}, 'نوع الخطأ والدرجة'), h('div', { class: 'grid2' }, table(['نوع الخطأ', 'العدد'], R.byType), table(['الدرجة', 'العدد'], R.bySeverity), table(['قابل للتصحيح', 'العدد'], R.byCorrectable), table(['المرجع', 'العدد'], R.byRef))),
    h('div', { class: 'card' }, h('h2', {}, `الحالات (${R.rows.length})${R.rows.length > preview.length ? ' — أول 50 هنا، والكل في التصدير' : ''}`),
      table(FIND_COLS.slice(0, 13).map((c) => c[1]), preview.map((r) => FIND_COLS.slice(0, 13).map(([k]) => (k === 'decision' ? decPill(r[k]) : r[k]))))));
}

// ------------------------------------------------ الإعدادات
function tabSettings() {
  const st = structuredClone(S.view.settings);
  const parts = [];
  if (can('settings')) {
    const num = (k, label) => h('label', {}, label, h('input', { type: 'number', value: st[k], onchange: (e) => (st[k] = Number(e.target.value)) }));
    const wRows = st.weights.map((w, i) => [svcName(w.service) + ` (${w.service})`, w.channel === '*' ? 'كل القنوات' : w.channel, h('input', { type: 'number', value: w.pct, style: 'width:80px', onchange: (e) => (st.weights[i].pct = Number(e.target.value)) })]);
    parts.push(h('div', { class: 'card' }, h('h2', {}, 'أرقام الخطة'),
      h('div', { class: 'row' }, num('perEvaluator', 'المستهدف اليومي لكل مقيّم'), num('reservePerEvaluator', 'احتياط لكل مقيّم'),  num('maxPerYear', 'أقصى مرات للطلب بالسنة'), num('pendingDocDays', 'مهلة بانتظار مستند (أيام عمل)'), num('inquiryDays', 'مهلة رد دعم الإجراءات على الاعتراض (أيام عمل)'),
        num('reviewLeaderPct', 'المراجعة الثانية: القائد ٪'), num('reviewSupervisorPct', 'المراجعة الثانية: المشرف ٪'), num('statusGreen', 'أخضر من ٪'), num('statusYellow', 'أصفر من ٪'),
        h('label', {}, 'مصادقة القائد على غير مطابق', h('select', { onchange: (e) => (st.ncConfirmScope = e.target.value) }, Object.entries(C.NC_CONFIRM_SCOPES).map(([k, t]) => h('option', { value: k, selected: (st.ncConfirmScope || 'all') === k }, t)))),
        num('ncConfirmDays', 'مهلة المصادقة (أيام عمل)')),
      h('h3', {}, 'أوزان الخدمات (من إجمالي العينة، المجموع 100)'), table(['الخدمة', 'القناة', 'الوزن ٪'], wRows),
      h('h3', {}, 'ربط «أنشئ بواسطة» بالقناة'), channelTable(st),
      h('h3', {}, 'رمز الخدمة (أول حرفين في رقم الحالة) ← الخدمة'), prefixTable(st),
      h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn gold', onclick: () => run(() => act('saveSettings', { settings: st }), 'انحفظت الإعدادات') }, 'حفظ الإعدادات'))));
  }
  if (can('editReasons')) parts.push(categoriesCard());
  if (S.store.mode === 'cloud' && (can('employees') || can('users'))) parts.push(teamCard());
  if (can('users')) parts.push(actingCard()); else if (can('setCover')) parts.push(coverCard());
  if (can('employees') && S.store.mode !== 'cloud') {
    const ta = h('textarea', { placeholder: 'الصق من صفحة الحضور: الاسم، الإيميل، الفريق، role (مع العناوين)' });
    const emps = Object.values(S.view.employees).sort((a, b) => (a.team || '').localeCompare(b.team || '') || a.name.localeCompare(b.name));
    parts.push(h('div', { class: 'card' }, h('h2', {}, `الموظفين (${emps.length})`),
      h('div', { class: 'note' }, 'الأسماء تجي من صفحة الحضور والإجازات: صدّر قسم الجودة من هناك والصقه هنا. لاحقاً تقنية المعلومات تقدر تربطها مباشرة.'),
      ta, h('button', { class: 'btn', onclick: () => run(() => act('importEmployees', { text: ta.value }), (r) => `انضاف/تحدث ${r.count}`) }, 'استيراد'),
      table(['الاسم', 'الإيميل', 'الفريق', 'الدور الوظيفي', 'يقيّم؟', 'مختص معلقة', 'مختص عينة موجهة', 'مفعّل؟'], emps.map((e) => [e.name, e.email, e.team, e.jobRole,
        h('input', { type: 'checkbox', checked: !!e.evaluates, onchange: (ev) => run(() => act('saveEmployee', { emp: { ...e, evaluates: ev.target.checked } }), 'انحفظ') }),
        specBox(e, 'holdSpec'), specBox(e, 'dirSpec'),
        h('input', { type: 'checkbox', checked: e.active !== false, onchange: (ev) => run(() => act('saveEmployee', { emp: { ...e, active: ev.target.checked } }), 'انحفظ') })]))));
  }
  if (can('users') && S.store.mode !== 'cloud') {
    const users = Object.values(S.view.users);
    const id = h('input', { placeholder: 'الإيميل' }); const nm = h('input', { placeholder: 'الاسم' });
    const role = h('select', {}, Object.entries(C.ROLES).map(([k, t]) => h('option', { value: k }, t)));
    const emp = h('select', {}, h('option', { value: '' }, '— ربط بموظف —'), Object.values(S.view.employees).map((e) => h('option', { value: e.id }, e.name)));
    const pw = h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'كلمة أول دخول' });
    parts.push(h('div', { class: 'card' }, h('h2', {}, `الحسابات والصلاحيات (${users.length})`),
      h('div', { class: 'row' }, h('label', {}, 'الإيميل', id), h('label', {}, 'الاسم', nm), h('label', {}, 'الدور', role), h('label', {}, 'الموظف', emp),
        S.store.mode === 'server' ? h('label', {}, 'كلمة أول دخول', pw) : null,
        h('button', { class: 'btn', onclick: () => run(async () => { const u = await act('saveUser', { u: { id: id.value, name: nm.value, role: role.value, employeeId: emp.value } }); if (S.store.mode === 'server' && pw.value) await S.store.setFirstPassword(u.id, pw.value); return u; }, 'انحفظ الحساب') }, 'حفظ')),
      table(['الإيميل', 'الاسم', 'الدور', 'الموظف', 'مفعّل؟'], users.map((u) => [u.id, u.name, C.ROLES[u.role], u.employeeId ? empName(u.employeeId) : '',
        h('input', { type: 'checkbox', checked: u.active !== false, onchange: (ev) => run(() => act('saveUser', { u: { ...u, active: ev.target.checked } }), 'انحفظ') })])),
      h('h3', {}, 'وش يقدر يسوي كل دور'), table(['الإجراء', ...Object.values(C.ROLES)], Object.entries(PERM_NAMES).map(([k, t]) => [t, ...Object.keys(C.ROLES).map((r) => (C.CAN[k].includes(r) ? '✓' : ''))]))));
  }
  return h('div', {}, parts);
}
// قائمة أسباب عدم المطابقة: قالب Excel يتعبّى ويترفع، والتعديل بأزرار وقوائم بدون كتابة
const CAT_HEAD = ['المجموعة', 'البند', 'الدرجة', 'النوع'];
// نفس أسماء الأعمدة في «ملف التصانيف» (الإنجليزي والعربي)
const CAT_ALIASES = [['المجموعة', 'category', 'التصنيف الرئيسي'], ['البند', 'sub-category', 'subcategory', 'sub category', 'التصنيف الفرعي'], ['الدرجة', 'التصنيف', 'severity'], ['النوع', 'تصنيف الخطأ', 'نوع الخطأ', 'type']];
// سبب عدم المطابقة ينحفظ «المجموعة — البند» عشان البند ممكن يتكرر في أكثر من مجموعة
const catKey = (c) => (c.group ? `${c.group} — ${c.item}` : c.item);
function reasonRejectDialog(c) {
  const why = h('textarea', { class: 'ar', placeholder: 'سبب الرفض (يوصل لقائد التقييم)' });
  openDialog(`رفض البند: ${c.item}`, [h('div', { class: 'muted' }, `${c.group} — ${c.item}`), why],
    [['رفض', async () => !!await run(() => act('approveReason', { key: catKey(c), approve: false, note: why.value }), 'انرفض البند وانشال من القائمة')]]);
}
function categoriesCard() {
  const cats = (S.view.lists.categories || []).map((c) => ({ ...c }));
  const out = h('div');
  const save = (list, msg) => run(() => act('saveLists', { lists: { categories: list } }), msg);
  const template = () => exportDialog([{ name: 'أسباب عدم المطابقة', headers: CAT_HEAD, rows: cats.length ? cats.map((c) => [c.group, c.item, c.severity, c.type]) : [['مثال: بيانات الوحدة', 'مثال: نسبة الوحدة غير صحيحة', 'Major', 'بشري']],
    validations: [{ col: 2, list: C.SEVERITIES }, { col: 3, list: C.ERROR_TYPES }] }], 'قالب-أسباب-عدم-المطابقة.xlsx');
  const fileIn = h('input', { type: 'file', accept: '.xlsx,.csv', onchange: async (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    try {
      const r = await readTableFile(f);
      const head = (r.rows[0] || []).map((x) => String(x).trim().toLowerCase());
      const ix = CAT_ALIASES.map((names) => head.findIndex((x) => names.includes(x)));
      if (ix.slice(0, 2).some((i) => i < 0)) throw new Error(`أول سطر لازم يكون فيه: ${CAT_HEAD.join('، ')} (نزّل القالب)`);
      let g = ''; const bad = []; let geo = 0;
      const list = r.rows.slice(1).map((row, i) => {
        const cell = (k) => (ix[k] < 0 ? '' : String(row[ix[k]] ?? '').trim());
        g = cell(0) || g;
        const sevRaw = cell(2); const sev = C.SEVERITIES.find((x) => x.toLowerCase() === sevRaw.toLowerCase()) || sevRaw; const t = cell(3).replace('اجرائي', 'إجرائي');
        const item = cell(1);
        if (item && sev && !C.SEVERITIES.includes(sev)) bad.push(`سطر ${i + 2}: الدرجة «${sev}»`);
        if (item && t === 'جيومكاني') geo++;
        else if (item && t && !C.ERROR_TYPES.includes(t)) bad.push(`سطر ${i + 2}: النوع «${t}»`);
        return { group: g, item, severity: C.SEVERITIES.includes(sev) ? sev : '', type: C.ERROR_TYPES.includes(t) ? t : '', active: true };
      }).filter((c) => c.item);
      const seen = new Set(); const dups = [];
      for (const c of list) { const k = catKey(c); if (seen.has(k)) dups.push(c.item); seen.add(k); }
      if (dups.length) throw new Error(`فيه بنود مكررة في نفس المجموعة: ${dups.slice(0, 3).join('، ')}`);
      if (!list.length) throw new Error('ما لقيت بنود في الملف');
      out.replaceChildren(h('div', { class: 'note' }, `قريت ${list.length} بند في ${new Set(list.map((c) => c.group)).size} مجموعة.`, geo ? ` ${geo} بند نوعها جيومكاني تنحط بدون نوع، والمقيّم يختار السبب وقت التقييم.` : '', bad.length ? h('div', { class: 'err' }, `قيم مو من القائمة وانتركت فاضية: ${bad.slice(0, 5).join('، ')}${bad.length > 5 ? '…' : ''}`) : null),
        h('button', { class: 'btn gold', onclick: async () => (await ask(`تستبدل القائمة الحالية (${cats.length}) بالملف (${list.length})؟`)) && save(list, `انحفظت ${list.length} بند`) }, 'استبدال القائمة بالملف'));
    } catch (err) { out.replaceChildren(h('div', { class: 'err' }, err.message || String(err))); }
  } });
  const sel = (opts, cur, on) => h('select', { onchange: (e) => on(e.target.value) }, h('option', { value: '' }, '—'), opts.map((o) => h('option', { value: o, selected: o === cur }, o)));
  const upd = (i, k, v) => { const list = cats.map((c) => ({ ...c })); list[i][k] = v; save(list, 'انحفظ'); };
  const dupItem = (group, item, skip = -1) => cats.some((c, j) => j !== skip && c.group === group && c.item === item);
  const txt = (i, k) => h('input', { value: cats[i][k] || '', onchange: (e) => {
    const v = e.target.value.trim();
    if (!v) { e.target.value = cats[i][k] || ''; return toast('الخانة ما تكون فاضية', 'err'); }
    const g = k === 'group' ? v : cats[i].group; const it = k === 'item' ? v : cats[i].item;
    if (dupItem(g, it, i)) { e.target.value = cats[i][k] || ''; return toast('هذا البند موجود من قبل في نفس المجموعة', 'err'); }
    upd(i, k, v);
  } });
  const del = async (i) => (await ask(`تحذف البند «${cats[i].item}»؟ التقييمات القديمة يبقى فيها مثل ما هي.`)) && save(cats.filter((_, j) => j !== i), 'انحذف البند');
  const groups = [...new Set(cats.map((c) => c.group).filter(Boolean))];
  const gIn = h('input', { list: 'qs-cat-groups', placeholder: 'المجموعة (اختر أو اكتب جديدة)' });
  const iIn = h('input', { placeholder: 'البند' });
  const sIn = sel(C.SEVERITIES, '', () => {}); const tIn = sel(C.ERROR_TYPES, '', () => {});
  const add = () => {
    const g = gIn.value.trim(); const it = iIn.value.trim();
    if (!g || !it) return toast('اكتب المجموعة والبند', 'err');
    if (dupItem(g, it)) return toast('هذا البند موجود من قبل في نفس المجموعة', 'err');
    const list = cats.map((c) => ({ ...c }));
    const last = list.map((c) => c.group).lastIndexOf(g);
    const row = { group: g, item: it, severity: sIn.value, type: tIn.value, active: true };
    if (last >= 0) list.splice(last + 1, 0, row); else list.push(row);
    save(list, 'انضاف البند');
  };
  const addRow = h('div', { class: 'form-grid field-green', style: 'margin-top:10px' },
    h('label', {}, 'المجموعة', gIn, h('datalist', { id: 'qs-cat-groups' }, groups.map((g) => h('option', { value: g })))),
    h('label', {}, 'البند', iIn), h('label', {}, 'الدرجة', sIn), h('label', {}, 'النوع', tIn),
    h('div', {}, h('button', { class: 'btn', onclick: add }, '+ إضافة بند')));
  const pend = cats.filter((c) => c.pending);
  const pendCard = pend.length ? h('div', { class: 'note warn' }, h('b', {}, `${pend.length} بند جديد بانتظار موافقة المشرف`), ' (ما يطلع للمقيّمين لين يوافق)',
    table(['المجموعة', 'البند', 'الدرجة', 'النوع', ''], pend.map((c) => [c.group, c.item, c.severity || '—', c.type || '—', can('approveReason') ? h('span', {},
      h('button', { class: 'btn', onclick: () => run(() => act('approveReason', { key: catKey(c), approve: true }), 'تمت الموافقة، والبند صار في القائمة') }, 'موافقة'), ' ',
      h('button', { class: 'btn sec danger', onclick: () => reasonRejectDialog(c) }, 'رفض')) : 'ينتظر المشرف']))) : null;
  return h('div', { class: 'card' }, h('h2', {}, `قائمة أسباب عدم المطابقة (${cats.length})`),
    h('div', { class: 'note' }, 'تقدر تضيف بند من الخانات تحت، وتعدّل اسم المجموعة أو البند من الجدول، وتحذف بزر «حذف». أو نزّل القالب وعبّه في Excel وارفعه مرة وحدة.'),
    h('div', { class: 'muted' }, 'السبب الجديد: قائد التقييم يرفعه من «طلبات أسباب عدم المطابقة»، وقائد تميز العمليات يضيفه، والمشرف يوافق. وإذا المشرف بإجازة ينقبل مباشرة.'), pendCard,
    h('div', { class: 'row' }, h('button', { class: 'btn sec', onclick: template }, 'تنزيل القالب (مع القائمة الحالية)'), h('label', {}, 'رفع الملف المعبّى', fileIn)), out,
    h('h3', {}, 'إضافة بند جديد'), addRow,
    cats.length ? h('div', { class: 'tbl-wrap', style: 'margin-top:10px' }, table(['المجموعة', 'البند', 'الدرجة', 'النوع', 'مفعّل؟', ''], cats.map((c, i) => [txt(i, 'group'), h('span', {}, txt(i, 'item'), c.pending ? h('span', { class: 'pill wait' }, ' بانتظار المشرف') : null),
      sel(C.SEVERITIES, c.severity, (v) => upd(i, 'severity', v)), sel(C.ERROR_TYPES, c.type, (v) => upd(i, 'type', v)),
      h('input', { type: 'checkbox', checked: c.active !== false, onchange: (e) => upd(i, 'active', e.target.checked) }),
      h('button', { class: 'btn sec danger', onclick: () => del(i) }, 'حذف')]))) : null);
}

// «أنشئ بواسطة» ← القناة: القيم من الطلبات اللي انرفعت، والقناة من قائمة
function channelTable(st) {
  const seen = new Set(Object.keys(st.channelMap || {}));
  for (const x of [...Object.values(S.view.samples), ...Object.values(S.view.pool || {})]) if (x.source) seen.add(String(x.source).trim().toLowerCase());
  const map = { ...(st.channelMap || {}) };
  const rows = [...seen].filter(Boolean).sort().map((k) => [k, h('select', { onchange: (e) => { if (e.target.value) map[k] = e.target.value; else delete map[k]; st.channelMap = { ...map }; } },
    h('option', { value: '' }, '— غير محدد —'), C.CHANNELS.map((c) => h('option', { value: c, selected: map[k] === c }, c)))]);
  return h('div', {}, h('div', { class: 'muted' }, 'القيم تطلع من ملفات السيرفس اللي انرفعت. اختر قناة كل قيمة واحفظ الإعدادات.'), table(['أنشئ بواسطة (من السيرفس)', 'القناة'], rows));
}

// رمز الخدمة = الخدمة بالعربي (أول حرفين من رقم الحالة)
function prefixTable(st) {
  const rows = Object.entries(st.prefixMap || {}).map(([p, svc]) => ({ p, svc }));
  const body = h('tbody');
  const svcSel = (cur, on) => h('select', { onchange: (e) => on(e.target.value) }, h('option', { value: '' }, '— بدون —'), C.SERVICES.map((x) => h('option', { value: x.code, selected: x.code === cur }, `${x.name} (${x.code})`)));
  const sync = () => { st.prefixMap = Object.fromEntries(rows.filter((r) => r.p && r.svc).map((r) => [r.p.trim().toUpperCase(), r.svc])); };
  const draw = () => body.replaceChildren(...rows.map((r) => h('tr', {},
    h('td', {}, h('input', { value: r.p, style: 'width:90px;direction:ltr', onchange: (e) => { r.p = e.target.value.trim().toUpperCase(); sync(); } })),
    h('td', {}, svcSel(r.svc, (v) => { r.svc = v; sync(); })),
    h('td', {}, h('button', { class: 'btn sec', onclick: () => { rows.splice(rows.indexOf(r), 1); sync(); draw(); } }, 'حذف')))));
  draw();
  return h('div', {}, h('div', { class: 'muted' }, 'مثال: TR = نقل الملكية. الطلب اللي رمزه مو في الجدول يطلع «خدمته غير معروفة» وقت الرفع. احفظ الإعدادات بعد التعديل.'),
    h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'الرمز'), h('th', {}, 'الخدمة'), h('th', {}, ''))), body),
    h('button', { class: 'btn sec', style: 'margin-top:6px', onclick: () => { rows.push({ p: '', svc: '' }); draw(); } }, 'إضافة رمز'));
}

// ------------------------------------------------ المشرف يختار من يغطيه وقت إجازته (0.12)
function coverCard() {
  const users = Object.values(S.view.users || {}).filter((u) => u.active !== false && ['leader', 'excLead'].includes(u.role) && u.id !== S.view.me.id);
  const nm = (u) => u.name || empName(u.id); const d = today();
  const who = h('select', {}, h('option', { value: '' }, '— اختر —'), users.map((u) => h('option', { value: u.id }, `${nm(u)} (${C.ROLES[u.role]})`)));
  const from = h('input', { type: 'date', value: d }); const until = h('input', { type: 'date', value: C.addWorkDays(d, 4) });
  const now = users.filter((u) => u.actingRole === 'supervisor' && (u.actingUntil || '') >= d);
  return h('div', { class: 'card' }, h('h2', {}, 'من يغطيني وقت إجازتي'),
    h('div', { class: 'note' }, 'تختار قائد التقييم أو قائد تميز العمليات، وياخذ صلاحيات المشرف من أول يوم لين آخر يوم، وبعدها يرجع لدوره. وقت إجازتك، أسباب عدم المطابقة الجديدة تنقبل مباشرة. كل شي يتسجل في السجل.'),
    h('div', { class: 'row' }, h('label', {}, 'مين يغطيك', who), h('label', {}, 'من', from), h('label', {}, 'إلى (آخر يوم)', until),
      h('button', { class: 'btn', onclick: () => { if (!who.value) return toast('اختر الشخص', true); run(() => act('setActing', { id: who.value, actingRole: 'supervisor', from: from.value, until: until.value }), (r) => `${nm(r)} يغطيك لين ${r.actingUntil}`); } }, 'حفظ')),
    now.length ? table(['الاسم', 'دوره', 'من', 'إلى', ''], now.map((u) => [nm(u), C.ROLES[u.role], u.actingFrom, u.actingUntil,
      h('button', { class: 'btn sec', onclick: async () => (await ask(`تنهي تغطية ${nm(u)} الحين؟`)) && run(() => act('setActing', { id: u.id, actingRole: '' }), 'انتهت التغطية') }, 'إنهاء')])) : null);
}
// ------------------------------------------------ النيابة وقت الإجازة
function actingCard() {
  const users = Object.values(S.view.users || {}).filter((u) => u.active !== false);
  const nm = (u) => u.name || empName(u.id);
  const d = today();
  const row = (actingRole, title, hint, preferRole) => {
    const cands = users.filter((u) => u.role !== actingRole && !['admin'].includes(u.role))
      .sort((a, b) => (b.role === preferRole) - (a.role === preferRole) || nm(a).localeCompare(nm(b), 'ar'));
    const who = h('select', {}, h('option', { value: '' }, '— اختر —'), cands.map((u) => h('option', { value: u.id }, `${nm(u)} (${C.ROLES[u.role]})`)));
    const from = h('input', { type: 'date', value: d }); const until = h('input', { type: 'date', value: C.addWorkDays(d, 4) });
    const now = users.filter((u) => u.actingRole === actingRole && (u.actingUntil || '') >= d);
    return h('div', { style: 'margin-bottom:14px' }, h('h3', {}, title), h('div', { class: 'muted' }, hint),
      h('div', { class: 'row' }, h('label', {}, 'مين ينوب', who), h('label', {}, 'من', from), h('label', {}, 'إلى (آخر يوم)', until),
        h('button', { class: 'btn', onclick: () => { if (!who.value) return toast('اختر الشخص', true); run(() => act('setActing', { id: who.value, actingRole, from: from.value, until: until.value }), (r) => `${nm(r)} ${C.ROLES[actingRole]} بالنيابة لين ${r.actingUntil}`); } }, 'حفظ النيابة')),
      now.length ? table(['الاسم', 'دوره الأصلي', 'من', 'إلى', 'الحالة', ''], now.map((u) => [nm(u), C.ROLES[u.role], u.actingFrom, u.actingUntil,
        u.actingFrom <= d ? h('span', { class: 'pill ok' }, 'شغالة الحين') : h('span', { class: 'pill wait' }, 'تبدأ لاحقاً'),
        h('button', { class: 'btn sec', onclick: async () => (await ask(`تنهي نيابة ${nm(u)} الحين؟`)) && run(() => act('setActing', { id: u.id, actingRole: '' }), 'انتهت النيابة') }, 'إنهاء')])) : null);
  };
  return h('div', { class: 'card' }, h('h2', {}, 'النيابة وقت الإجازة'),
    h('div', { class: 'note' }, 'اللي ينوب ياخذ صلاحيات الدور كاملة من أول يوم لين آخر يوم، وبعدها يرجع لدوره تلقائياً. كل تحديد أو إنهاء يتسجل في سجل العمليات. صاحب الدور الأصلي يبقى بصلاحياته.'),
    row('leader', 'قائد بالنيابة', 'لما القائد يكون إجازة: عادة مساعد القائد.', 'assistant'),
    row('supervisor', 'مشرف بالنيابة', 'لما المشرف يكون إجازة: المشرف يختار من يغطيه (قائد التقييم أو قائد تميز العمليات).', 'leader'));
}

// ------------------------------------------------ الفريق والصلاحيات (وضع الاستضافة مع صفحة الحضور)
// فريق التوزيع: مين عنده الدور، والأدمن يضيف أو يشيل من نفس التبويب
function distTeamCard() {
  const users = S.view.users || {};
  const att = S.store.attendance?.() || { roster: {} };
  const nameOf = (id) => users[id]?.name || S.view.employees[id]?.name || att.roster[id]?.nameAr || id;
  const team = Object.values(users).filter((u) => u.active !== false && u.role === 'distributor');
  if (!can('users')) {
    return h('div', { class: 'card' }, h('h2', {}, 'فريق التوزيع'),
      h('div', { class: 'muted' }, team.length ? team.map((u) => nameOf(u.id)).join('، ') : 'ما فيه أحد بدور التوزيع للحين.'));
  }
  const people = new Map();
  Object.values(S.view.employees).forEach((e) => people.set(e.email, `${e.name}${e.team ? ' (' + e.team + ')' : ''}`));
  Object.entries(att.roster).forEach(([email, e]) => { if (!people.has(email)) people.set(email, `${e.nameAr || email}${e.sheet ? ' (' + e.sheet + ')' : ''}`); });
  Object.values(users).forEach((u) => { if (!people.has(u.id)) people.set(u.id, u.name || u.id); });
  const choices = [...people.entries()].filter(([id]) => !(users[id]?.role === 'distributor' && users[id]?.active !== false) && id !== S.view.me.id)
    .sort((a, b) => a[1].localeCompare(b[1], 'ar'));
  const who = h('select', {}, h('option', { value: '' }, '— اختر الشخص —'), choices.map(([id, t]) => h('option', { value: id }, t)));
  const add = () => {
    if (!who.value) return toast('اختر الشخص', true);
    const id = who.value; const prev = users[id];
    const go = async () => {
      if (prev && prev.active !== false && prev.role !== 'distributor' && !(await ask(`${nameOf(id)}: الدور الحالي «${C.ROLES[prev.role] || prev.role}». نغيّره إلى «التوزيع»؟`))) return;
      run(() => act('saveUser', { u: { ...(prev || {}), id, name: nameOf(id), role: 'distributor', employeeId: prev?.employeeId || id, active: true } }), 'انضاف لفريق التوزيع');
    };
    go();
  };
  const remove = async (u) => {
    const e = S.view.employees[u.id];
    const back = e ? SUGGEST(e) : '';
    const msg = back ? `نشيل ${nameOf(u.id)} من التوزيع ونرجّع الدور «${C.ROLES[back]}»؟` : `نشيل ${nameOf(u.id)} من التوزيع؟ يتوقف دخول هذا الحساب على الصفحة.`;
    if (!(await ask(msg))) return;
    run(() => act('saveUser', { u: back ? { ...u, role: back, active: true } : { ...u, active: false } }), 'انشال من فريق التوزيع');
  };
  return h('div', { class: 'card' }, h('h2', {}, `فريق التوزيع (${team.length})`),
    h('div', { class: 'note' }, 'اللي بدور التوزيع يشوفون هذا التبويب ويرفعون الطلبات ويسحبون ويوزعون. أنت كأدمن تقدر بعد، وكل شي ينكتب في سجل العمليات.'),
    team.length ? table(['الاسم', 'الإيميل', ''], team.map((u) => [nameOf(u.id), u.id, h('button', { class: 'btn sec', onclick: () => remove(u) }, 'شيله من التوزيع')]))
      : h('div', { class: 'muted' }, 'ما فيه أحد بدور التوزيع للحين.'),
    h('div', { class: 'row', style: 'margin-top:8px' }, h('label', {}, 'أضف شخص لفريق التوزيع', who), h('button', { class: 'btn', onclick: add }, 'إضافة')));
}

const SUGGEST = (e) => (e.jobRole === 'Supervisor' ? 'supervisor' : e.jobRole === 'Leader' ? 'leader' : /co[\s-]*leader/i.test(e.jobRole || '') ? 'assistant' : 'evaluator');
function teamCard() {
  const users = S.view.users || {};
  const emps = Object.values(S.view.employees).sort((a, b) => (a.team || '').localeCompare(b.team || '') || a.name.localeCompare(b.name, 'ar'));
  const att = S.store.attendance?.() || { roster: {} };
  const st = S.view.settings;
  const sheets = [...new Set(Object.values(att.roster).map((e) => e.sheet).filter(Boolean))].sort();
  const isAdmin = can('users');
  const roleSel = (email, cur) => h('select', { disabled: !isAdmin, onchange: (ev) => run(() => act('saveUser', { u: { id: email, name: S.view.employees[email]?.name || att.roster[email]?.nameAr || '', role: ev.target.value || users[email]?.role || 'evaluator', employeeId: email, active: ev.target.value !== '' } }), 'انحفظت الصلاحية') },
    h('option', { value: '' }, '— بدون —'), Object.entries(C.ROLES).map(([k, t]) => h('option', { value: k, selected: cur === k }, t)));
  const missing = emps.filter((e) => !users[e.email]);
  const parts = [h('h2', {}, `الفريق والصلاحيات (${emps.length})`),
    h('div', { class: 'note' }, 'الأسماء تجي مباشرة من صفحة الحضور والإجازات (نفس الحسابات وكلمات المرور). أي موظف ينضاف أو ينشال هناك يتحدث هنا تلقائياً. الدخول لهذه الصفحة يحتاج صلاحية هنا، وأدمن صفحة الحضور يدخل كأدمن.')];
  if (isAdmin) {
    parts.push(h('div', { class: 'row' }, h('span', { class: 'muted' }, 'أقسام صفحة الحضور اللي تنعرض أسماؤها هنا:'),
      sheets.map((sh) => h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: (st.teamSheets || ['QA']).includes(sh), onchange: (ev) => {
        const cur = new Set(st.teamSheets || ['QA']); ev.target.checked ? cur.add(sh) : cur.delete(sh);
        run(() => act('saveSettings', { settings: { teamSheets: [...cur] } }), 'انحفظت الأقسام');
      } }), sh))));
    if (missing.length) parts.push(h('div', { class: 'row', style: 'margin:8px 0' }, h('span', {}, `${missing.length} موظف ما لهم صلاحية للحين.`),
      h('button', { class: 'btn gold', onclick: async () => {
        if (!(await ask(`نعطي ${missing.length} موظف الصلاحية المقترحة (المشرف مشرف، القائد قائد، الـ Co-Leader مساعد قائد، والباقي مقيّم)؟`))) return;
        run(async () => { for (const e of missing) await act('saveUser', { u: { id: e.email, name: e.name, role: SUGGEST(e), employeeId: e.email } }); }, 'انحفظت الصلاحيات');
      } }, 'اعطهم الصلاحية المقترحة')));
  }
  parts.push(h('div', { class: 'tbl-wrap' }, table(['الاسم', 'الإيميل', 'الفريق', 'الدور في الحضور', 'الصلاحية هنا', 'يقيّم؟', 'مختص معلقة', 'مختص عينة موجهة', 'مفعّل في التوزيع؟'], emps.map((e) => [e.name, e.email, e.team, e.jobRole,
    h('span', {}, isAdmin ? roleSel(e.email, users[e.email]?.active !== false ? users[e.email]?.role : '') : (C.ROLES[users[e.email]?.role] || '—'), C.effectiveRole(users[e.email] || {}) !== users[e.email]?.role ? h('span', { class: 'pill wait' }, ` ${C.ROLES[C.effectiveRole(users[e.email])]} بالنيابة`) : null),
    h('input', { type: 'checkbox', checked: !!e.evaluates, disabled: !can('employees'), onchange: (ev) => run(() => act('saveEmployee', { emp: { email: e.email, evaluates: ev.target.checked } }), 'انحفظ') }),
    specBox(e, 'holdSpec'), specBox(e, 'dirSpec'),
    h('input', { type: 'checkbox', checked: e.active !== false, disabled: !can('employees'), onchange: (ev) => run(() => act('saveEmployee', { emp: { email: e.email, active: ev.target.checked } }), 'انحفظ') })]))));
  if (isAdmin) {
    // أشخاص من أقسام ثانية (مثل التوزيع)
    const outside = Object.entries(att.roster).filter(([email]) => !S.view.employees[email]).sort((a, b) => (a[1].nameAr || '').localeCompare(b[1].nameAr || '', 'ar'));
    const who = h('select', {}, h('option', { value: '' }, '— اختر من صفحة الحضور —'), outside.map(([email, e]) => h('option', { value: email }, `${e.nameAr || email} (${e.sheet})`)));
    const role = h('select', {}, Object.entries(C.ROLES).map(([k, t]) => h('option', { value: k, selected: k === 'distributor' }, t)));
    const others = Object.values(users).filter((u) => !S.view.employees[u.id]);
    const dom = S.store.domain || '';
    const mail = h('input', { type: 'email', dir: 'ltr', placeholder: dom ? `name@${dom}` : 'name@company' });
    const mname = h('input', { placeholder: 'الاسم' });
    const add = () => {
      const typed = mail.value.trim().toLowerCase();
      const id = who.value || typed;
      if (!id) return toast('اختر الشخص من القائمة أو اكتب إيميله', true);
      if (!who.value && (!/^[^@\s]+@[^@\s]+$/.test(typed) || (dom && !typed.endsWith('@' + dom)))) return toast(dom ? `اكتب إيميل ينتهي بـ @${dom}` : 'الإيميل غير صحيح', true);
      const name = who.value ? (att.roster[who.value]?.nameAr || '') : mname.value.trim();
      run(() => act('saveUser', { u: { id, name, role: role.value, employeeId: id } }), 'انحفظت الصلاحية');
    };
    parts.push(h('h3', {}, 'صلاحية لشخص من قسم ثاني (مثل التوزيع أو من الإدارة)'),
      h('div', { class: 'row' }, h('label', {}, 'من قائمة الحضور', who), h('span', { class: 'muted' }, 'أو'), h('label', {}, 'اكتب الإيميل', mail), h('label', {}, 'الاسم', mname), h('label', {}, 'الصلاحية', role),
        h('button', { class: 'btn', onclick: add }, 'إضافة')),
      h('div', { class: 'muted' }, 'الشخص لازم يكون له حساب مفعّل في صفحة الحضور والإجازات بنفس الإيميل، عشان يقدر يدخل.'),
      others.length ? table(['الاسم', 'الإيميل', 'الصلاحية', 'مفعّل؟'], others.map((u) => [u.name || att.roster[u.id]?.nameAr || u.id, u.id, roleSel(u.id, u.role),
        h('input', { type: 'checkbox', checked: u.active !== false, onchange: (ev) => run(() => act('saveUser', { u: { ...u, active: ev.target.checked } }), 'انحفظ') })])) : null);
  }
  parts.push(h('h3', {}, 'وش يقدر يسوي كل دور'), h('div', { class: 'note' }, 'مساعد القائد مقيّم عادي، وياخذ صلاحيات القائد بس لما يكون «قائد بالنيابة» من «النيابة وقت الإجازة».'),
    h('div', { class: 'tbl-wrap' }, table(['الإجراء', ...Object.values(C.ROLES)], Object.entries(PERM_NAMES).map(([k, t]) => [t, ...Object.keys(C.ROLES).map((r) => (C.CAN[k].includes(r === 'assistant' ? 'evaluator' : r) ? '✓' : ''))]))));
  return h('div', { class: 'card' }, parts);
}
const PERM_NAMES = { importPool: 'رفع طلبات السيرفس', draw: 'سحب العينة', assign: 'التوزيع على المقيّمين', presence: 'تحديد الحاضرين', evaluate: 'التقييم', decidePending: 'قرار «بانتظار مستند»', approveNA: 'اعتماد «غير قابل» للمكتمل', confirmNC: 'المصادقة على غير مطابق', editArchive: 'تعديل الأرشيف', ncNotify: 'تبليغ عدم المطابقة', reviewDraw: 'سحب المراجعة الثانية', review: 'المراجعة الثانية (والموجهة لمقيّم معين)', disputeInquiry: 'استفسار اعتراض لدعم الإجراءات', disputeDecide: 'قرار جلسة المعايرة', addReason: 'إضافة سبب مرفوع لقائمة الأسباب', approveReason: 'موافقة على سبب جديد', setCover: 'تحديد من يغطي المشرف', reports: 'التقارير', viewLog: 'سجل العمليات', settings: 'الإعدادات', editReasons: 'تعديل قائمة أسباب عدم المطابقة', employees: 'الموظفين', users: 'الحسابات' };

// ------------------------------------------------ السجل
const KIND = { login: 'دخول', logout: 'خروج', self: 'كلمة المرور', import: 'رفع الطلبات', pool: 'المخزون', presence: 'الحضور', draw: 'سحب', assign: 'توزيع', eval: 'تقييم', pending: 'بانتظار مستند', approveNA: 'اعتماد', edit: 'تعديل الأرشيف', ncConfirm: 'مصادقة عدم المطابقة', nc: 'عدم مطابقة', review: 'مراجعة ثانية', settings: 'إعدادات', employees: 'موظفين', user: 'صلاحيات', acting: 'نيابة', directed: 'أنواع الانتقائية', excellence: 'تميز العمليات', part: 'تابع' };
const logTime = (l) => { try { return new Date(l.at).toLocaleString('ar-SA-u-nu-latn', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }); } catch { return l.at; } };
const logDay = (l) => C.todayRiyadh(new Date(l.at));
const diffText = (l) => {
  if (!l.before && !l.after) return '';
  const keys = [...new Set([...Object.keys(l.before || {}), ...Object.keys(l.after || {})])];
  const label = (k) => ({ role: 'الصلاحية', active: 'مفعّل', evaluates: 'يقيّم', holdSpec: 'مختص معلقة', dirSpec: 'مختص عينة موجهة', decision: 'القرار', status: 'الحالة', acting: 'النيابة', from: 'من', until: 'إلى' })[k] || [...C.SN_FIELDS, ...C.EVAL_FIELDS].find((f) => f.key === k)?.label || k;
  return keys.map((k) => `${label(k)}: ${(l.before || {})[k] ?? '—'} ← ${(l.after || {})[k] ?? '—'}`).join(' | ');
};
function tabLog() {
  const F = (S.filters.log ||= { from: C.addDays(today(), -7), to: today(), who: '', kind: '', q: '', parts: false });
  const allLogs = Object.values(S.view.logs).sort((a, b) => b.at.localeCompare(a.at));
  const people = [...new Map(allLogs.map((l) => [l.by, l.byName || empName(l.by)])).entries()];
  const caseOf = (l) => (l.sampleId && S.view.samples[l.sampleId]?.caseNo) || '';
  const q = F.q.trim().toLowerCase();
  const rows = allLogs.filter((l) => (F.parts || l.kind !== 'part') && logDay(l) >= F.from && logDay(l) <= F.to && (!F.who || l.by === F.who) && (!F.kind || l.kind === F.kind)
    && (!q || [l.note, caseOf(l), l.byName, l.by].join(' ').toLowerCase().includes(q)));
  const rerender = () => renderTab();
  const set = (k) => (e) => { F[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; rerender(); };
  const all = () => {
    const S2 = Object.values(S.view.samples).filter((x) => !x.blind);
    const R = Object.values(S.view.reviews);
    const recs = Object.values(S.view.records || {});
    return [
      { name: 'كل العينات', headers: ['حالة التقييم', ...ARCH_COLS.map((c) => c[1])], colors: ['', ...ARCH_COLS.map((c) => c[2])], rows: S2.map((x) => [({ new: 'جديد', assigned: 'موزع', waiting: 'بانتظار مستند', evaluated: 'مؤرشف' })[x.status] || x.status, ...ARCH_COLS.map(([k]) => cellVal(x, k))]) },
      { name: 'المراجعة الثانية', headers: ['يوم التقييم', 'رقم الحالة', 'المستوى', 'قرار المقيّم', 'مرجع المقيّم', 'المقيّم', 'المراجع', 'قرار المراجع', 'متفق؟', 'ملاحظة'], rows: R.map((r) => [r.forDate, r.caseNo, r.level === 'leader' ? 'القائد' : 'المشرف', r.originalDecision || '', refText(S.view.samples[r.sampleId] || {}, ''), empName(r.evaluatorId), r.reviewerName || '', r.decision || '', r.state === 'done' ? (r.agree ? 'نعم' : 'لا') : 'ما تراجع', r.note || '']) },
      { name: 'تميز العمليات', headers: ['النوع', 'الحالة', 'رقم الحالة/المرجع', 'العنوان/الاستفسار', 'التفاصيل', 'أضافه', 'التاريخ'], rows: recs.map((r) => [C.RECORD_TYPES[r.type]?.name, r.state, r.caseNo || r.refId || '', r.title || r.question || r.subject || '', r.description || r.answer || r.summary || r.action || r.note || '', r.byName || r.by, (r.at || '').slice(0, 10)]) },
      { name: 'الموظفين', headers: ['الاسم', 'الإيميل', 'الفريق', 'الدور', 'يقيّم؟', 'مفعّل؟'], rows: Object.values(S.view.employees).map((e) => [e.name, e.email, e.team, e.jobRole, e.evaluates ? 'نعم' : 'لا', e.active !== false ? 'نعم' : 'لا']) },
      { name: 'سجل العمليات', headers: ['الوقت', 'من', 'الإيميل', 'العملية', 'رقم الحالة', 'التفاصيل', 'قبل ← بعد'], rows: allLogs.slice().reverse().map((l) => [logTime(l), l.byName || empName(l.by), l.by, KIND[l.kind] || l.kind, caseOf(l), l.note, diffText(l)]) },
    ];
  };
  const kinds = [...new Set(allLogs.map((l) => l.kind))].filter((k) => k !== 'part');
  return h('div', {},
    h('div', { class: 'card' }, h('h2', {}, 'سجل العمليات'),
      h('div', { class: 'muted' }, 'كل عملية في الصفحة تتسجل هنا: مين سواها ومتى (وقت الخادم) ووش تغير. السجل ما ينحذف ولا يتعدل، حتى من الأدمن.'),
      h('div', { class: 'row', style: 'margin-top:10px' },
        h('label', {}, 'من', h('input', { type: 'date', value: F.from, onchange: set('from') })),
        h('label', {}, 'إلى', h('input', { type: 'date', value: F.to, onchange: set('to') })),
        h('label', {}, 'الموظف', h('select', { onchange: set('who') }, h('option', { value: '' }, 'الكل'), people.map(([id, n]) => h('option', { value: id, selected: F.who === id }, n)))),
        h('label', {}, 'العملية', h('select', { onchange: set('kind') }, h('option', { value: '' }, 'الكل'), kinds.map((k) => h('option', { value: k, selected: F.kind === k }, KIND[k] || k)))),
        h('label', {}, 'بحث (رقم حالة أو كلمة)', h('input', { value: F.q, onchange: set('q') })),
        h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: F.parts, onchange: set('parts') }), 'أظهر الأسطر التابعة'),
        h('button', { class: 'btn sec', onclick: () => exportDialog([{ name: 'سجل العمليات', headers: ['الوقت', 'من', 'الإيميل', 'العملية', 'رقم الحالة', 'التفاصيل', 'قبل ← بعد'], rows: rows.slice().reverse().map((l) => [logTime(l), l.byName || empName(l.by), l.by, KIND[l.kind] || l.kind, caseOf(l), l.note, diffText(l)]) }], `سجل-العمليات-${F.from}-${F.to}.xlsx`) }, 'تصدير السجل'),
        h('button', { class: 'btn gold', onclick: () => exportDialog(all(), `كل-البيانات-${today()}.xlsx`) }, 'تصدير كل البيانات')),
      h('div', { class: 'grid', style: 'margin-top:12px' }, kpi('عمليات في الفترة', rows.length), kpi('موظفين', new Set(rows.map((l) => l.by)).size),
        kpi('تقييمات', rows.filter((l) => l.kind === 'eval').length), kpi('تعديلات أرشيف', rows.filter((l) => l.kind === 'edit').length))),
    h('div', { class: 'card' }, rows.length ? h('div', { class: 'tbl-wrap' }, table(['الوقت', 'من', 'العملية', 'رقم الحالة', 'التفاصيل'], rows.slice(0, 1500).map((l) => [
      logTime(l), h('span', { title: l.by }, l.byName || empName(l.by)), h('span', { class: 'log-kind' }, KIND[l.kind] || l.kind), caseOf(l),
      h('div', {}, l.note, diffText(l) ? h('div', { class: 'log-diff' }, diffText(l)) : null)]))) : h('div', { class: 'muted' }, 'ما فيه عمليات بهالفلتر.'),
      rows.length > 1500 ? h('div', { class: 'muted' }, 'يعرض أول 1500، والتصدير فيه الكل.') : null));
}

// يحفظ التبويب المفتوح لو انعادت الصفحة (في معاينة claude.ai)، وما يأثر في غيرها
const hot = globalThis.window?.claude?.hot;
const start = (d = {}) => { if (d?.tab) S.tab = d.tab; boot(); };
if (hot?.ready) hot.ready(start); else start(hot?.data ?? {});
hot?.snapshot?.(() => ({ tab: S.tab }));
