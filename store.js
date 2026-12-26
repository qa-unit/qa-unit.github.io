// store.js — يربط الواجهة بالبيانات بطريقتين:
//  1) وضع الخادم: كل شي يمر على /api والخادم يطبق الصلاحيات.
//  2) وضع التجربة: بيانات وهمية محفوظة في هذا المتصفح فقط، وتختار الدور من القائمة.
import * as C from './core.js?v=0.19';
import { demoDb } from './demo.js?v=0.19';

const KEY = 'qsampling-demo-v1';
const H = { 'Content-Type': 'application/json', 'X-Requested-With': 'qsampling' };

export async function detectMode() {
  if (location.protocol === 'file:') return 'demo';
  if (new URLSearchParams(location.search).has('demo')) return 'demo';
  try { const r = await fetch('api/health', { cache: 'no-store' }); if (r.ok && (await r.json()).ok) return 'server'; } catch { /* لا يوجد خادم */ }
  // الاستضافة مع صفحة الحضور: إذا ملف إعدادات Firebase موجود
  try { const m = await import('./config.js?v=0.19'); if (m.firebaseConfig?.projectId && !String(m.firebaseConfig.projectId).includes('<')) return 'cloud'; } catch { /* معاينة بدون إعدادات */ }
  return 'demo';
}
export async function cloudStore() { return (await import('./cloud.js?v=0.19')).cloudStore(); }

export function serverStore() {
  const call = async (method, url, data) => {
    const r = await fetch(url, { method, headers: H, credentials: 'same-origin', body: data ? JSON.stringify(data) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || 'خطأ'); e.status = r.status; e.mustChange = j.mustChange; throw e; }
    return j;
  };
  return {
    mode: 'server',
    login: (id, password) => call('POST', 'api/login', { id, password }),
    logout: () => call('POST', 'api/logout'),
    changePassword: (oldPassword, newPassword) => call('POST', 'api/password', { oldPassword, newPassword }),
    setFirstPassword: (id, password) => call('POST', 'api/admin/set-password', { id, password }),
    state: async () => (await call('GET', 'api/state')).view,
    act: async (name, payload) => (await call('POST', 'api/act', { name, payload })).result,
  };
}

// التخزين المحلي ممكن يكون مقفل في بعض المتصفحات، فنكمل بالذاكرة
const mem = {};
const ls = { get: (k) => { try { return localStorage.getItem(k); } catch { return mem[k] ?? null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { mem[k] = v; } }, del: (k) => { try { localStorage.removeItem(k); } catch { delete mem[k]; } } };
export function demoStore() {
  let db = null;
  try { db = JSON.parse(ls.get(KEY) || 'null'); } catch { db = null; }
  if (!db) db = demoDb();
  else db = { ...C.emptyDb(), ...db, settings: { ...C.defaultSettings(), ...db.settings } }; // يضيف أي جدول جديد للنسخ القديمة
  if (db) for (const [id, u] of Object.entries(db.users || {})) if (!C.ROLES[u.role]) delete db.users[id]; // أدوار انشالت (التصحيح والمشاهدة)
  if (db && !db.users[ls.get(KEY + '-me')]) ls.del(KEY + '-me');
  const save = () => ls.set(KEY, JSON.stringify(db));
  save();
  let me = ls.get(KEY + '-me') || 'admin@example.com';
  return {
    mode: 'demo',
    users: () => Object.values(db.users),
    setUser: (id) => { me = id; ls.set(KEY + '-me', id); },
    reset: () => { ls.del(KEY); db = demoDb(); save(); },
    state: async () => C.viewFor(db, C.effectiveUser(db.users[me])),
    act: async (name, payload) => { const out = C.act(db, C.effectiveUser(db.users[me]), name, payload); save(); return out.result; },
  };
}
