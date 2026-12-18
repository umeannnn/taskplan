/* 채용관 배포 규칙 (브라우저/Node 공용)
 * - 배포일: 화/목 (공휴일 제외). 정기 10:30, 긴급 16:30
 * - stg2 배포 요청일: 배포일 이전의 가장 가까운 정기배포일(화/목)
 * - 브랜치 배포 요청일: stg2 요청일 기준 영업일 3일 전
 * - 영업일: 월~금, 공휴일/휴무일 제외
 */
(function (root) {
  var DEFAULT_HOLIDAYS = {
    '2026-01-01': '신정',
    '2026-02-16': '설날 연휴', '2026-02-17': '설날', '2026-02-18': '설날 연휴',
    '2026-03-02': '삼일절 대체공휴일',
    '2026-05-01': '근로자의 날',
    '2026-05-05': '어린이날',
    '2026-05-25': '부처님오신날 대체공휴일',
    '2026-06-03': '지방선거',
    '2026-08-17': '광복절 대체공휴일',
    '2026-09-24': '추석 연휴', '2026-09-25': '추석', '2026-09-28': '추석 대체공휴일',
    '2026-10-05': '개천절 대체공휴일',
    '2026-10-09': '한글날',
    '2026-12-25': '성탄절',
    '2027-01-01': '신정',
    '2027-02-08': '설날 연휴', '2027-02-09': '설날 대체공휴일',
    '2027-03-01': '삼일절',
    '2027-05-05': '어린이날',
    '2027-05-13': '부처님오신날',
    '2027-08-16': '광복절 대체공휴일',
    '2027-09-14': '추석 연휴', '2027-09-15': '추석', '2027-09-16': '추석 연휴',
    '2027-10-04': '개천절 대체공휴일',
    '2027-10-11': '한글날 대체공휴일',
    '2027-12-27': '성탄절 대체공휴일'
  };

  var TIMES = { regular: '10:30', urgent: '16:30' };

  function parse(s) {
    var p = s.split('-');
    return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
  }
  function iso(d) {
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
  }
  function addDays(s, n) {
    var d = parse(s);
    d.setUTCDate(d.getUTCDate() + n);
    return iso(d);
  }

  // holidays: { 'YYYY-MM-DD': label }
  function makeRules(holidays) {
    var H = holidays || DEFAULT_HOLIDAYS;
    function isHoliday(s) { return Object.prototype.hasOwnProperty.call(H, s); }
    function isBusinessDay(s) {
      var w = parse(s).getUTCDay();
      return w !== 0 && w !== 6 && !isHoliday(s);
    }
    function isDeployDay(s) {
      var w = parse(s).getUTCDay();
      return (w === 2 || w === 4) && !isHoliday(s);
    }
    function prevDeployDay(s) {
      var d = addDays(s, -1);
      for (var i = 0; i < 400; i++) {
        if (isDeployDay(d)) return d;
        d = addDays(d, -1);
      }
      return null;
    }
    function subBusinessDays(s, n) {
      var d = s, left = n;
      for (var i = 0; i < 800 && left > 0; i++) {
        d = addDays(d, -1);
        if (isBusinessDay(d)) left--;
      }
      return d;
    }
    // 그날이 영업일이면 그날, 아니면 바로 다음 영업일
    function nextBusinessDay(s) {
      var d = s;
      for (var i = 0; i < 60; i++) { if (isBusinessDay(d)) return d; d = addDays(d, 1); }
      return s;
    }
    // s 다음 날부터 세어 n번째 영업일
    function addBusinessDays(s, n) {
      var d = s, left = n;
      for (var i = 0; i < 400 && left > 0; i++) { d = addDays(d, 1); if (isBusinessDay(d)) left--; }
      return d;
    }
    // 배포 요청 1건 -> 4개 일정
    function schedule(dateStr, kind) {
      var stg2 = prevDeployDay(dateStr);
      var branch = stg2 ? subBusinessDays(stg2, 3) : null;
      return {
        deploy: { date: dateStr, time: TIMES[kind] },
        stg2: stg2,
        branch: branch
      };
    }
    return { isHoliday: isHoliday, isBusinessDay: isBusinessDay, isDeployDay: isDeployDay,
      prevDeployDay: prevDeployDay, subBusinessDays: subBusinessDays, nextBusinessDay: nextBusinessDay, addBusinessDays: addBusinessDays, schedule: schedule };
  }

  var api = { DEFAULT_HOLIDAYS: DEFAULT_HOLIDAYS, TIMES: TIMES, makeRules: makeRules, parse: parse, iso: iso, addDays: addDays };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TaskplanRules = api;
})(typeof window !== 'undefined' ? window : this);
