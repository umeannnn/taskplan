// 공유 데이터 API (Vercel Blob에 JSON 한 개로 저장)
// GET  /api/data                      -> { requests, holidays }
// POST /api/data {op:'addRequest', request}
// POST /api/data {op:'deleteRequest', id}
// POST /api/data {op:'addHoliday', holiday:{date,label}}
// POST /api/data {op:'deleteHoliday', date}

const KEY = 'taskplan-data.json';

async function load(blob) {
  const { blobs } = await blob.list({ prefix: KEY, limit: 1 });
  if (!blobs.length) return { requests: [], holidays: [] };
  const res = await fetch(blobs[0].url + '?t=' + Date.now(), { cache: 'no-store' });
  if (!res.ok) return { requests: [], holidays: [] };
  const d = await res.json();
  return { requests: d.requests || [], holidays: d.holidays || [] };
}

async function save(blob, data) {
  await blob.put(KEY, JSON.stringify(data), {
    access: 'public',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json',
    cacheControlMaxAge: 0,
  });
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const clean = (v, n) => String(v == null ? '' : v).slice(0, n);

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return res.status(503).json({ error: 'storage_not_configured' });
  }
  try {
    const blob = await import('@vercel/blob');
    if (req.method === 'GET') {
      return res.status(200).json(await load(blob));
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const data = await load(blob);

    if (body.op === 'addRequest') {
      const r = body.request || {};
      if (!DATE_RE.test(r.date || '')) return res.status(400).json({ error: 'bad_date' });
      if (!['regular', 'urgent'].includes(r.kind)) return res.status(400).json({ error: 'bad_kind' });
      if (!['신규', '리뉴얼', '비노출'].includes(r.type)) return res.status(400).json({ error: 'bad_type' });
      const item = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        title: clean(r.title, 100),
        type: r.type,
        kind: r.kind,
        date: r.date,
        requester: clean(r.requester, 40),
        jira: clean(r.jira, 40),
        memo: clean(r.memo, 300),
        urgentReason: r.kind === 'urgent' ? clean(r.urgentReason, 300).trim() : '',
        createdAt: new Date().toISOString(),
      };
      if (!item.title) return res.status(400).json({ error: 'title_required' });
      // 긴급배포는 특수 사유(10자 이상) 없이는 등록 불가
      if (item.kind === 'urgent' && item.urgentReason.length < 10) {
        return res.status(400).json({ error: 'urgent_reason_required' });
      }
      // 정기배포일 신규+리뉴얼 합산 최대 2건 (비노출/긴급은 제외)
      if (item.kind === 'regular' && item.type !== '비노출') {
        const used = data.requests.filter((x) => x.date === item.date && x.kind === 'regular' && x.type !== '비노출').length;
        if (used >= 2) return res.status(409).json({ error: 'slot_full' });
      }
      data.requests.push(item);
    } else if (body.op === 'deleteRequest') {
      data.requests = data.requests.filter((x) => x.id !== body.id);
    } else if (body.op === 'addHoliday') {
      const h = body.holiday || {};
      if (!DATE_RE.test(h.date || '')) return res.status(400).json({ error: 'bad_date' });
      data.holidays = data.holidays.filter((x) => x.date !== h.date);
      data.holidays.push({ date: h.date, label: clean(h.label, 30) || '휴무' });
    } else if (body.op === 'deleteHoliday') {
      data.holidays = data.holidays.filter((x) => x.date !== body.date);
    } else {
      return res.status(400).json({ error: 'bad_op' });
    }
    await save(blob, data);
    return res.status(200).json(data);
  } catch (e) {
    return res.status(500).json({ error: 'server_error', message: String(e && e.message || e) });
  }
};
