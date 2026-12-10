// 구글 로그인
// GET  /api/auth                  -> { enabled, clientId, signedIn, email, role }
// POST /api/auth {credential}     -> 구글 ID 토큰 확인 후 초대된 계정이면 로그인 쿠키 발급
// POST /api/auth {op:'logout'}    -> 로그아웃
const A = require('./_auth.js');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (!A.enabled()) return res.status(200).json({ enabled: false });
    const clientId = process.env.GOOGLE_CLIENT_ID || '';
    const firebase = A.firebaseOn() ? {
      apiKey: process.env.FIREBASE_API_KEY,
      authDomain: process.env.FIREBASE_AUTH_DOMAIN || process.env.FIREBASE_PROJECT_ID + '.firebaseapp.com',
      projectId: process.env.FIREBASE_PROJECT_ID,
    } : null;

    if (req.method === 'GET') {
      const a = await A.authorize(req);
      if (a.ok) return res.status(200).json({ enabled: true, clientId, firebase, signedIn: true, email: a.email, role: a.role });
      return res.status(200).json({ enabled: true, clientId, firebase, signedIn: false, reason: a.error, email: a.email || '' });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};

    if (body.op === 'logout') { A.clearSession(res); return res.status(200).json({ ok: true }); }

    if (body.idToken) {
      if (!A.firebaseOn()) return res.status(400).json({ error: 'bad_credential' });
      const fe = await A.verifyFirebaseToken(body.idToken);
      if (!fe) return res.status(401).json({ error: 'invalid_token' });
      const frole = await A.roleOf(fe);
      if (!frole) return res.status(403).json({ error: 'not_invited', email: fe });
      A.setSession(res, fe);
      return res.status(200).json({ ok: true, email: fe, role: frole });
    }
    if (!clientId) return res.status(400).json({ error: 'bad_credential' });
    const cred = String(body.credential || '');
    if (!cred || cred.length > 4000) return res.status(400).json({ error: 'bad_credential' });
    const r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(cred));
    if (!r.ok) return res.status(401).json({ error: 'invalid_token' });
    const t = await r.json();
    const okIss = t.iss === 'accounts.google.com' || t.iss === 'https://accounts.google.com';
    if (t.aud !== clientId || !okIss || String(t.email_verified) !== 'true' || !(Number(t.exp) * 1000 > Date.now())) {
      return res.status(401).json({ error: 'invalid_token' });
    }
    const email = A.normEmail(t.email);
    const role = await A.roleOf(email);
    if (!role) return res.status(403).json({ error: 'not_invited', email });
    A.setSession(res, email);
    return res.status(200).json({ ok: true, email, role });
  } catch (e) {
    return res.status(500).json({ error: 'server_error', message: String(e && e.message || e) });
  }
};
