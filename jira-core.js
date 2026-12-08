/* Jira 기획서 양식 생성 (브라우저/Node 공용)
 * 기획 요건 시트 탭을 복사(TSV) 또는 CSV로 받아 라벨 기준으로 값을 읽고,
 * 신규 / 리뉴얼 / 비노출 샘플 형식의 제목·내용을 만든다.
 */
(function (root) {
  var R = (typeof module !== 'undefined' && module.exports) ? require('./rules.js') : root.TaskplanRules;
  var DOW = ['일', '월', '화', '수', '목', '금', '토'];

  function norm(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function pad(n) { return String(n).length < 2 ? '0' + n : String(n); }

  // 탭 구분(구글시트 복사) 또는 쉼표 구분(CSV). 따옴표 안의 줄바꿈 처리
  function parseDelimited(text) {
    text = String(text || '').replace(/\r\n?/g, '\n');
    var delim = text.indexOf('\t') >= 0 ? '\t' : ',';
    var rows = [], row = [], cell = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += ch;
      } else if (ch === '"' && cell === '') q = true;
      else if (ch === delim) { row.push(cell); cell = ''; }
      else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += ch;
    }
    row.push(cell); rows.push(row);
    return rows;
  }

  function findRow(g, label, maxCol, from, to) {
    for (var r = from || 0; r < (to == null ? g.length : to); r++) {
      var row = g[r] || [];
      for (var c = 0; c < row.length && c < (maxCol || 999); c++) {
        if (norm(row[c]) === label) return { r: r, c: c };
      }
    }
    return null;
  }
  // 시트 양식에 기본으로 적혀 있는 안내 문구 (작성자가 쓴 내용이 아님)
  var BOILERPLATE = /유[튜뷰]브 영상\s*추가시|단축링크 첨부 불가|기존과 바뀔 조건에 대해 상세히|참고사항이 있다면 기재|별도 작성 필요|비노출 요청시 통합검색 키워드/;
  function valueRight(g, pos, maxCol) {
    if (!pos) return '';
    var row = g[pos.r] || [];
    for (var c = pos.c + 1; c < row.length && (maxCol == null || c < maxCol); c++) {
      if (String(row[c]).trim() !== '') return String(row[c]).trim();
    }
    return '';
  }
  // 체크박스(TRUE/FALSE) + 바로 뒤 라벨
  function pairs(row) {
    var out = [];
    for (var i = 0; i < row.length; i++) {
      var v = String(row[i]).trim().toUpperCase();
      if (v !== 'TRUE' && v !== 'FALSE') continue;
      for (var j = i + 1; j < row.length; j++) {
        if (String(row[j]).trim() === '') continue;
        var lab = norm(row[j]), up = lab.toUpperCase();
        if (up === 'TRUE' || up === 'FALSE') break;
        out.push({ checked: v === 'TRUE', label: lab });
        i = j;
        break;
      }
    }
    return out;
  }

  function formatDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m) return '';
    var d = R.parse(iso);
    return (d.getUTCMonth() + 1) + '월 ' + d.getUTCDate() + '일(' + DOW[d.getUTCDay()] + ')';
  }

  function extract(g) {
    var ex = {};
    ex.name = norm(valueRight(g, findRow(g, '채용관명', 20)));
    ex.org = norm(valueRight(g, findRow(g, '기관명', 20)));
    // 2026-10-27 / 26-10-20 / 2026. 10. 27 모두 허용 (두 자리 연도는 20xx)
    var dm = /(\d{4}|\d{2})\D+(\d{1,2})\D+(\d{1,2})/.exec(valueRight(g, findRow(g, '런칭 요청일', 20)));
    ex.date = dm ? (dm[1].length === 2 ? '20' + dm[1] : dm[1]) + '-' + pad(dm[2]) + '-' + pad(dm[3]) : '';
    ex.domain = norm(valueRight(g, findRow(g, '도메인명', 20)));
    // 칸이 비어 있으면 옆 칸 라벨이 잡히므로 링크 형식만 인정
    var dz = valueRight(g, findRow(g, '디자인 시안', 20)).split(/\s/)[0] || '';
    ex.design = /^https?:\/\//i.test(dz) ? dz : '';

    ex.type = '';
    var rq = findRow(g, '요청 구분', 20);
    if (rq) pairs(g[rq.r]).forEach(function (p) {
      if (!p.checked) return;
      if (/^신규/.test(p.label)) ex.type = '신규';
      else if (/^리뉴얼/.test(p.label)) ex.type = '리뉴얼';
      else if (/^비노출/.test(p.label)) ex.type = '비노출';
    });

    ex.exposure = ''; ex.hideAreas = [];
    var ep = findRow(g, '노출 구분', 20);
    if (ep) {
      // 노출 구분 행 + 바로 아래 "비노출처리 영역(빅배너/애드배너)" 행의 체크 항목
      [ep.r, ep.r + 1].forEach(function (rr, idx) {
        var row = g[rr] || [];
        if (idx === 1 && !row.some(function (c) { return /^비노출처리 영역/.test(norm(c)); })) return;
        pairs(row).forEach(function (p) {
          if (p.label === '노출중') { if (p.checked) ex.exposure = '노출'; }
          else if (p.label === '비노출중') { if (p.checked) ex.exposure = '비노출'; }
          else if (p.checked) ex.hideAreas.push(p.label);
        });
      });
    }

    // 추가설명 -> 작업내용 문구 (PC/M 표기가 있으면 해당 쪽, 없으면 공통)
    ex.pc = []; ex.m = []; ex.extra = [];
    var ad = findRow(g, '추가설명', 20);
    String(ad ? valueRight(g, ad, 30) : '').split('\n').forEach(function (line) {
      line = norm(line);
      if (!line || /^\[.*\]$/.test(line)) return; // [수정사항] 같은 머리글
      if (BOILERPLATE.test(line)) return; // 시트 양식에 원래 적혀 있는 안내 문구
      line = line.replace(/^\d+[.)]\s*/, '').replace(/^[-•·]\s*/, '');
      var toPC = true, toM = true;
      if (/PC\s*\/\s*M/i.test(line)) line = line.replace(/\s*PC\s*\/\s*M\s*/i, ' ');
      else if (/(^|\s)M(\s|$)/.test(line)) { toPC = false; line = line.replace(/(^|\s)M(\s|$)/, ' '); }
      else if (/(^|\s)PC(\s|$)/.test(line)) { toM = false; line = line.replace(/(^|\s)PC(\s|$)/, ' '); }
      line = norm(line.replace(/\s*>\s*/g, ' → ')); // "A > B" 변경 표기 → "A → B"
      if (!line) return;
      ex.extra.push(line);
      if (toPC) ex.pc.push(line);
      if (toM) ex.m.push(line);
    });

    // 신규 런칭 라벨
    ex.label = { enabled: false, target: '' };
    var lb = findRow(g, '신규 런칭 라벨', 20);
    if (lb) {
      ex.label.target = norm(valueRight(g, lb));
      pairs(g[lb.r]).forEach(function (p) { if (p.checked && /라벨|신규오픈/.test(p.label)) ex.label.enabled = true; });
    }

    // 상세요건 체크된 구성 항목
    ex.sections = []; ex.datalab = false;
    var sd = findRow(g, '상세요건', 20), ed = findRow(g, '추가설명', 20);
    if (sd && ed) {
      for (var r = sd.r; r < ed.r; r++) {
        var row = g[r] || [];
        if (row.some(function (c) { return /템플릿 유형/.test(c); })) continue;
        pairs(row).forEach(function (p) {
          if (!p.checked) return;
          ex.sections.push(p.label);
          if (/데이터랩/.test(p.label)) ex.datalab = true;
        });
      }
    }

    // 노출 관리 (체크된 영역)
    ex.mgmt = { list: false, stats: false, banners: false };
    var mg = findRow(g, '○ 노출 관리', 20), end = findRow(g, '○ 기타 참고사항', 20);
    if (mg) {
      for (var k = mg.r + 1; k < (end ? end.r : g.length); k++) {
        var rw = g[k] || [];
        for (var i = 0; i < rw.length; i++) {
          if (String(rw[i]).trim().toUpperCase() !== 'TRUE') continue;
          var lab = '';
          for (var j = i + 1; j < rw.length; j++) {
            var t = norm(rw[j]);
            if (!t) continue;
            if (t === 'PC' || t === 'M') continue;
            lab = t; break;
          }
          if (!lab) continue;
          if (/채용관 리스트/.test(lab)) ex.mgmt.list = true;
          else if (/통계입력/.test(lab)) ex.mgmt.stats = true;
          else ex.mgmt.banners = true;
          break;
        }
      }
    }
    return ex;
  }

  // 시트 내용 기반 작업내용 초안 (줄 앞 공백 2칸 = 하위 항목)
  function suggest(ex, type) {
    var pc = [], m = [];
    if (type === '비노출') {
      // 샘플 기준 고정 3줄. 시트의 비노출 처리 영역/추가설명은 제외 항목으로 안내만 한다.
      pc = ['노출 → 비노출', '사람인 어드민 > 채용관 관리 > 채용관 구분값 비노출', 'Datalab 비노출'];
      var rest = (ex.hideAreas || []).concat(ex.extra || []);
      return { pc: pc, m: m, skipped: rest.filter(function (v, i) { return rest.indexOf(v) === i; }) };
    }
    var target = ex.label.target || 'PC/M';
    var labelPC = ex.label.enabled && /PC/i.test(target);
    var labelM = ex.label.enabled && /M/.test(target.replace(/PC/gi, ''));
    var labelNested = ['신규 오픈했어요 라벨', '  모바일은 채용관명 우측 상단에 빨간색 점', '  채용관명 메뉴 펼쳤을 때 new'];
    if (type === '신규') {
      // 페이지 구성 항목만 작업내용에 넣고, 기본값/부가 항목은 제외 목록으로 알려준다
      var PAGE = [/^상단이미지/, /이 공고 놓치지/, /^진행중 채용공고/, /^참여기업 소개/, /^사업소개 영역/, /참여기업 신청서/, /채용관 랜딩 레이어/];
      var picked = [], skipped = [];
      (ex.sections || []).forEach(function (s) {
        (PAGE.some(function (re) { return re.test(s); }) ? picked : skipped).push(s);
      });
      var base = ['채용관 페이지 신규 구축 및 인입경로'].concat(picked).concat(ex.extra || []);
      if (ex.mgmt.list) base.push('채용관 홈 배너 및 문구');
      if (ex.mgmt.stats) base.push('통계입력 페이지');
      pc = base.slice(); m = base.slice();
      if (labelPC) pc.push('신규 오픈했어요 라벨');
      if (labelM) m.push('신규 오픈했어요 라벨 (빨간색 점 & 펼쳤을 때 new)');
      if (ex.mgmt.banners) { pc.push('각종 배너 제작'); m.push('각종 배너 제작'); }
      return { pc: pc, m: m, skipped: skipped };
    }
    // 리뉴얼
    pc = (ex.pc || []).slice(); m = (ex.m || []).slice();
    if (labelPC) pc.push('신규 오픈했어요 라벨');
    if (labelM) m = m.concat(labelNested);
    return { pc: pc, m: m };
  }

  function bullets(lines) {
    return (lines || []).filter(function (l) { return String(l).trim() !== ''; }).map(function (l) {
      return /^\s{2,}/.test(l) ? '   * ' + String(l).trim() : '* ' + String(l).trim();
    });
  }

  function build(o) {
    var type = o.type, warn = [];
    var name = o.name || '(채용관명)';
    var dom = '~/jobs/theme/' + (o.domain || '(도메인)');
    var when = (o.dateText || '(배포 희망일)') + (o.time ? ' ' + o.time : '');
    var who = (o.team || '프로젝트영업팀') + ' ' + (o.requester || '') + '입니다.';
    var pcLines = bullets(o.pcLines), mLines = bullets(o.mLines);
    var title, b = [];

    if (!o.name) warn.push('채용관명이 비어 있습니다.');
    if (!o.domain) warn.push('도메인이 비어 있습니다.');
    if (!o.dateText) warn.push('배포 희망일이 비어 있습니다.');

    if (type === '신규') {
      title = '[채용관] ' + name + '(신규)';
      b.push('안녕하세요', who, '', name + '(신규) 작업 부탁드리겠습니다.', '', '', '1. 개요', '',
        '* 채용관명: ' + name, '* 기관명: ' + (o.org || ''), '* 희망 배포일: ' + when, '* 사용 도메인 : ' + dom, '', '',
        '2. 작업내용', '', '[PC]', '');
      b = b.concat(pcLines);
      b.push('', '', '[M]', '');
      b = b.concat(mLines);
      b.push('', '', '3. 산출물', '', '* [기획요건](' + (o.planLink || '') + ')', '* [디자인](' + (o.designLink || '') + ')', '', '',
        '확인 부탁드립니다.', '감사합니다.');
      if (!o.org) warn.push('기관명이 비어 있습니다.');
      if (!pcLines.length) warn.push('PC 작업내용이 비어 있습니다.');
      if (!mLines.length) warn.push('M 작업내용이 비어 있습니다.');
      if (!o.designLink) warn.push('디자인 링크가 비어 있습니다.');
    } else if (type === '리뉴얼') {
      title = '[채용관] ' + name + ' (리뉴얼)';
      b.push('안녕하세요.', who, '', name + ' (리뉴얼) 작업 요청드립니다.', '', '', '1. 개요', '',
        '* 채용관명: ' + name, '* 사용 도메인: ' + dom, '* 배포 희망일 : ' + when, '* 노출상태: ' + (o.exposure || ''), '', '',
        '2. 작업내용(pc, m)', '', '[PC]', '');
      b = b.concat(pcLines);
      b.push('', '', '[M]', '');
      b = b.concat(mLines);
      b.push('', '', '3. 산출물', '', '* [기획요건](' + (o.planLink || '') + ')', '* [피그마](' + (o.designLink || '') + ')', '', '',
        '확인 부탁드립니다.', '감사합니다.');
      if (!o.exposure) warn.push('노출상태가 비어 있습니다.');
      if (!pcLines.length) warn.push('PC 작업내용이 비어 있습니다.');
      if (!mLines.length) warn.push('M 작업내용이 비어 있습니다.');
      if (!o.designLink) warn.push('피그마 링크가 비어 있습니다.');
    } else {
      title = '[채용관] ' + name + ' (비노출)';
      b.push('안녕하세요.', who, '', name + ' (비노출) 작업 요청드립니다.', '', '', '1. 개요', '',
        '* 채용관명: ' + name, '* 사용 도메인: ' + dom, '* 배포 희망일 : ' + when, '* 노출상태: ' + (o.exposure || ''),
        '* [기획서](' + (o.planLink || '') + ')', '', '', '2. 작업내용', '');
      b = b.concat(pcLines);
      b.push('', '', '확인 부탁드립니다.', '감사합니다.');
      if (!o.exposure) warn.push('노출상태가 비어 있습니다.');
      if (!pcLines.length) warn.push('작업내용이 비어 있습니다.');
      warn.push('시트 안내: 비노출 요청 시 통합검색 키워드 작성이 필요합니다.');
    }
    if (!o.planLink) warn.push('기획요건(기획서) 시트 링크가 비어 있습니다.');
    if (!o.requester) warn.push('요청자 이름이 비어 있습니다.');
    return { title: title, body: b.join('\n'), warnings: warn };
  }

  var api = { parseDelimited: parseDelimited, extract: extract, suggest: suggest, build: build, formatDate: formatDate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.JiraCore = api;
})(typeof window !== 'undefined' ? window : this);
