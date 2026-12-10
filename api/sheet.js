// 구글 시트 불러오기 (링크로 공유된 시트만 가능)
// GET /api/sheet?id=<스프레드시트ID>&tab=<탭 이름>   또는   &gid=<탭 gid>
// 응답: { csv } 또는 { error: 'not_public' | 'bad_request' | 'fetch_failed' | 'too_large' }
// 서버는 docs.google.com 의 시트 CSV만 가져오며, 내용은 저장하지 않는다.

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try { if (!(await require('./_auth.js').requireUser(req, res))) return; } catch (e) { return res.status(500).json({ error: 'server_error' }); }
  if (req.method !== 'GET') return res.status(405).json({ error: 'method_not_allowed' });

  const id = String(req.query.id || '');
  const tab = String(req.query.tab || '').trim();
  const gid = String(req.query.gid || '').trim();
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(id)) return res.status(400).json({ error: 'bad_request' });

  let url;
  if (tab) {
    if (tab.length > 100) return res.status(400).json({ error: 'bad_request' });
    url = 'https://docs.google.com/spreadsheets/d/' + id + '/gviz/tq?tqx=out:csv&headers=0&sheet=' + encodeURIComponent(tab);
  } else if (/^\d{1,15}$/.test(gid)) {
    url = 'https://docs.google.com/spreadsheets/d/' + id + '/export?format=csv&gid=' + gid;
  } else {
    return res.status(400).json({ error: 'bad_request' });
  }

  try {
    const r = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 taskplan' } });
    const finalHost = (() => { try { return new URL(r.url).hostname; } catch (e) { return ''; } })();
    const type = r.headers.get('content-type') || '';
    // 로그인 페이지로 넘어가거나 HTML이 오면 공개되지 않은 시트
    if (/(^|\.)accounts\.google\.com$/.test(finalHost) || r.status === 401 || r.status === 403 || /text\/html/i.test(type)) {
      return res.status(200).json({ error: 'not_public' });
    }
    if (!r.ok) return res.status(200).json({ error: 'fetch_failed', status: r.status });
    const text = await r.text();
    if (text.length > 2000000) return res.status(200).json({ error: 'too_large' });
    return res.status(200).json({ csv: text });
  } catch (e) {
    return res.status(200).json({ error: 'fetch_failed', message: String(e && e.message || e) });
  }
};
