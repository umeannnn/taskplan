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
    $('plansView').style.display = which === 'plans' ? 'block' : 'none';
    $('repView').style.display = which === 'rep' ? '' : 'none';
    $('tabReport').classList.toggle('on', which === 'rep');
    $('tabCal').classList.toggle('on', which === 'cal');
    $('tabJira').classList.toggle('on', which === 'jira');
    $('tabPlans').classList.toggle('on', which === 'plans');
    try { history.replaceState(null, '', which === 'cal' ? location.pathname + location.search : '#' + which); } catch (e) {}
  }
  $('tabCal').addEventListener('click', function () { showTab('cal'); });
  $('tabJira').addEventListener('click', function () { showTab('jira'); });
  $('tabReport').addEventListener('click', function () { showTab('rep'); });
  $('tabPlans').addEventListener('click', function () { showTab('plans'); });

  // ---- 요청자 정보 기억 (이 브라우저) ----
  function loadMe() {
    var me = { requester: '최유민', team: '프로젝트영업팀' };
    try { var s = JSON.parse(localStorage.getItem(LS_ME)); if (s) { me.requester = s.requester || me.requester; me.team = s.team || me.team; } } catch (e) {}
    $('jReq').value = me.requester; $('jTeam').value = me.team;
  }
  function saveMe() { try { localStorage.setItem(LS_ME, JSON.stringify({ requester: $('jReq').value, team: $('jTeam').value })); } catch (e) {} }

  // ---- 구분에 따른 화면 구성 ----
  // 비노출 작업내용은 항상 고정 (입력·시트 내용과 무관)
  var FIXED_HIDE = ['노출 → 비노출', '사람인 어드민 > 채용관 관리 > 채용관 구분값 비노출', 'Datalab 비노출'];
  function applyType() {
    var t = $('jType').value;
    $('jPc').readOnly = t === '비노출';
    if (t === '비노출') $('jPc').value = FIXED_HIDE.join('\n');
    else if ($('jPc').dataset.fixed === '1') { $('jPc').value = ''; dirty = false; }
    $('jPc').dataset.fixed = t === '비노출' ? '1' : '';
    $('jOrgBox').style.display = t === '신규' ? '' : 'none';
    $('jMBox').style.display = t === '비노출' ? 'none' : '';
    $('jDesignBox').style.display = t === '비노출' ? 'none' : '';
    $('jDesignLabel').textContent = t === '신규' ? '디자인 링크' : '피그마 링크';
    $('jPlanLabel').textContent = (t === '비노출' ? '기획서' : '기획요건') + ' 시트 링크 (해당 탭 주소)';
    $('jPcLabel').textContent = t === '비노출' ? '작업내용 (비노출은 고정 문구라 수정할 수 없습니다)' : '작업내용 [PC] (한 줄 = 항목 하나, 앞에 공백 2칸 = 하위 항목)';
  }

  var skipped = [], tabWarn = '', inferred = '';
  function suggestWork() {
    if (!ex || dirty) return;
    var t = $('jType').value;
    if (!t) { skipped = []; return; }
    var s = C.suggest(ex, t);
    $('jPc').value = s.pc.join('\n');
    $('jM').value = s.m.join('\n');
    skipped = s.skipped || [];
  }

  function esc(s) { return String(s).replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }); }
  function renderMsg() {
    if (!ex) return;
    var h = '<span class="ok">시트를 읽었습니다.</span> 요청 구분: ' +
      ($('jType').value ? esc($('jType').value) + (ex.type ? '' : inferred && $('jType').value === inferred ? ' (시트에 체크가 없어 추가설명 기준으로 추정 — 맞는지 확인하세요)' : ' (시트에 체크가 없어 직접 선택)') : '<span class="warn">시트에 체크가 없습니다. 직접 선택해 주세요.</span>') +
      ' · 도메인: ' + esc(ex.domain || '-') + '. 기획요건 링크는 위 "시트 링크" 칸의 주소가 들어갑니다 (붙여넣기만 했다면 그 칸에 링크를 넣어 주세요).';
    if (tabWarn) h += '<br><span class="warn">' + esc(tabWarn) + '</span>';
    if (skipped.length) h += '<br>시트에 체크·기재돼 있지만 작업내용에 넣지 않은 항목: ' + esc(skipped.join(', ')) + ' (필요하면 아래 작업내용에 직접 추가하세요)';
    $('jMsg').innerHTML = h;
  }

  // 기획요건 링크: http(s) 주소일 때만 사용 (엉뚱한 텍스트가 들어가지 않도록)
  function planLinkValue() {
    var v = ($('jPlan').value || $('jLink').value || '').trim();
    return /^https?:\/\/\S+$/.test(v) ? v : '';
  }
  function lines(id) { return $(id).value.split('\n'); }

  function render() {
    var type = $('jType').value;
    var time = $('jTime').value;
    if (!type) {
      $('jTitle').value = ''; $('jBody').value = '';
      $('jWarn').innerHTML = '<li>요청 구분(신규/리뉴얼/비노출)을 선택하면 제목과 내용이 만들어집니다.</li>';
      return;
    }
    var r = C.build({
      type: type, name: $('jName').value.trim(), org: $('jOrg').value.trim(), domain: $('jDomain').value.trim(),
      dateText: C.formatDate($('jDate').value), time: time, exposure: $('jExposure').value,
      planLink: planLinkValue(), designLink: $('jDesign').value.trim(),
      requester: $('jReq').value.trim(), team: $('jTeam').value.trim(),
      pcLines: type === '비노출' ? FIXED_HIDE : lines('jPc'), mLines: type === '비노출' ? [] : lines('jM')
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
    ex = parsed; dirty = false; setEditing('');
    // 요청 구분 체크가 없으면 추가설명의 "비노출 요청"/"리뉴얼"/"신규 요청" 문구로 추정
    inferred = '';
    if (!$('jPreType').value && !ex.type) {
      var ext = (ex.extra || []).join(' ');
      if (/비노출\s*요청/.test(ext)) inferred = '비노출';
      else if (/리뉴얼\s*요청/.test(ext)) inferred = '리뉴얼';
      else if (/신규\s*요청/.test(ext)) inferred = '신규';
    }
    $('jType').value = $('jPreType').value || ex.type || inferred || '';
    var tabTyped = $('jTab').value.trim();
    tabWarn = (tabTyped && ex.domain && tabTyped.toLowerCase() !== ex.domain.toLowerCase())
      ? '입력한 탭 이름(' + tabTyped + ')과 시트의 도메인명(' + ex.domain + ')이 다릅니다. 다른 탭을 읽었을 수 있으니 확인하세요.' : '';
    $('jName').value = ex.name; $('jOrg').value = ex.org; $('jDomain').value = ex.domain;
    $('jDate').value = ex.date; $('jExposure').value = ex.exposure; $('jDesign').value = ex.design;
    applyType(); suggestWork(); render(); renderMsg();
  }

  // ---- 링크 + 탭 이름으로 불러오기 ----
  var LS_LINK = 'taskplan-jira-link-v1';
  function showLoadError(html) { $('jMsg').innerHTML = '<span class="warn">' + html + '</span>'; }
  function loadSheet() {
    var link = $('jLink').value.trim(), tab = $('jTab').value.trim();
    var idm = /\/d\/([A-Za-z0-9_-]{20,100})/.exec(link);
    var gidm = /[#&?]gid=(\d+)/.exec(link);
    if (!idm) { showLoadError('시트 링크를 확인해 주세요. (https://docs.google.com/spreadsheets/d/... 형식)'); return; }
    if (!tab && !gidm) { showLoadError('시트 탭 이름(도메인)을 입력하거나, 탭 주소(gid 포함)를 링크로 붙여넣어 주세요.'); return; }
    try { localStorage.setItem(LS_LINK, link.replace(/[#&?]gid=\d+/, '')); } catch (e) {}
    var btn = $('jLoad'); btn.disabled = true; btn.textContent = '불러오는 중...';
    $('jMsg').textContent = '';
    fetch('/api/sheet?id=' + encodeURIComponent(idm[1]) + (tab ? '&tab=' + encodeURIComponent(tab) : '&gid=' + gidm[1]))
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j.csv) {
          $('jSheet').value = j.csv;
          analyze();
          if (ex) $('jPlan').value = link;
          render();
          return;
        }
        if (j.error === 'not_public') {
          showLoadError('이 시트는 로그인 없이는 읽을 수 없습니다. 시트 공유 설정을 "링크가 있는 모든 사용자 - 보기"로 바꾸거나, 아래 \'직접 붙여넣기\'를 사용하세요.');
          $('jPasteBox').open = true;
        } else if (j.error === 'too_large') showLoadError('시트가 너무 큽니다. 직접 붙여넣기를 사용하세요.');
        else showLoadError('시트를 불러오지 못했습니다. 링크와 탭 이름을 확인하거나 직접 붙여넣기를 사용하세요.');
      })
      .catch(function () { showLoadError('시트를 불러오지 못했습니다. 잠시 후 다시 시도하거나 직접 붙여넣기를 사용하세요.'); })
      .then(function () { btn.disabled = false; btn.textContent = '시트 불러와서 작성'; });
  }
  $('jLoad').addEventListener('click', loadSheet);
  $('jTab').addEventListener('keydown', function (e) { if (e.key === 'Enter') loadSheet(); });
  try { var savedLink = localStorage.getItem(LS_LINK); if (savedLink) $('jLink').value = savedLink; } catch (e) {}
  // 링크 칸에 시트 내용을 통째로 붙여넣은 경우 → 붙여넣기 칸으로 옮겨서 처리
  // (입력칸은 줄바꿈을 지워 버리므로 paste 이벤트에서 원본을 가로챈다)
  $('jLink').addEventListener('paste', function (e) {
    var t = e.clipboardData && e.clipboardData.getData('text');
    if (t && (/[\t\n]/.test(t))) {
      e.preventDefault();
      $('jSheet').value = t; $('jPasteBox').open = true;
      clearTimeout(timer); analyze();
    }
  });
  $('jLink').addEventListener('input', render);

  $('jSheet').addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(analyze, 250); });
  $('jType').addEventListener('change', function () { applyType(); suggestWork(); render(); renderMsg(); });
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
  // ---- 기획서 저장 (리스트 + 캘린더) ----
  var editingId = '';
  function setEditing(id, label) {
    editingId = id || '';
    $('editBar').style.display = editingId ? 'block' : 'none';
    $('editText').textContent = editingId ? '저장된 기획서를 수정 중입니다' + (label ? ': ' + label : '') + ' (저장하면 덮어씁니다)' : '';
  }
  $('newDraft').addEventListener('click', function () { setEditing(''); $('calMsg').textContent = ''; });

  function savePlan() {
    var Cal = window.TaskplanCal, msg = $('calMsg');
    function fail(t) { msg.className = 'warn'; msg.textContent = t; return Promise.resolve({ ok: false }); }
    var type = $('jType').value, name = $('jName').value.trim(), date = $('jDate').value;
    var kind16 = $('jTime').value === '16:30', inCal = $('inCal').checked;
    if (!type || !name) return fail('요청 구분과 채용관명이 있어야 저장할 수 있습니다.');
    if (inCal) {
      if (!date) return fail('캘린더에 등록하려면 배포 희망일이 필요합니다. (캘린더 등록을 끄면 날짜 없이 저장됩니다)');
      if (!Cal.isDeployDay(date)) return fail('배포 희망일이 배포 가능일(화·목, 공휴일 제외)이 아니라 캘린더에 등록할 수 없습니다.');
      var cur = editingId ? Cal.state.plans.filter(function (p) { return p.id === editingId; })[0] : null;
      if (date < Cal.todayStr() && !(cur && cur.requestId)) return fail('이미 지난 날짜는 캘린더에 새로 등록할 수 없습니다.');
      if (kind16 && $('jUrgentReason').value.trim().length < 10) return fail('긴급배포는 사유(10자 이상)를 입력해야 합니다.');
    }
    var plan = {
      id: editingId, type: type, name: name, org: $('jOrg').value.trim(), domain: $('jDomain').value.trim(), date: date,
      time: $('jTime').value, exposure: $('jExposure').value, planLink: planLinkValue(), designLink: $('jDesign').value.trim(),
      requester: $('jReq').value.trim(), team: $('jTeam').value.trim(), pc: $('jPc').value, m: $('jM').value,
      title: $('jTitle').value, body: $('jBody').value, urgentReason: kind16 ? $('jUrgentReason').value.trim() : '', inCalendar: inCal
    };
    return Cal.op({ op: 'savePlan', plan: plan }).then(function (r) {
      if (!r.ok) { msg.className = 'warn'; msg.textContent = r.message; return r; }
      setEditing(r.savedId || editingId, name);
      msg.className = 'ok';
      msg.textContent = '저장했습니다.' + (inCal ? ' ' + Cal.fmt(date) + ' 캘린더에도 등록됐습니다.' : '');
      return r;
    });
  }
  function syncUrgent() { $('jUrgentBox').style.display = $('jTime').value === '16:30' ? '' : 'none'; }
  $('jTime').addEventListener('change', syncUrgent); syncUrgent();
  $('savePlan').addEventListener('click', savePlan);

  // 저장된 기획서를 폼으로 불러와 수정
  window.JiraUI = {
    edit: function (p) {
      ex = null; dirty = true; skipped = []; tabWarn = '';
      $('jType').value = p.type; $('jExposure').value = p.exposure || ''; $('jName').value = p.name; $('jOrg').value = p.org || '';
      $('jDomain').value = p.domain || ''; $('jDate').value = p.date || ''; $('jTime').value = p.time || '10:30';
      $('jPlan').value = p.planLink || ''; $('jDesign').value = p.designLink || '';
      $('jReq').value = p.requester || ''; $('jTeam').value = p.team || '';
      $('jPc').value = p.pc || ''; $('jM').value = p.m || ''; $('jUrgentReason').value = p.urgentReason || '';
      $('inCal').checked = !!p.inCalendar; $('jSheet').value = ''; $('jMsg').textContent = ''; $('calMsg').textContent = '';
      $('jPc').dataset.fixed = '';
      applyType(); syncUrgent(); render(); setEditing(p.id, p.name);
      showTab('jira');
    },
    showTab: showTab
  };

  $('copyTitle').addEventListener('click', function () { copy($('jTitle').value); });
  $('copyBody').addEventListener('click', function () { copy($('jBody').value); if ($('autoCal').checked) savePlan(); });

  loadMe(); applyType(); render();
  if (location.hash === '#jira') showTab('jira');
  if (location.hash === '#plans') showTab('plans');
  if (location.hash === '#rep') showTab('rep');
})();
