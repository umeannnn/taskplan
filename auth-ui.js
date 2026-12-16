/* 구글 로그인 / 로그아웃 / 멤버 초대 화면 */
(function () {
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function post(url, body) {
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { j._status = r.status; return j; }); });
  }

  function showLogin(info) {
    $('loginView').style.display = 'flex';
    $('loginMsg').textContent = '';
    if (info && info.reason === 'not_invited' && info.email) {
      $('loginMsg').innerHTML = '<span class="warn">' + esc(info.email) + ' 계정은 초대되지 않았습니다. 관리자에게 초대를 요청해 주세요.</span>';
    }
    if (info.firebase) return firebaseBtn(info);
    if (window.google && window.google.accounts) return renderBtn(info);
    var s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.defer = true;
    s.onload = function () { renderBtn(info); };
    s.onerror = function () { $('loginMsg').innerHTML = '<span class="warn">구글 로그인 화면을 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.</span>'; };
    document.head.appendChild(s);
  }
  // Firebase 로그인 (구글 계정)
  function loadScript(src) {
    return new Promise(function (ok, no) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
  }
  function firebaseBtn(info) {
    var V = 'https://www.gstatic.com/firebasejs/10.12.2/';
    $('gsiBtn').innerHTML = '<button class="primary" id="fbLogin" type="button" style="height:44px;padding:0 22px;font-size:15px">Google 계정으로 로그인</button>';
    $('fbLogin').addEventListener('click', function () {
      $('loginMsg').textContent = '로그인 창을 여는 중...';
      loadScript(V + 'firebase-app-compat.js').then(function () { return loadScript(V + 'firebase-auth-compat.js'); }).then(function () {
        if (!window.firebase.apps.length) window.firebase.initializeApp(info.firebase);
        var auth = window.firebase.auth();
        return auth.signInWithPopup(new window.firebase.auth.GoogleAuthProvider()).then(function (res) { return res.user.getIdToken(); });
      }).then(function (idToken) {
        $('loginMsg').textContent = '확인 중...';
        return post('/api/auth', { idToken: idToken });
      }).then(function (j) {
        if (j.ok) { location.reload(); return; }
        if (j.error === 'not_invited') $('loginMsg').innerHTML = '<span class="warn">' + esc(j.email) + ' 계정은 초대되지 않았습니다. 관리자에게 초대를 요청해 주세요.</span>';
        else $('loginMsg').innerHTML = '<span class="warn">로그인에 실패했습니다. 다시 시도해 주세요.</span>';
      }).catch(function (e) {
        var c = e && e.code;
        $('loginMsg').innerHTML = '<span class="warn">' + (c === 'auth/popup-closed-by-user' || c === 'auth/cancelled-popup-request' ? '로그인 창이 닫혔습니다. 다시 눌러 주세요.' :
          c === 'auth/unauthorized-domain' ? '이 주소가 Firebase 승인 도메인에 없습니다. 관리자에게 알려 주세요.' :
          c === 'auth/popup-blocked' ? '팝업이 차단되었습니다. 팝업을 허용한 뒤 다시 눌러 주세요.' : '로그인에 실패했습니다. 다시 시도해 주세요.') + '</span>';
      });
    });
  }
  function renderBtn(info) {
    window.google.accounts.id.initialize({
      client_id: info.clientId,
      callback: function (resp) {
        $('loginMsg').textContent = '확인 중...';
        post('/api/auth', { credential: resp.credential }).then(function (j) {
          if (j.ok) { location.reload(); return; }
          if (j.error === 'not_invited') $('loginMsg').innerHTML = '<span class="warn">' + esc(j.email) + ' 계정은 초대되지 않았습니다. 관리자에게 초대를 요청해 주세요.</span>';
          else $('loginMsg').innerHTML = '<span class="warn">로그인에 실패했습니다. 다시 시도해 주세요.</span>';
        }).catch(function () { $('loginMsg').innerHTML = '<span class="warn">로그인에 실패했습니다. 다시 시도해 주세요.</span>'; });
      }
    });
    window.google.accounts.id.renderButton($('gsiBtn'), { theme: 'outline', size: 'large', text: 'signin_with', locale: 'ko', width: 280 });
  }

  // ---- 멤버 관리 (관리자) ----
  function renderMembers(j) {
    var h = '<div class="hint">관리자</div>' + (j.admins || []).map(function (e) { return '<div class="memrow"><span>' + esc(e) + '</span><span class="tag">관리자</span></div>'; }).join('');
    h += '<div class="hint" style="margin-top:10px">초대한 계정</div>';
    h += (j.members || []).length ? j.members.map(function (m) {
      return '<div class="memrow"><span>' + esc(m.email) + '</span><button class="danger" data-rm="' + esc(m.email) + '" style="height:28px;padding:0 10px">초대 취소</button></div>';
    }).join('') : '<div class="hint">아직 초대한 계정이 없습니다.</div>';
    $('memList').innerHTML = h;
    Array.prototype.forEach.call($('memList').querySelectorAll('[data-rm]'), function (b) {
      b.addEventListener('click', function () {
        if (!confirm(b.getAttribute('data-rm') + ' 초대를 취소할까요? 이 계정은 더 이상 접속할 수 없습니다.')) return;
        post('/api/members', { op: 'remove', email: b.getAttribute('data-rm') }).then(function (r) { if (r.members) renderMembers(r); else alert('처리하지 못했습니다.'); });
      });
    });
  }
  function openMembers() {
    $('memMsg').textContent = '';
    fetch('/api/members').then(function (r) { return r.json(); }).then(function (j) { renderMembers(j); $('memDlg').showModal(); })
      .catch(function () { alert('멤버 목록을 불러오지 못했습니다.'); });
  }
  $('memAdd').addEventListener('click', function () {
    var email = $('memEmail').value.trim();
    if (!email) return;
    post('/api/members', { op: 'add', email: email }).then(function (r) {
      if (r.members) { $('memEmail').value = ''; $('memMsg').innerHTML = '<span class="ok">초대했습니다. 이 계정으로 구글 로그인하면 사용할 수 있습니다.</span>'; renderMembers(r); }
      else $('memMsg').innerHTML = '<span class="warn">' + (r.error === 'bad_email' ? '이메일 형식을 확인해 주세요.' : '처리하지 못했습니다.') + '</span>';
    });
  });
  $('memEmail').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('memAdd').click(); } });
  $('memClose').addEventListener('click', function () { $('memDlg').close(); });
  $('memBtn').addEventListener('click', openMembers);
  $('logoutBtn').addEventListener('click', function () { try { localStorage.removeItem('taskplan-cache-v1'); } catch (e) {} post('/api/auth', { op: 'logout' }).then(function () { location.reload(); }); });

  // ---- 시작: 로그인 상태 확인 ----
  fetch('/api/auth').then(function (r) { return r.json(); }).then(function (info) {
    if (!info.enabled) return; // 로그인 설정 전에는 기존처럼 열려 있음
    if (info.signedIn) {
      $('userBox').style.display = 'flex';
      $('userEmail').textContent = info.email;
      if (info.role === 'admin') $('memBtn').style.display = '';
      return;
    }
    showLogin(info);
  }).catch(function () {});

  window.TaskplanAuth = { showLogin: function () { fetch('/api/auth').then(function (r) { return r.json(); }).then(function (i) { if (i.enabled) showLogin(i); }); } };
})();
