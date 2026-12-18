/* 날짜 입력칸 보강
   - 연도는 4자리까지만, 숫자만 이어서 쳐도 20260105 → 2026-01-05 로 자동 입력 (월·일은 0,1 처럼 두 자리로)
   - 오른쪽 달력 버튼으로 기존처럼 달력에서 고를 수도 있음
   - 기존 코드가 쓰는 .value (YYYY-MM-DD 또는 빈 값), .min 은 그대로 동작 */
(function () {
  var nativeSet = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  var nativeGet = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').get;

  function format(digits) {
    var s = digits.slice(0, 4);
    if (digits.length > 4) s += '-' + digits.slice(4, 6);
    if (digits.length > 6) s += '-' + digits.slice(6, 8);
    return s;
  }
  function validDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var d = new Date(s + 'T00:00:00Z');
    return !isNaN(d) && d.toISOString().slice(0, 10) === s;
  }
  // 입력 도중 편의: 월·일의 첫 자리가 크면 앞에 0을 붙인다 (월 2~9 → 02~09, 일 4~9 → 04~09)
  function smart(digits, prevDigits) {
    if (digits.length <= prevDigits.length) return digits; // 지우는 중에는 건드리지 않음
    if (digits.length === 5 && digits[4] > '1') digits = digits.slice(0, 4) + '0' + digits[4];
    else if (digits.length === 7 && digits[6] > '3') digits = digits.slice(0, 6) + '0' + digits[6];
    return digits;
  }

  function enhance(el) {
    if (el.__dateEnhanced) return;
    el.__dateEnhanced = true;
    var initial = el.getAttribute('value') || '';
    var minAttr = el.getAttribute('min') || '', maxAttr = el.getAttribute('max') || '';
    var flex = el.style.flex;
    el.type = 'text';
    el.setAttribute('inputmode', 'numeric');
    el.setAttribute('maxlength', '10');
    el.setAttribute('autocomplete', 'off');
    el.setAttribute('placeholder', el.getAttribute('placeholder') || 'YYYY-MM-DD');
    el.removeAttribute('min'); el.removeAttribute('max');

    var prev = '';
    function digitsOf(raw) { return String(raw || '').replace(/\D/g, '').slice(0, 8); }
    function current() { var d = digitsOf(nativeGet.call(el)); return d.length === 8 ? format(d) : ''; }

    // 기존 코드가 읽고 쓰는 value / min / max 를 흉내
    Object.defineProperty(el, 'value', {
      configurable: true,
      get: function () { var v = current(); return validDate(v) ? v : ''; },
      set: function (v) { v = String(v == null ? '' : v); nativeSet.call(el, validDate(v) ? v : (v === '' ? '' : format(digitsOf(v)))); prev = digitsOf(nativeGet.call(el)); check(); }
    });
    Object.defineProperty(el, 'min', { configurable: true, get: function () { return minAttr; }, set: function (v) { minAttr = String(v || ''); check(); } });
    Object.defineProperty(el, 'max', { configurable: true, get: function () { return maxAttr; }, set: function (v) { maxAttr = String(v || ''); check(); } });

    function check() {
      var raw = nativeGet.call(el), d = digitsOf(raw), msg = '';
      if (d.length && d.length < 8) msg = '날짜를 YYYY-MM-DD 형식으로 모두 입력해 주세요.';
      else if (d.length === 8) {
        var v = format(d);
        if (!validDate(v)) msg = '존재하지 않는 날짜입니다.';
        else if (minAttr && v < minAttr) msg = '지난 날짜는 선택할 수 없습니다.';
        else if (maxAttr && v > maxAttr) msg = '선택할 수 없는 날짜입니다.';
      }
      el.setCustomValidity(msg);
      el.style.borderColor = msg && d.length === 8 ? '#dc2626' : '';
    }

    el.addEventListener('input', function () {
      var d = smart(digitsOf(nativeGet.call(el)), prev);
      var f = format(d);
      if (nativeGet.call(el) !== f) nativeSet.call(el, f);
      prev = d; check();
    });
    el.addEventListener('blur', check);
    el.addEventListener('paste', function (e) {
      var t = (e.clipboardData || window.clipboardData).getData('text');
      var d = digitsOf(t);
      if (d.length >= 6) { e.preventDefault(); nativeSet.call(el, format(d)); prev = d; check(); el.dispatchEvent(new Event('input', { bubbles: true })); }
    });

    // 달력 버튼
    var wrap = document.createElement('span');
    wrap.style.cssText = 'position:relative;display:block;min-width:0;' + (flex ? 'flex:' + flex + ';' : '');
    el.style.flex = '';
    el.parentNode.insertBefore(wrap, el); wrap.appendChild(el);
    el.style.paddingRight = '34px';
    var nat = document.createElement('input');
    nat.__dateEnhanced = true; nat.type = 'date'; nat.tabIndex = -1; nat.setAttribute('aria-hidden', 'true');
    nat.style.cssText = 'position:absolute;right:0;bottom:0;width:1px;height:1px;opacity:0;pointer-events:none;border:0;padding:0;min-height:0;';
    var btn = document.createElement('button');
    btn.type = 'button'; btn.title = '달력에서 선택'; btn.setAttribute('aria-label', '달력에서 선택'); btn.textContent = '📅';
    btn.style.cssText = 'position:absolute;right:4px;top:50%;transform:translateY(-50%);height:26px;width:28px;padding:0;border:0;background:transparent;cursor:pointer;font-size:15px;line-height:1;';
    wrap.appendChild(nat); wrap.appendChild(btn);
    btn.addEventListener('click', function () {
      nat.value = el.value || ''; if (minAttr) nat.min = minAttr; if (maxAttr) nat.max = maxAttr;
      try { nat.showPicker(); } catch (e) { try { nat.focus(); nat.click(); } catch (x) {} }
    });
    nat.addEventListener('change', function () {
      if (!nat.value) return;
      el.value = nat.value;
      el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
    });

    if (initial) el.value = initial;
    check();
  }

  function scan(root) { Array.prototype.forEach.call((root || document).querySelectorAll('input[type=date]'), enhance); }
  scan(document);
  new MutationObserver(function (list) {
    list.forEach(function (m) {
      Array.prototype.forEach.call(m.addedNodes, function (n) {
        if (n.nodeType !== 1) return;
        if (n.matches && n.matches('input[type=date]')) enhance(n); else if (n.querySelectorAll) scan(n);
      });
    });
  }).observe(document.body, { childList: true, subtree: true });
})();
