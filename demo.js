// demo.js — بيانات وهمية للتجربة فقط (أسماء وأرقام مخترعة)
import { emptyDb, todayRiyadh, addDays, rng } from './core.js?v=0.16';

const FIRST = ['سارة', 'نورة', 'محمد', 'عبدالله', 'ريم', 'فهد', 'هند', 'خالد', 'منى', 'تركي', 'لمى', 'سلطان'];
const LAST = ['أ', 'ب', 'ج', 'د', 'هـ', 'و', 'ز', 'ح', 'ط', 'ي', 'ك', 'ل'];

export function demoDb() {
  const db = emptyDb();
  const emp = (i, team, jobRole) => {
    const id = `emp${String(i).padStart(2, '0')}@example.com`;
    db.employees[id] = { id, email: id, name: `${FIRST[i % 12]} ${LAST[(i + Math.floor(i / 12)) % 12]} (تجريبي)`, nameEn: `Demo ${i}`, team, jobRole, active: true, evaluates: jobRole === 'مقيّم' || jobRole === 'قائد' };
    return id;
  };
  const evs = [];
  for (let i = 1; i <= 8; i++) evs.push(emp(i, 'تقييم العمليات', 'مقيّم'));
  const lead = emp(9, 'تقييم العمليات', 'قائد');
  const asst = emp(10, 'تقييم العمليات', 'مساعد قائد');
  const exc = emp(11, 'تميز العمليات', 'قائد');
  const sup = emp(12, 'الجودة', 'مشرف');
  // 0.14: الخطة فيها 12 مقيّم
  for (let i = 13; i <= 16; i++) evs.push(emp(i, 'تقييم العمليات', 'مقيّم'));
  const users = [
    ['admin@example.com', 'رئيس الوحدة (تجريبي)', 'admin', ''],
    [sup, db.employees[sup].name, 'supervisor', sup],
    ['dist@example.com', 'التوزيع (تجريبي)', 'distributor', ''],
    [lead, db.employees[lead].name, 'leader', lead],
    [asst, db.employees[asst].name, 'assistant', asst],
    [evs[0], db.employees[evs[0]].name, 'evaluator', evs[0]],
    [evs[1], db.employees[evs[1]].name, 'evaluator', evs[1]],
    [exc, db.employees[exc].name, 'excellence', exc],
  ];
  for (const [id, name, role, employeeId] of users) db.users[id] = { id, name, role, employeeId, active: true };
  db.presence[todayRiyadh()] = [...evs, lead];
  return db;
}

// يولد نص مثل اللصق من السيرفس (عناوين + أسطر مفصولة بـ Tab)
export function demoPaste(n = 900, seed = 7, opts = {}) {
  const r = rng(seed); const today = todayRiyadh();
  const pre = ['CR', 'SR', 'MG', 'MR', 'TR', 'DT', 'CO'];
  const src = ['Processing Center', 'Branch', 'External', 'Public Portal'];
  const st = ['Completed', 'Completed', 'Completed', 'Approved', 'Rejected', 'Cancel'];
  const head = ['رقم الحالة', 'تاريخ الإنشاء', 'أنشئ بواسطة', 'حالة الطلب', 'تاريخ اكتمال الطلب', 'رقم العقار', 'نوع العقار', 'المدقق', 'المسجل', 'رخصة المسجل', 'مراقب الجودة', 'سبب التعليق'];
  const lines = [head.join('\t')];
  for (let i = 0; i < n; i++) {
    const p = pre[Math.floor(r() * pre.length)];
    const hold = opts.holds && r() < 0.08;
    const created = addDays(today, -1 - Math.floor(r() * (hold ? 20 : 2)));
    lines.push([
      `${p}2027${String(10000 + Math.floor(r() * 89999))}`, created, src[Math.floor(r() * src.length)],
      hold ? 'Hold' : st[Math.floor(r() * st.length)], hold ? '' : created + ' 18:20:00',
      String(1000000000000000 + Math.floor(r() * 8e15)), r() < 0.7 ? 'Parcel' : 'Unit',
      `مدقق ${1 + Math.floor(r() * 9)}`, `مسجل ${1 + Math.floor(r() * 9)}`, '', `مراقب ${1 + Math.floor(r() * 5)}`,
      hold ? ['نقص مستند', 'بانتظار جهة', 'مراجعة جيومكانية'][Math.floor(r() * 3)] : '',
    ].join('\t'));
  }
  return lines.join('\n');
}
