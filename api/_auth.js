// 로그인(구글) 공용 도우미. 파일 이름이 _ 로 시작해서 API 주소로는 노출되지 않는다.
// 사용 조건: Vercel 환경변수 GOOGLE_CLIENT_ID 가 있으면 로그인 필수, 없으면 기존처럼 열림.
const crypto = require('crypto');

const COOKIE = 'tp_session';
const SESSION_DAYS = 30;
const AUTH_KEY = 'taskplan-auth.json';
const MEMBER_CACHE_MS = 60 * 1000;

let blobModule = null;
async function getBlob() { return blobModule || (blobModule = await import('@vercel/blob')); }

const firebaseOn = () => !!(process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_API_KEY);
const enabled = () => !!process.env.GOOGLE_CLIENT_ID || firebaseOn();
const admins = () => (process.env.ADMIN_EMAILS || 'youmeangg@gmail.com').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const normEmail = (s) => String(s || '').trim().toLowerCase();
// 세션 서명 키: 서버에만 있는 저장소 토큰에서 파생 (별도 비밀값을 만들지 않아도 됨)
const secret = () => crypto.createHmac('sha256', process.env.BLOB_READ_WRITE_TOKEN || 'none').update('taskplan-session-v1').digest();

function sign(email) {
  const p = Buffer.from(JSON.stringify({ e: email, x: Date.now() + SESSION_DAYS * 864e5 })).toString('base64url');
  return p + '.' + crypto.createHmac('sha256', secret()).update(p).digest('base64url');
}
function verify(token) {
  const [p, sig] = String(token || '').split('.');
  if (!p || !sig) return null;
  const good = crypto.createHmac('sha256', secret()).update(p).digest('base64url');
  const a = Buffer.from(sig), b = Buffer.from(good);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const d = JSON.parse(Buffer.from(p, 'base64url').toString());
    return d.x > Date.now() ? normEmail(d.e) : null;
  } catch (e) { return null; }
}
function cookieOf(req, name) {
  const m = String(req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(name + '='));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : '';
}
function setSession(res, email) {
  res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(sign(email))}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`);
}
function clearSession(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
}

// 초대 목록 (Blob 파일). 인스턴스 메모리에 잠깐 캐시한다.
let cache = { at: 0, list: null, url: null };
async function loadMembers(force) {
  if (!force && cache.list && Date.now() - cache.at < MEMBER_CACHE_MS) return cache.list;
  const blob = await getBlob();
  let list = [];
  try {
    if (!cache.url) {
      const { blobs } = await blob.list({ prefix: AUTH_KEY, limit: 1 });
      if (blobs.length) cache.url = blobs[0].url;
    }
    if (cache.url) {
      const r = await fetch(cache.url + '?t=' + Date.now(), { cache: 'no-store' });
      if (r.ok) list = ((await r.json()).members || []).map((m) => ({ email: normEmail(m.email), addedAt: m.addedAt, addedBy: m.addedBy }));
    }
  } catch (e) { if (cache.list) return cache.list; throw e; }
  cache = { at: Date.now(), list, url: cache.url };
  return list;
}
async function saveMembers(list) {
  const blob = await getBlob();
  const out = await blob.put(AUTH_KEY, JSON.stringify({ members: list }), {
    access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json', cacheControlMaxAge: 0,
  });
  cache = { at: Date.now(), list, url: out.url };
}

async function roleOf(email) {
  if (admins().includes(email)) return 'admin';
  const list = await loadMembers(false);
  return list.some((m) => m.email === email) ? 'member' : null;
}

// 요청자 확인. { ok, email, role } 또는 { ok:false, status, error }
async function authorize(req) {
  if (!enabled()) return { ok: true, email: '', role: 'admin', open: true };
  if (!process.env.BLOB_READ_WRITE_TOKEN) return { ok: false, status: 503, error: 'storage_not_configured' };
  const email = verify(cookieOf(req, COOKIE));
  if (!email) return { ok: false, status: 401, error: 'unauthorized' };
  const role = await roleOf(email);
  if (!role) return { ok: false, status: 403, error: 'not_invited', email };
  return { ok: true, email, role };
}
async function requireUser(req, res) {
  const a = await authorize(req);
  if (!a.ok) { res.status(a.status).json({ error: a.error, email: a.email }); return null; }
  return a;
}

// Firebase 로그인 ID 토큰 검증 (공개키로 서명 확인 — 별도 라이브러리 없이)
let certCache = { at: 0, certs: null };
async function firebaseCerts() {
  if (certCache.certs && Date.now() - certCache.at < 3600e3) return certCache.certs;
  const r = await fetch('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');
  if (!r.ok) throw new Error('certs_unavailable');
  certCache = { at: Date.now(), certs: await r.json() };
  return certCache.certs;
}
async function verifyFirebaseToken(idToken) {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
    if (header.alg !== 'RS256') return null;
    const pem = (await firebaseCerts())[header.kid];
    if (!pem) return null;
    const ok = crypto.createVerify('RSA-SHA256').update(parts[0] + '.' + parts[1]).verify(pem, Buffer.from(parts[2], 'base64url'));
    if (!ok) return null;
    const now = Date.now() / 1000;
    if (payload.aud !== projectId || payload.iss !== 'https://securetoken.google.com/' + projectId) return null;
    if (!(payload.exp > now) || !(payload.iat <= now + 300) || !payload.sub) return null;
    if (!payload.email || payload.email_verified !== true) return null;
    return normEmail(payload.email);
  } catch (e) { return null; }
}

module.exports = { firebaseOn, verifyFirebaseToken, enabled, admins, normEmail, setSession, clearSession, loadMembers, saveMembers, roleOf, authorize, requireUser, sign, verify };
