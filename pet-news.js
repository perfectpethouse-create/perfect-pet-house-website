// ═══════════════════════════════════════════════════════════════
// pet-news.js — ตัวหาข่าวและบทความให้ "สตูดิโอคอนเทนต์" ในแอปหลังร้าน
//   เบราว์เซอร์เปิดอ่านเว็บอื่นตรง ๆ ไม่ได้ เซิร์ฟเวอร์นี้จึงไปอ่านแทน แล้วส่งเฉพาะหัวข้อ+ลิงก์กลับไป
//   GET /api/pet-news?kind=news&q=คำค้น        → { items: [{ t, url, org, d, th, sum }], failed: [ชื่อเว็บ] }
//   GET /api/pet-news?kind=vet&q=heat,stroke    → เหมือนกัน (คำค้นภาษาอังกฤษ คั่นด้วยจุลภาค)
//   GET /api/pet-news/read?u=ลิงก์              → { url, org, html } (ตัดสคริปต์ออกแล้ว แอปเป็นคนแกะเนื้อหา)
//   อ่านได้เฉพาะเว็บในรายการ HOSTS เท่านั้น · จำผลไว้ 1 ชั่วโมง ไม่ยิงเว็บเขาถี่ · ไม่เก็บเนื้อหาลงดิสก์
//   เพิ่มเว็บใหม่: ดู robots.txt ของเว็บนั้นก่อน ว่าอนุญาตให้โปรแกรมอ่าน
// ═══════════════════════════════════════════════════════════════
const APP = 'https://perfectpethouse-create.github.io';
const UA = 'Mozilla/5.0 (compatible; PetNewsReader/1.0)';
const HOUR = 3600e3, MAX_BYTES = 3e6;

const HOSTS = {
  'www.dogilike.com': 'Dogilike', 'pets.baanlaesuan.com': 'บ้านและสวน Pets', 'www.readhowl.com': 'Howl', 'pet.kapook.com': 'Kapook Pet',
  'www.sciencedaily.com': 'ScienceDaily', 'www.aspca.org': 'ASPCA', 'www.dvm360.com': 'dvm360', 'moderncat.com': 'Modern Cat',
  'vcahospitals.com': 'VCA Animal Hospitals', 'www.vet.cornell.edu': 'Cornell University College of Veterinary Medicine',
};
const CORNELL = 'https://www.vet.cornell.edu/departments-centers-and-institutes/';

// ── อ่านหน้าเว็บ ──
function allowed(u) {
  try { const x = new URL(u); return x.protocol === 'https:' && !x.port && !x.username && Object.hasOwn(HOSTS, x.hostname) ? x : null; } catch { return null; }
}
async function get(url) {
  const signal = AbortSignal.timeout(12e3);
  for (let hop = 0, u = allowed(url); u && hop < 4; hop++) {
    const r = await fetch(u, { redirect: 'manual', signal, headers: { 'User-Agent': UA, 'Accept-Language': 'th,en;q=0.8' } });
    if (r.status >= 300 && r.status < 400) { u = allowed(new URL(r.headers.get('location') || '', u)); continue; } // เด้งออกนอกรายการ = หยุด
    if (!r.ok) throw new Error(`${u.hostname} ตอบ ${r.status}`);
    const buf = []; let n = 0;
    for await (const c of r.body) { n += c.length; if (n > MAX_BYTES) throw new Error('หน้าใหญ่เกินไป'); buf.push(c); }
    const raw = Buffer.concat(buf), type = r.headers.get('content-type') || '';
    const thai = /tis-620|windows-874/i.test(type + raw.subarray(0, 2000).toString('latin1'));
    return { url: u.href, text: new TextDecoder(thai ? 'windows-874' : 'utf-8').decode(raw) };
  }
  throw new Error('เปิดลิงก์นี้ไม่ได้');
}

const memo = new Map();
function cached(key, make) {
  const hit = memo.get(key); if (hit && hit.exp > Date.now()) return hit.p;
  if (memo.size > 150) memo.delete(memo.keys().next().value);
  const p = make(); memo.set(key, { p, exp: Date.now() + HOUR });
  p.catch(() => { if (memo.get(key)?.p === p) memo.delete(key); });
  return p;
}

// ── แปลงเป็นหัวข้อ ──
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”' };
const code = (n) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '');
const decode = (s) => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (m, d, h, w) => (d ? code(+d) : h ? code(parseInt(h, 16)) : ENT[w.toLowerCase()] ?? m));
const plain = (s) => decode(decode((s || '').replace(/<!\[CDATA\[|\]\]>/g, '')).replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const day = (s) => { const d = new Date(s || NaN); return isNaN(d) ? '' : d.toISOString().slice(0, 10); };
function item(t, url, d, sum = '') {
  const u = allowed(url); t = plain(t);
  return u && t.length > 7 ? { t: t.slice(0, 200), url: u.href, org: HOSTS[u.hostname], d: day(d), th: /[ก-๙]/.test(t), sum: plain(sum).slice(0, 220) } : null;
}
const tag = (s, k) => s.match(new RegExp(`<${k}(?:\\s[^>]*)?>([\\s\\S]*?)</${k}>`, 'i'))?.[1] || '';
const rss = (url) => async () => (await get(url)).text.split(/<item[\s>]/i).slice(1).map((x) => item(tag(x, 'title'), plain(tag(x, 'link')), tag(x, 'pubDate'), tag(x, 'description')));
// ลิงก์ในหน้ารวม: pick(แท็ก <a …>, ข้อความข้างใน) → หัวข้อ
const links = (url, re, pick) => async () => [...(await get(url)).text.matchAll(/<a\s([^>]*)>([\s\S]*?)<\/a>/gi)].map(([, a, inner]) => {
  const href = decode(a.match(/href="([^"]+)"/i)?.[1] || ''); return re.test(href) ? item(pick(a, inner), new URL(href, url).href) : null;
});
// หมวดหมา/แมวของ ScienceDaily มีเรื่องสัตว์อื่นปนเยอะ → เอาเฉพาะที่พูดถึงหมาแมวจริง
const science = (k) => async () => (await rss(`https://www.sciencedaily.com/rss/plants_animals/${k}.xml`)()).filter((x) => x && /\b(dogs?|cats?|pupp(y|ies)|kittens?|canines?|felines?|pets?)\b/i.test(x.t + ' ' + x.sum));
const byTitle = (a, inner) => a.match(/title="([^"]+)"/i)?.[1] || inner;
const wpSearch = (host, q) => rss(`https://${host}/?s=${encodeURIComponent(q)}&feed=rss2`);

const DOGI = 'https://www.dogilike.com/content/', DOGI_RE = /\/content\/(?:dailydog|caring|tip)\/\d+\//;
const NEWS = {
  Dogilike: async () => (await Promise.all(['dailydog/', 'caring/', 'tip/'].map((p) => links(DOGI + p, DOGI_RE, byTitle)()))).flat(),
  'บ้านและสวน Pets': rss('https://pets.baanlaesuan.com/feed'),
  Howl: rss('https://www.readhowl.com/feed/'),
  'Kapook Pet': links('https://pet.kapook.com/news', /pet\.kapook\.com\/view/, (a, inner) => tag(inner, 'h3') || tag(inner, 'h2')),
  'ScienceDaily (หมา)': science('dogs'),
  'ScienceDaily (แมว)': science('cats'),
  ASPCA: rss('https://www.aspca.org/rss.xml'),
  dvm360: rss('https://www.dvm360.com/rss'),
  'Modern Cat': rss('https://moderncat.com/feed/'),
};
const VET = {
  'VCA Animal Hospitals': async () => [...(await get('https://vcahospitals.com/-/sitemap/sitemap-kyp.xml')).text.matchAll(/<loc>([^<]*\/know-your-pet\/([a-z\d-]+))<\/loc>/g)]
    .filter(([, , s]) => /(^|-)(dogs?|cats?|pupp(y|ies)|kittens?|pets?|canine|feline)(-|$)/.test(s))
    .map(([, u, s]) => item(s[0].toUpperCase() + s.slice(1).replace(/-/g, ' '), u)),
  'Cornell (แมว)': links(CORNELL + 'cornell-feline-health-center/health-information/feline-health-topics', /feline-health-center\/health-information\/(?!feline-health-topics$)[\w-]+(\/[\w-]+)?$/, (a, i) => i),
  'Cornell (หมา)': links(CORNELL + 'riney-canine-health-center/canine-health-topics', /canine-health-(?:information|topics)\/[\w-]+$/, (a, i) => i),
};

async function collect(sources) {
  const names = Object.keys(sources), failed = [];
  const got = await Promise.allSettled(names.map((n) => cached(n, sources[n])));
  const seen = new Set(), lists = got.map((r, i) => {
    if (r.status === 'rejected') { console.error('pet-news', names[i], r.reason?.message); failed.push(names[i]); return []; }
    return r.value.filter((x) => x && !seen.has(x.url) && seen.add(x.url));
  });
  return { lists, failed };
}
// สลับเรียงทีละเว็บ ไม่ให้เว็บที่มีหัวข้อเยอะกลบเว็บอื่น
const weave = (lists, each) => { const o = []; for (let i = 0; i < each; i++) for (const l of lists) if (l[i]) o.push(l[i]); return o; };
const shuffle = (l) => { l = [...l]; for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; };

async function news(q) {
  const find = q ? Object.fromEntries(['www.readhowl.com', 'pets.baanlaesuan.com'].map((h) => [`ค้น|${h}|${q}`, wpSearch(h, q)])) : {};
  const { lists, failed } = await collect({ ...find, ...NEWS }), n = Object.keys(find).length;
  const skip = failed.map((f) => (f.startsWith('ค้น|') ? HOSTS[f.split('|')[1]] : f));
  return { items: [...weave(lists.slice(0, n), 10), ...weave(lists.slice(n), 15)], failed: [...new Set(skip)] };
}
async function vet(q) {
  const { lists, failed } = await collect(VET), terms = q.toLowerCase().split(',').map((x) => x.trim()).filter((x) => x.length > 2).slice(0, 8);
  if (!terms.length) return { items: weave(lists.map(shuffle), 40), failed };
  const hit = lists.flat().map((x) => ({ x, n: terms.filter((w) => (' ' + x.t.toLowerCase()).includes(' ' + w)).length })).filter((r) => r.n);
  return { items: hit.sort((a, b) => b.n - a.n).slice(0, 80).map((r) => r.x), failed };
}
async function read(u) {
  const p = await get(u);
  const html = p.text.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|svg|noscript|iframe|template)\b(?![^>]*ld\+json)[\s\S]*?<\/\1\s*>/gi, '');
  return { url: p.url, org: HOSTS[new URL(p.url).hostname], html };
}

// กันยิงถี่: ทั้งเซิร์ฟเวอร์รับได้ 40 คำขอต่อนาที (ใช้กันแค่ในร้าน)
let win = 0, count = 0;
const busy = () => { const m = Math.floor(Date.now() / 60e3); if (m !== win) { win = m; count = 0; } return ++count > 40; };

module.exports = async function petNews(req, res) {
  const send = (status, body) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(body)); };
  res.setHeader('Cache-Control', 'no-store'); res.setHeader('Vary', 'Origin'); res.setHeader('X-Robots-Tag', 'noindex');
  if (req.method !== 'GET' || req.headers.origin !== APP) return send(403, { error: 'ใช้ได้เฉพาะแอปของร้าน' });
  res.setHeader('Access-Control-Allow-Origin', APP);
  if (busy()) return send(429, { error: 'เรียกถี่เกินไป รอ 1 นาทีแล้วลองใหม่' });
  try {
    const url = new URL(req.url, 'http://x'), p = url.searchParams, q = (p.get('q') || '').trim().slice(0, 80);
    if (url.pathname === '/read') {
      const u = allowed(p.get('u') || ''); if (!u) return send(400, { error: 'ลิงก์นี้ไม่อยู่ในรายการเว็บที่อ่านได้' });
      return send(200, await cached('read|' + u.href, () => read(u.href)));
    }
    if (url.pathname !== '/') return send(404, { error: 'ไม่พบ' });
    const out = await (p.get('kind') === 'vet' ? vet(q) : news(q));
    return out.items.length || !out.failed.length ? send(200, out) : send(502, { error: 'เปิดเว็บต้นทางไม่ได้เลย' });
  } catch (e) { console.error('pet-news', e.message); return send(502, { error: 'อ่านเว็บต้นทางไม่สำเร็จ' }); }
};
