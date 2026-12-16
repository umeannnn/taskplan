// 임시 점검용 (확인 후 삭제)
const D = require('./data.js');
const TOKEN = 'dx7Qm2vK9aLp4RtY';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
module.exports = async function (req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.query.k !== TOKEN) return res.status(404).end();
  const blob = await D._internals.getBlob();
  const out = { round: [], fmt: null, newName: [], list: [] };
  const base = 'taskplan-selftest-' + Date.now();
  const text = async (r) => new Response(r.stream).text();
  try {
    // 1) 덮어쓰기 후 읽기가 최신이 되기까지 걸리는 시간, etag 표기 비교
    const KEY = base + '.json';
    await blob.put(KEY, JSON.stringify({ n: 0 }), { access: 'public', addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 60 });
    for (let i = 1; i <= 4; i++) {
      const t0 = Date.now();
      const p = await blob.put(KEY, JSON.stringify({ n: i }), { access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json', cacheControlMaxAge: 60 });
      const putMs = Date.now() - t0; let fresh = -1, tries = 0, last = null;
      while (Date.now() - t0 < 20000) {
        tries++;
        const [h, g] = await Promise.all([blob.head(KEY), blob.get(KEY, { access: 'public', useCache: false })]);
        const j = JSON.parse(await text(g)); last = { n: j.n, headEtag: h.etag, getEtag: g.blob.etag, putEtag: p.etag };
        if (j.n === i) { fresh = Date.now() - t0; break; }
        await sleep(250);
      }
      out.round.push({ i, putMs, freshAfterMs: fresh, tries, last });
    }
    // 2) 새 이름으로 쓰고 바로 읽기 / 목록 조회
    for (let i = 0; i < 4; i++) {
      const name = base + '-new' + i + '.json'; const t0 = Date.now();
      await blob.put(name, JSON.stringify({ i }), { access: 'public', addRandomSuffix: false, contentType: 'application/json' });
      const putMs = Date.now() - t0; let ok = false, err = '';
      try { const g = await blob.get(name, { access: 'public' }); ok = !!g && JSON.parse(await text(g)).i === i; } catch (e) { err = String(e.message || e); }
      const l0 = Date.now(); const l = await blob.list({ prefix: base + '-new' }); const listMs = Date.now() - l0;
      out.newName.push({ i, putMs, readOk: ok, err, listed: l.blobs.length, listMs });
    }
    // 정리
    const all = await blob.list({ prefix: base });
    await blob.del(all.blobs.map((b) => b.url));
  } catch (e) { out.error = String(e && e.message || e); }
  res.status(200).json(out);
};
