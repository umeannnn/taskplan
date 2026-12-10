// 초대 목록 관리 (관리자만)
// GET  /api/members                        -> { admins, members }
// POST /api/members {op:'add', email}      -> 초대
// POST /api/members {op:'remove', email}   -> 초대 취소
const A = require('./_auth.js');
const EMAIL_RE = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/;

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const me = await A.requireUser(req, res);
    if (!me) return;
    if (me.role !== 'admin') return res.status(403).json({ error: 'admin_only' });
    if (!A.enabled()) return res.status(409).json({ error: 'auth_not_enabled' });

    if (req.method === 'GET') {
      return res.status(200).json({ admins: A.admins(), members: await A.loadMembers(true) });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const email = A.normEmail(body.email);
    let list = await A.loadMembers(true);
    if (body.op === 'add') {
      if (!EMAIL_RE.test(email) || email.length > 120) return res.status(400).json({ error: 'bad_email' });
      if (!list.some((m) => m.email === email) && !A.admins().includes(email)) list = list.concat([{ email, addedAt: new Date().toISOString(), addedBy: me.email }]);
    } else if (body.op === 'remove') {
      list = list.filter((m) => m.email !== email);
    } else return res.status(400).json({ error: 'bad_op' });
    await A.saveMembers(list);
    return res.status(200).json({ admins: A.admins(), members: list });
  } catch (e) {
    return res.status(500).json({ error: 'server_error', message: String(e && e.message || e) });
  }
};
