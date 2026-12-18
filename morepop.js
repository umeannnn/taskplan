/* "+N건 더보기" 를 누르면 그 날의 일정을 전부 작은 팝업으로 보여준다 (캘린더 두 곳 공통) */
(function () {
  var pop = document.createElement('div');
  pop.id = 'morePop'; pop.style.display = 'none'; document.body.appendChild(pop);
  var cur = null, openedAt = 0;
  function close() { pop.style.display = 'none'; pop.innerHTML = ''; cur = null; }
  function open(cell) {
    var d = cell.getAttribute('data-d');
    var dn = cell.querySelector('.d span');
    var h = '<div class="mh"><b>' + d.slice(5).replace('-', '/') + '</b> 일정 ' + cell.querySelectorAll('.chip').length + '건<button type="button" class="mx" aria-label="닫기">✕</button></div><div class="ml">';
    Array.prototype.forEach.call(cell.querySelectorAll('.chip'), function (c) {
      var k = c.cloneNode(true);
      k.removeAttribute('draggable'); k.classList.remove('xtra'); k.removeAttribute('data-req'); k.removeAttribute('data-key');
      Array.prototype.forEach.call(k.querySelectorAll('.ck'), function (x) { x.removeAttribute('data-id'); x.removeAttribute('data-key'); });
      h += '<div class="mi">' + k.outerHTML + '</div>';
    });
    pop.innerHTML = h + '</div><div class="mf">날짜를 눌러 상세 보기</div>';
    pop.style.display = 'block'; cur = cell; openedAt = Date.now();
    var r = cell.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight;
    var left = Math.min(Math.max(8, r.left + r.width / 2 - pw / 2), window.innerWidth - pw - 8);
    var top = r.bottom + 4; if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 4);
    pop.style.left = left + 'px'; pop.style.top = top + 'px';
  }
  ['grid', 'repGrid'].forEach(function (id) {
    var g = document.getElementById(id); if (!g) return;
    g.addEventListener('click', function (e) {
      var m = e.target.closest && e.target.closest('.more');
      if (!m) return;
      e.stopPropagation();
      var cell = m.closest('.cell');
      if (cur === cell) close(); else open(cell);
    }, true);
  });
  pop.addEventListener('click', function (e) {
    if (e.target.closest('.mx')) { close(); return; }
    var c = cur, d = c && c.getAttribute('data-d'); close();
    if (c && d) c.click(); // 날짜 선택 → 오른쪽에 상세 표시
  });
  document.addEventListener('click', function (e) { if (cur && !pop.contains(e.target) && !(e.target.closest && e.target.closest('.more'))) close(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  window.addEventListener('scroll', function (e) { if (cur && Date.now() - openedAt > 400 && !pop.contains(e.target)) close(); }, true); window.addEventListener('resize', close);
  new MutationObserver(function () { if (cur && !document.body.contains(cur)) close(); }).observe(document.body, { childList: true, subtree: true });
})();
