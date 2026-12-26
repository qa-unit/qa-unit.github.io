// core.js — منطق صفحة توزيع العينات وأرشفة التقييم (مشترك بين المتصفح والخادم)
// كل القواعد هنا. الخادم يستدعي نفس الدوال، فالمتصفح ما يقدر يتجاوز الصلاحيات في وضع الخادم.
// لا يحتوي على أي بيانات حقيقية.

export const VERSION = '0.19';

// ---------------------------------------------------------------- القوائم الثابتة
export const SERVICES = [
  { code: 'CR', name: 'التصحيح' },
  { code: 'SR', name: 'الفرز' },
  { code: 'MG', name: 'الدمج' },
  { code: 'MR', name: 'الحقوق والقيود' },
  { code: 'TR', name: 'نقل الملكية' },
  { code: 'DT', name: 'نقل الملكية الإلكتروني' },
  { code: 'CO', name: 'الأحكام القضائية والإيقافات' },
];
export const CHANNELS = ['مركز المعالجة', 'الفروع', 'مسجل خارجي'];

export const DECISIONS = {
  OK: 'مطابق',
  NC: 'غير مطابق',
  NA: 'غير قابل للتقييم',
  WAIT: 'بانتظار مستند',
};
export const DECISION_LIST = [DECISIONS.OK, DECISIONS.NC, DECISIONS.NA, DECISIONS.WAIT];
export const NA_REASONS = ['إلغاء من النظام', 'إلغاء من العميل', 'بيانات ناقصة', 'تعذّر فتح الطلب تقنياً'];
// 0.16: الطلب المكتمل ثلاث حالات. الملغي يقبل الأسباب الأربعة، والمقبول والمرفوض «بيانات ناقصة» أو «تعذّر فتح الطلب تقنياً» بس
export const OUTCOMES = ['مقبول', 'مرفوض', 'ملغي'];
export const NA_BY_OUTCOME = { 'مقبول': ['بيانات ناقصة', 'تعذّر فتح الطلب تقنياً'], 'مرفوض': ['بيانات ناقصة', 'تعذّر فتح الطلب تقنياً'], 'ملغي': NA_REASONS };
// نتيجة الطلب من نص (عمود «نتيجة الطلب» أو حالة الطلب نفسها)
export function outcomeOf(v) {
  const t = String(v || '').toLowerCase();
  if (/cancel|ملغ|إلغاء|الغاء/.test(t)) return 'ملغي';
  if (/reject|declin|مرفوض|رفض/.test(t)) return 'مرفوض';
  if (/approv|accept|مقبول|قبول|معتمد/.test(t)) return 'مقبول';
  return '';
}
// الطلب مكتمل؟ (مكتمل، مقبول، مرفوض، ملغي)
export const isDone = (s) => /complete|closed|approved|accepted|rejected|cancel|مكتمل|مقبول|مرفوض|ملغ/i.test(s.snStatus || '');
// النتيجة المعروفة من ملف السيرفس (العمود أولاً، بعدين حالة الطلب)
export const fileOutcome = (s) => outcomeOf(s.snOutcome) || outcomeOf(s.snStatus);
// يرجع رسالة الخطأ إذا سبب «غير قابل» ما يناسب حالة الطلب المكتمل، ويثبت النتيجة في o.naOutcome
function naProblem(s, o) {
  if (!isDone(s)) { o.naOutcome = ''; return ''; }
  const out = fileOutcome(s) || o.naOutcome;
  if (!OUTCOMES.includes(out)) return 'الطلب مكتمل: اختر نتيجته (مقبول، مرفوض، ملغي)';
  o.naOutcome = out;
  if (!NA_BY_OUTCOME[out].includes(o.naReason)) return `الطلب المكتمل «${out}» ما يصير غير قابل للتقييم إلا بسبب: ${NA_BY_OUTCOME[out].join(' أو ')}`;
  return '';
}
export const ERROR_TYPES = ['إجرائي', 'بشري', 'تقني'];
// 0.11: مرجع «غير مطابق»: نوعه (من خيارين) ورقمه، إلزامي مع غير مطابق
export const REF_TYPES = ['تعميم', 'تعليمات العمل'];
// 0.13: الخطأ اللي ما له تعميم ولا تعليمات عمل: المقيّم يكتب «لا يوجد» (والخطأ يكون إجرائي)
export const NO_REF = 'لا يوجد';
const fixNoRef = (v) => (/^\s*لا\s*يوجد\s*$/.test(v || '') ? NO_REF : v);
// يرجع رسالة الخطأ إذا المرجع ناقص، أو '' إذا تمام
function refProblem(o) {
  o.refId = fixNoRef(o.refId);
  if (o.refId === NO_REF) { o.refType = ''; return o.errorType === 'إجرائي' ? '' : 'الخطأ اللي ما له مرجع («لا يوجد») يكون نوعه «إجرائي»'; }
  if (!REF_TYPES.includes(o.refType)) return 'اختر نوع المرجع (تعميم أو تعليمات العمل)، أو اكتب «لا يوجد» في رقم المرجع إذا ما له مرجع';
  if (!o.refId) return 'اكتب رقم المرجع، أو «لا يوجد» إذا ما له مرجع';
  return '';
}
export const SEVERITIES = ['Major', 'Minor', 'Obs'];
// 0.15: «قابل للتصحيح» إلزامي مع غير مطابق. التصحيح نفسه عند الجهة المعالجة (ما عندنا فريق تصحيح)
export const CORRECTABLE = ['نعم', 'لا'];
// سبب تعديل تقييم من الأرشيف (إلزامي، من القائمة بس)
// مصادقة القائد على «غير مطابق»: سبب الإرجاع للمقيّم (من القائمة بس)
export const RETURN_REASONS = ['سبب عدم المطابقة غير صحيح', 'نوع الخطأ أو الدرجة غير صحيحة', 'الطلب مطابق', 'الوصف ناقص أو غير واضح', 'رقم المرجع غير صحيح'];
export const NC_CONFIRM_SCOPES = { all: 'كل غير مطابق', major: 'الجسيم (Major) بس', off: 'بدون مصادقة' };
export function needsConfirm(settings, row) {
  const sc = settings?.ncConfirmScope || 'all';
  return row.decision === DECISIONS.NC && (sc === 'all' || (sc === 'major' && row.severity === 'Major'));
}
export const EDIT_REASONS = ['خطأ في التقييم', 'نتيجة المراجعة الثانية', 'اعتراض مقبول', 'تصحيح بيانات السيرفس'];
export const SAMPLE_TYPES = { RANDOM: 'عشوائية', DIRECTED: 'انتقائية موجهة', HOLD: 'معلقة', RESERVE: 'احتياط' };

export const ROLES = {
  admin: 'رئيس الوحدة (أدمن)',
  supervisor: 'المشرف',
  distributor: 'التوزيع',
  leader: 'قائد الفريق',
  assistant: 'مساعد القائد',
  evaluator: 'مقيّم',
  excellence: 'تميز العمليات',
  excLead: 'قائد تميز العمليات',
};

// أعمدة السيرفس (الأزرق): تجي من ملف ServiceNow وقت اللصق
export const SN_FIELDS = [
  { key: 'caseNo', label: 'رقم الحالة', aliases: ['رقم الحالة', 'رقم الطلب', 'رقم الحالة/الطلب', 'number', 'case', 'case number', 'request number'] },
  { key: 'createdAt', label: 'تاريخ الإنشاء', aliases: ['تاريخ الإنشاء', 'created', 'opened', 'created on'] },
  { key: 'source', label: 'أنشئ بواسطة', aliases: ['أنشئ بواسطة', 'انشئ بواسطة', 'created by', 'source', 'channel'] },
  { key: 'snStatus', label: 'حالة الطلب', aliases: ['حالة الطلب', 'state', 'status'] },
  { key: 'completedAt', label: 'تاريخ اكتمال الطلب', aliases: ['تاريخ اكتمال الطلب', 'closed', 'completed', 'resolved'] },
  { key: 'propertyNo', label: 'رقم العقار', aliases: ['رقم العقار', 'property number', 'property'] },
  { key: 'propertyType', label: 'نوع العقار', aliases: ['نوع العقار', 'property type'] },
  { key: 'opsCount', label: 'عدد العمليات', aliases: ['عدد العمليات', 'operations'] },
  { key: 'auditor', label: 'المدقق', aliases: ['المدقق', 'اسم المدقق', 'مدقق البيانات', 'auditor'] },
  { key: 'registrar', label: 'المسجل', aliases: ['المسجل', 'اسم المسجل', 'المسجل العقاري', 'registrar'] },
  { key: 'registrarLicense', label: 'رخصة المسجل', aliases: ['رخصة المسجل', 'license'] },
  { key: 'qcMonitor', label: 'مراقب الجودة', aliases: ['مراقب الجودة', 'qc'] },
  { key: 'holdReason', label: 'سبب التعليق', aliases: ['سبب التعليق', 'hold reason'] },
  { key: 'holdSince', label: 'تاريخ التعليق', aliases: ['تاريخ التعليق', 'hold date', 'on hold since'] },
  { key: 'cancelReason', label: 'سبب الإلغاء', aliases: ['سبب الإلغاء', 'cancel reason'] },
  { key: 'createdByUser', label: 'منشئ الطلب', aliases: ['اسم منشئ الطلب', 'منشئ الطلب', 'created by user'] },
  { key: 'snOutcome', label: 'نتيجة الطلب', aliases: ['نتيجة الطلب', 'نتيجة المعالجة', 'النتيجة', 'outcome', 'resolution', 'close code', 'closure code'] },
];

// أعمدة المقيّم (الأخضر)
export const EVAL_FIELDS = [
  { key: 'evalDate', label: 'تاريخ التقييم' },
  { key: 'decision', label: 'قرار مقيم الجودة' },
  { key: 'naReason', label: 'سبب عدم القابلية للتقييم' },
  { key: 'ncReason', label: 'سبب عدم المطابقة' },
  { key: 'ncDesc', label: 'وصف عدم المطابقة' },
  { key: 'errorType', label: 'نوع الخطأ' },
  { key: 'severity', label: 'درجة عدم المطابقة' },
  { key: 'refType', label: 'نوع المرجع' },
  { key: 'refId', label: 'رقم المرجع' },
  { key: 'correctable', label: 'قابل للتصحيح' },
  { key: 'naOutcome', label: 'نتيجة الطلب (غير قابل)' },
  { key: 'evalOps', label: 'عدد العمليات (المقيّم)' },
  { key: 'toCorrect', label: 'البيانات المراد تصحيحها' },
  { key: 'notes', label: 'الملاحظات والمقترحات' },
];

// سجلات تميز العمليات
export const RECORD_TYPES = {
  incident: { name: 'تقارير الحادثة', fields: [['caseNo', 'رقم الحالة'], ['detectedAt', 'تاريخ الرصد', 'date'], ['description', 'وصف الحادثة', 'text'], ['sentTo', 'الجهة المرفوع لها'], ['reportNo', 'رقم التقرير'], ['raisedAt', 'تاريخ رفع التقرير', 'date']], states: ['مفتوح', 'مرفوع', 'مقفل'] },
  ncReport: { name: 'تقارير عدم المطابقة', fields: [['title', 'عنوان التقرير'], ['periodFrom', 'من', 'date'], ['periodTo', 'إلى', 'date'], ['summary', 'الملخص', 'text'], ['sentTo', 'مرفوع لـ'], ['sentAt', 'تاريخ الرفع', 'date']], states: ['مسودة', 'مرفوع'] },
  sectionReport: { name: 'تقارير القسم', fields: [['title', 'عنوان التقرير'], ['periodFrom', 'من', 'date'], ['periodTo', 'إلى', 'date'], ['summary', 'الملخص', 'text'], ['sentTo', 'مرفوع لـ'], ['sentAt', 'تاريخ الرفع', 'date']], states: ['مسودة', 'مرفوع'] },
  challenge: { name: 'تحديات العدل', fields: [['caseNo', 'رقم الحالة'], ['date', 'التاريخ', 'date'], ['subject', 'الموضوع', 'text'], ['action', 'الإجراء المتخذ', 'text']], states: ['مفتوح', 'مقفل'] },
  inquiry: { name: 'الاستفسارات', fields: [['question', 'الاستفسار', 'text'], ['caseNo', 'رقم الحالة (إن وجد)'], ['answer', 'الإجابة', 'text'], ['answeredAt', 'تاريخ الإجابة', 'date'], ['faq', 'يضاف للأسئلة الشائعة؟', 'yesno']], states: ['جديد', 'مجاب'] },
  // 0.12: قائد التقييم يرفع سبب جديد لقائد تميز العمليات، يضيفه للقائمة، والمشرف يوافق (وإذا المشرف بإجازة ينقبل مباشرة)
  reasonReq: { name: 'طلبات أسباب عدم المطابقة', fields: [['group', 'المجموعة'], ['item', 'البند (السبب)'], ['severity', 'الدرجة'], ['errType', 'نوع الخطأ'], ['note', 'ليش نحتاجه', 'text']], states: ['جديد', 'بانتظار موافقة المشرف', 'معتمد', 'مرفوض'] },
  library: { name: 'المكتبة المرجعية', fields: [['refId', 'رقم المرجع'], ['title', 'العنوان'], ['source', 'المصدر (تعميم، تعليمات عمل…)'], ['issuedAt', 'تاريخ الإصدار', 'date'], ['service', 'الخدمة'], ['note', 'ملاحظات', 'text']], states: ['ساري', 'ملغي'] },
};
// اللي يقدر يضيفه أي موظف في الوحدة (الباقي لتميز العمليات)
const OPEN_RECORDS = ['incident', 'inquiry', 'reasonReq'];

// ---------------------------------------------------------------- الإعدادات الافتراضية
export function defaultSettings() {
  return {
    unitName: 'وحدة جودة التصرفات',
    perEvaluator: 50,          // المستهدف اليومي لكل مقيّم
    reservePerEvaluator: 3,    // احتياط لكل مقيّم
    maxPerYear: 2,             // أقصى عدد مرات يدخل فيها الطلب العينة بالسنة
    pendingDocDays: 2,         // مهلة «بانتظار مستند» (أيام عمل)
    inquiryDays: 2,            // مهلة رد دعم الإجراءات على استفسار الاعتراض (للقياس)
    reviewLeaderPct: 10,       // المراجعة الثانية: القائد
    reviewSupervisorPct: 5,    // المراجعة الثانية: المشرف
    statusGreen: 100, statusYellow: 90,
    ncConfirmScope: 'all',     // مصادقة القائد على غير مطابق: all | major | off
    ncConfirmDays: 1,          // مهلة المصادقة (أيام عمل)
    includeStatuses: ['completed', 'approved', 'rejected', 'cancel', 'hold'],
    excludeCancelReasons: ['عدم السداد', 'عدم قبول الأطراف'],
    prefixMap: { CR: 'CR', SR: 'SR', MG: 'MG', MR: 'MR', TR: 'TR', DT: 'DT', CO: 'CO' },
    channelMap: {
      'processing center': 'مركز المعالجة', 'public portal': 'مركز المعالجة', 'system': 'مركز المعالجة',
      'branch': 'الفروع', 'external': 'مسجل خارجي', 'registrar': 'مسجل خارجي',
    },
    // الأوزان المعتمدة في الخطة 0.4 (من إجمالي العينة)
    weights: [
      { service: 'CR', channel: '*', pct: 15 },
      { service: 'SR', channel: '*', pct: 15 },
      { service: 'MG', channel: '*', pct: 15 },
      { service: 'MR', channel: 'مركز المعالجة', pct: 8 },
      { service: 'MR', channel: 'الفروع', pct: 8 },
      { service: 'MR', channel: 'مسجل خارجي', pct: 4 },
      { service: 'TR', channel: 'الفروع', pct: 10 },
      { service: 'TR', channel: 'مسجل خارجي', pct: 5 },
      { service: 'DT', channel: '*', pct: 10 },
      { service: 'CO', channel: '*', pct: 10 },
    ],
  };
}

export function defaultLists() {
  // قائمة تجريبية. القائمة الحقيقية (ملف التصانيف) تنضاف من الإعدادات أو من ملف seed خارج الكود.
  return {
    categories: [
      { group: 'مثال: بيانات الوحدة', item: 'مثال: نسبة الوحدة', severity: 'Major', type: 'بشري' },
      { group: 'مثال: الوثائق', item: 'مثال: مستند غير مرتبط بالعقار', severity: 'Major', type: 'بشري' },
      { group: 'مثال: النظام', item: 'مثال: خلل في عرض الخريطة', severity: 'Minor', type: 'تقني' },
    ],
  };
}

export function emptyDb() {
  return {
    meta: { created: nowIso(), version: VERSION },
    settings: defaultSettings(),
    lists: defaultLists(),
    users: {}, employees: {}, presence: {},
    pool: {}, samples: {}, batches: {}, reviews: {}, records: {}, logs: {},
    dtypes: [], // أنواع العينة الانتقائية (يضيفها فريق التوزيع)
  };
}

// ---------------------------------------------------------------- أدوات
export function uid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}
export function nowIso() { return new Date().toISOString(); }
export function todayRiyadh(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
export function addDays(ymd, n) {
  const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
}
export function isWeekend(ymd) { const w = new Date(ymd + 'T12:00:00Z').getUTCDay(); return w === 5 || w === 6; }
export function addWorkDays(ymd, n) { let d = ymd; let k = 0; while (k < n) { d = addDays(d, 1); if (!isWeekend(d)) k++; } return d; }
export function prevWorkDay(ymd) { let d = addDays(ymd, -1); while (isWeekend(d)) d = addDays(d, -1); return d; }
export function daysBetween(a, b) { return Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 86400000); }

const norm = (s) => String(s ?? '').replace(/[\u00a0\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
const normKey = (s) => norm(s).toLowerCase();
// الحقول اللي تنحفظ من تقييم المقيّم الأصلي لما تختلف المراجعة الثانية
const ORIG_KEYS = ['decision', 'naReason', 'naOutcome', 'ncReason', 'ncDesc', 'errorType', 'severity', 'refType', 'refId', 'correctable', 'ncState', 'ncNo', 'ncConfirm', 'counted'];
// لما يتغير القرار بالمراجعة الثانية: غير مطابق يفتح (المراجع قائد أو مشرف فما يحتاج مصادقة)، وغيره يلغي المفتوح
function applyNc(db, T, s, row, decision) {
  if (decision === DECISIONS.NC) { row.ncConfirm = 'confirmed'; row.ncConfirmDue = ''; if (!s.ncState || s.ncState === 'cancelled') { row.ncState = 'open'; row.ncNo = s.ncNo || nextNcNo(db, T); } }
  else { if (s.ncState === 'open') row.ncState = 'cancelled'; if (['pending', 'returned'].includes(s.ncConfirm)) { row.ncConfirm = ''; row.ncConfirmDue = ''; } }
  row.counted = true;
}
// حالة رد المقيّم: pending ينتظر، agree موافق، object يعترض، auto ما رد بالمهلة = موافق
// حصة المراجعة الثانية ليوم معين: 10% للقائد و5% للمشرف من تقييمات اليوم، والمستخدم منها (موجهة أو عشوائية)
export function reviewQuota(db, day) {
  const st = db.settings;
  const done = Object.values(db.samples).filter((s) => s.status === 'evaluated' && s.closedDate === day && s.counted !== false).length;
  const rv = Object.values(db.reviews).filter((r) => r.forDate === day);
  const lq = Math.min(done, Math.ceil(done * st.reviewLeaderPct / 100)); const sq = Math.min(Math.max(0, done - lq), Math.ceil(done * st.reviewSupervisorPct / 100));
  return { done, leader: { quota: lq, used: rv.filter((r) => r.level === 'leader').length }, supervisor: { quota: sq, used: rv.filter((r) => r.level === 'supervisor').length } };
}
// المشرف بإجازة = فيه أحد مشرف بالنيابة اليوم
export function supervisorAway(db, day = todayRiyadh()) { return Object.values(db.users || {}).some((u) => u.actingRole === 'supervisor' && isActing(u, day)); }
const catKeyC = (c) => `${c.group} — ${c.item}`;
export function replyState(s, today = todayRiyadh()) {
  if (!s.reviewReply) return '';
  if (s.reviewReply === 'pending' && s.reviewReplyDue && today > s.reviewReplyDue) return 'auto';
  return s.reviewReply;
}

// يحوّل أي تاريخ (نص أو رقم Excel) إلى YYYY-MM-DD
export function toYmd(v) {
  const s = norm(v);
  if (!s) return '';
  if (/^\d{5}(\.\d+)?$/.test(s)) { const d = new Date(Date.UTC(1899, 11, 30) + Number(s) * 86400000); return d.toISOString().slice(0, 10); }
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) { // يوم/شهر/سنة (الأشهر في السيرفس غالباً بهذا الشكل؛ إذا الأول > 12 فهو اليوم)
    let [, a, b, y] = m; if (y.length === 2) y = '20' + y;
    let day = +a, mon = +b; if (mon > 12 && day <= 12) [day, mon] = [mon, day];
    return `${y}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  const d = new Date(s); return isNaN(d) ? '' : d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------- اللصق من السيرفس
export function parseTsv(text) {
  const rows = []; let row = []; let cell = ''; let q = false;
  const t = String(text ?? '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) {
      if (ch === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
    } else if (ch === '"' && cell === '') q = true;
    else if (ch === '\t') { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => norm(c) !== ''));
}

export function mapHeaders(headerRow) {
  const map = {}; const unmapped = [];
  headerRow.forEach((h, i) => {
    const k = normKey(h);
    const f = SN_FIELDS.find((f) => f.aliases.some((a) => normKey(a) === k));
    if (f && map[f.key] === undefined) map[f.key] = i; else if (k) unmapped.push(norm(h));
  });
  return { map, unmapped };
}

export function serviceOf(caseNo, settings) {
  const p = norm(caseNo).slice(0, 2).toUpperCase();
  return settings.prefixMap[p] || '';
}
export function channelOf(source, settings) {
  const k = normKey(source);
  if (settings.channelMap[k]) return settings.channelMap[k];
  if (CHANNELS.includes(norm(source))) return norm(source);
  return '';
}
export function isHoldStatus(s) { return /hold|معلق/i.test(String(s ?? '')); }

// ---------------------------------------------------------------- الصلاحيات
export const CAN = {
  // فريق التوزيع يرفع الملف ويسحب ويوزع، والأدمن (رئيس الوحدة) يقدر بعد، وكله ينكتب في السجل
  importPool: ['admin', 'distributor'],
  draw: ['admin', 'distributor'],
  assign: ['admin', 'distributor'],
  presence: ['admin', 'supervisor', 'distributor', 'leader'],
  evaluate: ['evaluator', 'leader'],
  decidePending: ['admin', 'supervisor', 'leader'],
  approveNA: ['admin', 'supervisor', 'leader'],
  confirmNC: ['admin', 'supervisor', 'leader'],
  editArchive: ['admin', 'supervisor'],
  ncNotify: ['admin', 'supervisor', 'excellence', 'excLead', 'leader'],
  reviewDraw: ['admin', 'supervisor', 'leader'],
  review: ['admin', 'supervisor', 'leader'],
  // 0.11 مسار الاعتراض: تميز يرفع استفسار لدعم الإجراءات، والمشرف مع قائد التقييم يحسمون
  disputeInquiry: ['admin', 'supervisor', 'excellence', 'excLead'],
  disputeDecide: ['admin', 'supervisor', 'leader'],
  // 0.12: قائد تميز العمليات يضيف السبب المرفوع، والمشرف يوافق عليه
  addReason: ['admin', 'supervisor', 'excLead'],
  approveReason: ['admin', 'supervisor'],
  // 0.12: المشرف يحدد من يغطيه وقت إجازته (قائد التقييم أو قائد تميز العمليات)
  setCover: ['admin', 'supervisor'],
  excellence: ['admin', 'supervisor', 'excellence', 'excLead'],
  recordCreate: ['admin', 'supervisor', 'excellence', 'excLead', 'leader', 'evaluator'],
  settings: ['admin'],
  editReasons: ['admin', 'supervisor', 'excLead'],
  users: ['admin'],
  employees: ['admin', 'supervisor'],
  reports: ['admin', 'supervisor', 'leader', 'excellence', 'excLead', 'distributor'],
  // 0.18: تقرير الملاحظات المخصص (يطلع من الصفحة ويرسل للتحسين المستمر، وهم ما يدخلون الصفحة)
  findingsReport: ['admin', 'supervisor', 'leader', 'excellence', 'excLead'],
  viewLog: ['admin', 'supervisor', 'leader', 'excellence', 'excLead'],
  archiveAll: ['admin', 'supervisor', 'leader', 'excellence', 'excLead', 'distributor'],
};
// النيابة وقت الإجازة: المساعد يصير قائد، أو القائد يصير مشرف، من تاريخ إلى تاريخ
export const ACTING_ROLES = ['leader', 'supervisor'];
export function isActing(u, day = todayRiyadh()) {
  return !!u && ACTING_ROLES.includes(u.actingRole) && (u.actingFrom || '9999') <= day && day <= (u.actingUntil || '');
}
// مساعد القائد مقيّم عادي، ويآخذ صلاحيات القائد بس وقت النيابة
export function effectiveRole(u, day = todayRiyadh()) {
  if (isActing(u, day)) return u.actingRole;
  return u?.role === 'assistant' ? 'evaluator' : u?.role;
}
export function effectiveUser(u, day = todayRiyadh()) {
  if (!u) return u;
  const r = effectiveRole(u, day);
  if (r === u.role) return u;
  return { ...u, role: r, baseRole: u.role, ...(isActing(u, day) ? { acting: { role: r, until: u.actingUntil } } : {}) };
}
export function can(user, what) { return !!user && user.active !== false && (CAN[what] || []).includes(user.role); }
function need(user, what) { if (!can(user, what)) throw new Error('ما عندك صلاحية لهذا الإجراء'); }

// ---------------------------------------------------------------- تتبع التغييرات
function tx(db, user) {
  const changes = [];
  const put = (tbl, row) => { db[tbl][row.id] = row; changes.push({ tbl, id: row.id, row }); return row; };
  const log = (kind, note, extra = {}) => {
    const row = { id: uid(), at: nowIso(), by: user?.id || 'system', byName: user?.name || '', kind, note, ...extra };
    db.logs[row.id] = row; changes.push({ tbl: 'logs', id: row.id, row });
  };
  const setDoc = (key, value) => { db[key] = value; changes.push({ tbl: key, id: '*', row: value }); };
  return { changes, put, log, setDoc };
}

// ---------------------------------------------------------------- الإجراءات
// كل إجراء يرجّع { changes, result }
export const ACTIONS = {
  // لصق ملف السيرفس في المخزون (Pool)
  importPool(db, user, { text, kind: mode = 'general', sampleName = '', fileName = '' }) {
    need(user, 'importPool');
    const T = tx(db, user); const st = db.settings;
    const rows = parseTsv(text);
    if (rows.length < 2) throw new Error('الصق الجدول مع سطر العناوين');
    const { map, unmapped } = mapHeaders(rows[0]);
    if (map.caseNo === undefined) throw new Error('ما لقيت عمود «رقم الحالة» في العناوين');
    // النوع: عشوائية لحال، معلقة لحال، أو عينة انتقائية موجهة (general القديم = الاثنين مع بعض حسب حالة الطلب)
    if (!['general', 'random', 'hold', 'directed'].includes(mode)) throw new Error('اختر النوع');
    const kind = mode === 'directed' ? 'directed' : 'general';
    if (kind === 'directed' && !norm(sampleName)) throw new Error('اكتب اسم العينة الانتقائية');
    const batch = { id: uid(), at: nowIso(), by: user.id, kind, mode, sampleName: norm(sampleName), fileName: norm(fileName), count: 0, holds: 0, general: 0, dup: 0, unknown: 0, skippedHold: 0, unmapped };
    const seen = new Set(Object.values(db.pool).filter((p) => p.state === 'available').map((p) => p.caseNo + '|' + p.kind));
    for (const r of rows.slice(1)) {
      const o = {};
      for (const f of SN_FIELDS) if (map[f.key] !== undefined) o[f.key] = norm(r[map[f.key]]);
      if (!o.caseNo) continue;
      ['createdAt', 'completedAt', 'holdSince'].forEach((k) => { if (o[k]) o[k + 'Ymd'] = toYmd(o[k]); });
      o.service = serviceOf(o.caseNo, st);
      o.channel = channelOf(o.source, st);
      o.isHold = mode === 'hold' ? true : mode === 'random' ? false : isHoldStatus(o.snStatus);
      if (mode === 'random' && isHoldStatus(o.snStatus)) { batch.skippedHold++; continue; }
      if (!o.service) batch.unknown++;
      const key = o.caseNo + '|' + kind;
      if (seen.has(key)) { batch.dup++; continue; }
      seen.add(key);
      T.put('pool', { id: uid(), batchId: batch.id, kind, sampleName: batch.sampleName, state: 'available', importedAt: batch.at, ...o });
      batch.count++; if (o.isHold) batch.holds++; else batch.general++;
    }
    T.put('batches', batch);
    T.log('import', `${batch.fileName ? 'رفع ملف «' + batch.fileName + '»' : 'لصق'}: ${batch.count} طلب (${kind === 'directed' ? 'انتقائية: ' + batch.sampleName : mode === 'random' ? 'عشوائية' : mode === 'hold' ? 'معلقة' : `عشوائي ${batch.general}، معلق ${batch.holds}`})${batch.dup ? `، ${batch.dup} مكرر` : ''}${batch.skippedHold ? `، ${batch.skippedHold} حالتها معلقة ما انضافت للعشوائية` : ''}`, { batchId: batch.id });
    return { changes: T.changes, result: batch };
  },

  clearPool(db, user, { kind }) {
    need(user, 'importPool');
    const T = tx(db, user); let n = 0;
    for (const p of Object.values(db.pool)) if (p.state === 'available' && (!kind || p.kind === kind)) { T.put('pool', { ...p, state: 'cleared' }); n++; }
    T.log('pool', `تفريغ المخزون (${n})`);
    return { changes: T.changes, result: { cleared: n } };
  },

  setPresence(db, user, { date, present }) {
    need(user, 'presence');
    const T = tx(db, user);
    const p = { ...(db.presence || {}) }; p[date] = present.filter((id) => db.employees[id]);
    T.setDoc('presence', p);
    T.log('presence', `الحاضرين ${date}: ${p[date].length}`);
    return { changes: T.changes, result: p[date] };
  },

  // السحب: المعلقة أولاً، ثم العشوائية بالأوزان، ثم الانتقائية الموجهة، ثم الاحتياط
  draw(db, user, { date, total, evaluators, preview = false, seed, directed = null }) {
    need(user, 'draw');
    const st = db.settings; const T = tx(db, user);
    const rnd = rng(seed ?? Date.now());
    const evIds = (evaluators || []).filter((id) => db.employees[id]);
    const N = Math.max(0, Math.floor(total ?? evIds.length * st.perEvaluator));
    const reserve = evIds.length * (st.reservePerEvaluator || 0);
    const yearStart = date.slice(0, 4);
    // كم مرة دخل كل طلب العينة هالسنة
    const usedCount = {}; const usedHold = new Set();
    for (const s of Object.values(db.samples)) {
      if ((s.drawDate || '').slice(0, 4) === yearStart && s.sampleType !== SAMPLE_TYPES.RESERVE) usedCount[s.caseNo] = (usedCount[s.caseNo] || 0) + 1;
      if (s.sampleType === SAMPLE_TYPES.HOLD) usedHold.add(s.caseNo + '|' + (s.holdReason || ''));
    }
    const eligible = (p) => {
      if (p.state !== 'available' || !p.service) return false;
      if ((usedCount[p.caseNo] || 0) >= st.maxPerYear) return false;
      const sStat = normKey(p.snStatus);
      if (!p.isHold && st.includeStatuses.length && !st.includeStatuses.some((k) => sStat.includes(k))) return false;
      if (/cancel|ملغ/i.test(p.snStatus || '') && st.excludeCancelReasons.some((r) => (p.cancelReason || '').includes(r))) return false;
      return true;
    };
    const avail = Object.values(db.pool).filter(eligible);
    const picked = []; const pickedCase = new Set();
    const take = (p, type, cell) => { if (pickedCase.has(p.caseNo)) return false; pickedCase.add(p.caseNo); picked.push({ p, type, cell }); return true; };

    // 1) المعلقة: كلها من الأقدم للأحدث (بدون شرط أيام)، مرة لكل طلب وسبب
    const holds = avail.filter((p) => p.isHold && !usedHold.has(p.caseNo + '|' + (p.holdReason || '')))
      .map((p) => ({ p, since: p.holdSinceYmd || p.createdAtYmd || date }))
      .sort((a, b) => a.since.localeCompare(b.since));
    // لو فيه مختصين معلقة: ما ينسحب من المعلقة أكثر من حصة المختصين الحاضرين، والباقي عشوائي لباقي الفريق
    const holdTeam = Object.values(db.employees).filter((e) => e.holdSpec && e.active !== false);
    const holdCap = holdTeam.length ? Math.min(N, evIds.filter((id) => db.employees[id]?.holdSpec).length * st.perEvaluator) : N;
    for (const h of holds) { if (picked.length >= holdCap) break; take(h.p, SAMPLE_TYPES.HOLD, h.p.service); }
    const holdCount = picked.length;
    const rest = N - holdCount;

    // 2) الانتقائية الموجهة (من المخزون الانتقائي) و 3) العشوائية بالأوزان
    const directedPool = shuffle(avail.filter((p) => p.kind === 'directed' && !p.isHold), rnd);
    const dirTeam = Object.values(db.employees).filter((e) => e.dirSpec && e.active !== false);
    const dirCap = dirTeam.length ? evIds.filter((id) => db.employees[id]?.dirSpec).length * st.perEvaluator : Infinity;
    // 0.14: بدون نسبة ثابتة: الانتقائية الموجهة المعتمدة كلها تدخل ضمن المستهدف (أو العدد اللي يحدده التوزيع)، والباقي عام بالأوزان
    const wantDir = directed === null || directed === '' || directed === undefined ? directedPool.length : Math.max(0, Math.floor(Number(directed) || 0));
    const directedTarget = Math.min(dirCap, rest, directedPool.length, wantDir);
    let randomTarget = rest - directedTarget;
    const general = avail.filter((p) => p.kind !== 'directed' && !p.isHold);
    const cells = st.weights.filter((w) => w.pct > 0).map((w) => ({
      ...w, key: w.service + '|' + w.channel,
      rows: shuffle(general.filter((p) => p.service === w.service && (w.channel === '*' || p.channel === w.channel)), rnd),
    }));
    const alloc = allocate(randomTarget, cells.map((c) => c.pct));
    // اذا خانة ما فيها كفاية، الباقي يتوزع على الخانات الثانية بنفس النسب
    let need2 = 0; const plan = cells.map((c, i) => { const n = Math.min(alloc[i], c.rows.length); need2 += alloc[i] - n; return n; });
    let guard = 0;
    while (need2 > 0 && guard++ < 20) {
      const open = cells.map((c, i) => (c.rows.length > plan[i] ? i : -1)).filter((i) => i >= 0);
      if (!open.length) break;
      const extra = allocate(need2, open.map((i) => cells[i].pct));
      need2 = 0;
      open.forEach((i, j) => { const room = cells[i].rows.length - plan[i]; const add = Math.min(extra[j], room); plan[i] += add; need2 += extra[j] - add; });
    }
    const cellReport = [];
    cells.forEach((c, i) => {
      let n = 0; for (const p of c.rows) { if (n >= plan[i]) break; if (take(p, SAMPLE_TYPES.RANDOM, c.key)) n++; }
      cellReport.push({ cell: c.key, pct: c.pct, planned: alloc[i], drawn: n, available: c.rows.length });
    });
    let dCount = 0; for (const p of directedPool) { if (dCount >= directedTarget) break; if (take(p, SAMPLE_TYPES.DIRECTED, 'انتقائية')) dCount++; }
    // إذا الانتقائية ما كفت، نكمل عشوائي
    const short = N - picked.length;
    if (short > 0) {
      const left = shuffle(general.filter((p) => !pickedCase.has(p.caseNo)), rnd);
      let k = 0; for (const p of left) { if (k >= short) break; if (take(p, SAMPLE_TYPES.RANDOM, p.service + '|*')) k++; }
    }
    // 4) الاحتياط
    const resLeft = shuffle(general.filter((p) => !pickedCase.has(p.caseNo)), rnd);
    let r = 0; for (const p of resLeft) { if (r >= reserve) break; if (take(p, SAMPLE_TYPES.RESERVE, p.service)) r++; }

    const summary = {
      date, total: N, holds: holdCount, directed: dCount, random: picked.filter((x) => x.type === SAMPLE_TYPES.RANDOM).length,
      reserve: r, cells: cellReport, shortfall: Math.max(0, N - (picked.length - r)), evaluators: evIds.length,
    };
    if (preview) return { changes: [], result: summary };

    const drawId = uid();
    for (const x of picked) {
      const p = x.p;
      T.put('pool', { ...p, state: 'drawn', drawId });
      const s = {
        id: uid(), drawId, drawDate: date, sampleType: x.type, cell: x.cell, sampleName: p.sampleName || '',
        status: 'new', evaluatorId: '', locked: false,
      };
      for (const f of SN_FIELDS) s[f.key] = p[f.key] || '';
      Object.assign(s, { service: p.service, channel: p.channel, isHold: p.isHold, createdAtYmd: p.createdAtYmd || '', completedAtYmd: p.completedAtYmd || '', holdSinceYmd: p.holdSinceYmd || '' });
      T.put('samples', s);
    }
    T.put('batches', { id: drawId, kind: 'draw', at: nowIso(), by: user.id, ...summary });
    T.log('draw', `سحب ${date}: ${picked.length} (معلقة ${holdCount}، عشوائية ${summary.random}، انتقائية ${dCount}، احتياط ${r})`, { drawId });
    return { changes: T.changes, result: { ...summary, drawId } };
  },

  // السحب بنفس طريقة ملف Excel القديم: نسبة لكل خدمة + فلاتر (الحالة، المصدر، قطعة/وحدة)
  // العدد = تقريب لأعلى (عدد المطابق للفلتر × النسبة). خيار: الباقي يروح الأرشيف عشان ما يتكرر.
  drawManual(db, user, { date, services = {}, statuses = [], sources = [], propTypes = [], archiveRest = false, preview = false, seed }) {
    need(user, 'draw');
    const T = tx(db, user); const rnd = rng(seed ?? Date.now());
    const avail = Object.values(db.pool).filter((p) => p.state === 'available');
    const okStatus = (p) => !statuses.length || statuses.some((s) => normKey(p.snStatus) === normKey(s));
    const okSource = (p) => !sources.length || sources.some((s) => normKey(p.source) === normKey(s));
    const okType = (p) => !propTypes.length || propTypes.some((s) => normKey(p.propertyType) === normKey(s));
    const cells = []; const picked = [];
    for (const [svc, pctRaw] of Object.entries(services)) {
      const pct = Number(pctRaw); if (!(pct > 0)) continue;
      const rows = shuffle(avail.filter((p) => p.service === svc && okStatus(p) && okSource(p) && okType(p)), rnd);
      const n = Math.min(rows.length, Math.ceil((rows.length * pct) / 100));
      rows.slice(0, n).forEach((p) => picked.push(p));
      cells.push({ cell: svc + '|*', pct, matching: rows.length, drawn: n, available: avail.filter((p) => p.service === svc).length });
    }
    const pickedIds = new Set(picked.map((p) => p.id));
    const rest = archiveRest ? avail.filter((p) => !pickedIds.has(p.id)) : [];
    const summary = { date, mode: 'manual', total: picked.length, cells, archivedRest: rest.length };
    if (preview) return { changes: [], result: summary };
    if (!picked.length) throw new Error('ما فيه طلبات تطابق الاختيار');
    const drawId = uid();
    for (const p of picked) {
      T.put('pool', { ...p, state: 'drawn', drawId });
      const s = { id: uid(), drawId, drawDate: date, sampleType: p.kind === 'directed' ? SAMPLE_TYPES.DIRECTED : p.isHold ? SAMPLE_TYPES.HOLD : SAMPLE_TYPES.RANDOM, cell: p.service + '|*', sampleName: p.sampleName || '', status: 'new', evaluatorId: '', locked: false };
      for (const f of SN_FIELDS) s[f.key] = p[f.key] || '';
      Object.assign(s, { service: p.service, channel: p.channel, isHold: p.isHold, createdAtYmd: p.createdAtYmd || '', completedAtYmd: p.completedAtYmd || '', holdSinceYmd: p.holdSinceYmd || '' });
      T.put('samples', s);
    }
    for (const p of rest) T.put('pool', { ...p, state: 'archived' });
    T.put('batches', { id: drawId, kind: 'draw', at: nowIso(), by: user.id, ...summary, holds: 0, directed: 0, random: picked.length, reserve: 0, shortfall: 0 });
    T.log('draw', `سحب بطريقة الملف ${date}: ${picked.length} (${cells.map((c) => `${c.cell.split('|')[0]} ${c.pct}%=${c.drawn}`).join('، ')})${rest.length ? `، وأرشفة الباقي ${rest.length}` : ''}`, { drawId });
    return { changes: T.changes, result: { ...summary, drawId } };
  },

  // التوزيع على المقيّمين: بالتساوي (دوري) أو بنسبة لكل موظف
  assign(db, user, { drawId, evaluators, ratios = {}, directedTo = [] }) {
    need(user, 'assign');
    const T = tx(db, user);
    const ev = (evaluators || []).filter((id) => db.employees[id]);
    if (!ev.length) throw new Error('اختر المقيّمين الحاضرين');
    // العينة الانتقائية لأسماء محددة (لو انطلب): لكل نوع أسماؤه، أو '*' لكل الأنواع
    const raw = Array.isArray(directedTo) ? (directedTo.length ? { '*': directedTo } : {}) : (directedTo || {});
    const dirMap = {};
    for (const [k, ids] of Object.entries(raw)) { const ok = (ids || []).filter((id) => db.employees[id]); if (ok.length) dirMap[k] = ok; }
    const list = Object.values(db.samples).filter((s) => s.drawId === drawId && !s.evaluatorId);
    const isDir = (s) => s.sampleType === SAMPLE_TYPES.DIRECTED;
    const dirKey = (s) => (isDir(s) ? (dirMap[s.sampleName] ? s.sampleName : dirMap['*'] ? '*' : null) : null);
    const dirList = list.filter((s) => dirKey(s));
    const main = list.filter((s) => s.sampleType !== SAMPLE_TYPES.RESERVE && !dirKey(s));
    const res = list.filter((s) => s.sampleType === SAMPLE_TYPES.RESERVE);
    const share = (n, people) => {
      const out = Object.fromEntries(people.map((id) => [id, 0]));
      const withR = people.filter((id) => Number(ratios[id]) > 0);
      let used = 0;
      for (const id of withR) { out[id] = Math.min(n - used, Math.ceil(n * Number(ratios[id]) / 100)); used += out[id]; }
      const rr = people.filter((id) => !(Number(ratios[id]) > 0));
      const left = Math.max(0, n - used);
      rr.forEach((id, i) => { out[id] = Math.floor(left / rr.length) + (i < left % rr.length ? 1 : 0); });
      return out;
    };
    const give = (arr, people) => {
      const quota = share(arr.length, people); let i = 0;
      // نرتب بالخدمة عشان كل مقيّم ياخذ خليط
      const sorted = [...arr].sort((a, b) => (a.sampleType === b.sampleType ? a.service.localeCompare(b.service) : a.sampleType === SAMPLE_TYPES.HOLD ? -1 : 1));
      const got = Object.fromEntries(people.map((id) => [id, 0]));
      for (const s of sorted) {
        let tries = 0; while (got[people[i % people.length]] >= quota[people[i % people.length]] && tries < people.length) { i++; tries++; }
        const id = people[i % people.length]; if (got[id] >= quota[id]) break;
        got[id]++; i++;
        T.put('samples', { ...s, evaluatorId: id, evaluatorName: db.employees[id].name, assignedAt: nowIso(), status: 'assigned' });
      }
      return got;
    };
    // المختصين (0.10): المعلقة تروح لمختصين المعلقة الحاضرين، والانتقائية (اللي ما تحدد لها أسماء) لمختصين الموجهة.
    // كل واحد ما يتعدى حصته من اليوم، والباقي يكمل حصته من العشوائية. لو ما فيه مختص حاضر تنتظر بدون توزيع.
    const emps = Object.values(db.employees);
    const holdOn = emps.some((e) => e.holdSpec && e.active !== false); const dirOn = emps.some((e) => e.dirSpec && e.active !== false);
    const isH = (s) => holdOn && s.sampleType === SAMPLE_TYPES.HOLD;
    const isD = (s) => dirOn && s.sampleType === SAMPLE_TYPES.DIRECTED;
    // الحصة من كامل السحب (لو توزيع ثاني بعد إضافة مختص، نحسب اللي أخذه كل واحد من قبل)
    const before = Object.values(db.samples).filter((s) => s.drawId === drawId && s.evaluatorId && s.sampleType !== SAMPLE_TYPES.RESERVE);
    const quota = share(main.length + before.length, ev); const used = Object.fromEntries(ev.map((id) => [id, 0]));
    for (const s of before) if (used[s.evaluatorId] !== undefined) used[s.evaluatorId]++;
    const mainGot = Object.fromEntries(ev.map((id) => [id, 0]));
    const fill = (arr, people, noCap = false) => {
      const left = []; let i = 0;
      const sorted = [...arr].sort((a, b) => (a.sampleType === b.sampleType ? a.service.localeCompare(b.service) : a.sampleType === SAMPLE_TYPES.HOLD ? -1 : 1));
      for (const s of sorted) {
        let pick = null;
        for (let k = 0; k < people.length; k++) { const id = people[(i + k) % people.length]; if (noCap || used[id] < quota[id]) { pick = id; i = (i + k + 1) % people.length; break; } }
        if (!pick) { left.push(s); continue; }
        used[pick]++; mainGot[pick]++;
        T.put('samples', { ...s, evaluatorId: pick, evaluatorName: db.employees[pick].name, assignedAt: nowIso(), status: 'assigned' });
      }
      return left;
    };
    const holdSp = ev.filter((id) => db.employees[id].holdSpec); const dirSp = ev.filter((id) => db.employees[id].dirSpec);
    const heldBack = { hold: 0, directed: 0 };
    // توزيع ثاني لنفس السحب (الباقي ينتظر مختص): يروح للمختص الحاضر حتى لو تعدى حصته، لأن الباقين أخذوا حصصهم
    const again = before.length > 0;
    heldBack.hold = fill(main.filter(isH), holdSp, again).length;
    heldBack.directed = fill(main.filter((s) => isD(s) && !isH(s)), dirSp, again).length;
    fill(main.filter((s) => !isH(s) && !isD(s)), ev);
    give(res, ev);
    const dirNotes = [];
    for (const k of Object.keys(dirMap)) {
      const arr = dirList.filter((s) => dirKey(s) === k); if (!arr.length) continue;
      const got = give(arr, dirMap[k]);
      for (const [id, n] of Object.entries(got)) mainGot[id] = (mainGot[id] || 0) + n;
      dirNotes.push(`${k === '*' ? 'الانتقائية' : k} (${arr.length}) لـ ${dirMap[k].map((id) => db.employees[id].name).join('، ')}`);
    }
    const waitNote = [heldBack.hold && `${heldBack.hold} معلقة تنتظر مختص`, heldBack.directed && `${heldBack.directed} انتقائية تنتظر مختص`].filter(Boolean);
    T.log('assign', `توزيع السحب على ${ev.length} مقيّم${dirNotes.length ? '، و' + dirNotes.join('، و') : ''}${waitNote.length ? ' (' + waitNote.join('، ') + ')' : ''}`, { drawId });
    return { changes: T.changes, result: { ...mainGot, _heldBack: heldBack } };
  },

  // المقيّم يعبّي الأعمدة الخضراء. الحفظ = أرشفة مباشرة
  saveEval(db, user, { id, data }) {
    const s = db.samples[id]; if (!s) throw new Error('الطلب غير موجود');
    const T = tx(db, user);
    const own = user.employeeId && s.evaluatorId === user.employeeId;
    const isLead = user.role === 'leader';
    const isBoss = can(user, 'editArchive');
    if (!(own && can(user, 'evaluate')) && !isBoss && !(isLead && !s.locked)) throw new Error('هذا الطلب مو موزع لك');
    if (s.locked && !isBoss) throw new Error('الطلب مقفل لأنه في المراجعة الثانية');
    if (s.status === 'evaluated' && !isBoss && s.evalDate !== todayRiyadh()) throw new Error('انقفل التعديل بعد يوم التقييم. اطلب من المشرف');
    if (s.ncConfirm === 'confirmed' && !isBoss) throw new Error('القائد صادق على عدم المطابقة. أي تعديل يكون من الأرشيف');
    const d = {}; for (const f of EVAL_FIELDS) if (data[f.key] !== undefined) d[f.key] = norm(data[f.key]);
    if (!DECISION_LIST.includes(d.decision)) throw new Error('اختر القرار');
    if (d.decision === DECISIONS.NC) {
      if (!d.ncReason) throw new Error('غير مطابق يحتاج سبب عدم المطابقة');
      if (!ERROR_TYPES.includes(d.errorType)) throw new Error('اختر نوع الخطأ (إجرائي، بشري، تقني)');
      { const p = refProblem(d); if (p) throw new Error(p); }
      if (!CORRECTABLE.includes(d.correctable)) throw new Error('اختر «قابل للتصحيح»: نعم أو لا');
      if (!d.toCorrect && !d.ncDesc) throw new Error('اكتب وصف عدم المطابقة أو البيانات المراد تصحيحها');
    } else { d.ncReason = ''; d.errorType = ''; d.severity = ''; d.refType = ''; d.refId = ''; d.correctable = ''; }
    if (d.decision === DECISIONS.NA) {
      if (!NA_REASONS.includes(d.naReason)) throw new Error('غير قابل للتقييم يحتاج سبب من القائمة');
      { const p = naProblem(s, d); if (p) throw new Error(p); }
      if (isDone(s) && d.naReason === 'بيانات ناقصة' && !d.notes) throw new Error('اكتب ملاحظة توضح البيانات الناقصة');
    } else { d.naReason = ''; d.naOutcome = ''; }
    const today = todayRiyadh();
    const prev = { decision: s.decision || '', status: s.status };
    const row = { ...s, ...d, evalDate: s.evalDate && s.status === 'evaluated' ? s.evalDate : today, evaluatedBy: user.id, evaluatedAt: nowIso() };
    if (d.decision === DECISIONS.WAIT) {
      row.status = 'waiting'; row.waitSince = s.waitSince || today; row.waitDue = s.waitDue || addWorkDays(today, db.settings.pendingDocDays);
    } else {
      row.status = 'evaluated'; row.closedDate = today;
      const done = isDone(s);
      // 0.17: كل «غير قابل» (مكتمل أو لا) يحتاج اعتماد القائد، وما ينحسب من المستهدف (المقيّم ياخذ بداله من الاحتياط)
      row.needsApproval = d.decision === DECISIONS.NA ? (s.needsApproval === 'approved' && s.decision === DECISIONS.NA && s.naReason === d.naReason ? 'approved' : 'pending') : '';
      row.counted = d.decision !== DECISIONS.NA;
      if (d.decision === DECISIONS.NC && needsConfirm(db.settings, row) && s.ncConfirm !== 'confirmed') {
        // ينتظر مصادقة القائد: ما ينحسب ولا يروح لعدم المطابقة لين يصادق
        row.ncConfirm = 'pending'; row.ncConfirmDue = addWorkDays(today, db.settings.ncConfirmDays || 1);
      } else if (d.decision === DECISIONS.NC && !s.ncState) { row.ncState = 'open'; row.ncNo = nextNcNo(db, T); }
      if (d.decision !== DECISIONS.NC && s.ncState === 'open') row.ncState = 'cancelled';
      if (d.decision !== DECISIONS.NC && ['pending', 'returned'].includes(s.ncConfirm)) { row.ncConfirm = ''; row.ncConfirmDue = ''; }
    }
    T.put('samples', row);
    const refNote = d.decision === DECISIONS.NC ? ` (المرجع: ${d.refType} ${d.refId}، قابل للتصحيح: ${d.correctable})` : d.decision === DECISIONS.NA ? ` (${d.naReason}${d.naOutcome ? '، الطلب ' + d.naOutcome : ''})` : '';
    const refBefore = s.refType || s.refId || s.correctable ? { refType: s.refType || '', refId: s.refId || '', correctable: s.correctable || '' } : {};
    const refAfter = d.decision === DECISIONS.NC ? { refType: d.refType, refId: d.refId, correctable: d.correctable } : {};
    T.log('eval', `${s.caseNo}: ${prev.decision || '—'} ← ${d.decision}${refNote}`, { sampleId: id, before: { ...prev, ...refBefore, ...(s.naOutcome ? { naOutcome: s.naOutcome } : {}) }, after: { decision: d.decision, ...refAfter, ...(d.naOutcome ? { naReason: d.naReason, naOutcome: d.naOutcome } : {}) } });
    return { changes: T.changes, result: row };
  },

  // القائد يصادق على «غير مطابق» أو يرجعه للمقيّم بسبب. تقييم القائد نفسه يصادق عليه المشرف
  confirmNC(db, user, { id, approve, reason = '' }) {
    need(user, 'confirmNC');
    const s = db.samples[id]; if (!s || s.ncConfirm !== 'pending') throw new Error('الطلب مو بانتظار المصادقة');
    const mine = (user.employeeId && s.evaluatorId === user.employeeId) || s.evaluatedBy === user.id;
    if (mine && !['admin', 'supervisor'].includes(user.role)) throw new Error('هذا تقييمك، يصادق عليه المشرف');
    const T = tx(db, user); const row = { ...s, ncConfirmBy: user.id, ncConfirmAt: nowIso() };
    if (approve) {
      row.ncConfirm = 'confirmed'; row.ncState = 'open'; row.ncNo = s.ncNo || nextNcNo(db, T);
      T.put('samples', row); T.log('ncConfirm', `مصادقة عدم المطابقة ${s.caseNo}`, { sampleId: id });
    } else {
      const r = norm(reason); if (!RETURN_REASONS.includes(r)) throw new Error('اختر سبب الإرجاع');
      Object.assign(row, { ncConfirm: 'returned', returnReason: r, status: 'assigned', closedDate: '' });
      T.put('samples', row); T.log('ncConfirm', `إرجاع ${s.caseNo} للمقيّم: ${r}`, { sampleId: id, reason: r });
    }
    return { changes: T.changes, result: row };
  },

  // القائد: المستند وصل (يرجع للمقيّم) أو يصير غير قابل للتقييم
  decidePending(db, user, { id, outcome, naReason, naOutcome = '', note = '' }) {
    need(user, 'decidePending');
    const s = db.samples[id]; if (!s || s.status !== 'waiting') throw new Error('الطلب مو بانتظار مستند');
    const T = tx(db, user);
    let row;
    if (outcome === 'received') row = { ...s, status: 'assigned', decision: '', docReceived: todayRiyadh() };
    else {
      if (!NA_REASONS.includes(naReason)) throw new Error('اختر السبب');
      const o = { naReason, naOutcome: norm(naOutcome) }; { const p = naProblem(s, o); if (p) throw new Error(p); }
      row = { ...s, status: 'evaluated', decision: DECISIONS.NA, naReason, naOutcome: o.naOutcome, notes: [s.notes, note].filter(Boolean).join(' | '), closedDate: todayRiyadh(), counted: false, needsApproval: 'approved', approvedBy: user.id };
    }
    T.put('samples', row); T.log('pending', `${s.caseNo}: ${outcome === 'received' ? 'وصل المستند' : 'غير قابل للتقييم - ' + naReason}`, { sampleId: id });
    return { changes: T.changes, result: row };
  },

  approveNA(db, user, { id, approve }) {
    need(user, 'approveNA');
    const s = db.samples[id]; if (!s || s.needsApproval !== 'pending') throw new Error('ما يحتاج اعتماد');
    const T = tx(db, user);
    const row = approve ? { ...s, needsApproval: 'approved', approvedBy: user.id } : { ...s, needsApproval: '', status: 'assigned', decision: '', naReason: '', naOutcome: '' };
    T.put('samples', row); T.log('approveNA', `${s.caseNo}: ${approve ? 'اعتماد غير قابل للتقييم' : 'رجع للمقيّم'}`, { sampleId: id });
    return { changes: T.changes, result: row };
  },

  // تعديل من الأرشيف (المشرف والأدمن) — أي عمود، مع السجل
  editArchive(db, user, { id, data }) {
    need(user, 'editArchive');
    const s = db.samples[id]; if (!s) throw new Error('الطلب غير موجود');
    const reason = norm(data.editReason);
    if (!EDIT_REASONS.includes(reason)) throw new Error('اختر سبب التعديل');
    const T = tx(db, user);
    const allowed = [...SN_FIELDS.map((f) => f.key), ...EVAL_FIELDS.map((f) => f.key), 'service', 'channel', 'sampleName'];
    const before = {}; const after = {};
    const row = { ...s };
    for (const k of allowed) if (data[k] !== undefined && norm(data[k]) !== (s[k] ?? '')) { before[k] = s[k] ?? ''; after[k] = norm(data[k]); row[k] = after[k]; }
    if (!Object.keys(after).length) return { changes: [], result: s };
    if (row.decision === DECISIONS.NC && ['decision', 'refType', 'refId', 'errorType'].some((k) => k in after)) {
      const p = refProblem(row); if (p) throw new Error(p);
    }
    if (row.decision === DECISIONS.NA && ['decision', 'naReason', 'naOutcome', 'snStatus', 'snOutcome'].some((k) => k in after)) {
      const o = { naReason: row.naReason, naOutcome: row.naOutcome }; const p = naProblem(row, o); if (p) throw new Error(p);
      if (o.naOutcome !== (s.naOutcome ?? '')) { before.naOutcome = s.naOutcome ?? ''; after.naOutcome = o.naOutcome; } row.naOutcome = o.naOutcome;
    }
    if (row.decision === DECISIONS.NC && ['decision', 'correctable'].some((k) => k in after) && !CORRECTABLE.includes(row.correctable)) throw new Error('اختر «قابل للتصحيح»: نعم أو لا');
    if (row.decision !== DECISIONS.NC && 'correctable' in after && row.correctable) throw new Error('«قابل للتصحيح» بس مع غير مطابق');
    if (after.decision === DECISIONS.NC && !s.ncState) { row.ncState = 'open'; row.ncNo = nextNcNo(db, T); }
    T.put('samples', row); const lbl = (k) => [...SN_FIELDS, ...EVAL_FIELDS].find((f) => f.key === k)?.label || ({ service: 'الخدمة', channel: 'القناة', sampleName: 'اسم العينة' })[k] || k;
    T.log('edit', `تعديل ${s.caseNo} (${reason}): ${Object.keys(after).map(lbl).join('، ')}`, { sampleId: id, reason, before, after });
    return { changes: T.changes, result: row };
  },

  // عدم المطابقة: التبليغ ثم الإغلاق
  ncNotify(db, user, { ids }) {
    need(user, 'ncNotify');
    const T = tx(db, user); let n = 0;
    for (const id of ids) {
      const s = db.samples[id]; if (!s || s.ncState !== 'open') continue;
      T.put('samples', { ...s, ncState: 'sent', ncSentAt: todayRiyadh(), ncSentBy: user.id }); n++;
      T.log('nc', `${s.caseNo}: تبليغ عدم المطابقة (${s.ncNo})`, { sampleId: id });
    }
    T.log('nc', `تبليغ ${n} حالة عدم مطابقة`);
    return { changes: T.changes, result: { sent: n } };
  },

  // المراجعة الثانية: صباح اليوم التالي على تقييمات أمس. القائد 10% والمشرف 5%، بدون تكرار
  reviewDraw(db, user, { date, seed }) {
    need(user, 'reviewDraw');
    const st = db.settings; const T = tx(db, user);
    const day = date || prevWorkDay(todayRiyadh());
    // كل تقييمات اليوم (المعلقة داخلة)، إلا «غير قابل» اللي ما ينحسب
    const done = Object.values(db.samples).filter((s) => s.status === 'evaluated' && s.closedDate === day && s.counted !== false);
    if (Object.values(db.reviews).some((r) => r.forDate === day && r.kind !== 'targeted')) throw new Error('المراجعة الثانية لهذا اليوم مسحوبة من قبل');
    const rnd = rng(seed ?? hash(day));
    const pool = shuffle(done.filter((s) => !s.locked), rnd);
    // تقريب لأعلى عشان لو العدد قليل ما تطلع الحصة صفر
    // 0.14: المراجعة الموجهة لمقيّم معين تنحسب من ضمن نسبة القائد والمشرف، فالعشوائي ياخذ الباقي
    const q = reviewQuota(db, day);
    const nL = Math.max(0, Math.min(done.length, q.leader.quota - q.leader.used));
    const nS = Math.max(0, Math.min(done.length - nL, q.supervisor.quota - q.supervisor.used));
    if (!nL && !nS && done.length) throw new Error('نسبة المراجعة لهاليوم مستخدمة كاملة في المراجعة الموجهة');
    const out = [];
    pool.slice(0, nL).forEach((s) => out.push({ s, level: 'leader' }));
    pool.slice(nL, nL + nS).forEach((s) => out.push({ s, level: 'supervisor' }));
    for (const { s, level } of out) {
      T.put('samples', { ...s, locked: true });
      T.put('reviews', { id: uid(), forDate: day, sampleId: s.id, caseNo: s.caseNo, level, originalDecision: s.decision, evaluatorId: s.evaluatorId, state: 'open', drawnAt: nowIso() });
    }
    T.log('review', `سحب المراجعة الثانية لتقييمات ${day}: قائد ${nL}، مشرف ${nS} من ${done.length}`);
    return { changes: T.changes, result: { day, total: done.length, leader: nL, supervisor: nS } };
  },
  // 0.14: مراجعة موجهة: القائد أو المشرف يختار مقيّم معين ويراجع طلباته (فوق المراجعة العشوائية 10% و5%)
  reviewTarget(db, user, { evaluatorId, date, count = 5, all = false, seed }) {
    need(user, 'reviewDraw');
    const ev = normKey(evaluatorId); if (!ev) throw new Error('اختر المقيّم');
    if (user.employeeId && normKey(user.employeeId) === ev) throw new Error('ما تراجع تقييماتك أنت');
    const day = toYmd(date) || prevWorkDay(todayRiyadh());
    const reviewed = new Set(Object.values(db.reviews).map((r) => r.sampleId));
    const cand = Object.values(db.samples).filter((s) => s.evaluatorId === ev && s.status === 'evaluated' && s.closedDate === day && s.counted !== false && !s.locked && !reviewed.has(s.id));
    if (!cand.length) throw new Error('ما فيه تقييمات لهالمقيّم في هاليوم (أو كلها انسحبت للمراجعة من قبل)');
    const level = user.role === 'leader' ? 'leader' : 'supervisor';
    // من ضمن النسبة: ما يتعدى الباقي من حصة القائد (10%) أو المشرف (5%) لهاليوم
    const q = reviewQuota(db, day)[level]; const left = q.quota - q.used;
    if (left <= 0) throw new Error(`حصة ${level === 'leader' ? 'القائد' : 'المشرف'} من المراجعة لهاليوم مستخدمة كاملة (${q.quota})`);
    const want = all ? cand.length : Math.max(1, Math.floor(Number(count) || 0));
    const n = Math.min(cand.length, want, left);
    const pick = shuffle(cand, rng(seed ?? hash(day + ev + Date.now()))).slice(0, n);
    const T = tx(db, user);
    for (const s of pick) {
      T.put('samples', { ...s, locked: true });
      T.put('reviews', { id: uid(), forDate: day, sampleId: s.id, caseNo: s.caseNo, level, kind: 'targeted', targetBy: user.id, originalDecision: s.decision, evaluatorId: s.evaluatorId, state: 'open', drawnAt: nowIso() });
    }
    const name = db.employees[ev]?.name || ev;
    T.log('review', `مراجعة موجهة (${level === 'leader' ? 'القائد' : 'المشرف'}): ${n} من تقييمات ${name} يوم ${day}`, { evaluatorId: ev });
    return { changes: T.changes, result: { day, count: n, of: cand.length, left: left - n, capped: n < Math.min(cand.length, want) } };
  },
  // المراجع يقيّم بنفسه. إذا اختلف: قراره يصير النهائي (إلا إذا انقلب في المعايرة)، وتقييم المقيّم الأصلي محفوظ،
  // والمقيّم يوصله إشعار ويرد خلال يوم عمل (موافق أو أعترض بسبب). ما رد = موافق
  reviewSave(db, user, { id, decision, note = '', data = {} }) {
    need(user, 'review');
    const r = db.reviews[id]; if (!r) throw new Error('غير موجود');
    if (r.state === 'done') throw new Error('هذي انراجعت من قبل');
    if (r.level === 'supervisor' && !['supervisor', 'admin'].includes(user.role)) throw new Error('هذي من حصة المشرف');
    if (![DECISIONS.OK, DECISIONS.NC, DECISIONS.NA].includes(decision)) throw new Error('اختر قرارك');
    const d = { ncReason: norm(data.ncReason), errorType: norm(data.errorType), severity: norm(data.severity), refType: norm(data.refType), refId: norm(data.refId), correctable: norm(data.correctable), naReason: norm(data.naReason), naOutcome: norm(data.naOutcome) };
    if (decision === DECISIONS.NC) {
      if (!d.ncReason) throw new Error('اختر سبب عدم المطابقة');
      if (!ERROR_TYPES.includes(d.errorType)) throw new Error('اختر نوع الخطأ (إجرائي، بشري، تقني)');
      { const p = refProblem(d); if (p) throw new Error(p); }
      if (!CORRECTABLE.includes(d.correctable)) throw new Error('اختر «قابل للتصحيح»: نعم أو لا');
    } else { d.ncReason = ''; d.errorType = ''; d.severity = ''; d.refType = ''; d.refId = ''; d.correctable = ''; }
    const sRev = db.samples[r.sampleId] || {};
    if (decision === DECISIONS.NA) { if (!NA_REASONS.includes(d.naReason)) throw new Error('غير قابل للتقييم يحتاج سبب من القائمة'); const p = naProblem(sRev, d); if (p) throw new Error(p); } else { d.naReason = ''; d.naOutcome = ''; }
    const T = tx(db, user);
    const ag = decision === r.originalDecision;
    const today = todayRiyadh();
    T.put('reviews', { ...r, state: 'done', reviewerId: user.id, reviewerName: user.name, decision, ...d, agree: !!ag, note: norm(note), doneAt: nowIso() });
    const s = db.samples[r.sampleId];
    if (s && ag) T.put('samples', { ...s, locked: false, reviewAgree: true, reviewDecision: decision });
    if (s && !ag) {
      const orig = {}; for (const k of ORIG_KEYS) orig[k] = s[k] ?? '';
      const row = { ...s, locked: false, reviewAgree: false, reviewDecision: decision, reviewLevel: r.level, reviewId: id, reviewNote: norm(note), reviewAt: today,
        evalOriginal: orig, reviewFields: { ...d }, decision, ...d, reviewReply: 'pending', reviewReplyDue: addWorkDays(today, 1), reviewReplyReason: '', reviewReplyAt: '' };
      row.reviewReplyByMs = Date.parse(row.reviewReplyDue + 'T23:59:59+03:00');
      applyNc(db, T, s, row, decision);
      T.put('samples', row);
    }
    T.log('review', `${r.caseNo}: مراجعة ثانية (${r.level === 'leader' ? 'القائد' : 'المشرف'}) ${ag ? 'متفق' : 'غير متفق'} (${decision}${decision === DECISIONS.NC ? ' — المرجع: ' + d.refType + ' ' + d.refId + '، قابل للتصحيح: ' + d.correctable : ''})${ag ? '' : '. القرار صار قرار المراجع، وتقييم المقيّم الأصلي محفوظ، وراح له إشعار'}`,
      { reviewId: id, sampleId: r.sampleId, ...(ag || !s ? {} : { before: { decision: s.decision || '', refType: s.refType || '', refId: s.refId || '', correctable: s.correctable || '' }, after: { decision, refType: d.refType, refId: d.refId, correctable: d.correctable } }) });
    return { changes: T.changes, result: { agree: !!ag } };
  },
  // المقيّم يرد على نتيجة المراجعة الثانية خلال يوم عمل
  replyReview(db, user, { id, agree, reason = '' }) {
    const s = db.samples[id]; if (!s) throw new Error('الطلب غير موجود');
    if (!(user.employeeId && s.evaluatorId === user.employeeId)) throw new Error('هذا مو تقييمك');
    if (s.reviewReply !== 'pending') throw new Error('ما فيه شي ينتظر ردك');
    if (todayRiyadh() > s.reviewReplyDue) throw new Error('انتهت مهلة الرد، وانحسبت موافقة');
    const why = norm(reason);
    if (!agree && !why) throw new Error('اكتب سبب الاعتراض');
    const T = tx(db, user);
    T.put('samples', { ...s, reviewReply: agree ? 'agree' : 'object', reviewReplyReason: agree ? '' : why, reviewReplyAt: nowIso() });
    T.log('review', `${s.caseNo}: رد المقيّم على المراجعة الثانية: ${agree ? 'موافق' : 'يعترض — ' + why}`, { sampleId: id });
    return { changes: T.changes, result: { agree: !!agree } };
  },
  // خلاف في تفسير الإجراء: تميز العمليات يرفع استفسار لدعم الإجراءات، والطلب «بانتظار اكتمال المستند» بمهلة يومين (للقياس)، وما ينحسب على المقيّم
  disputeInquiry(db, user, { id, question = '' }) {
    need(user, 'disputeInquiry');
    const s = db.samples[id]; if (!s || s.reviewReply !== 'object' || s.disputeOutcome) throw new Error('الطلب مو عليه اعتراض مفتوح');
    if (s.disputeInquiry === 'open') throw new Error('الاستفسار مرفوع من قبل');
    const q = norm(question); if (!q) throw new Error('اكتب الاستفسار');
    const T = tx(db, user); const today = todayRiyadh();
    const rec = { id: uid(), type: 'inquiry', at: nowIso(), by: user.id, byName: user.name, state: 'جديد', caseNo: s.caseNo, question: q, sentTo: 'دعم الإجراءات', updatedAt: nowIso(), updatedBy: user.id };
    T.put('records', rec);
    T.put('samples', { ...s, disputeInquiry: 'open', inquirySince: today, inquiryDue: addWorkDays(today, db.settings.inquiryDays || 2), inquiryRecordId: rec.id });
    T.log('review', `${s.caseNo}: خلاف في تفسير الإجراء، انرفع استفسار لدعم الإجراءات. الطلب «بانتظار اكتمال المستند»`, { sampleId: id, recordId: rec.id });
    return { changes: T.changes, result: rec };
  },
  // قرار جلسة المعايرة: المشرف مع قائد التقييم (وإذا المراجع هو القائد، المشرف يحسم)
  decideDispute(db, user, { id, outcome, note = '', faq = false }) {
    need(user, 'disputeDecide');
    const s = db.samples[id]; if (!s || s.reviewReply !== 'object' || s.disputeOutcome) throw new Error('الطلب مو عليه اعتراض مفتوح');
    if (user.role === 'leader' && s.reviewLevel === 'leader') throw new Error('المراجع هنا القائد، فالمشرف هو اللي يحسم');
    if (!['reviewer', 'evaluator'].includes(outcome)) throw new Error('اختر النتيجة');
    const why = norm(note); if (!why) throw new Error('اكتب نتيجة الجلسة وسببها');
    const T = tx(db, user); const today = todayRiyadh();
    let row = { ...s, disputeOutcome: outcome, disputeNote: why, disputeAt: today, disputeBy: user.name };
    if (s.disputeInquiry === 'open') { row.disputeInquiry = 'answered'; row.inquiryAnsweredAt = today; row.inquiryLate = today > s.inquiryDue; }
    if (outcome === 'evaluator' && s.evalOriginal) {
      const o = s.evalOriginal;
      for (const k of ORIG_KEYS) row[k] = o[k] ?? '';
      if (o.decision === DECISIONS.NC && (!o.ncState || o.ncState === 'cancelled')) { row.ncState = 'open'; row.ncNo = o.ncNo || s.ncNo || nextNcNo(db, T); row.ncConfirm = 'confirmed'; }
      if (o.decision !== DECISIONS.NC && s.ncState === 'open') row.ncState = 'cancelled';
      row.reviewAgree = true;
    }
    T.put('samples', row);
    const rv = s.reviewId && db.reviews[s.reviewId];
    if (rv) T.put('reviews', { ...rv, finalAgree: outcome === 'evaluator', disputeOutcome: outcome, disputeNote: why });
    const ownRec = user.role === 'leader';
    const linked = s.inquiryRecordId && db.records[s.inquiryRecordId];
    if (linked && !ownRec) T.put('records', { ...linked, answer: why, answeredAt: today, answeredBy: user.name, state: 'مجاب', faq: faq ? 'نعم' : (linked.faq || 'لا'), updatedAt: nowIso(), updatedBy: user.id });
    else if (faq) T.put('records', { id: uid(), type: 'inquiry', at: nowIso(), by: user.id, byName: user.name, state: 'جديد', caseNo: s.caseNo, question: `نتيجة اعتراض على المراجعة الثانية: ${s.caseNo}`, answer: why, faq: 'نعم', updatedAt: nowIso(), updatedBy: user.id });
    const who = outcome === 'evaluator' ? 'الحق مع المقيّم، ورجع قراره الأصلي' : 'قرار المراجع ثابت';
    T.log('review', `${s.caseNo}: قرار جلسة المعايرة: ${who} — ${why}${faq ? ' (ينضاف للأسئلة الشائعة)' : ''}`, { sampleId: id, before: { decision: s.decision || '' }, after: { decision: row.decision || '' } });
    return { changes: T.changes, result: row };
  },

  // سجلات تميز العمليات: المقيّم والقائد يرصدون حادثة أو يرسلون استفسار، وتميز العمليات يكمل
  saveRecord(db, user, { type, rec }) {
    const def = RECORD_TYPES[type]; if (!def) throw new Error('نوع غير معروف');
    const isExc = can(user, 'excellence');
    const prev = rec.id ? db.records[rec.id] : null;
    if (!isExc) {
      if (!can(user, 'recordCreate') || !OPEN_RECORDS.includes(type)) throw new Error('هذا لفريق تميز العمليات');
      if (type === 'reasonReq' && user.role !== 'leader') throw new Error('طلب سبب جديد يرفعه قائد التقييم');
      if (prev && prev.by !== user.id) throw new Error('تقدر تعدل اللي أضفته أنت بس');
      if (prev && prev.state !== def.states[0]) throw new Error('انقفل التعديل بعد ما اشتغل عليه تميز العمليات');
    }
    const T = tx(db, user);
    const row = { ...(prev || { id: uid(), type, at: nowIso(), by: user.id, byName: user.name, state: def.states[0] }) };
    for (const [k] of def.fields) if (rec[k] !== undefined) row[k] = norm(rec[k]);
    if (isExc && rec.state && def.states.includes(rec.state)) row.state = rec.state;
    if (type === 'incident' && !row.detectedAt) row.detectedAt = todayRiyadh();
    if (type === 'incident' && row.raisedAt && row.state === def.states[0]) row.state = 'مرفوع';
    if (type === 'inquiry' && row.answer && row.state === def.states[0] && isExc) { row.state = 'مجاب'; row.answeredAt ||= todayRiyadh(); row.answeredBy = user.name; }
    if (type === 'library' && !row.refId) throw new Error('رقم المرجع مطلوب');
    if (type === 'inquiry' && !row.question) throw new Error('اكتب الاستفسار');
    if (type === 'reasonReq') {
      if (!row.group || !row.item) throw new Error('اكتب المجموعة والبند');
      if (row.severity && !SEVERITIES.includes(row.severity)) throw new Error('الدرجة من القائمة');
      if (row.errType && !ERROR_TYPES.includes(row.errType)) throw new Error('نوع الخطأ من القائمة');
      if (!prev && (db.lists?.categories || []).some((c) => catKeyC(c) === catKeyC(row))) throw new Error('هذا البند موجود في القائمة من قبل');
      if (isExc && rec.state && rec.state !== (prev?.state || def.states[0])) throw new Error('حالة الطلب تتغير من «إضافة للقائمة» وموافقة المشرف بس');
      if (prev) row.state = prev.state;
    }
    row.updatedAt = nowIso(); row.updatedBy = user.id;
    T.put('records', row);
    T.log('excellence', `${def.name}: ${prev ? 'تحديث' : 'إضافة'} ${row.caseNo || row.refId || row.title || row.question?.slice(0, 40) || ''} (${row.state})`, { recordId: row.id });
    return { changes: T.changes, result: row };
  },

  // قائد تميز العمليات يضيف السبب اللي رفعه قائد التقييم: ينتظر موافقة المشرف، وإذا المشرف بإجازة ينقبل مباشرة
  addReason(db, user, { recordId }) {
    need(user, 'addReason');
    const r = db.records?.[recordId]; if (!r || r.type !== 'reasonReq') throw new Error('الطلب غير موجود');
    if (r.state !== 'جديد') throw new Error('هذا الطلب انضاف من قبل');
    const cats = db.lists?.categories || [];
    if (cats.some((c) => catKeyC(c) === catKeyC(r))) throw new Error('هذا البند موجود في القائمة من قبل');
    const T = tx(db, user);
    const direct = can(user, 'approveReason') || supervisorAway(db);
    const cat = { group: r.group, item: r.item, severity: SEVERITIES.includes(r.severity) ? r.severity : '', type: ERROR_TYPES.includes(r.errType) ? r.errType : '', active: true, reqId: r.id, addedBy: user.id };
    if (!direct) cat.pending = true; else if (!can(user, 'approveReason')) cat.autoApproved = true;
    T.setDoc('lists', { ...(db.lists || {}), categories: [...cats, cat] });
    const state = direct ? 'معتمد' : 'بانتظار موافقة المشرف';
    T.put('records', { ...r, state, addedAt: todayRiyadh(), addedByName: user.name, ...(direct && !can(user, 'approveReason') ? { approvedNote: 'المشرف بإجازة: انقبل مباشرة' } : {}), updatedAt: nowIso(), updatedBy: user.id });
    T.log('settings', `سبب عدم مطابقة جديد «${catKeyC(cat)}» (طلب ${r.byName || r.by}): ${direct ? (can(user, 'approveReason') ? 'انضاف' : 'انضاف مباشرة لأن المشرف بإجازة') : 'انضاف وينتظر موافقة المشرف'}`, { recordId: r.id, after: { [catKeyC(cat)]: state } });
    return { changes: T.changes, result: { state } };
  },
  // المشرف يوافق على البند الجديد أو يرفضه (يتشال من القائمة)
  approveReason(db, user, { key, approve, note = '' }) {
    need(user, 'approveReason');
    const cats = db.lists?.categories || []; const c = cats.find((x) => catKeyC(x) === key);
    if (!c || !c.pending) throw new Error('البند مو بانتظار موافقة');
    if (!approve && !norm(note)) throw new Error('اكتب سبب الرفض');
    const T = tx(db, user);
    const list = approve ? cats.map((x) => (x === c ? (({ pending, ...rest }) => ({ ...rest, approvedBy: user.id }))(x) : x)) : cats.filter((x) => x !== c);
    T.setDoc('lists', { ...(db.lists || {}), categories: list });
    const r = c.reqId && db.records?.[c.reqId];
    if (r) T.put('records', { ...r, state: approve ? 'معتمد' : 'مرفوض', approvedByName: user.name, rejectNote: approve ? '' : norm(note), updatedAt: nowIso(), updatedBy: user.id });
    T.log('settings', `سبب عدم المطابقة «${key}»: ${approve ? 'وافق المشرف' : 'رفضه المشرف — ' + norm(note)}`, { before: { [key]: 'بانتظار موافقة المشرف' }, after: { [key]: approve ? 'معتمد' : 'مرفوض' } });
    return { changes: T.changes, result: { approve: !!approve } };
  },
  saveSettings(db, user, { settings }) {
    need(user, 'settings');
    const T = tx(db, user);
    const sum = ((settings.weights || db.settings.weights) || []).reduce((a, w) => a + Number(w.pct || 0), 0);
    if (Math.round(sum) !== 100) throw new Error(`مجموع الأوزان لازم يكون 100 (الحين ${sum})`);
    const prevS = db.settings || {};
    T.setDoc('settings', { ...prevS, ...settings });
    const { before, after, keys } = diffVals(prevS, settings);
    T.log('settings', `تعديل الإعدادات${keys.length ? ': ' + keys.join('، ') : ''}`, { before, after });
    return { changes: T.changes, result: db.settings };
  },
  saveLists(db, user, { lists }) {
    // قائمة أسباب عدم المطابقة: رئيس الوحدة والمشرف وقائد تميز العمليات. باقي القوائم: رئيس الوحدة
    need(user, Object.keys(lists || {}).every((k) => k === 'categories') ? 'editReasons' : 'settings');
    const T = tx(db, user); const prevL = db.lists || {};
    if (lists.categories && !can(user, 'approveReason')) {
      // قائد تميز العمليات: البند الجديد ينتظر موافقة المشرف (إلا إذا المشرف بإجازة)، وما يقدر يعتمد بند معلق
      const away = supervisorAway(db); const old = new Map((prevL.categories || []).map((c) => [catKeyC(c), c]));
      lists = { ...lists, categories: lists.categories.map((c) => {
        const o = old.get(catKeyC(c)); const x = { ...c };
        if (!o) { if (away) { delete x.pending; x.autoApproved = true; } else { x.pending = true; x.addedBy = user.id; } }
        else if (o.pending) x.pending = true; else delete x.pending;
        return x;
      }) };
    }
    T.setDoc('lists', { ...prevL, ...lists });
    // في السجل: وش انضاف ووش انحذف ووش تغير في قائمة أسباب عدم المطابقة
    if (lists.categories) {
      const key = (c) => `${c.group} — ${c.item}`; const show = (c) => `${key(c)} (${c.severity || '—'}، ${c.type || '—'}${c.active === false ? '، موقوف' : ''})`;
      const old = new Map((prevL.categories || []).map((c) => [key(c), c])); const now = new Map(lists.categories.map((c) => [key(c), c]));
      const added = [...now.keys()].filter((k) => !old.has(k)); const removed = [...old.keys()].filter((k) => !now.has(k));
      const changed = [...now.keys()].filter((k) => old.has(k) && show(old.get(k)) !== show(now.get(k)));
      const parts = [added.length && `إضافة ${added.length}`, removed.length && `حذف ${removed.length}`, changed.length && `تعديل ${changed.length}`].filter(Boolean);
      T.log('settings', `قائمة أسباب عدم المطابقة: ${parts.join('، ') || 'بدون تغيير'}`, {
        before: Object.fromEntries([...removed, ...changed].slice(0, 200).map((k) => [k, show(old.get(k))])),
        after: Object.fromEntries([...added, ...changed].slice(0, 200).map((k) => [k, show(now.get(k))])) });
    } else {
      const { before, after, keys } = diffVals(prevL, lists);
      T.log('settings', `تعديل القوائم${keys.length ? ': ' + keys.join('، ') : ''}`, { before, after });
    }
    return { changes: T.changes, result: db.lists };
  },
  // استيراد الموظفين: لصق من صفحة الحضور (الاسم، الإيميل، الفريق، الدور)
  importEmployees(db, user, { text }) {
    need(user, 'employees');
    const T = tx(db, user); const rows = parseTsv(text);
    if (rows.length < 2) throw new Error('الصق القائمة مع سطر العناوين');
    const h = rows[0].map(normKey);
    const col = (...names) => h.findIndex((x) => names.some((n) => x === normKey(n)));
    const iName = col('الاسم', 'name ar', 'nameAr'), iEn = col('name', 'nameEn', 'الاسم بالانجليزي'), iMail = col('الإيميل', 'email', 'البريد'),
      iTeam = col('الفريق', 'team'), iRole = col('role', 'الدور');
    if (iMail < 0 || (iName < 0 && iEn < 0)) throw new Error('لازم يكون فيه عمود الإيميل والاسم');
    let n = 0;
    for (const r of rows.slice(1)) {
      const email = normKey(r[iMail]); if (!email) continue;
      const prev = db.employees[email] || {};
      T.put('employees', { ...prev, id: email, email, name: norm(r[iName] ?? '') || norm(r[iEn] ?? ''), nameEn: iEn >= 0 ? norm(r[iEn]) : prev.nameEn || '',
        team: iTeam >= 0 ? norm(r[iTeam]) : prev.team || '', jobRole: iRole >= 0 ? norm(r[iRole]) : prev.jobRole || '', active: true, evaluates: prev.evaluates ?? true });
      n++;
    }
    T.log('employees', `استيراد ${n} موظف`);
    return { changes: T.changes, result: { count: n } };
  },
  saveEmployee(db, user, { emp }) {
    need(user, 'employees');
    const T = tx(db, user); const id = normKey(emp.email || emp.id); if (!id) throw new Error('الإيميل مطلوب');
    const prevE = db.employees[id] || {}; T.put('employees', { ...prevE, ...emp, id, email: id });
    const yn = (v) => (v ? 'نعم' : 'لا'); const nx = { ...prevE, ...emp };
    T.log('employees', `حفظ موظف ${prevE.name || id}`, {
      before: { evaluates: yn(prevE.evaluates), active: yn(prevE.active !== false), holdSpec: yn(prevE.holdSpec), dirSpec: yn(prevE.dirSpec) },
      after: { evaluates: yn(nx.evaluates), active: yn(nx.active !== false), holdSpec: yn(nx.holdSpec), dirSpec: yn(nx.dirSpec) } });
    return { changes: T.changes, result: db.employees[id] };
  },
  // أنواع العينة الانتقائية: فريق التوزيع يضيف نوع جديد (حملة، نوع خطأ نركز عليه…)
  saveDirectedType(db, user, { name, note = '', active = true }) {
    need(user, 'importPool');
    const n = norm(name); if (!n) throw new Error('اكتب اسم النوع');
    const T = tx(db, user);
    const list = [...(db.dtypes || [])]; const i = list.findIndex((x) => x.name === n);
    const prev = i >= 0 ? list[i] : null;
    const row = { ...(prev || { name: n, at: nowIso(), by: user.id }), note: norm(note), active: active !== false };
    if (i >= 0) list[i] = row; else list.push(row);
    T.setDoc('dtypes', list);
    T.log('directed', `${prev ? 'تعديل' : 'إضافة'} نوع عينة انتقائية: ${n}${row.active ? '' : ' (موقوف)'}`, { before: prev ? { active: prev.active ? 'نعم' : 'لا' } : null, after: { active: row.active ? 'نعم' : 'لا' } });
    return { changes: T.changes, result: row };
  },
  // النيابة: الأدمن يحدد مين ينوب عن القائد أو المشرف وقت إجازته
  setActing(db, user, { id, actingRole = '', from = '', until = '' }) {
    const key = normKey(id); const prev = db.users[key];
    if (!can(user, 'users')) {
      // المشرف يحدد من يغطيه وقت إجازته: قائد التقييم أو قائد تميز العمليات بس
      need(user, 'setCover');
      if (!prev || !['leader', 'excLead'].includes(prev.role) || key === user.id) throw new Error('اللي يغطيك يكون قائد التقييم أو قائد تميز العمليات');
      if (actingRole ? actingRole !== 'supervisor' : prev.actingRole !== 'supervisor') throw new Error('تقدر تحدد من يغطيك كمشرف بس');
    }
    if (!prev) throw new Error('هذا الشخص ما له صلاحية في الصفحة. أعطه صلاحية أول');
    const T = tx(db, user);
    const name = prev.name || db.employees[key]?.name || key;
    let row;
    if (!actingRole) {
      row = { ...prev, actingRole: '', actingFrom: '', actingUntil: '' };
      T.put('users', row);
      T.log('acting', `إنهاء نيابة ${name}`, { before: prev.actingRole ? { acting: ROLES[prev.actingRole], from: prev.actingFrom, until: prev.actingUntil } : null, after: { acting: '—' } });
    } else {
      if (!ACTING_ROLES.includes(actingRole)) throw new Error('النيابة تكون قائد أو مشرف بس');
      const f = toYmd(from) || todayRiyadh(); const u = toYmd(until);
      if (!u) throw new Error('حدد آخر يوم في النيابة');
      if (u < f) throw new Error('آخر يوم قبل أول يوم');
      if (prev.role === actingRole) throw new Error(`${name} أصلاً ${ROLES[actingRole]}`);
      row = { ...prev, actingRole, actingFrom: f, actingUntil: u, actingBy: user.id };
      T.put('users', row);
      T.log('acting', `${name} ${ROLES[actingRole]} بالنيابة من ${f} إلى ${u}`, { before: prev.actingRole ? { acting: ROLES[prev.actingRole], from: prev.actingFrom, until: prev.actingUntil } : null, after: { acting: ROLES[actingRole], from: f, until: u } });
    }
    return { changes: T.changes, result: row };
  },
  // المستخدمين (في وضع الخادم كلمة المرور يديرها الخادم، ما تمر هنا)
  saveUser(db, user, { u }) {
    need(user, 'users');
    if (!ROLES[u.role]) throw new Error('الدور غير معروف');
    const T = tx(db, user); const id = normKey(u.id || u.email); if (!id) throw new Error('الإيميل مطلوب');
    const prev = db.users[id] || {};
    const row = { ...prev, id, name: norm(u.name), role: u.role, employeeId: normKey(u.employeeId || ''), active: u.active !== false };
    T.put('users', row); T.log('user', `صلاحية ${row.name || id}: ${row.active ? ROLES[u.role] : 'موقوف'}`, { before: prev.role ? { role: ROLES[prev.role], active: prev.active !== false ? 'نعم' : 'لا' } : null, after: { role: ROLES[u.role], active: row.active ? 'نعم' : 'لا' } });
    return { changes: T.changes, result: row };
  },
};

function nextNcNo(db, T) {
  const n = (db.meta.ncSeq || 0) + 1; db.meta.ncSeq = n; T.setDoc('meta', db.meta);
  return 'F-' + String(n).padStart(4, '0');
}

export function act(db, user, name, payload) {
  const fn = ACTIONS[name]; if (!fn) throw new Error('إجراء غير معروف: ' + name);
  return fn(db, user, payload || {});
}

// ---------------------------------------------------------------- اللي يشوفه كل مستخدم
export function viewFor(db, user) {
  if (!user) return null;
  const all = can(user, 'archiveAll');
  const samples = {};
  for (const s of Object.values(db.samples)) {
    if (all) samples[s.id] = s;
    else if (user.role === 'evaluator' && s.evaluatorId === user.employeeId) samples[s.id] = s;
  }
  // المراجع ما يشوف قرار المقيّم ولا اسمه (مراجعة عمياء)
  const reviews = {};
  for (const r of Object.values(db.reviews)) {
    if (['admin', 'supervisor'].includes(user.role)) reviews[r.id] = r;
    else if (user.role === 'leader' && r.level === 'leader') reviews[r.id] = r.state === 'open' ? pick(r, ['id', 'forDate', 'sampleId', 'caseNo', 'level', 'state', 'kind']) : r;
  }
  if (!['admin', 'supervisor'].includes(user.role)) {
    for (const r of Object.values(reviews)) if (r.state === 'open' && samples[r.sampleId]) samples[r.sampleId] = blind(samples[r.sampleId]);
  }
  const records = {};
  for (const r of Object.values(db.records || {})) {
    if (can(user, 'archiveAll') || r.type === 'library' || r.by === user.id || (r.type === 'inquiry' && r.faq === 'نعم')) records[r.id] = r;
  }
  const logs = can(user, 'viewLog') ? db.logs : {};
  const pool = can(user, 'importPool') ? db.pool : {};
  return {
    me: user, settings: db.settings, lists: db.lists, employees: db.employees, presence: db.presence, dtypes: db.dtypes || [],
    users: can(user, 'users') ? db.users : can(user, 'setCover') ? Object.fromEntries(Object.entries(db.users).filter(([, u]) => ['leader', 'excLead'].includes(u.role))) : {}, samples, reviews, records, pool, batches: can(user, 'importPool') ? db.batches : {}, logs,
  };
}
// الفرق بين القيم قبل وبعد (للسجل)
function diffVals(prev, next) {
  const before = {}, after = {}, keys = [];
  const txt = (v) => (v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  for (const [k, v] of Object.entries(next || {})) {
    if (txt(prev?.[k]) === txt(v)) continue;
    keys.push(k); before[k] = txt(prev?.[k]).slice(0, 500); after[k] = txt(v).slice(0, 500);
  }
  return { before, after, keys };
}
function pick(o, keys) { const r = {}; for (const k of keys) if (o[k] !== undefined) r[k] = o[k]; return r; }
function blind(s) { const r = { ...s }; for (const f of EVAL_FIELDS) delete r[f.key]; delete r.evaluatorId; delete r.evaluatorName; r.blind = true; return r; }

// ---------------------------------------------------------------- التقرير اليومي (0.18)
// المنجز = كل طلب قفله المقيّم اليوم وينحسب له. نسبة عدم المطابقة = غير مطابق ÷ (مطابق + غير مطابق)،
// بدون العينة الانتقائية الموجهة (لأنها مختارة). اللي ينتظر مصادقة القائد محسوب، والنسبة تنكتب «مبدئية» لين يصادق
// (لو استبعدناه تطلع النسبة 0% كل يوم قبل المصادقة، وهذا مضلل).
export function ncRate(rows) {
  const r = rows.filter((s) => s.sampleType !== SAMPLE_TYPES.DIRECTED && [DECISIONS.OK, DECISIONS.NC].includes(s.decision));
  const nc = r.filter((s) => s.decision === DECISIONS.NC), pending = nc.filter((s) => s.ncConfirm === 'pending').length;
  return { base: r.length, nc: nc.length, pending, rate: r.length ? nc.length / r.length : null };
}
export function targetLevel(done, st) { return done >= st.perEvaluator ? 'met' : 'below'; }
export function dailyReport(view, day) {
  const st = view.settings, target = st.perEvaluator;
  const all = Object.values(view.samples).filter((s) => !s.blind);
  const done = all.filter((s) => s.status === 'evaluated' && s.closedDate === day && s.counted !== false && s.decision !== DECISIONS.NA);
  // طلبات عليها مراجعة ثانية مفتوحة: صاحبها مخفي عن القائد، فتنحسب بالإجمالي بدون اسم
  const hidden = Object.values(view.samples).filter((s) => s.blind && s.status === 'evaluated' && s.closedDate === day && s.counted !== false).length;
  const given = all.filter((s) => s.drawDate === day && s.sampleType !== SAMPLE_TYPES.RESERVE && s.evaluatorId);
  const present = new Set(view.presence?.[day] || []);
  const ids = [...new Set([...present, ...given.map((s) => s.evaluatorId), ...done.map((s) => s.evaluatorId)])].filter(Boolean);
  const people = ids.map((id) => {
    const d = done.filter((s) => s.evaluatorId === id), n = (x) => d.filter((s) => s.decision === x).length;
    return { id, name: view.employees[id]?.name || id, present: present.has(id), given: given.filter((s) => s.evaluatorId === id).length, done: d.length, ok: n(DECISIONS.OK), nc: n(DECISIONS.NC), na: n(DECISIONS.NA),
      confirm: d.filter((s) => s.ncConfirm === 'pending').length, wait: all.filter((s) => s.evaluatorId === id && s.status === 'waiting').length, left: Math.max(0, target - d.length), level: targetLevel(d.length, st), rate: ncRate(d) };
  }).sort((a, b) => b.done - a.done || a.name.localeCompare(b.name, 'ar'));
  const count = (f) => Object.entries(done.filter((s) => s.decision === DECISIONS.NC).reduce((o, s) => { const k = f(s) || '—'; o[k] = (o[k] || 0) + 1; return o; }, {})).sort((a, b) => b[1] - a[1]);
  const bySvc = [...new Set(done.map((s) => s.service))].map((k) => { const r = done.filter((s) => s.service === k); return { k, done: r.length, ...ncRate(r) }; }).sort((a, b) => b.done - a.done);
  // اللي أنجز وما انسجل حضوره محسوب بالمستهدف، عشان البسط والمقام لنفس الناس
  const team = people.filter((p) => p.present || p.done), n = team.length;
  return { day, target, present: n, unmarked: team.filter((p) => !p.present).length, hidden, people, done: done.length + hidden, total: n * target, met: team.filter((p) => p.level === 'met').length,
    given: given.length, rate: ncRate(done), confirm: done.filter((s) => s.ncConfirm === 'pending').length, waiting: all.filter((s) => s.status === 'waiting').length, holds: all.filter((s) => s.sampleType === SAMPLE_TYPES.HOLD && s.status !== 'evaluated').length, reasons: count((s) => s.ncReason), services: bySvc };
}

// ---------------------------------------------------------------- التقارير
export function report(view, { from, to, kind = '' }) {
  const st = view.settings;
  const inRange = (d) => d && d >= from && d <= to;
  // فلتر المعلقة: الكل، بدون المعلقة، المعلقة بس
  const kindOk = (s) => !kind || (kind === 'hold' ? s.sampleType === SAMPLE_TYPES.HOLD : s.sampleType !== SAMPLE_TYPES.HOLD);
  const S = Object.values(view.samples).filter((s) => !s.blind && kindOk(s));
  const evald = S.filter((s) => s.status === 'evaluated' && inRange(s.closedDate) && s.counted !== false && s.ncConfirm !== 'pending');
  const byEval = {}; const bySvc = {}; const byReason = {}; const byType = {}; const byDay = {}; const byCorr = {}; let noRef = 0;
  for (const s of evald) {
    const e = (byEval[s.evaluatorName || s.evaluatorId || '—'] ||= { done: 0, ok: 0, nc: 0, na: 0, days: new Set() });
    e.done++; e.days.add(s.closedDate);
    if (s.decision === DECISIONS.OK) e.ok++; if (s.decision === DECISIONS.NC) e.nc++; if (s.decision === DECISIONS.NA) e.na++;
    const k = s.service + (s.channel ? ' - ' + s.channel : '');
    const v = (bySvc[k] ||= { done: 0, ok: 0, nc: 0 }); v.done++; if (s.decision === DECISIONS.OK) v.ok++; if (s.decision === DECISIONS.NC) v.nc++;
    if (s.decision === DECISIONS.NC && s.refId === NO_REF) noRef++;
    if (s.decision === DECISIONS.NC) { byReason[s.ncReason || '—'] = (byReason[s.ncReason || '—'] || 0) + 1; byType[s.errorType || '—'] = (byType[s.errorType || '—'] || 0) + 1; byCorr[s.correctable || 'ما انحدد'] = (byCorr[s.correctable || 'ما انحدد'] || 0) + 1; }
    byDay[s.closedDate] = (byDay[s.closedDate] || 0) + 1;
  }
  const assessable = evald.filter((s) => [DECISIONS.OK, DECISIONS.NC].includes(s.decision));
  const conform = assessable.length ? assessable.filter((s) => s.decision === DECISIONS.OK && s.sampleType !== SAMPLE_TYPES.DIRECTED).length / Math.max(1, assessable.filter((s) => s.sampleType !== SAMPLE_TYPES.DIRECTED).length) : null;
  const evaluators = Object.entries(byEval).map(([name, e]) => {
    const days = e.days.size; const avg = days ? e.done / days : 0; const pct = st.perEvaluator ? (avg / st.perEvaluator) * 100 : 0;
    return { name, done: e.done, ok: e.ok, nc: e.nc, na: e.na, days, avg: +avg.toFixed(1), pct: Math.round(pct), light: pct >= st.statusGreen ? 'green' : pct >= st.statusYellow ? 'yellow' : 'red' };
  }).sort((a, b) => b.done - a.done);
  const ncs = S.filter((s) => s.ncState && s.ncState !== 'cancelled' && inRange(s.closedDate));
  const notifyDays = ncs.filter((s) => s.ncSentAt).map((s) => daysBetween(s.closedDate, s.ncSentAt));
  const holdsOpen = S.filter((s) => s.sampleType === SAMPLE_TYPES.HOLD && s.status !== 'evaluated').length;
  // قياس جودة المقيّم: الخلاف ينحسب عليه إلا إذا انقلب لصالحه في المعايرة، واللي راح استفسار لدعم الإجراءات ما ينحسب
  // المراجعة الموجهة (مقيّم معين) ما تدخل في نسبة الاتفاق لأنها مو عشوائية
  const doneRev = Object.values(view.reviews).filter((r) => r.state === 'done' && inRange(r.forDate));
  const allRev = doneRev.filter((r) => r.kind !== 'targeted');
  const inq = (r) => view.samples[r.sampleId]?.inquirySince;
  const reviews = allRev.filter((r) => !inq(r));
  const okRev = (r) => r.agree || r.finalAgree;
  const disp = S.filter((s) => s.reviewReply && inRange(s.reviewAt));
  return {
    from, to, evaluated: evald.length, conformRate: conform, evaluators, noRef,
    byService: Object.entries(bySvc).map(([k, v]) => ({ k, ...v, rate: v.done ? Math.round((v.ok / v.done) * 100) : 0 })).sort((a, b) => b.done - a.done),
    byReason: Object.entries(byReason).sort((a, b) => b[1] - a[1]), byType: Object.entries(byType), byCorrectable: Object.entries(byCorr), byDay: Object.entries(byDay).sort(),
    nc: { total: ncs.length, open: ncs.filter((s) => s.ncState === 'open').length, sent: ncs.filter((s) => s.ncState === 'sent').length, closed: ncs.filter((s) => s.ncState === 'closed').length,
      avgNotifyDays: notifyDays.length ? +(notifyDays.reduce((a, b) => a + b, 0) / notifyDays.length).toFixed(1) : null },
    holdsOpen,
    review: { targeted: doneRev.filter((r) => r.kind === 'targeted').length, targetedAgree: doneRev.filter((r) => r.kind === 'targeted' && (r.agree || r.finalAgree)).length, total: reviews.length, agree: reviews.filter(okRev).length, rate: reviews.length ? Math.round(reviews.filter(okRev).length / reviews.length * 100) : null,
      differ: disp.length, objections: disp.filter((s) => s.reviewReply === 'object').length, objectionsOpen: disp.filter((s) => s.reviewReply === 'object' && !s.disputeOutcome).length,
      overturned: disp.filter((s) => s.disputeOutcome === 'evaluator').length, inquiries: disp.filter((s) => s.inquirySince).length,
      inquiriesLate: disp.filter((s) => s.inquirySince && (s.inquiryLate || (s.disputeInquiry === 'open' && todayRiyadh() > s.inquiryDue))).length },
    waiting: S.filter((s) => s.status === 'waiting').map((s) => ({ caseNo: s.caseNo, due: s.waitDue, late: s.waitDue < todayRiyadh() })),
  };
}

// ---------------------------------------------------------------- 0.18: تقرير الملاحظات المخصص
// يختار الفترة والقرار والأسباب والفلاتر، ويطلع جدول الحالات والملخصات. بدون اسم المقيّم أبداً.
export const FINDINGS_FILTERS = [
  ['decisions', 'القرار'], ['services', 'الخدمة'], ['channels', 'الجهة المعالجة'], ['reasons', 'سبب عدم المطابقة'],
  ['errorTypes', 'نوع الخطأ'], ['severities', 'الدرجة'], ['correctable', 'قابل للتصحيح'], ['refTypes', 'المرجع'], ['sampleTypes', 'نوع العينة'],
];
const refKind = (s) => (s.refId === NO_REF ? 'بدون مرجع («لا يوجد»)' : s.refType || '—');
const svcLabel = (c) => SERVICES.find((x) => x.code === c)?.name || c || '—';
export function findingsOptions(view) {
  const S = Object.values(view.samples).filter((s) => !s.blind && s.status === 'evaluated');
  const uniq = (f) => [...new Set(S.map(f).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), 'ar'));
  const listReasons = (view.lists?.categories || []).filter((c) => !c.pending && c.item).map((c) => (c.group ? `${c.group} — ${c.item}` : c.item));
  return {
    decisions: [DECISIONS.NC, DECISIONS.OK, DECISIONS.NA],
    services: SERVICES.map((x) => x.code), channels: [...new Set([...CHANNELS, ...uniq((s) => s.channel)])],
    reasons: [...new Set([...uniq((s) => s.ncReason), ...listReasons])],
    errorTypes: ERROR_TYPES, severities: SEVERITIES, correctable: CORRECTABLE, refTypes: [...REF_TYPES, 'بدون مرجع («لا يوجد»)'],
    sampleTypes: [SAMPLE_TYPES.RANDOM, SAMPLE_TYPES.DIRECTED, SAMPLE_TYPES.HOLD, SAMPLE_TYPES.RESERVE],
  };
}
export function findingsReport(view, F = {}) {
  const from = F.from || '0000', to = F.to || '9999';
  const has = (k, v) => !(F[k] || []).length || F[k].includes(v);
  const decisions = (F.decisions || []).length ? F.decisions : [DECISIONS.NC];
  // الأساس: المقيّم في الفترة (والغير مطابق اللي ينتظر مصادقة القائد ما يدخل)
  const base = Object.values(view.samples).filter((s) => !s.blind && s.status === 'evaluated' && s.closedDate && s.closedDate >= from && s.closedDate <= to
    && s.ncConfirm !== 'pending' && has('services', s.service) && has('channels', s.channel) && has('sampleTypes', s.sampleType));
  const assess = base.filter((s) => [DECISIONS.OK, DECISIONS.NC].includes(s.decision));
  const ncBase = assess.filter((s) => s.decision === DECISIONS.NC).length;
  const isNC = (s) => s.decision === DECISIONS.NC;
  const rows = base.filter((s) => decisions.includes(s.decision)
    && (!isNC(s) || (has('reasons', s.ncReason) && has('errorTypes', s.errorType) && has('severities', s.severity) && has('correctable', s.correctable) && has('refTypes', refKind(s)))))
    .sort((a, b) => (a.closedDate + a.caseNo).localeCompare(b.closedDate + b.caseNo));
  const count = (f) => { const m = {}; for (const s of rows) { const k = f(s) || '—'; m[k] = (m[k] || 0) + 1; } return Object.entries(m).sort((a, b) => b[1] - a[1]); };
  const ncRows = rows.filter(isNC);
  const cnt = (f) => { const m = {}; for (const s of ncRows) { const k = f(s) || '—'; m[k] = (m[k] || 0) + 1; } return Object.entries(m).sort((a, b) => b[1] - a[1]); };
  // حسب الخدمة والجهة: عدد المقيّم وعدد غير المطابق ونسبته (من نفس الأساس)
  const bySvc = {};
  for (const s of assess) { const k = svcLabel(s.service) + ' - ' + (s.channel || '—'); const v = (bySvc[k] ||= { k, assessed: 0, nc: 0, found: 0 }); v.assessed++; if (isNC(s)) v.nc++; }
  for (const s of rows) { const k = svcLabel(s.service) + ' - ' + (s.channel || '—'); (bySvc[k] ||= { k, assessed: 0, nc: 0, found: 0 }).found++; }
  const byMonth = count((s) => s.closedDate.slice(0, 7));
  return {
    from: F.from, to: F.to, decisions, evaluated: base.length, assessed: assess.length, ncAll: ncBase,
    ncRate: assess.length ? ncBase / assess.length : null, found: rows.length, ncFound: ncRows.length,
    byReason: cnt((s) => s.ncReason), byType: cnt((s) => s.errorType), bySeverity: cnt((s) => s.severity), byCorrectable: cnt((s) => s.correctable), byRef: cnt(refKind),
    byDecision: count((s) => s.decision), byChannel: count((s) => s.channel), byMonth,
    byService: Object.values(bySvc).map((v) => ({ ...v, rate: v.assessed ? Math.round((v.nc / v.assessed) * 100) : 0 })).sort((a, b) => b.found - a.found || b.assessed - a.assessed),
    rows: rows.map((s) => ({ caseNo: s.caseNo, service: svcLabel(s.service), channel: s.channel || '', sampleType: s.sampleType || '', evalDate: s.closedDate, decision: s.decision,
      ncReason: s.ncReason || '', ncDesc: s.ncDesc || '', errorType: s.errorType || '', severity: s.severity || '', refType: s.refId === NO_REF ? '' : s.refType || '', refId: s.refId || '',
      correctable: s.correctable || '', toCorrect: s.toCorrect || '', naReason: s.naReason || '', notes: s.notes || '', auditor: s.auditor || '', registrar: s.registrar || '' })),
  };
}

// ---------------------------------------------------------------- عشوائية قابلة للتكرار
export function hash(str) { let h = 2166136261; for (const c of String(str)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
export function rng(seed) { let a = (typeof seed === 'number' ? seed : hash(seed)) >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function shuffle(arr, r = Math.random) { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
// توزيع عدد على نسب بأكبر باقي (المجموع يطابق بالضبط)
export function allocate(n, pcts) {
  const sum = pcts.reduce((a, b) => a + b, 0) || 1;
  const raw = pcts.map((p) => (n * p) / sum); const base = raw.map(Math.floor);
  let left = n - base.reduce((a, b) => a + b, 0);
  raw.map((v, i) => [v - base[i], i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { base[i]++; left--; } });
  return base;
}
