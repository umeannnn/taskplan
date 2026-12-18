// 공유 데이터 API (Vercel Blob에 JSON 한 개로 저장)
// GET  /api/data  -> { requests, holidays, plans, trash }   (휴지통에서 30일 지난 항목은 자동 삭제)
// POST /api/data {op: ...}  변경 규칙은 store-core.js 참고
//   addRequest / deleteRequest / addHoliday / deleteHoliday
//   savePlan / deletePlan / restorePlan / purgePlan / emptyTrash

const Store = require('../store-core.js');
const Auth = require('./_auth.js');
let waitUntil = null;
try { waitUntil = require('@vercel/functions').waitUntil; } catch (e) { /* 로컬 테스트 등 */ }

const DATA_KEY = 'taskplan-data.json';
const KEY = DATA_KEY;

let blobModule = null;
async function getBlob() { return blobModule || (blobModule = await import('@vercel/blob')); }

// 읽기는 CDN 캐시를 건너뛰고 원본에서 직접(+ etag), 쓰기는 etag 가 그대로일 때만(ifMatch).
// 여러 명이 동시에 저장해도 서로의 변경(체크 등)을 덮어써 사라지게 하지 않는다. 충돌하면 최신 데이터에 다시 적용한다.
function isNotFound(e) {
  const n = e && (e.name || (e.constructor && e.constructor.name)) || '';
  return /NotFound/i.test(n) || /not found|does not exist/i.test(String(e && e.message || ''));
}
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

// 원본에서 직접 읽기 (CDN 캐시 건너뜀)
async function readOnly(blob, KEY) {
  try {
    const r = await blob.get(KEY, { access: 'public', useCache: false });
    if (!r || !r.stream) return { data: Store.normalize({}) };
    return { data: Store.normalize(JSON.parse(await new Response(r.stream).text())) };
  } catch (e) { if (isNotFound(e)) return { data: Store.normalize({}) }; throw e; }
}

// 저장 규칙
//  - 조건부 쓰기(ifMatch)는 쓰면 몇 초 동안 예전 내용이 읽히는 문제가 있어 쓰지 않는다. (실측: 최대 15초 이상)
//  - 대신 일반 덮어쓰기 후 파일 버전(head)이 방금 쓴 것과 같은지 확인한다. 다르면 그 사이 다른 저장이 끼어든 것이므로
//    최신 내용 위에 같은 변경을 다시 적용한다. 같은 변경이 두 번 들어가지 않도록 요청 번호(opId)를 기록해 둔다.
//  - 같은 서버 인스턴스에서 동시에 들어온 저장은 한 줄로 세워서 처리한다.
let chain = Promise.resolve();
let writeSeq = 0; // 이 인스턴스에서 일어난 저장 순번 (뒤에 다른 저장이 이어졌으면 확인을 건너뛴다)
function update(blob, fn, KEY, opts) {
  const run = process.env.TASKPLAN_NO_MUTEX ? doUpdate(blob, fn, KEY, opts) : chain.then(() => doUpdate(blob, fn, KEY, opts));
  chain = run.then(() => {}, () => {});
  return run;
}
async function doUpdate(blob, fn, KEY, opts) {
  let last = null;
  for (let attempt = 0; attempt < 6; attempt++) {
    const cur = await readOnly(blob, KEY);
    const out = fn(cur.data);
    last = { data: cur.data, result: out.result };
    if (!out.write) return last;
    const mySeq = ++writeSeq;
    const put = await blob.put(KEY, JSON.stringify(cur.data), { access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json', cacheControlMaxAge: 60 });
    const verify = async () => {
      let h = null;
      try { h = await blob.head(KEY); } catch (e) { /* 확인 못 하면 저장된 것으로 본다 */ }
      return !h || !put || h.etag === put.etag;
    };
    if (opts && opts.defer && attempt === 0) {
      // 응답을 먼저 보내고 확인은 뒤에서: 다른 저장과 겹쳤다면 최신 내용 위에 같은 변경을 다시 적용한다 (opId 로 중복 방지)
      opts.defer((async () => {
        if (!process.env.TASKPLAN_NO_MUTEX && mySeq !== writeSeq) return; // 곧바로 이어진 저장이 최신 내용을 읽고 쓰므로 확인 불필요
        if (!(await verify())) await doUpdate(blob, fn, KEY, null);
      })().catch(() => {}));
      return last;
    }
    if (await verify()) return last;
    await sleep(30 + Math.random() * 150 * (attempt + 1));
  }
  return last;
}

module.exports = handler;
module.exports._setBlob = function (b) { blobModule = b; };
module.exports._internals = { readOnly, update, getBlob };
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
        const g1 = Object.assign({}, u.data); delete g1.applied; return res.status(200).json(g1);
      }
      const g2 = Object.assign({}, cur.data); delete g2.applied;
      return res.status(200).json(g2);
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const opId = typeof body.opId === 'string' ? body.opId.slice(0, 40) : '';
    const u = await update(blob, function (d) {
      const done = opId ? d.applied.filter(function (x) { return x.id === opId; })[0] : null;
      if (done) return { write: false, result: { savedId: done.sid, notice: done.nt } }; // 이미 반영된 요청
      Store.purgeExpired(d, Date.now());
      const r = Store.applyOp(d, body, Date.now());
      if (!r.error && opId) { d.applied.push({ id: opId, sid: r.savedId || '', nt: r.notice || '' }); d.applied = d.applied.slice(-60); }
      return { write: !r.error, result: r };
    }, DATA_KEY, { defer: waitUntil ? function (pr) { waitUntil(pr); } : null });
    const r = u.result;
    if (r.error) return res.status(r.status || 400).json({ error: r.error });
    const outData = Object.assign({}, u.data, { savedId: r.savedId || '', notice: r.notice || '' }); delete outData.applied;
    return res.status(200).json(outData);
  } catch (e) {
    return res.status(500).json({ error: 'server_error', message: String(e && e.message || e) });
  }
};
