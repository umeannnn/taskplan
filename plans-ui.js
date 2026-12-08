/* 기획서 리스트 / 휴지통 화면 */
(function () {
  var Cal = window.TaskplanCal;
  var mode = 'list'; // 'list' | 'trash'
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function when(iso) {
    try { return new Date(iso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }); }
    catch (e) { return ''; }
  }
  function daysLeft(iso) { return Math.max(0, Math.ceil((Date.parse(iso) + Cal.TRASH_DAYS * 86400000 - Date.now()) / 86400000)); }
  function copy(text, done) {
    function fallback() {
      var ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { alert('복사에 실패했습니다. 직접 선택해서 복사해 주세요.'); }
      document.body.removeChild(ta);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
  }
  function toast(t) { $('pHint').textContent = t; setTimeout(function () { render(); }, 2200); }
  function run(body, okText) {
    return Cal.op(body).then(function (r) {
      if (!r.ok) { alert(r.message); return; }
      if (r.notice) alert(r.notice);
      else if (okText) toast(okText);
    });
  }

  function planItem(p) {
    var cal = p.inCalendar && p.date ? '캘린더 ' + Cal.fmt(p.date) + ' ' + (p.time || '10:30') + (p.time === '16:30' ? ' (긴급)' : '') : '캘린더 미등록';
    return '<div class="pitem"><div class="t">' + esc(p.title || p.name) + '</div>' +
      '<div class="m"><span class="tag">' + esc(p.type) + '</span>' + esc(cal) + (p.domain ? ' · ' + esc(p.domain) : '') +
      (p.requester ? ' · ' + esc(p.requester) : '') + ' · 수정 ' + esc(when(p.updatedAt)) + '</div>' +
      '<div class="acts"><button class="primary" data-a="edit" data-id="' + esc(p.id) + '">수정</button>' +
      '<button data-a="ctitle" data-id="' + esc(p.id) + '">제목 복사</button>' +
      '<button data-a="cbody" data-id="' + esc(p.id) + '">내용 복사</button>' +
      '<button class="danger" data-a="del" data-id="' + esc(p.id) + '">삭제</button></div></div>';
  }
  function trashItem(t) {
    var p = t.plan, left = daysLeft(t.deletedAt);
    return '<div class="pitem"><div class="t">' + esc(p.title || p.name) + '</div>' +
      '<div class="m"><span class="tag">' + esc(p.type) + '</span>삭제 ' + esc(when(t.deletedAt)) + ' · <span class="warn">' + left + '일 후 자동 삭제</span>' +
      (t.request ? ' · 복구하면 캘린더 일정도 되살아납니다' : '') + '</div>' +
      '<div class="acts"><button class="primary" data-a="restore" data-id="' + esc(t.id) + '">복구</button>' +
      '<button class="danger" data-a="purge" data-id="' + esc(t.id) + '">영구 삭제</button></div></div>';
  }

  function render() {
    var q = $('pSearch').value.trim().toLowerCase();
    var plans = Cal.state.plans, trash = Cal.state.trash;
    $('pvList').textContent = '기획서 리스트 (' + plans.length + ')';
    $('pvTrash').textContent = '휴지통 (' + trash.length + ')';
    $('pvList').classList.toggle('on', mode === 'list');
    $('pvTrash').classList.toggle('on', mode === 'trash');
    $('pEmpty').style.display = mode === 'trash' && trash.length ? '' : 'none';
    function hit(p) { return !q || (p.name + ' ' + (p.title || '') + ' ' + (p.domain || '') + ' ' + (p.org || '')).toLowerCase().indexOf(q) >= 0; }
    if (mode === 'list') {
      $('pHint').textContent = '삭제하면 휴지통으로 이동하고, 캘린더에 등록된 일정도 함께 내려갑니다. 휴지통에서 복구할 수 있습니다.';
      var rows = plans.filter(hit).sort(function (a, b) { return a.updatedAt < b.updatedAt ? 1 : -1; });
      $('pBox').innerHTML = rows.length ? rows.map(planItem).join('') :
        '<div class="hint">' + (plans.length ? '검색 결과가 없습니다.' : '저장된 기획서가 없습니다. Jira 기획서 작성 탭에서 "기획서 저장"을 누르면 여기에 쌓입니다.') + '</div>';
    } else {
      $('pHint').textContent = '삭제한 기획서는 ' + Cal.TRASH_DAYS + '일 동안 보관된 뒤 자동으로 완전히 삭제됩니다.';
      var tr = trash.filter(function (t) { return hit(t.plan); }).sort(function (a, b) { return a.deletedAt < b.deletedAt ? 1 : -1; });
      $('pBox').innerHTML = tr.length ? tr.map(trashItem).join('') : '<div class="hint">휴지통이 비어 있습니다.</div>';
    }
  }

  $('pBox').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-a]'); if (!b) return;
    var id = b.getAttribute('data-id'), a = b.getAttribute('data-a');
    var plan = Cal.state.plans.filter(function (p) { return p.id === id; })[0];
    if (a === 'edit' && plan) window.JiraUI.edit(plan);
    else if (a === 'ctitle' && plan) copy(plan.title, function () { toast('제목을 복사했습니다.'); });
    else if (a === 'cbody' && plan) copy(plan.body, function () { toast('내용을 복사했습니다.'); });
    else if (a === 'del' && plan) { if (confirm('"' + plan.name + '" 기획서를 휴지통으로 보낼까요?\n캘린더에 등록된 일정도 함께 내려갑니다.')) run({ op: 'deletePlan', id: id }, '휴지통으로 이동했습니다.'); }
    else if (a === 'restore') run({ op: 'restorePlan', id: id }, '복구했습니다.');
    else if (a === 'purge') { if (confirm('영구 삭제하면 되돌릴 수 없습니다. 삭제할까요?')) run({ op: 'purgePlan', id: id }, '영구 삭제했습니다.'); }
  });
  $('pvList').addEventListener('click', function () { mode = 'list'; render(); });
  $('pvTrash').addEventListener('click', function () { mode = 'trash'; render(); });
  $('pSearch').addEventListener('input', render);
  $('pEmpty').addEventListener('click', function () {
    if (confirm('휴지통을 비우면 되돌릴 수 없습니다. 모두 영구 삭제할까요?')) run({ op: 'emptyTrash' }, '휴지통을 비웠습니다.');
  });
  Cal.subscribe(render);
  render();
})();
