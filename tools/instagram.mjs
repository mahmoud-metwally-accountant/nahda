// يسحب أحدث منشورات حساب المدرسة على إنستجرام إلى قسم «آخر الأخبار».
// التشغيل: node tools/instagram.mjs   (Node 20 أو أحدث، دون مكتبات)
// IG_TOKEN: رمز الربط الأول. TOKEN_KEY: كلمة سر تُشفّر بها النسخة المجدَّدة منه.
// HASHTAG (اختياري): لا يُنشر إلا ما يحمل هذا الوسم، مثل موقع_النهضة
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
const root = path.resolve(process.env.SITE_DIR || path.join(import.meta.dirname, '..'));
const API = process.env.IG_BASE || 'https://graph.instagram.com', KEEP = 6;
const news = path.join(root, 'live/news.json'), dir = path.join(root, 'img/ig'), store = path.join(root, 'tools/token.enc');
const { IG_TOKEN, TOKEN_KEY, HASHTAG } = process.env;
if (!IG_TOKEN || !TOKEN_KEY) { console.log('لم يُربط الحساب بعد.'); process.exit(0) }
const day = 864e5, hash = crypto.createHash('sha256').update(IG_TOKEN).digest('hex');
const seal = o => { const s = crypto.randomBytes(16), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', crypto.scryptSync(TOKEN_KEY, s, 32), iv);
  const d = Buffer.concat([c.update(JSON.stringify(o)), c.final()]); return Buffer.concat([s, iv, c.getAuthTag(), d]).toString('base64') };
const open = t => { const b = Buffer.from(t, 'base64'), c = crypto.createDecipheriv('aes-256-gcm', crypto.scryptSync(TOKEN_KEY, b.subarray(0, 16), 32), b.subarray(16, 28));
  c.setAuthTag(b.subarray(28, 44)); return JSON.parse(c.update(b.subarray(44)) + c.final('utf8')) };
// لا يظهر الرمز في أي رسالة خطأ
const get = async (p, q) => { let r; try { r = await fetch(`${API}/${p}?${new URLSearchParams(q)}`, { signal: AbortSignal.timeout(20000) }) } catch { throw Error(`تعذّر الاتصال بإنستجرام (${p})`) }
  const j = await r.json().catch(() => ({})); if (!r.ok || j.error) throw Error(`رفض إنستجرام الطلب (${p}): ${r.status} ${j.error?.code ?? ''}`); return j };
const words = c => { const L = (c || '').split('\n').map(l => l.replace(/[#@][\p{L}\p{N}_.]+/gu, '').replace(/\s+/g, ' ').trim()).filter(l => /\p{L}/u.test(l));
  const cut = (s, n) => s.length <= n ? s : s.slice(0, s.lastIndexOf(' ', n) > n / 2 ? s.lastIndexOf(' ', n) : n) + '…';
  return [cut(L[0] || 'جديد المدرسة', 60), cut(L.slice(1).join(' '), 110)] };
const tagged = c => !HASHTAG || (c || '').match(/#[\p{L}\p{N}_]+/gu)?.includes('#' + HASHTAG.replace(/^#/, ''));
try {
  let t = { token: IG_TOKEN, at: 0, from: hash };
  if (fs.existsSync(store)) try { const o = open(fs.readFileSync(store, 'utf8')); if (o.from === hash) t = o } catch { console.log('تعذّرت قراءة الرمز المحفوظ، وسيُستخدم الرمز الأول.') }
  if (!t.at) { t.at = Date.now(); fs.writeFileSync(store, seal(t)) }
  else if (Date.now() - t.at > 7 * day) try { const r = await get('refresh_access_token', { grant_type: 'ig_refresh_token', access_token: t.token });
    t = { token: r.access_token, at: Date.now(), from: hash }; fs.writeFileSync(store, seal(t)) } catch (e) { console.log('لم يتجدد الرمز: ' + e.message); if (Date.now() - t.at > 40 * day) process.exitCode = 1 }
  const m = await get('v27.0/me/media', { fields: 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp', limit: 30, access_token: t.token });
  if (!Array.isArray(m.data)) throw Error('رد غير متوقع من إنستجرام');
  const pick = m.data.filter(x => tagged(x.caption) && /^https:\/\/www\.instagram\.com\//.test(x.permalink || '')).slice(0, KEEP), out = [];
  fs.mkdirSync(dir, { recursive: true });
  for (const x of pick) { const f = `img/ig/${String(x.id).replace(/\D/g, '')}.jpg`, p = path.join(root, f), src = x.media_type === 'VIDEO' ? x.thumbnail_url : x.media_url;
    if (!fs.existsSync(p)) { if (!src) continue; const r = await fetch(src, { signal: AbortSignal.timeout(30000) }).catch(() => null);
      if (!r?.ok || !/^image\//.test(r.headers.get('content-type') || '')) { console.log('تُرك منشور لتعذّر صورته'); continue } fs.writeFileSync(p, Buffer.from(await r.arrayBuffer())) }
    const [h, s] = words(x.caption); out.push({ d: new Date(x.timestamp).toISOString(), h, p: s, i: f, u: x.permalink }) }
  const s = JSON.stringify(out, null, 1), old = fs.existsSync(news) ? fs.readFileSync(news, 'utf8') : '';
  if (pick.length && !out.length) throw Error('لم تصل أي صورة، وبقيت الأخبار السابقة');
  if (s !== old) fs.writeFileSync(news, s);
  for (const f of fs.readdirSync(dir)) if (/^\d+\.jpg$/.test(f) && !out.some(o => o.i.endsWith('/' + f))) fs.unlinkSync(path.join(dir, f));
  console.log(s === old ? 'لا جديد' : `نُشر ${out.length}`);
} catch (e) { console.error(e.message); process.exit(1) }
