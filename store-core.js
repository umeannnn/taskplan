/* 데이터 변경 규칙 (서버 api/data.js 와 브라우저 임시 저장 모드가 함께 사용) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TaskplanStore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  var TRASH_DAYS = 30;
  var MAX_NEW_RENEWAL = 2;
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  var TYPES = ['신규', '리뉴얼', '비노출'];
  var DAY = 86400000;

  function clean(v, n) { return String(v == null ? '' : v).slice(0, n); }
  function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  function normalize(d) {
    d = d || {};
    var rs = d.reportState || {};
    return { requests: d.requests || [], holidays: d.holidays || [], plans: d.plans || [], trash: d.trash || [], applied: d.applied || [],
      halls: d.halls || [], reportState: { done: rs.done || {}, moved: rs.moved || {} } };
  }

  // 휴지통에 30일이 지난 항목을 제거. 변경이 있으면 true
  function purgeExpired(data, now) {
    var before = data.trash.length;
    data.trash = data.trash.filter(function (t) { return now - Date.parse(t.deletedAt) < TRASH_DAYS * DAY; });
    return data.trash.length !== before;
  }

  function slotUsed(data, date, excludeId) {
    return data.requests.filter(function (x) {
      return x.id !== excludeId && x.date === date && x.kind === 'regular' && x.type !== '비노출';
    }).length;
  }

  // 요청 필드 검증. 오류 코드 또는 null
  function checkRequest(data, r, excludeId) {
    if (!DATE_RE.test(r.date || '')) return { error: 'bad_date', status: 400 };
    if (['regular', 'urgent'].indexOf(r.kind) < 0) return { error: 'bad_kind', status: 400 };
    if (TYPES.indexOf(r.type) < 0) return { error: 'bad_type', status: 400 };
    if (!r.title) return { error: 'title_required', status: 400 };
    if (r.kind === 'urgent' && r.urgentReason.length < 10) return { error: 'urgent_reason_required', status: 400 };
    if (r.kind === 'regular' && r.type !== '비노출' && slotUsed(data, r.date, excludeId) >= MAX_NEW_RENEWAL) return { error: 'slot_full', status: 409 };
    return null;
  }

  function makeRequest(r) {
    return {
      title: clean(r.title, 100).trim(), type: r.type, kind: r.kind, date: r.date,
      requester: clean(r.requester, 40), jira: clean(r.jira, 40), memo: clean(r.memo, 300),
      urgentReason: r.kind === 'urgent' ? clean(r.urgentReason, 300).trim() : ''
    };
  }

  // 보고서 일정용 채용관(이름 + 운영기간) 검증. { error, status } 또는 { value }
  function checkHall(h) {
    h = h || {};
    var name = clean(h.name, 100).trim();
    if (!name) return { error: 'name_required', status: 400 };
    if (!DATE_RE.test(h.start || '') || !DATE_RE.test(h.end || '')) return { error: 'bad_period', status: 400 };
    if (h.end < h.start) return { error: 'bad_period_order', status: 400 };
    var rd = h.reportDay === undefined || h.reportDay === '' ? 2 : Math.floor(Number(h.reportDay));
    if (!(rd >= 0 && rd <= 31)) return { error: 'bad_day', status: 400 }; // 0 = 말일
    return { value: { name: name, start: h.start, end: h.end, reportDay: rd } };
  }
  // m: 월간 보고서 작성, r: 결과보고서 작성, x<반복일정 id>: 추가로 제공해야 하는 데이터 등 직접 만든 반복 일정
  var REF_RE = /^(?:[mr]|x[a-z0-9]{1,20}):\d{4}-\d{2}-\d{2}$/;

  // 반복 일정 검증. { error, status } 또는 { value }
  function checkItem(it) {
    it = it || {};
    var name = clean(it.name, 100).trim();
    if (!name) return { error: 'name_required', status: 400 };
    var freq = ['once', 'weekly', 'monthly'].indexOf(it.freq) >= 0 ? it.freq : 'weekly';
    var out = { name: name, freq: freq, shift: ['next', 'prev', 'none'].indexOf(it.shift) >= 0 ? it.shift : 'next' };
    if (freq === 'once') {
      if (!DATE_RE.test(it.date || '')) return { error: 'bad_date', status: 400 };
      out.date = it.date;
    } else if (freq === 'weekly') {
      var w = Number(it.weekday), iv = Math.floor(Number(it.interval) || 1);
      if (!(w >= 1 && w <= 5) || w !== Math.floor(w)) return { error: 'bad_weekday', status: 400 };
      out.weekday = w; out.interval = Math.min(Math.max(iv, 1), 8);
    } else {
      var m = Number(it.dom), iv2 = Math.floor(Number(it.interval) || 1);
      if (!(m >= 0 && m <= 31) || m !== Math.floor(m)) return { error: 'bad_day', status: 400 };
      out.dom = m; out.interval = Math.min(Math.max(iv2, 1), 12); // dom 0 = 말일
      // 한 달에 두 번(예: 15일·말일) — dom2 가 있으면 같은 달에 한 번 더
      if (it.dom2 !== undefined && it.dom2 !== null && it.dom2 !== '') {
        var m2 = Number(it.dom2);
        if (!(m2 >= 0 && m2 <= 31) || m2 !== Math.floor(m2)) return { error: 'bad_day', status: 400 };
        out.dom2 = m2;
      }
    }
    return { value: out };
  }

  function cleanPlan(p) {
    var time = p.time === '16:30' ? '16:30' : '10:30';
    return {
      id: p.id ? clean(p.id, 40) : '',
      type: p.type, name: clean(p.name, 100).trim(), org: clean(p.org, 100), domain: clean(p.domain, 60),
      date: clean(p.date, 10), time: time, exposure: clean(p.exposure, 10),
      planLink: clean(p.planLink, 500), designLink: clean(p.designLink, 500),
      requester: clean(p.requester, 40), team: clean(p.team, 40),
      pc: clean(p.pc, 8000), m: clean(p.m, 8000),
      title: clean(p.title, 300), body: clean(p.body, 20000),
      urgentReason: clean(p.urgentReason, 300).trim(),
      inCalendar: !!p.inCalendar
    };
  }

  var DOW = ['일', '월', '화', '수', '목', '금', '토'];
  function koDate(iso) {
    var d = new Date(iso + 'T00:00:00Z');
    return (d.getUTCMonth() + 1) + '월 ' + d.getUTCDate() + '일(' + DOW[d.getUTCDay()] + ')';
  }
  // 저장된 기획서 내용의 배포 희망일 줄을 새 날짜로 교체
  function replaceDateInBody(body, iso, time) {
    return String(body || '').replace(/(\*\s*(?:희망 배포일|배포 희망일)\s*:\s*)[^\n]*/, function (m, pre) { return pre + koDate(iso) + (time ? ' ' + time : ''); });
  }

  function removeRequest(data, id) {
    var found = null;
    data.requests = data.requests.filter(function (x) { if (x.id === id) { found = x; return false; } return true; });
    return found;
  }

  // 변경 적용. data 를 직접 수정하고 { error, status, notice, savedId } 를 돌려준다. 오류가 나면 data 는 그대로.
  function applyOp(data, body, now) {
    var nowIso = new Date(now).toISOString();
    var res = {};
    var op = body && body.op;

    if (op === 'addRequest') {
      var item = makeRequest(body.request || {});
      var err = checkRequest(data, item, null);
      if (err) return err;
      item.id = newId(); item.createdAt = nowIso;
      data.requests.push(item);

    } else if (op === 'setDone') {
      // 요청 완료 체크: step = deploy | stg2 | branch
      var rq0 = data.requests.filter(function (x) { return x.id === body.id; })[0];
      if (!rq0) return { error: 'request_not_found', status: 404 };
      if (['deploy', 'stg2', 'branch'].indexOf(body.step) < 0) return { error: 'bad_step', status: 400 };
      rq0.done = rq0.done || {};
      if (body.done) rq0.done[body.step] = nowIso; else delete rq0.done[body.step];

    } else if (op === 'moveRequest') {
      // 일정 드래그로 배포일 변경 (연결된 기획서 날짜도 함께 수정)
      var mv = data.requests.filter(function (x) { return x.id === body.id; })[0];
      if (!mv) return { error: 'request_not_found', status: 404 };
      if (!DATE_RE.test(body.date || '')) return { error: 'bad_date', status: 400 };
      var wd = new Date(body.date + 'T00:00:00Z').getUTCDay();
      if (wd !== 2 && wd !== 4) return { error: 'not_deploy_day', status: 400 };
      var e4 = checkRequest(data, Object.assign({}, mv, { date: body.date }), mv.id);
      if (e4) return e4;
      if (mv.date !== body.date) {
        mv.date = body.date; delete mv.done; delete mv.stg2Date; delete mv.branchDate;
        data.plans.forEach(function (p) {
          if (p.requestId !== mv.id) return;
          p.date = body.date; p.body = replaceDateInBody(p.body, body.date, p.time); p.updatedAt = nowIso;
        });
      }

    } else if (op === 'moveStep') {
      // stg2 / 브랜치 요청일 직접 수정 (date 가 비어 있으면 자동 계산으로 되돌림)
      var ms = data.requests.filter(function (x) { return x.id === body.id; })[0];
      if (!ms) return { error: 'request_not_found', status: 404 };
      if (body.step !== 'stg2' && body.step !== 'branch') return { error: 'bad_step', status: 400 };
      var key = body.step === 'stg2' ? 'stg2Date' : 'branchDate';
      if (!body.date) { delete ms[key]; }
      else {
        if (!DATE_RE.test(body.date)) return { error: 'bad_date', status: 400 };
        var wd2 = new Date(body.date + 'T00:00:00Z').getUTCDay();
        if (wd2 === 0 || wd2 === 6) return { error: 'not_business_day', status: 400 };
        if (body.date > ms.date) return { error: 'step_after_deploy', status: 400 };
        if (body.step === 'stg2' && ms.branchDate && body.date < ms.branchDate) return { error: 'step_order', status: 400 };
        if (body.step === 'branch' && ms.stg2Date && body.date > ms.stg2Date) return { error: 'step_order', status: 400 };
        ms[key] = body.date;
      }
      if (ms.done) delete ms.done[body.step];

    } else if (op === 'deleteRequest') {
      removeRequest(data, body.id);
      data.plans.forEach(function (p) { if (p.requestId === body.id) { p.requestId = ''; p.inCalendar = false; } });

    } else if (op === 'addHoliday') {
      var h = body.holiday || {};
      if (!DATE_RE.test(h.date || '')) return { error: 'bad_date', status: 400 };
      data.holidays = data.holidays.filter(function (x) { return x.date !== h.date; });
      data.holidays.push({ date: h.date, label: clean(h.label, 30) || '휴무' });

    } else if (op === 'deleteHoliday') {
      data.holidays = data.holidays.filter(function (x) { return x.date !== body.date; });

    } else if (op === 'savePlan') {
      var p = cleanPlan(body.plan || {});
      if (TYPES.indexOf(p.type) < 0) return { error: 'bad_type', status: 400 };
      if (!p.name) return { error: 'name_required', status: 400 };
      if (p.date && !DATE_RE.test(p.date)) return { error: 'bad_date', status: 400 };
      var existing = p.id ? data.plans.filter(function (x) { return x.id === p.id; })[0] : null;
      if (p.id && !existing) return { error: 'plan_not_found', status: 404 };
      var linked = existing && existing.requestId ? data.requests.filter(function (x) { return x.id === existing.requestId; })[0] : null;

      var reqFields = null;
      if (p.inCalendar) {
        if (!p.date) return { error: 'bad_date', status: 400 };
        reqFields = makeRequest({ title: p.name, type: p.type, kind: p.time === '16:30' ? 'urgent' : 'regular',
          date: p.date, requester: p.requester, urgentReason: p.urgentReason });
        var e2 = checkRequest(data, reqFields, linked ? linked.id : null);
        if (e2) return e2;
      }
      // 검증 통과 후 반영
      var reqId = '';
      if (reqFields) {
        if (linked) { if (linked.date !== reqFields.date || linked.kind !== reqFields.kind) delete linked.done, delete linked.stg2Date, delete linked.branchDate; Object.keys(reqFields).forEach(function (k) { linked[k] = reqFields[k]; }); reqId = linked.id; }
        else { reqFields.id = newId(); reqFields.createdAt = nowIso; data.requests.push(reqFields); reqId = reqFields.id; }
      } else if (linked) {
        removeRequest(data, linked.id);
      }
      p.requestId = reqId;
      p.updatedAt = nowIso;
      if (existing) { p.createdAt = existing.createdAt; data.plans[data.plans.indexOf(existing)] = p; }
      else { p.id = newId(); p.createdAt = nowIso; data.plans.push(p); }
      res.savedId = p.id;

    } else if (op === 'deletePlan') {
      var plan = data.plans.filter(function (x) { return x.id === body.id; })[0];
      if (!plan) return { error: 'plan_not_found', status: 404 };
      data.plans = data.plans.filter(function (x) { return x.id !== body.id; });
      var rq = plan.requestId ? removeRequest(data, plan.requestId) : null;
      data.trash.push({ id: plan.id, plan: plan, request: rq, deletedAt: nowIso });

    } else if (op === 'restorePlan') {
      var t = data.trash.filter(function (x) { return x.id === body.id; })[0];
      if (!t) return { error: 'trash_not_found', status: 404 };
      data.trash = data.trash.filter(function (x) { return x.id !== body.id; });
      var rp = t.plan; rp.requestId = '';
      if (t.request) {
        var rr = t.request;
        var e3 = checkRequest(data, rr, null);
        if (e3) { rp.inCalendar = false; res.notice = '기획서는 복구했지만 캘린더 일정은 복구하지 못했습니다. (' + (e3.error === 'slot_full' ? '해당 날짜 정기배포 신규·리뉴얼 마감' : '일정 정보 오류') + ')'; }
        else { rr.id = newId(); data.requests.push(rr); rp.requestId = rr.id; rp.inCalendar = true; }
      } else rp.inCalendar = false;
      data.plans.push(rp);
      res.savedId = rp.id;

    } else if (op === 'addHall') {
      var ch = checkHall(body.hall);
      if (ch.error) return ch;
      var nh = Object.assign({ id: newId(), createdAt: nowIso }, ch.value);
      data.halls.push(nh);
      res.savedId = nh.id;

    } else if (op === 'updateHall') {
      var uh = data.halls.filter(function (x) { return x.id === body.id; })[0];
      if (!uh) return { error: 'hall_not_found', status: 404 };
      var cu = checkHall(body.hall);
      if (cu.error) return cu;
      Object.assign(uh, cu.value);

    } else if (op === 'deleteHall') {
      data.halls = data.halls.filter(function (x) { return x.id !== body.id; });
      ['done', 'moved'].forEach(function (k) {
        Object.keys(data.reportState[k]).forEach(function (key) { if (key.indexOf(body.id + '|') === 0) delete data.reportState[k][key]; });
      });

    } else if (op === 'addHallItem') {
      var ah = data.halls.filter(function (x) { return x.id === body.hallId; })[0];
      if (!ah) return { error: 'hall_not_found', status: 404 };
      var ci = checkItem(body.item);
      if (ci.error) return ci;
      ah.items = ah.items || [];
      var ni = Object.assign({ id: newId().replace(/[^a-z0-9]/g, '').slice(0, 14) }, ci.value);
      ah.items.push(ni);
      res.savedId = ni.id;

    } else if (op === 'updateHallItem') {
      var uh2 = data.halls.filter(function (x) { return x.id === body.hallId; })[0];
      var ui = uh2 && (uh2.items || []).filter(function (x) { return x.id === body.itemId; })[0];
      if (!ui) return { error: 'hall_not_found', status: 404 };
      var cj = checkItem(body.item);
      if (cj.error) return cj;
      ['date', 'weekday', 'dom', 'interval'].forEach(function (k) { delete ui[k]; });
      Object.assign(ui, cj.value);

    } else if (op === 'deleteHallItem') {
      var dh = data.halls.filter(function (x) { return x.id === body.hallId; })[0];
      if (!dh) return { error: 'hall_not_found', status: 404 };
      dh.items = (dh.items || []).filter(function (x) { return x.id !== body.itemId; });
      ['done', 'moved'].forEach(function (k) {
        Object.keys(data.reportState[k]).forEach(function (key) { if (key.indexOf(body.hallId + '|x' + body.itemId + ':') === 0) delete data.reportState[k][key]; });
      });

    } else if (op === 'setReportDone') {
      if (!data.halls.some(function (x) { return x.id === body.id; })) return { error: 'hall_not_found', status: 404 };
      if (!REF_RE.test(body.ref || '')) return { error: 'bad_date', status: 400 };
      var dk = body.id + '|' + body.ref;
      if (body.done) data.reportState.done[dk] = nowIso; else delete data.reportState.done[dk];

    } else if (op === 'moveReport') {
      // 이번 회차만 다른 날짜로 이동 (ref = 원래 회차, to = 옮길 날짜, 빈 값이면 원래대로)
      if (!data.halls.some(function (x) { return x.id === body.id; })) return { error: 'hall_not_found', status: 404 };
      if (!REF_RE.test(body.ref || '')) return { error: 'bad_date', status: 400 };
      var mk = body.id + '|' + body.ref;
      if (!body.to) { delete data.reportState.moved[mk]; }
      else {
        if (!DATE_RE.test(body.to)) return { error: 'bad_date', status: 400 };
        data.reportState.moved[mk] = body.to;
      }
      delete data.reportState.done[mk];

    } else if (op === 'purgePlan') {
      data.trash = data.trash.filter(function (x) { return x.id !== body.id; });

    } else if (op === 'emptyTrash') {
      data.trash = [];

    } else {
      return { error: 'bad_op', status: 400 };
    }
    return res;
  }

  return { TRASH_DAYS: TRASH_DAYS, MAX_NEW_RENEWAL: MAX_NEW_RENEWAL, normalize: normalize, purgeExpired: purgeExpired, applyOp: applyOp };
});
