/* Jira 기획서 작성 탭 화면 동작 */
(function () {
  var C = window.JiraCore, R = window.TaskplanRules;
  var LS_ME = 'taskplan-jira-me-v1';
  var ex = null, dirty = false, timer = null;

  function $(id) { return document.getElementById(id); }

  // ---- 탭 전환 ----
  function showTab(which) {
    $('calView').style.display = which === 'cal' ? '' : 'none';
    $('jiraView').style.display = which === 'jira' ? '' : 'none';
    $('tabCal').classList.toggle('on', which === 'cal');
    $('tabJira').classList.toggle('on', which === 'jira');
    try { history.replaceState(null, '', which === 'jira' ? '#jira' : location.pathname + location.search); } catch (e) {}
  }
  $('tabCal').addEventListener('click', function () { showTab('cal'); });
  $('tabJira').addEventListener('click', function () { showTab('jira'); });

  // ---- 요청자 정보 기억 (이 브라우저) ----
  function loadMe() {
    var me = { requester: '최유민', team: '프로젝트영업팀' };
    try { var s = JSON.parse(localStorage.getItem(LS_ME)); if (s) { me.requester = s.requester || me.requester; me.team = s.team || me.team; } } catch (e) {}
    $('jReq').value = me.requester; $('jTeam').value = me.team;
  }
  function saveMe() { try { localStorage.setItem(LS_ME, JSON.stringify({ requester: $('jReq').value, team: $('jTeam').value })); } catch (e) {} }

  // ---- 구분에 따른 화면 구성 ----
  function applyType() {
    var t = $('jType').value;
    $('jOrgBox').style.display = t === '신규' ? '' : 'none';
    $('jMBox').style.display = t === '비노출' ? 'none' : '';
    $('jDesignBox').style.display = t === '비노출' ? 'none' : '';
    $('jDesignLabel').textContent = t === '신규' ? '디자인 링크' : '피그마 링크';
    $('jPlanLabel').textContent = (t === '비노출' ? '기획서' : '기획요건') + ' 시트 링크 (해당 탭 주소)';
    $('jPcLabel').textContent = t === '비노출' ? '작업내용 (한 줄 = 항목 하나)' : '작업내용 [PC] (한 줄 = 항목 하나, 앞에 공백 2칸 = 하위 항목)';
  }

  function suggestWork() {
    if (!ex || dirty) return;
    var s = C.suggest(ex, $('jType').value);
    $('jPc').value = s.pc.join('\n');
    $('jM').value = s.m.join('\n');
  }

  function lines(id) { return $(id).value.split('\n'); }

  function render() {
    var type = $('jType').value;
    var time = $('jTime').value;
    var r = C.build({
      type: type, name: $('jName').value.trim(), org: $('jOrg').value.trim(), domain: $('jDomain').value.trim(),
      dateText: C.formatDate($('jDate').value), time: time, exposure: $('jExposure').value,
      planLink: $('jPlan').value.trim(), designLink: $('jDesign').value.trim(),
      requester: $('jReq').value.trim(), team: $('jTeam').value.trim(),
      pcLines: lines('jPc'), mLines: lines('jM')
    });
    $('jTitle').value = r.title;
    $('jBody').value = r.body;
    var warn = r.warnings.slice();
    var d = $('jDate').value;
    if (d) {
      var rules = R.makeRules();
      if (!rules.isDeployDay(d)) warn.push('배포 희망일이 배포 가능일(화·목, 공휴일 제외)이 아닙니다.');
    }
    if (time === '16:30') warn.push('16:30은 긴급배포입니다. 긴급배포는 특수한 사유가 있을 때만 가능합니다.');
    $('jWarn').innerHTML = warn.map(function (w) { return '<li>' + w.replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }) + '</li>'; }).join('');
  }

  function analyze() {
    var text = $('jSheet').value;
    if (!text.trim()) { ex = null; $('jMsg').textContent = ''; return; }
    var parsed;
    try { parsed = C.extract(C.parseDelimited(text)); } catch (e) { parsed = null; }
    if (!parsed || (!parsed.name && !parsed.domain)) {
      ex = null;
      $('jMsg').innerHTML = '<span class="warn">시트 형식을 인식하지 못했습니다. 기획 요건 시트 탭 전체(Ctrl+A)를 복사했는지 확인하세요. 아래 항목은 직접 입력해도 됩니다.</span>';
      return;
    }
    ex = parsed; dirty = false;
    if (ex.type) $('jType').value = ex.type;
    $('jName').value = ex.name; $('jOrg').value = ex.org; $('jDomain').value = ex.domain;
    $('jDate').value = ex.date; $('jExposure').value = ex.exposure; $('jDesign').value = ex.design;
    applyType(); suggestWork(); render();
    $('jMsg').innerHTML = '<span class="ok">시트를 읽었습니다.</span> 요청 구분: ' + (ex.type || '시트에 체크 없음 (직접 선택)') +
      ' · 도메인: ' + (ex.domain || '-') + '. 기획요건 시트 링크는 직접 붙여넣어 주세요.';
  }

  $('jSheet').addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(analyze, 250); });
  $('jType').addEventListener('change', function () { applyType(); suggestWork(); render(); });
  ['jExposure', 'jName', 'jOrg', 'jDomain', 'jDate', 'jTime', 'jPlan', 'jDesign'].forEach(function (id) {
    $(id).addEventListener('input', render); $(id).addEventListener('change', render);
  });
  ['jReq', 'jTeam'].forEach(function (id) { $(id).addEventListener('input', function () { saveMe(); render(); }); });
  ['jPc', 'jM'].forEach(function (id) { $(id).addEventListener('input', function () { dirty = true; render(); }); });

  // ---- 복사 ----
  function copy(text) {
    var done = function () { $('copied').textContent = '복사했습니다.'; setTimeout(function () { $('copied').textContent = ''; }, 1800); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else fallback();
    function fallback() {
      var ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { alert('복사에 실패했습니다. 직접 선택해서 복사해 주세요.'); }
      document.body.removeChild(ta);
    }
  }
  $('copyTitle').addEventListener('click', function () { copy($('jTitle').value); });
  $('copyBody').addEventListener('click', function () { copy($('jBody').value); });

  loadMe(); applyType(); render();
  if (location.hash === '#jira') showTab('jira');
})();
