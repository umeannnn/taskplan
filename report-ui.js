/* 보고서 캘린더 탭
   채용관(이름 + 운영기간)을 등록하면
   - 운영기간 안의 매월 2일 → '보고서 작성' (영업일이 아니면 바로 다음 영업일)
   - 마감일(운영 종료일) + 5영업일 → '결과보고서 작성'
   일정이 자동으로 생긴다. 완료 체크와 이번 회차만 날짜 이동도 가능하다. */
(function () {
  var C = window.TaskplanCal, R = window.TaskplanRules, S = C.state;
  var DOW = ['일', '월', '화', '수', '목', '금', '토'];
  var KIND = { m: { label: '보고서 작성', cls: 'report', color: '#0d9488' }, r: { label: '결과보고서 작성', cls: 'report result', color: '#b45309' }, x: { label: '', cls: 'report extra', color: '#4f46e5' } };
  var view = (function () { var t = C.todayStr(); return { y: +t.slice(0, 4), m: +t.slice(5, 7) - 1 }; })();
  var selected = null, editId = null, editItem = null, toastT = null;

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function toast(msg, bad) { var t = $('toast'); t.textContent = msg; t.className = bad ? 'bad' : ''; t.style.display = 'block'; clearTimeout(toastT); toastT = setTimeout(function () { t.style.display = 'none'; }, 3500); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  // 한 채용관의 모든 회차 (원래 날짜 기준)
  function hallSchedule(h) {
    var out = [];
    var a = R.parse(h.start), b = R.parse(h.end);
    var y = a.getUTCFullYear(), m = a.getUTCMonth(), ey = b.getUTCFullYear(), em = b.getUTCMonth();
    // 마감일이 그 달 말일이면 익월 보고일까지 한 번 더 (예: 12/31 마감 → 1/2 보고서 작성)
    var lastLimit = h.end;
    if (b.getUTCDate() === daysIn(ey, em)) { var ny = em === 11 ? ey + 1 : ey, nm = (em + 1) % 12, rd0 = h.reportDay === undefined ? 2 : h.reportDay; lastLimit = ny + '-' + pad(nm + 1) + '-' + pad(rd0 === 0 ? daysIn(ny, nm) : Math.min(rd0, daysIn(ny, nm))); ey = ny; em = nm; }
    for (var n = 0; n < 600 && (y < ey || (y === ey && m <= em)); n++) {
      var rd = h.reportDay === undefined ? 2 : h.reportDay, dim = daysIn(y, m);
      var second = y + '-' + pad(m + 1) + '-' + pad(rd === 0 || rd > dim ? dim : rd);
      if (second >= h.start && second <= lastLimit) out.push({ kind: 'm', natural: C.nextBusinessDay(second) });
      m++; if (m > 11) { m = 0; y++; }
    }
    out.push({ kind: 'r', natural: C.addBusinessDays(h.end, 5) });
    (h.items || []).forEach(function (it) {
      itemDates(it, h).forEach(function (d) { out.push({ kind: 'x', item: it, natural: d }); });
    });
    return out;
  }

  function shiftDate(d, how) {
    if (how === 'none' || C.isBusinessDay(d)) return d;
    if (how === 'prev') { for (var i = 0; i < 14 && !C.isBusinessDay(d); i++) d = R.addDays(d, -1); return d; }
    return C.nextBusinessDay(d);
  }
  function daysIn(y, m) { return new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); }
  // 직접 만든 반복 일정의 날짜들 (채용관 운영기간 안, 간격은 운영 시작일 기준)
  function itemDates(it, h) {
    var out = [], d;
    if (it.freq === 'once') { return it.date ? [shiftDate(it.date, it.shift)] : []; }
    if (it.freq === 'weekly') {
      d = h.start; while (R.parse(d).getUTCDay() !== it.weekday) d = R.addDays(d, 1);
      for (var n = 0; n < 500 && d <= h.end; n++, d = R.addDays(d, 7 * (it.interval || 1))) out.push(shiftDate(d, it.shift));
      return out;
    }
    var a = R.parse(h.start), y = a.getUTCFullYear(), m = a.getUTCMonth();
    for (var k = 0; k < 600; k += (it.interval || 1)) {
      var yy = y + Math.floor((m + k) / 12), mm = (m + k) % 12;
      var doms = [it.dom]; if (it.dom2 !== undefined && it.dom2 !== null) doms.push(it.dom2);
      var dim = daysIn(yy, mm), first = yy + '-' + pad(mm + 1) + '-01';
      if (first > h.end) break;
      doms.forEach(function (dm) {
        var dd = yy + '-' + pad(mm + 1) + '-' + pad(dm === 0 ? dim : Math.min(dm, dim));
        if (dd >= h.start && dd <= h.end) { var s = shiftDate(dd, it.shift); if (out.indexOf(s) < 0) out.push(s); }
      });
    }
    return out;
  }
  function domText(d) { return d === 0 ? '말일' : d + '일'; }
  function ruleText(it) {
    var sh = it.shift === 'prev' ? ' · 영업일 아니면 이전 영업일' : it.shift === 'none' ? ' · 날짜 그대로' : '';
    if (it.freq === 'once') return '한 번 · ' + it.date + sh;
    if (it.freq === 'weekly') return (it.interval > 1 ? it.interval + '주마다 ' : '매주 ') + DOW[it.weekday] + '요일' + sh;
    return (it.interval > 1 ? it.interval + '개월마다 ' : '매월 ') + domText(it.dom) + (it.dom2 !== undefined && it.dom2 !== null ? ' · ' + domText(it.dom2) : '') + sh;
  }

  // from~to 사이에 보이는 모든 일정 (이동한 회차는 옮긴 날짜 기준)
  function occurrences(from, to) {
    var st = S.reportState || { done: {}, moved: {} }, out = [];
    (S.halls || []).forEach(function (h) {
      hallSchedule(h).forEach(function (o) {
        var ref = (o.kind === 'x' ? 'x' + o.item.id : o.kind) + ':' + o.natural, key = h.id + '|' + ref, shown = st.moved[key] || o.natural;
        if (shown < from || shown > to) return;
        out.push({ h: h, kind: o.kind, item: o.item, ref: ref, key: key, natural: o.natural, date: shown, moved: !!st.moved[key], done: st.done[key] || '' });
      });
    });
    return out;
  }
  function kindLabel(o) { return o.kind === 'x' ? o.item.name : KIND[o.kind].label; }
  function label(o) { return kindLabel(o) + ' · ' + o.h.name; }

  // ---- 렌더 ----
  function render() {
    $('repTitle').textContent = view.y + '년 ' + (view.m + 1) + '월';
    var today = C.todayStr();
    var first = new Date(Date.UTC(view.y, view.m, 1));
    var start = R.addDays(R.iso(first), -first.getUTCDay()), end = R.addDays(start, 41);
    var occ = occurrences(start, end), by = {};
    occ.forEach(function (o) { (by[o.date] = by[o.date] || []).push(o); });
    var html = '';
    for (var i = 0; i < 42; i++) {
      var d = R.addDays(start, i), wd = R.parse(d).getUTCDay();
      var inMonth = R.parse(d).getUTCMonth() === view.m, hol = C.holidayLabel(d);
      var cls = 'cell' + (inMonth ? '' : ' other') + (d === today ? ' today' : '') + (d === selected ? ' sel' : '') + (hol || wd === 0 || wd === 6 ? ' off' : '');
      var list = by[d] || [];
      var chips = list.map(function (o, oi) {
        return '<div class="chip ' + KIND[o.kind].cls + (oi >= 3 ? ' xtra' : '') + (o.done ? ' done' : '') + '" draggable="true" data-key="' + esc(o.key) + '" title="' + esc(label(o)) + '">' +
          '<span class="ck" data-key="' + esc(o.key) + '" data-done="' + (o.done ? 1 : 0) + '">' + (o.done ? '☑' : '☐') + '</span>' + (o.moved ? '✎ ' : '') +
          '<span class="pre">' + esc(kindLabel(o) + ' · ') + '</span><span class="tt">' + esc(o.h.name) + '</span></div>';
      }).join('');
      if (list.length > 3) chips += '<div class="more">+' + (list.length - 3) + '건 더보기</div>';
      html += '<div class="' + cls + '" data-d="' + d + '"><div class="d"><span>' + R.parse(d).getUTCDate() + '</span>' + (hol ? '<span class="hl">' + esc(hol) + '</span>' : '') + '</div>' + chips + '</div>';
    }
    $('repGrid').innerHTML = html;
    renderSide(occ);
    renderList();
  }

  function renderSide(occ) {
    if (!selected) { $('repSelTitle').textContent = '날짜를 선택하세요'; $('repSelBody').innerHTML = '<div class="empty">캘린더에서 날짜를 누르면 그 날의 보고서 일정이 표시됩니다.</div>'; return; }
    $('repSelTitle').textContent = selected + ' (' + DOW[R.parse(selected).getUTCDay()] + ')';
    var h = occ.filter(function (o) { return o.date === selected; }).map(function (o) {
      return '<div class="item' + (o.done ? ' done' : '') + '"><div class="t"><label style="cursor:pointer"><input type="checkbox" class="rchk" style="width:auto;margin-right:6px" data-key="' + esc(o.key) + '"' + (o.done ? ' checked' : '') + '>' +
        '<span class="dot" style="background:' + KIND[o.kind].color + '"></span> ' + esc(label(o)) + '</label></div>' +
        (o.done ? '<div class="m ok">✔ 완료 (' + esc(String(o.done).slice(5, 10).replace('-', '/')) + ')</div>' : '') +
        '<div class="m">운영기간 ' + esc(o.h.start) + ' ~ ' + esc(o.h.end) + (o.moved ? ' · ✎ 이번 회차만 날짜 변경됨 (원래 ' + esc(C.fmt(o.natural)) + ')' : '') + '</div>' +
        '<div class="row" style="margin-top:6px"><input type="date" class="rdate" value="' + esc(o.date) + '" style="flex:1 1 130px"><button class="rgo" type="button" data-key="' + esc(o.key) + '">날짜 변경</button>' +
        (o.moved ? '<button class="rreset" type="button" data-key="' + esc(o.key) + '">원래대로</button>' : '') + '</div></div>';
    }).join('');
    $('repSelBody').innerHTML = h || '<div class="empty">이 날짜에는 보고서 일정이 없습니다.</div>';
  }

  function renderList() {
    var hs = (S.halls || []).slice().sort(function (a, b) { return a.end < b.end ? -1 : a.end > b.end ? 1 : 0; });
    $('repList').innerHTML = hs.length ? hs.map(function (h) {
      var sc = hallSchedule(h), res = sc.filter(function (o) { return o.kind === 'r'; })[0];
      return '<div class="item"><div class="t">' + esc(h.name) + '</div><div class="m">운영기간 ' + esc(h.start) + ' ~ ' + esc(h.end) + '</div>' +
        '<div class="m">매월 ' + (h.reportDay === 0 ? '말일' : (h.reportDay === undefined ? 2 : h.reportDay) + '일') + ' 보고서 작성 ' + sc.filter(function (o) { return o.kind === 'm'; }).length + '회 · 결과보고서 ' + esc(C.fmt(res.natural)) + '</div>' +
        (h.items || []).map(function (it) {
          return '<div class="m" style="margin-top:4px">▸ <b>' + esc(it.name) + '</b> · ' + esc(ruleText(it)) +
            ' <button class="xedit" data-h="' + esc(h.id) + '" data-i="' + esc(it.id) + '" type="button" style="height:24px;padding:0 8px;font-size:12px">수정</button>' +
            ' <button class="danger xdel" data-h="' + esc(h.id) + '" data-i="' + esc(it.id) + '" type="button" style="height:24px;padding:0 8px;font-size:12px">삭제</button></div>';
        }).join('') +
        '<div style="margin-top:6px" class="row"><button class="redit" data-id="' + esc(h.id) + '" type="button">수정</button><button class="danger rdel" data-id="' + esc(h.id) + '" type="button">삭제</button></div></div>';
    }).join('') : '<div class="empty">등록된 채용관이 없습니다. 아래에서 채용관명과 운영기간을 등록해 주세요.</div>';
  }

  // ---- 반복 일정 폼 ----
  function fillHalls(keep) {
    var hs = S.halls || [];
    $('xHall').innerHTML = hs.length ? hs.map(function (h) { return '<option value="' + esc(h.id) + '">' + esc(h.name) + '</option>'; }).join('') : '<option value="">먼저 채용관을 등록해 주세요</option>';
    if (keep && hs.some(function (h) { return h.id === keep; })) $('xHall').value = keep;
  }
  function xFormFreq() {
    var f = $('xFreq').value;
    $('xWeekBox').style.display = f === 'weekly' ? '' : 'none';
    $('xDomBox').style.display = f === 'monthly' ? '' : 'none';
    $('xDom2Box').style.display = f === 'monthly' ? '' : 'none';
    $('xDateBox').style.display = f === 'once' ? '' : 'none';
    $('xIntBox').style.display = f === 'once' ? 'none' : '';
    var n = f === 'weekly' ? 8 : 12, o = '';
    for (var i = 1; i <= n; i++) o += '<option value="' + i + '">' + (i === 1 ? (f === 'weekly' ? '매주' : '매월') : i + (f === 'weekly' ? '주마다' : '개월마다')) + '</option>';
    var cur = $('xInt').value; $('xInt').innerHTML = o; if (cur && Number(cur) <= n) $('xInt').value = cur;
    $('xIntLabel').textContent = f === 'weekly' ? '몇 주마다' : '몇 개월마다';
  }
  function xReset() {
    editItem = null; $('xName').value = ''; $('xFreq').value = 'weekly'; $('xWeekday').value = '1'; $('xDom').value = '0'; $('xDom2').value = ''; $('xDate').value = ''; $('xShift').value = 'next';
    $('xSave').textContent = '추가'; $('xCancel').style.display = 'none'; $('xHall').disabled = false; xFormFreq(); $('xInt').value = '1';
  }
  function xStart(hid, iid) {
    var h = (S.halls || []).filter(function (x) { return x.id === hid; })[0];
    var it = h && (h.items || []).filter(function (x) { return x.id === iid; })[0]; if (!it) return;
    editItem = { hallId: hid, itemId: iid }; fillHalls(hid); $('xHall').value = hid; $('xHall').disabled = true;
    $('xName').value = it.name; $('xFreq').value = it.freq; xFormFreq();
    if (it.freq === 'weekly') { $('xWeekday').value = String(it.weekday); $('xInt').value = String(it.interval || 1); }
    if (it.freq === 'monthly') { $('xDom').value = String(it.dom); $('xDom2').value = it.dom2 === undefined || it.dom2 === null ? '' : String(it.dom2); $('xInt').value = String(it.interval || 1); }
    if (it.freq === 'once') $('xDate').value = it.date;
    $('xShift').value = it.shift || 'next'; $('xSave').textContent = '수정 저장'; $('xCancel').style.display = '';
    $('xName').focus();
  }
  $('xFreq').addEventListener('change', xFormFreq);
  $('xCancel').addEventListener('click', xReset);
  $('xSave').addEventListener('click', function () {
    var hid = $('xHall').value, name = $('xName').value.trim(), f = $('xFreq').value;
    if (!hid) { toast('먼저 채용관을 등록해 주세요.', true); return; }
    if (!name) { toast('일정 이름을 입력해 주세요.', true); return; }
    var item = { name: name, freq: f, shift: $('xShift').value };
    if (f === 'weekly') { item.weekday = Number($('xWeekday').value); item.interval = Number($('xInt').value); }
    if (f === 'monthly') { item.dom = Number($('xDom').value); if ($('xDom2').value !== '') item.dom2 = Number($('xDom2').value); item.interval = Number($('xInt').value); }
    if (f === 'once') { item.date = $('xDate').value; if (!item.date) { toast('날짜를 선택해 주세요.', true); return; } }
    var body = editItem ? { op: 'updateHallItem', hallId: editItem.hallId, itemId: editItem.itemId, item: item } : { op: 'addHallItem', hallId: hid, item: item };
    C.op(body).then(function (r) {
      if (!r.ok) { toast(r.message, true); return; }
      var h = (S.halls || []).filter(function (x) { return x.id === hid; })[0];
      if (h) { var d = R.parse(h.start > C.todayStr() ? h.start : C.todayStr()); view = { y: d.getUTCFullYear(), m: d.getUTCMonth() }; }
      xReset(); fillHalls(hid); render();
    });
  });
  $('repList').addEventListener('click', function (e) {
    var xe = e.target.closest && e.target.closest('.xedit');
    if (xe) { xStart(xe.getAttribute('data-h'), xe.getAttribute('data-i')); return; }
    var xd = e.target.closest && e.target.closest('.xdel');
    if (xd && confirm('이 반복 일정을 삭제할까요? 완료 표시도 함께 사라집니다.')) C.op({ op: 'deleteHallItem', hallId: xd.getAttribute('data-h'), itemId: xd.getAttribute('data-i') }).then(function (r) { if (!r.ok) toast(r.message, true); });
  });
  var xdom = '<option value="0">말일</option>'; for (var xi = 1; xi <= 31; xi++) xdom += '<option value="' + xi + '">' + xi + '일</option>';
  $('xDom').innerHTML = xdom; $('xDom2').innerHTML = '<option value="">없음 (월 1회)</option>' + xdom;
  $('rDay').innerHTML = xdom; $('rDay').value = '2';

  // ---- 이동·완료 ----
  function split(key) { var i = key.indexOf('|'); return { id: key.slice(0, i), ref: key.slice(i + 1) }; }
  function doMove(key, to) {
    var k = split(key);
    if (to && !C.isBusinessDay(to)) { toast('옮길 수 없습니다: 주말·공휴일에는 옮길 수 없습니다.', true); return; }
    if (to) { selected = to; var dd = R.parse(to); view = { y: dd.getUTCFullYear(), m: dd.getUTCMonth() }; } else selected = k.ref.slice(k.ref.indexOf(':') + 1);
    C.op({ op: 'moveReport', id: k.id, ref: k.ref, to: to || '' }).then(function (r) { if (!r.ok) toast(r.message, true); });
  }
  function toggleDone(key, done) {
    var k = split(key);
    C.op({ op: 'setReportDone', id: k.id, ref: k.ref, done: done }).then(function (r) { if (!r.ok) toast(r.message, true); });
  }

  // ---- 이벤트 ----
  var dragKey = null;
  $('repGrid').addEventListener('click', function (e) {
    var ck = e.target.closest && e.target.closest('.ck');
    if (ck) { toggleDone(ck.getAttribute('data-key'), ck.getAttribute('data-done') !== '1'); return; }
    var c = e.target.closest && e.target.closest('.cell'); if (!c) return;
    selected = c.getAttribute('data-d'); render();
  });
  $('repGrid').addEventListener('dragstart', function (e) {
    var c = e.target.closest && e.target.closest('.chip[data-key]'); if (!c) return;
    dragKey = c.getAttribute('data-key');
    try { e.dataTransfer.setData('text/plain', dragKey); e.dataTransfer.effectAllowed = 'move'; } catch (x) {}
  });
  function clearDrop() { Array.prototype.forEach.call($('repGrid').querySelectorAll('.dropok,.dropno'), function (c) { c.classList.remove('dropok', 'dropno'); }); }
  $('repGrid').addEventListener('dragover', function (e) {
    var cell = e.target.closest && e.target.closest('.cell'); if (!cell || !dragKey) return;
    clearDrop(); cell.classList.add(C.isBusinessDay(cell.getAttribute('data-d')) ? 'dropok' : 'dropno');
    e.preventDefault(); try { e.dataTransfer.dropEffect = 'move'; } catch (x) {}
  });
  $('repGrid').addEventListener('dragend', function () { dragKey = null; clearDrop(); });
  $('repGrid').addEventListener('drop', function (e) {
    var cell = e.target.closest && e.target.closest('.cell'); if (!cell || !dragKey) return;
    e.preventDefault();
    var key = dragKey; dragKey = null; clearDrop();
    doMove(key, cell.getAttribute('data-d'));
  });
  $('repSelBody').addEventListener('change', function (e) {
    if (e.target.classList.contains('rchk')) toggleDone(e.target.getAttribute('data-key'), e.target.checked);
  });
  $('repSelBody').addEventListener('click', function (e) {
    var go = e.target.closest && e.target.closest('.rgo');
    if (go) { var inp = go.parentNode.querySelector('.rdate'); if (inp.value) doMove(go.getAttribute('data-key'), inp.value); return; }
    var rs = e.target.closest && e.target.closest('.rreset');
    if (rs) doMove(rs.getAttribute('data-key'), '');
  });
  $('repList').addEventListener('click', function (e) {
    var del = e.target.closest && e.target.closest('.rdel');
    if (del) { if (confirm('이 채용관의 보고서 일정을 삭제할까요? 완료 표시도 함께 사라집니다.')) C.op({ op: 'deleteHall', id: del.getAttribute('data-id') }).then(function (r) { if (!r.ok) toast(r.message, true); }); return; }
    var ed = e.target.closest && e.target.closest('.redit');
    if (ed) startEdit(ed.getAttribute('data-id'));
  });

  // ---- 등록/수정 폼 ----
  function resetForm() { editId = null; $('rName').value = ''; $('rStart').value = ''; $('rEnd').value = ''; $('rDay').value = '2'; $('rSave').textContent = '등록'; $('rCancel').style.display = 'none'; $('rFormTitle').textContent = '채용관 등록'; }
  function startEdit(id) {
    var h = (S.halls || []).filter(function (x) { return x.id === id; })[0]; if (!h) return;
    editId = id; $('rName').value = h.name; $('rStart').value = h.start; $('rEnd').value = h.end; $('rDay').value = String(h.reportDay === undefined ? 2 : h.reportDay);
    $('rSave').textContent = '수정 저장'; $('rCancel').style.display = ''; $('rFormTitle').textContent = '채용관 수정'; $('rName').focus();
  }
  $('rCancel').addEventListener('click', resetForm);
  $('rSave').addEventListener('click', function () {
    var hall = { name: $('rName').value.trim(), start: $('rStart').value, end: $('rEnd').value, reportDay: Number($('rDay').value) };
    if (!hall.name) { toast('채용관명을 입력해 주세요.', true); return; }
    if (!hall.start || !hall.end) { toast('운영 시작일과 종료일을 입력해 주세요.', true); return; }
    if (hall.end < hall.start) { toast('운영 종료일이 시작일보다 빠를 수 없습니다.', true); return; }
    var body = editId ? { op: 'updateHall', id: editId, hall: hall } : { op: 'addHall', hall: hall };
    C.op(body).then(function (r) {
      if (!r.ok) { toast(r.message, true); return; }
      var d = R.parse(hall.start); view = { y: d.getUTCFullYear(), m: d.getUTCMonth() };
      resetForm(); render();
    });
  });
  $('rName').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('rSave').click(); } });

  // ---- 달 이동 ----
  $('repPrev').addEventListener('click', function () { view.m--; if (view.m < 0) { view.m = 11; view.y--; } render(); });
  $('repNext').addEventListener('click', function () { view.m++; if (view.m > 11) { view.m = 0; view.y++; } render(); });
  $('repToday').addEventListener('click', function () { var t = C.todayStr(); view = { y: +t.slice(0, 4), m: +t.slice(5, 7) - 1 }; selected = t; render(); });

  $('repDow').innerHTML = DOW.map(function (n) { return '<div class="dow">' + n + '</div>'; }).join('');
  C.subscribe(function () { fillHalls($('xHall').value); render(); });
  resetForm(); xReset(); fillHalls(); render();
})();
