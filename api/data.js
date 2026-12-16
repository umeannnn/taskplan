// 공유 데이터 API (Vercel Blob에 JSON 한 개로 저장)
// GET  /api/data  -> { requests, holidays, plans, trash }   (휴지통에서 30일 지난 항목은 자동 삭제)
// POST /api/data {op: ...}  변경 규칙은 store-core.js 참고
//   addRequest / deleteRequest / addHoliday / deleteHoliday
//   savePlan / deletePlan / restorePlan / purgePlan / emptyTrash

const Store = require('../store-core.js');
const Auth = require('./_auth.js');

const DATA_KEY = 'taskplan-data.json';
const KEY = DATA_KEY;

let blobModule = null;
async function getBlob() { return blobModule || (blobModule = await import('@vercel/blob')); }

// 읽기는 CDN 캐시를 건너뛰고 원본에서 직접(+ etag), 쓰기는 etag 가 그대로일 때만(ifMatch).
// 여러 명이 동시에 저장해도 서로의 변경(체크 등)을 덮어써 사라지게 하지 않는다. 충돌하면 최신 데이터에 다시 적용한다.
const normTag = (t) => String(t || '').replace(/^W\//, '').replace(/"/g, '');
function isNotFound(e) {
  const n = e && (e.name || (e.constructor && e.constructor.name)) || '';
  return /NotFound/i.test(n) || /not found|does not exist/i.test(String(e && e.message || ''));
}
// 쓰기 조건(ifMatch)에 쓰는 etag 는 저장 API(head)가 알려 주는 값을 쓰고, 내용은 원본에서 직접 읽는다.
// 읽는 동안 파일이 바뀌었거나(앞뒤 etag 불일치) 오래된 내용을 받았으면(내용 etag 불일치) 다시 읽는다.
async function readFresh(blob, KEY) {
  for (let i = 0; i < 10; i++) {
    // 버전 확인(head)과 내용 읽기(get, 원본 직접)를 동시에 해서 빠르게
    const [hr, r] = await Promise.all([
      blob.head(KEY).then(function (h) { return { h: h }; }, function (e) { return { e: e }; }),
      blob.get(KEY, { access: 'public', useCache: false }).then(function (x) { return { r: x }; }, function (e) { return { e: e }; }),
    ]);
    if (hr.e) { if (isNotFound(hr.e)) return { data: Store.normalize({}), etag: null }; throw hr.e; }
    if (r.e) { if (isNotFound(r.e)) return { data: Store.normalize({}), etag: null }; throw r.e; }
    if (!r.r || !r.r.stream) return { data: Store.normalize({}), etag: null };
    let json = {};
    try { json = JSON.parse(await new Response(r.r.stream).text()); } catch (e) { throw new Error('data_unreadable'); }
    const got = { data: Store.normalize(json), etag: hr.h.etag };
    if (normTag(r.r.blob && r.r.blob.etag) === normTag(hr.h.etag)) return got; // 버전 일치: 확실히 최신
    // 버전이 다름(읽는 사이 바뀜, 또는 표기 방식 차이): head → get → head 순서로 다시 읽어, 앞뒤 버전이 같으면 사용
    try {
      const a1 = await blob.head(KEY);
      const g = await blob.get(KEY, { access: 'public', useCache: false });
      if (!g || !g.stream) return { data: Store.normalize({}), etag: null };
      const j2 = JSON.parse(await new Response(g.stream).text());
      const a2 = await blob.head(KEY);
      if (a1.etag === a2.etag) return { data: Store.normalize(j2), etag: a1.etag };
    } catch (e) { if (isNotFound(e)) return { data: Store.normalize({}), etag: null }; }
    await new Promise(function (ok) { setTimeout(ok, 30 + Math.random() * 60 * (i + 1)); });
  }
  throw new Error('read_unstable');
}

async function readOnly(blob, KEY) {
  try {
    const r = await blob.get(KEY, { access: 'public', useCache: false });
    if (!r || !r.stream) return { data: Store.normalize({}) };
    return { data: Store.normalize(JSON.parse(await new Response(r.stream).text())) };
  } catch (e) { if (isNotFound(e)) return { data: Store.normalize({}) }; throw e; }
}

function isConflict(e) {
  const n = e && (e.name || (e.constructor && e.constructor.name)) || '';
  return /PreconditionFailed/i.test(n) || /precondition|already exists/i.test(String(e && e.message || ''));
}

// fn(data) -> { write:boolean, result:any }  (write=false 이면 저장하지 않음)
async function update(blob, fn, KEY) {
  for (let attempt = 0; attempt < 12; attempt++) {
    const cur = await readFresh(blob, KEY);
    const out = fn(cur.data);
    if (!out.write) return { data: cur.data, result: out.result };
    try {
      const opts = { access: 'public', addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 60 };
      if (attempt === 11) opts.allowOverwrite = true; // 계속 충돌하면 마지막 한 번은 그냥 저장
      else if (cur.etag) opts.ifMatch = cur.etag; else opts.allowOverwrite = false;
      await blob.put(KEY, JSON.stringify(cur.data), opts);
      return { data: cur.data, result: out.result };
    } catch (e) {
      if (!isConflict(e) || attempt === 11) throw e;
      await new Promise(function (ok) { setTimeout(ok, 40 + Math.random() * 120 * (attempt + 1)); });
    }
  }
}

module.exports = handler;
module.exports._setBlob = function (b) { blobModule = b; };
module.exports._internals = { readFresh, readOnly, update, getBlob };
async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return res.status(503).json({ error: 'storage_not_configured' });
  }
  try {
    if (!(await Auth.requireUser(req, res))) return;
    const blob = await getBlob();

    if (req.method === 'GET') {
      const cur = await readOnly(blob, DATA_KEY); // 읽기만 할 때는 버전 확인 없이 한 번만 읽는다
      if (Store.purgeExpired(cur.data, Date.now())) {
        const u = await update(blob, function (d) { return { write: Store.purgeExpired(d, Date.now()), result: null }; }, DATA_KEY);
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
    }, DATA_KEY);
    const r = u.result;
    if (r.error) return res.status(r.status || 400).json({ error: r.error });
    return res.status(200).json(Object.assign({}, u.data, { savedId: r.savedId || '', notice: r.notice || '' }));
  } catch (e) {
    return res.status(500).json({ error: 'server_error', message: String(e && e.message || e) });
  }
};
