// 공유 데이터 API (Vercel Blob에 JSON 한 개로 저장)
// GET  /api/data  -> { requests, holidays, plans, trash }   (휴지통에서 30일 지난 항목은 자동 삭제)
// POST /api/data {op: ...}  변경 규칙은 store-core.js 참고
//   addRequest / deleteRequest / addHoliday / deleteHoliday
//   savePlan / deletePlan / restorePlan / purgePlan / emptyTrash

const Store = require('../store-core.js');
const Auth = require('./_auth.js');

const KEY = 'taskplan-data.json';

// 같은 서버 인스턴스에서는 파일 주소를 기억해 두어 목록 조회(list) 한 번을 줄인다
let cachedUrl = null;
let blobModule = null;
async function getBlob() { return blobModule || (blobModule = await import('@vercel/blob')); }

async function load(blob) {
  if (cachedUrl) {
    const res = await fetch(cachedUrl + '?t=' + Date.now(), { cache: 'no-store' });
    if (res.ok) return Store.normalize(await res.json());
    cachedUrl = null;
  }
  const { blobs } = await blob.list({ prefix: KEY, limit: 1 });
  if (!blobs.length) return Store.normalize({});
  cachedUrl = blobs[0].url;
  const res = await fetch(cachedUrl + '?t=' + Date.now(), { cache: 'no-store' });
  if (!res.ok) return Store.normalize({});
  return Store.normalize(await res.json());
}

async function save(blob, data) {
  const out = await blob.put(KEY, JSON.stringify(data), {
    access: 'public',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json',
    cacheControlMaxAge: 0,
  });
  if (out && out.url) cachedUrl = out.url;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return res.status(503).json({ error: 'storage_not_configured' });
  }
  try {
    if (!(await Auth.requireUser(req, res))) return;
    const blob = await getBlob();
    const data = await load(blob);
    const purged = Store.purgeExpired(data, Date.now());

    if (req.method === 'GET') {
      if (purged) await save(blob, data);
      return res.status(200).json(data);
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const r = Store.applyOp(data, body, Date.now());
    if (r.error) return res.status(r.status || 400).json({ error: r.error });
    await save(blob, data);
    return res.status(200).json(Object.assign({}, data, { savedId: r.savedId || '', notice: r.notice || '' }));
  } catch (e) {
    return res.status(500).json({ error: 'server_error', message: String(e && e.message || e) });
  }
};
