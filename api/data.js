// 공유 데이터 API (Vercel Blob에 JSON 한 개로 저장)
// GET  /api/data  -> { requests, holidays, plans, trash }   (휴지통에서 30일 지난 항목은 자동 삭제)
// POST /api/data {op: ...}  변경 규칙은 store-core.js 참고
//   addRequest / deleteRequest / addHoliday / deleteHoliday
//   savePlan / deletePlan / restorePlan / purgePlan / emptyTrash

const Store = require('../store-core.js');
const Auth = require('./_auth.js');

const KEY = 'taskplan-data.json';

let blobModule = null;
async function getBlob() { return blobModule || (blobModule = await import('@vercel/blob')); }

// 읽기는 CDN 캐시를 건너뛰고 원본에서 직접(+ etag), 쓰기는 etag 가 그대로일 때만(ifMatch).
// 여러 명이 동시에 저장해도 서로의 변경(체크 등)을 덮어써 사라지게 하지 않는다. 충돌하면 최신 데이터에 다시 적용한다.
async function readFresh(blob) {
  const r = await blob.get(KEY, { access: 'public', useCache: false });
  if (!r || !r.stream) return { data: Store.normalize({}), etag: null };
  let json = {};
  try { json = JSON.parse(await new Response(r.stream).text()); } catch (e) { throw new Error('data_unreadable'); }
  return { data: Store.normalize(json), etag: r.blob.etag };
}

function isConflict(e) {
  const n = e && (e.name || (e.constructor && e.constructor.name)) || '';
  return /PreconditionFailed/i.test(n) || /precondition|already exists/i.test(String(e && e.message || ''));
}

// fn(data) -> { write:boolean, result:any }  (write=false 이면 저장하지 않음)
async function update(blob, fn) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const cur = await readFresh(blob);
    const out = fn(cur.data);
    if (!out.write) return { data: cur.data, result: out.result };
    try {
      const opts = { access: 'public', addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 60 };
      if (cur.etag) opts.ifMatch = cur.etag; else opts.allowOverwrite = false;
      await blob.put(KEY, JSON.stringify(cur.data), opts);
      return { data: cur.data, result: out.result };
    } catch (e) {
      if (!isConflict(e) || attempt === 7) throw e;
      await new Promise(function (ok) { setTimeout(ok, 40 + Math.random() * 120 * (attempt + 1)); });
    }
  }
}

module.exports = handler;
module.exports._setBlob = function (b) { blobModule = b; };
async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return res.status(503).json({ error: 'storage_not_configured' });
  }
  try {
    if (!(await Auth.requireUser(req, res))) return;
    const blob = await getBlob();

    if (req.method === 'GET') {
      const cur = await readFresh(blob);
      if (Store.purgeExpired(cur.data, Date.now())) {
        const u = await update(blob, function (d) { return { write: Store.purgeExpired(d, Date.now()), result: null }; });
        return res.status(200).json(u.data);
      }
      return res.status(200).json(cur.data);
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const u = await update(blob, function (d) {
      Store.purgeExpired(d, Date.now());
      const r = Store.applyOp(d, body, Date.now());
      return { write: !r.error, result: r };
    });
    const r = u.result;
    if (r.error) return res.status(r.status || 400).json({ error: r.error });
    return res.status(200).json(Object.assign({}, u.data, { savedId: r.savedId || '', notice: r.notice || '' }));
  } catch (e) {
    return res.status(500).json({ error: 'server_error', message: String(e && e.message || e) });
  }
};
