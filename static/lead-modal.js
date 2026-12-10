/* 정책 받기 신청 팝업(지시서 2026-11-13) — static/lead-modal.css, templates/partials/lead_modal.html.
   사이트 전체의 [data-lead-trigger] 버튼(정책 받기/정책 받아보기/정책 문의 전부)을 한 곳에서
   위임(document 클릭)으로 받아 이 팝업 하나를 연다.

   lead_form_enabled=false(지시서 2026-11-16 §2, 관리자 페이지 생기기 전까지)면 신청 폼
   대신 전화·문자 안내("contact" 뷰)를 먼저 보여준다. true가 되면 원래 신청 폼("form" 뷰)이
   열리고, 전송은 site.lead_endpoint로 POST한다. 엔드포인트가 비어 있거나 전송이 실패하면
   "접수됨" 화면 대신 전화 안내 화면을 보여준다 — 접수 안 됐는데 됐다고 보이면 안 된다는
   지시서 원칙. */
(function () {
  'use strict';

  var backdrop = document.querySelector('[data-lm-backdrop]');
  if (!backdrop) return;

  var modal = backdrop.querySelector('[data-lm-modal]');
  var closeBtn = backdrop.querySelector('[data-lm-close]');
  var views = {
    contact: backdrop.querySelector('[data-lm-view="contact"]'),
    form: backdrop.querySelector('[data-lm-view="form"]'),
    success: backdrop.querySelector('[data-lm-view="success"]'),
    error: backdrop.querySelector('[data-lm-view="error"]')
  };
  var viewTitleIds = { contact: 'lmTitleContact', form: 'lmTitleForm', success: 'lmTitleSuccess', error: 'lmTitleError' };
  var form = backdrop.querySelector('[data-lm-form]');
  var nameInput = backdrop.querySelector('[data-lm-input="name"]');
  var shopInput = backdrop.querySelector('[data-lm-input="shop"]');
  var phoneInput = backdrop.querySelector('[data-lm-input="phone"]');
  var consentInput = backdrop.querySelector('[data-lm-input="consent"]');
  var submitBtn = backdrop.querySelector('[data-lm-submit]');
  var consentToggle = backdrop.querySelector('[data-lm-consent-toggle]');
  var consentDetail = backdrop.querySelector('[data-lm-consent-detail]');
  var honeypot = backdrop.querySelector('.lm-honeypot input');
  var confirmBtns = Array.prototype.slice.call(backdrop.querySelectorAll('[data-lm-confirm]'));

  // 유입추적 고도화 지시서(2026-12-08) §1-6 — "어떻게 알게 되셨어요?" 선택 입력
  var hfToggle = backdrop.querySelector('[data-lm-hf-toggle]');
  var hfBody = backdrop.querySelector('[data-lm-hf-body]');
  var hfChips = Array.prototype.slice.call(backdrop.querySelectorAll('[data-lm-hf-chip]'));
  var hfTextWrap = backdrop.querySelector('[data-lm-hf-text]');
  var hfTextInput = backdrop.querySelector('[data-lm-input="how_found_text"]');
  var howFound = '';
  var SEARCH_LIKE = { naver: 1, google: 1, ai: 1 };
  var ctaLoc = null;
  var formStarted = false;

  if (hfToggle) {
    hfToggle.addEventListener('click', function () {
      var willShow = hfBody.hidden;
      hfBody.hidden = !willShow;
      hfToggle.setAttribute('aria-expanded', String(willShow));
    });
  }
  hfChips.forEach(function (chip) {
    chip.addEventListener('click', function () {
      var val = chip.getAttribute('data-lm-hf-chip');
      var already = chip.classList.contains('is-active');
      hfChips.forEach(function (c) { c.classList.remove('is-active'); });
      if (already) {
        howFound = '';
      } else {
        chip.classList.add('is-active');
        howFound = val;
      }
      if (hfTextWrap) hfTextWrap.hidden = !SEARCH_LIKE[howFound];
    });
  });

  var SITE = window.ENTER_SITE || {};
  var SUBMIT_LABEL = submitBtn.textContent;
  var lastFocused = null;

  // 관리자 백업/감시 지시서(2026-12-08) §사이트 쪽 소수정 — 접수 전송 실패 시 localStorage에
  // 보관해 두고, 다음 방문(페이지 로드) 때 조용히 한 번 재전송한다. 전화·문자 안내 화면은
  // 기존 그대로(이 재전송은 백그라운드일 뿐 UX를 바꾸지 않는다).
  var PENDING_LEAD_KEY = 'enter_pending_lead_v1';
  function stashPendingLead(payload) {
    try { localStorage.setItem(PENDING_LEAD_KEY, JSON.stringify(payload)); } catch (e) { /* 조용히 무시 */ }
  }
  function retryPendingLeadIfAny() {
    if (!SITE.leadEndpoint) return;
    var raw;
    try { raw = localStorage.getItem(PENDING_LEAD_KEY); } catch (e) { return; }
    if (!raw) return;
    var payload;
    try { payload = JSON.parse(raw); } catch (e) { try { localStorage.removeItem(PENDING_LEAD_KEY); } catch (e2) {} return; }
    payload.delayed_submit = true;
    fetch(SITE.leadEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        return { res: res, data: data };
      });
    }).then(function (result) {
      if (result.res.ok && result.data.ok) {
        try { localStorage.removeItem(PENDING_LEAD_KEY); } catch (e) { /* 조용히 무시 */ }
      }
      // 실패하면 다음 방문 때 다시 시도하도록 그대로 둔다.
    }).catch(function () { /* 다음 방문 때 재시도 */ });
  }

  function showView(name) {
    Object.keys(views).forEach(function (k) {
      if (views[k]) views[k].hidden = (k !== name);
    });
    modal.setAttribute('aria-labelledby', viewTitleIds[name]);
  }

  // ---------- 전화번호: 자동 하이픈 + 검증 ----------
  function formatPhone(raw) {
    var d = raw.replace(/\D/g, '').slice(0, 11);
    if (d.length < 4) return d;
    if (d.indexOf('02') === 0) {
      if (d.length <= 5) return d.slice(0, 2) + '-' + d.slice(2);
      if (d.length <= 9) return d.slice(0, 2) + '-' + d.slice(2, d.length - 4) + '-' + d.slice(-4);
      return d.slice(0, 2) + '-' + d.slice(2, 6) + '-' + d.slice(6, 10);
    }
    if (d.length <= 7) return d.slice(0, 3) + '-' + d.slice(3);
    if (d.length <= 10) return d.slice(0, 3) + '-' + d.slice(3, d.length - 4) + '-' + d.slice(-4);
    return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7, 11);
  }
  // 010/011/016~019 또는 지역번호: 0으로 시작하는 9~11자리 숫자(지시서 2026-11-13 단순 규칙)
  function isValidPhone(raw) {
    var d = raw.replace(/\D/g, '');
    return /^0\d{8,10}$/.test(d);
  }
  function isValidShop(raw) { return raw.trim().length >= 2; }
  function isValidName(raw) { return raw.trim().length >= 2; }

  function toggleFieldError(name, on) {
    var input = backdrop.querySelector('[data-lm-input="' + name + '"]');
    var err = backdrop.querySelector('[data-lm-error="' + name + '"]');
    if (input) input.classList.toggle('is-error', !!on);
    if (err) err.hidden = !on;
  }

  function updateSubmitState() {
    var ok = isValidName(nameInput.value) && isValidShop(shopInput.value) && isValidPhone(phoneInput.value) && consentInput.checked;
    submitBtn.disabled = !ok;
  }

  // 유입추적 고도화 지시서(2026-12-08) §1-2 form_start — 셋 중 아무 칸이나 처음 입력될 때 1회
  function trackFormStart() {
    if (formStarted) return;
    formStarted = true;
    if (window.ENTER_TRACK_EVENT) window.ENTER_TRACK_EVENT('form_start', {});
  }

  phoneInput.addEventListener('input', function () {
    phoneInput.value = formatPhone(phoneInput.value);
    if (!phoneInput.classList.contains('is-error')) { /* 입력 중엔 조용히 */ }
    trackFormStart();
    updateSubmitState();
  });
  nameInput.addEventListener('input', function () { trackFormStart(); updateSubmitState(); });
  shopInput.addEventListener('input', function () { trackFormStart(); updateSubmitState(); });
  consentInput.addEventListener('change', updateSubmitState);

  nameInput.addEventListener('blur', function () { toggleFieldError('name', !isValidName(nameInput.value)); });
  shopInput.addEventListener('blur', function () { toggleFieldError('shop', !isValidShop(shopInput.value)); });
  phoneInput.addEventListener('blur', function () { toggleFieldError('phone', !isValidPhone(phoneInput.value)); });
  nameInput.addEventListener('focus', function () { toggleFieldError('name', false); });
  shopInput.addEventListener('focus', function () { toggleFieldError('shop', false); });
  phoneInput.addEventListener('focus', function () { toggleFieldError('phone', false); });

  consentToggle.addEventListener('click', function () {
    var willShow = consentDetail.hidden;
    consentDetail.hidden = !willShow;
    consentToggle.setAttribute('aria-expanded', String(willShow));
  });

  // ---------- 열기/닫기 ----------
  var FOCUSABLE_SEL = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function visibleFocusables() {
    return Array.prototype.slice.call(modal.querySelectorAll(FOCUSABLE_SEL)).filter(function (el) {
      return el.offsetParent !== null && el.getAttribute('tabindex') !== '-1';
    });
  }

  function onKeydown(e) {
    if (e.key === 'Escape' || e.keyCode === 27) { close(); return; }
    if (e.key !== 'Tab' && e.keyCode !== 9) return;
    var items = visibleFocusables();
    if (!items.length) return;
    var first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  function resetForm() {
    form.reset();
    toggleFieldError('name', false);
    toggleFieldError('shop', false);
    toggleFieldError('phone', false);
    consentDetail.hidden = true;
    consentToggle.setAttribute('aria-expanded', 'false');
    if (hfBody) hfBody.hidden = true;
    if (hfToggle) hfToggle.setAttribute('aria-expanded', 'false');
    hfChips.forEach(function (c) { c.classList.remove('is-active'); });
    howFound = '';
    if (hfTextWrap) hfTextWrap.hidden = true;
    formStarted = false;
    updateSubmitState();
    submitBtn.textContent = SUBMIT_LABEL;
  }

  function open(triggerEl, opts) {
    opts = opts || {};
    lastFocused = (triggerEl && triggerEl.focus) ? triggerEl : document.activeElement;
    ctaLoc = (triggerEl && window.ENTER_TRACK_LOC) ? window.ENTER_TRACK_LOC(triggerEl) : (opts.autoOpen ? 'auto' : null);
    resetForm();
    showView(SITE.leadFormEnabled ? 'form' : 'contact');
    backdrop.hidden = false;
    requestAnimationFrame(function () { backdrop.classList.add('is-open'); });
    document.documentElement.classList.add('lm-scroll-lock');
    document.addEventListener('keydown', onKeydown);
    // 광고랜딩 지시서(2026-12-07) — 자동 열림 + 모바일(폭<768)이면 입력칸에 포커스하지
    // 않는다(키보드가 바로 올라와 화면을 가리는 것을 막음). PC·수동 열림은 기존 그대로.
    var skipFocus = opts.autoOpen && window.innerWidth < 768;
    if (SITE.leadFormEnabled && !skipFocus) setTimeout(function () { nameInput.focus(); }, 60);
    if (window.ENTER_TRACK) window.ENTER_TRACK(opts.autoOpen ? 'lead_autoopen' : 'lead_open');
  }

  function close() {
    backdrop.classList.remove('is-open');
    document.documentElement.classList.remove('lm-scroll-lock');
    document.removeEventListener('keydown', onKeydown);
    setTimeout(function () { backdrop.hidden = true; }, 260);
    if (lastFocused && lastFocused.focus) lastFocused.focus();
  }

  backdrop.addEventListener('click', function (e) { if (e.target === backdrop) close(); });
  // 광고랜딩 지시서(2026-12-07) 검증 중 발견 — 이름 칸에 포커스가 있는 상태(PC 자동/수동
  // 열림 전부 해당)에서 닫기(×) 버튼을 누르면, mousedown이 먼저 이름 칸을 blur시켜
  // 에러 문구가 끼어들며 레이아웃이 밀리고, 그 바람에 mouseup이 버튼을 벗어나 닫히지
  // 않는 경우가 있었다(Playwright로 재현). 닫기 버튼 mousedown에서 기본 포커스 이동을
  // 막아 이 밀림 자체를 없앤다 — 어차피 닫히면 폼은 다음 열 때 reset된다.
  closeBtn.addEventListener('mousedown', function (e) { e.preventDefault(); });
  closeBtn.addEventListener('click', close);
  confirmBtns.forEach(function (btn) { btn.addEventListener('click', close); });

  // 모바일 앱형화면 지시서(2026-12-01 §1201c-4-3) — 바텀시트 끌어내려 닫기.
  var handle = backdrop.querySelector('.lm-handle');
  if (handle && window.initSheetDrag) window.initSheetDrag(modal, handle, close);

  // ---------- 전송 ----------
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var nameOk = isValidName(nameInput.value);
    var shopOk = isValidShop(shopInput.value);
    var phoneOk = isValidPhone(phoneInput.value);
    toggleFieldError('name', !nameOk);
    toggleFieldError('shop', !shopOk);
    toggleFieldError('phone', !phoneOk);
    if (!nameOk) { nameInput.focus(); return; }
    if (!shopOk) { shopInput.focus(); return; }
    if (!phoneOk) { phoneInput.focus(); return; }
    if (!consentInput.checked) return;
    if (honeypot && honeypot.value) return; // 스팸봇 — 조용히 무시, 전송 안 함

    // 유입추적 고도화 지시서(2026-12-08) §1-6 — 옛 sessionStorage attribution 대신
    // enter-track.js가 들고 있는 vid/sid(기기 식별)로 접수를 연결한다. referrer·utm_*는
    // 지금 페이지 기준으로만(과거 attribution 저장 없이도 서버가 vid로 첫/마지막 유입을
    // 따로 채운다 — lib/tracking_ingest.php의 tracking_lookup_lead_attribution()).
    var ctx = window.ENTER_TRACK_CTX || {};
    var qp = new URLSearchParams(location.search);
    var payload = {
      name: nameInput.value.trim(),
      shop_name: shopInput.value.trim(),
      phone: phoneInput.value.replace(/[^0-9]/g, ''),
      session_id: ctx.sid || '',
      vid: ctx.vid || '',
      // 1211 — 세션을 연 페이지의 원래 리퍼러(사이트 안 이동이면 document.referrer는 우리 주소라 유입경로가 안 됨)
      referrer: (typeof ctx.sessRef === 'string' ? ctx.sessRef : (document.referrer || '')),
      utm_source: qp.get('utm_source') || '',
      utm_medium: qp.get('utm_medium') || '',
      utm_campaign: qp.get('utm_campaign') || '',
      landing_page: location.pathname,
      submit_page: location.pathname,
      submitted_at: new Date().toISOString(),
      consent: true,
      cta_loc: ctaLoc || '',
      how_found: howFound,
      how_found_text: (hfTextInput && !hfTextWrap.hidden) ? hfTextInput.value.trim().slice(0, 60) : ''
    };

    if (!SITE.leadEndpoint) {
      showView('error');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = '전송 중...';

    fetch(SITE.leadEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        return { res: res, data: data };
      });
    }).then(function (result) {
      submitBtn.textContent = SUBMIT_LABEL;
      if (!result.res.ok || !result.data.ok) {
        // 유입추적 고도화 지시서(2026-12-08) §4 — 접수 전송 실패 기록(화면은 기존처럼
        // 전화 안내로만 — showView('error')는 그대로, 사용자 경험 변경 없음).
        if (window.ENTER_TRACK_EVENT) window.ENTER_TRACK_EVENT('form_error', { el_kind: 'server', loc: ctaLoc || '' });
        stashPendingLead(payload);
        showView('error');
        return;
      }
      showView('success');
      if (window.ENTER_TRACK) { window.ENTER_TRACK('generate_lead'); window.ENTER_TRACK('lead_submit'); }
      if (window.ENTER_TRACK_EVENT) window.ENTER_TRACK_EVENT('form_submit', { lead_id: result.data.id || null });
    }).catch(function () {
      submitBtn.textContent = SUBMIT_LABEL;
      if (window.ENTER_TRACK_EVENT) window.ENTER_TRACK_EVENT('form_error', { el_kind: 'network', loc: ctaLoc || '' });
      stashPendingLead(payload);
      showView('error');
    });
  });

  // ---------- 전역 트리거: [data-lead-trigger] 전부 위임으로 받는다 ----------
  document.addEventListener('click', function (e) {
    var trigger = e.target.closest ? e.target.closest('[data-lead-trigger]') : null;
    if (!trigger) return;
    e.preventDefault();
    open(trigger);
  });

  // ---------- 자동 열림(광고랜딩 지시서 2026-12-07) ----------
  // data-lead-autoopen(페이지 루트) 또는 ?lead=open(문자·블로그 링크, 다른 쿼리와 공존)이면
  // 로드 직후 자동으로 연다. history는 건드리지 않아(아래 open() 자체가 pushState를 안 함)
  // 뒤로가기 한 번에 이전 사이트로 나갈 수 있다. 방문 기록·attribution은 base.html의 동기
  // 인라인 head 스크립트가 이 defer 스크립트보다 먼저 실행되어 이미 sessionStorage에 있다.
  try {
    var autoOpen = document.body.hasAttribute('data-lead-autoopen') ||
      new URLSearchParams(location.search).get('lead') === 'open';
    if (autoOpen) open(null, { autoOpen: true });
  } catch (e) { /* 조용히 무시 */ }

  retryPendingLeadIfAny();

  window.ENTER_LEAD_MODAL = { open: open, close: close };
})();
