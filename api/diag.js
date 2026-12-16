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
    // 2) ifMatch 로 덮어쓴 뒤 읽기
    out.cond = [];
    for (let i = 10; i < 16; i++) {
      const h0 = await blob.head(KEY); const t0 = Date.now();
      let p, err = '';
      try { p = await blob.put(KEY, JSON.stringify({ n: i }), { access: 'public', addRandomSuffix: false, ifMatch: h0.etag, contentType: 'application/json', cacheControlMaxAge: 60 }); } catch (e) { err = String(e.message || e); }
      const putMs = Date.now() - t0; let fresh = -1, tries = 0, raw = '';
      while (!err && Date.now() - t0 < 15000) {
        tries++;
        const g = await blob.get(KEY, { access: 'public', useCache: false }); raw = await text(g);
        let j = null; try { j = JSON.parse(raw); } catch (e) { j = { n: 'UNPARSEABLE:' + raw.slice(0, 40) }; }
        if (j.n === i) { fresh = Date.now() - t0; break; }
        out.cond.push({ i, sawN: j.n, afterMs: Date.now() - t0 });
        await sleep(300);
      }
      out.cond.push({ i, putMs, freshAfterMs: fresh, tries, err });
    }
    // 3) update() 과 같은 흐름(읽기→ifMatch 쓰기) 연속 실행 후 즉시 읽기
    out.flow = [];
    for (let i = 0; i < 6; i++) {
      const t0 = Date.now(); const label = 'f' + i;
      await D._internals.update(blob, (d) => { d.holidays.push({ date: '2027-01-01', label }); return { write: true }; }, KEY);
      const ms = Date.now() - t0; const r = await D._internals.readOnly(blob, KEY);
      out.flow.push({ i, ms, seen: r.data.holidays.some((h) => h.label === label), count: r.data.holidays.length });
    }
    // 정리
    const all = await blob.list({ prefix: base });
    await blob.del(all.blobs.map((b) => b.url));
  } catch (e) { out.error = String(e && e.message || e); }
  res.status(200).json(out);
};
