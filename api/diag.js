// 임시 점검용 (확인 후 삭제)
const D = require('./data.js');
const TOKEN = 'dx7Qm2vK9aLp4RtY';
module.exports = async function (req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.query.k !== TOKEN) return res.status(404).end();
  const I = D._internals; const raw = await I.getBlob();
  let conflicts = 0, puts = 0;
  const blob = Object.assign({}, raw, {
    head: raw.head, get: raw.get,
    put: async (k, b, o) => { puts++; try { return await raw.put(k, b, o); } catch (e) { conflicts++; throw e; } },
  });
  const KEY = 'taskplan-selftest-' + Date.now() + '.json';
  const out = { seqMs: [], stale: 0, lostSeq: 0, errors: [] };
  const t0 = Date.now();
  try {
    for (let i = 0; i < 12; i++) {
      const s = Date.now(); const label = 's' + i;
      await I.update(blob, (d) => { d.holidays.push({ date: '2027-01-01', label }); return { write: true }; }, KEY);
      out.seqMs.push(Date.now() - s);
      const r = await I.readOnly(blob, KEY);
      if (!r.data.holidays.some((h) => h.label === label)) out.stale++;
    }
    const before = (await I.readOnly(blob, KEY)).data.holidays.length;
    const cs = Date.now();
    await Promise.all(Array.from({ length: 8 }, (_, i) => I.update(blob, (d) => { d.holidays.push({ date: '2027-01-01', label: 'c' + i }); return { write: true }; }, KEY)));
    out.concMs = Date.now() - cs;
    const after = (await I.readOnly(blob, KEY)).data.holidays.length;
    out.seqCount = before; out.concAdded = after - before; out.concExpected = 8;
    out.getMs = [];
    for (let i = 0; i < 3; i++) { const s = Date.now(); await I.readOnly(blob, KEY); out.getMs.push(Date.now() - s); }
  } catch (e) { out.errors.push(String(e && e.message || e)); }
  try { await raw.del(raw.head ? (await raw.head(KEY)).url : KEY); } catch (e) { out.cleanup = String(e && e.message || e); }
  out.puts = puts; out.putConflicts = conflicts; out.totalMs = Date.now() - t0;
  out.region = process.env.VERCEL_REGION || '';
  res.status(200).json(out);
};
