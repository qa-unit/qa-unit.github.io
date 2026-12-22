// xlsxread.js — قراءة ملف Excel (‎.xlsx) أو CSV في المتصفح بدون مكتبات خارجية.
// يرجّع جدول (صفوف وأعمدة) من أول ورقة فيها بيانات، أو الورقة اللي تنختار.

const td = new TextDecoder('utf-8');

// ---------------------------------------------------------------- فك ملف ZIP
async function inflate(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const out = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(out).arrayBuffer());
}
async function unzip(buf) {
  const b = new Uint8Array(buf); const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  // نهاية الفهرس
  let e = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 66000); i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('الملف مو Excel (xlsx). إذا هو ‎.xls قديم، افتحه واحفظه xlsx أو CSV.');
  const count = v.getUint16(e + 10, true); let p = v.getUint32(e + 16, true);
  const files = {};
  for (let k = 0; k < count; k++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true);
    const nlen = v.getUint16(p + 28, true), xlen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true);
    const off = v.getUint32(p + 42, true);
    const name = td.decode(b.subarray(p + 46, p + 46 + nlen));
    files[name] = { method, csize, off };
    p += 46 + nlen + xlen + clen;
  }
  return {
    names: Object.keys(files),
    async read(name) {
      const f = files[name]; if (!f) return null;
      const lh = f.off; const nl = v.getUint16(lh + 26, true), xl = v.getUint16(lh + 28, true);
      const data = b.subarray(lh + 30 + nl + xl, lh + 30 + nl + xl + f.csize);
      const raw = f.method === 0 ? data : f.method === 8 ? await inflate(data) : null;
      if (!raw) throw new Error('طريقة ضغط غير مدعومة في الملف');
      return td.decode(raw);
    },
  };
}

// ---------------------------------------------------------------- قراءة XML بسيطة
const ent = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&amp;/g, '&');
const attr = (tag, name) => { const m = tag.match(new RegExp('\\s' + name + '="([^"]*)"')); return m ? ent(m[1]) : null; };
const texts = (xml) => { let s = ''; for (const m of xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) s += ent(m[1]); return s; };
const colIndex = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };

// أرقام التنسيقات اللي تعني تاريخ
const DATE_FMT_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

export async function readXlsx(buf, sheetIndex = null) {
  const z = await unzip(buf);
  const wb = await z.read('xl/workbook.xml');
  if (!wb) throw new Error('الملف مو Excel (xlsx).');
  const rels = (await z.read('xl/_rels/workbook.xml.rels')) || '';
  const relMap = {};
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) relMap[attr(m[0], 'Id')] = attr(m[0], 'Target');
  const sheets = [...wb.matchAll(/<sheet\b[^>]*>/g)].map((m) => {
    const t = relMap[attr(m[0], 'r:id')] || '';
    return { name: attr(m[0], 'name') || '', path: t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '') };
  });
  const ssXml = (await z.read('xl/sharedStrings.xml')) || '';
  const shared = [...ssXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]));
  // التنسيقات: نعرف الخلايا اللي هي تواريخ
  const stXml = (await z.read('xl/styles.xml')) || '';
  const customDate = new Set();
  for (const m of stXml.matchAll(/<numFmt\b[^>]*>/g)) {
    const code = (attr(m[0], 'formatCode') || '').toLowerCase().replace(/"[^"]*"|\[[^\]]*\]/g, '');
    if (/[dy]/.test(code) || (/m/.test(code) && !/[hs]/.test(code))) customDate.add(+attr(m[0], 'numFmtId'));
  }
  const xfs = (stXml.match(/<cellXfs[\s\S]*?<\/cellXfs>/) || [''])[0];
  const dateStyle = [...xfs.matchAll(/<xf\b[^>]*>/g)].map((m) => { const id = +(attr(m[0], 'numFmtId') || 0); return DATE_FMT_IDS.has(id) || customDate.has(id); });

  const readSheet = async (s) => {
    const xml = await z.read(s.path); if (!xml) return [];
    const rows = [];
    for (const rm of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>|<row\b[^>]*\/>/g)) {
      const row = [];
      for (const cm of (rm[1] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const tag = '<c' + cm[1] + '>'; const inner = cm[2] || '';
        const ref = attr(tag, 'r'); const t = attr(tag, 't'); const sIdx = +(attr(tag, 's') || 0);
        const vm = inner.match(/<v>([\s\S]*?)<\/v>/); let val = vm ? ent(vm[1]) : '';
        if (t === 's') val = shared[+val] ?? '';
        else if (t === 'inlineStr') val = texts(inner);
        else if (t === 'b') val = val === '1' ? 'TRUE' : 'FALSE';
        else if ((!t || t === 'n') && val !== '' && dateStyle[sIdx]) val = serialToText(+val);
        const i = ref ? colIndex(ref) : row.length;
        while (row.length < i) row.push('');
        row[i] = val;
      }
      rows.push(row);
    }
    return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
  };
  let idx = sheetIndex;
  let rows = [];
  if (idx == null) { for (let i = 0; i < sheets.length; i++) { rows = await readSheet(sheets[i]); if (rows.length) { idx = i; break; } } }
  else rows = await readSheet(sheets[idx]);
  return { sheets: sheets.map((s) => s.name), sheet: idx ?? 0, rows };
}

// رقم تاريخ Excel إلى نص (يوم وساعة) عشان يتعامل معه نفس اللصق
function serialToText(n) {
  const d = new Date(Date.UTC(1899, 11, 30) + Math.round(n * 86400000));
  const iso = d.toISOString();
  return n % 1 ? iso.slice(0, 16).replace('T', ' ') : iso.slice(0, 10);
}

export function readCsv(text) {
  const t = String(text).replace(/^\uFEFF/, '');
  const first = t.split(/\r?\n/, 1)[0] || '';
  const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : first.includes('\t') ? '\t' : ',';
  const rows = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"' && cell === '') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

// الجدول إلى نص مثل اللصق (تاب بين الأعمدة) عشان يمر على نفس قواعد الاستيراد
export function rowsToTsv(rows) {
  return rows.map((r) => r.map((c) => { const s = String(c ?? ''); return /[\t\n"]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join('\t')).join('\n');
}

export async function readTableFile(file, sheetIndex = null) {
  const name = (file.name || '').toLowerCase();
  if (name.endsWith('.csv') || name.endsWith('.txt') || name.endsWith('.tsv')) {
    return { sheets: [], sheet: 0, rows: readCsv(await file.text()) };
  }
  if (name.endsWith('.xls') && !name.endsWith('.xlsx')) throw new Error('ملف ‎.xls القديم ما ينقرا. افتحه في Excel واحفظه ‎.xlsx أو CSV.');
  return readXlsx(await file.arrayBuffer(), sheetIndex);
}
