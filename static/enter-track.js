/* 유입추적 고도화 지시서(2026-12-08) §1 — 방문자 식별(localStorage enter_vid)·세션
   관리(30분 무활동 또는 광고/검색 유입 바뀜 → 새 세션)·페이지뷰·체류시간·스크롤·
   클릭·CTA·전화·문자·인트로·외부링크를 한 파일에서 모아 카페24 /api/collect.php로
   배치 전송한다. base.html의 옛 1회성 visit.php 인라인 스크립트를 대체.
   제외 기기(enter_exclude_me)는 base.html이 더 먼저 실행되는 동기 스크립트에서
   window.ENTER_EXCLUDED를 이미 정해 둔다 — 이 파일(defer)은 그걸 그대로 존중한다. */
(function () {
  'use strict';
  if (window.ENTER_EXCLUDED) return;
  if (window.ENTER_HOP_PAGE) return; // 1211 — 리디렉트 스텁(why.html)은 기록 안 함, 도착 페이지가 기록

  var SITE = window.ENTER_SITE || {};
  var ENDPOINT = SITE.collectEndpoint || '';

  // ---------- 저장소(localStorage, 차단되면 메모리로만) ----------
  var mem = {};
  var storageOk = true;
  try {
    localStorage.setItem('enter_probe', '1');
    localStorage.removeItem('enter_probe');
  } catch (e) { storageOk = false; }

  function lsGet(k) {
    if (!storageOk) return mem[k] || null;
    try { return localStorage.getItem(k); } catch (e) { return mem[k] || null; }
  }
  function lsSet(k, v) {
    if (!storageOk) { mem[k] = v; return; }
    try { localStorage.setItem(k, v); } catch (e) { mem[k] = v; }
  }

  function genId(len) {
    var chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    var out = '';
    var rnd;
    if (window.crypto && window.crypto.getRandomValues) {
      rnd = new Uint8Array(len);
      window.crypto.getRandomValues(rnd);
      for (var i = 0; i < len; i++) out += chars[rnd[i] % chars.length];
    } else {
      for (var j = 0; j < len; j++) out += chars[Math.floor(Math.random() * chars.length)];
    }
    return out;
  }

  // ---------- 방문자 ID(엔터_vid) — 저장소 차단 시 null(세션만 기록, 지시서 §1-1) ----------
  var vid = lsGet('enter_vid');
  if (!vid && storageOk) {
    vid = genId(22);
    lsSet('enter_vid', vid);
  }

  // ---------- 개인정보처럼 보이는 값(전화번호 패턴) 가리기 ----------
  function maskPhoneLike(s) {
    if (!s) return s;
    return s.replace(/0\d{1,2}[-\s]?\d{3,4}[-\s]?\d{4}\b/g, '***');
  }

  // ---------- 주소에서 읽을 파라미터(지시서 §1-3, 전부 저장) ----------
  var TRACK_PARAMS = [
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
    'n_media', 'n_query', 'n_rank', 'n_ad_group', 'n_ad', 'n_keyword_id', 'n_keyword',
    'n_campaign_type', 'n_ad_group_type', 'n_contract', 'NaPm',
    'gclid', 'gbraid', 'wbraid', 'msclkid', 'query', 'oquery'
  ];
  var qp = new URLSearchParams(location.search);
  var urlVals = {};
  var signalParts = [];
  for (var pi = 0; pi < TRACK_PARAMS.length; pi++) {
    var key = TRACK_PARAMS[pi];
    var val = qp.get(key) || '';
    if (val) val = maskPhoneLike(val);
    urlVals[key.toLowerCase()] = val;
    if (val) signalParts.push(key + '=' + val);
  }
  var signal = signalParts.sort().join('&');

  // ---------- 세션 판정(지시서 §1-1) — 30분 무활동 또는 유입 신호가 바뀌면 새 세션 ----------
  var now = Date.now();
  var storedSid = lsGet('enter_sid');
  var lastActive = parseInt(lsGet('enter_last_active') || '0', 10);
  var lastSignal = lsGet('enter_last_signal');
  if (lastSignal === null) lastSignal = '';
  var prevVisitNo = parseInt(lsGet('enter_visit_no') || '0', 10);
  var prevPageSeq = parseInt(lsGet('enter_page_seq') || '0', 10);
  var prevPath = lsGet('enter_last_path');

  var isNewSession = !storedSid ||
    (now - lastActive > 30 * 60 * 1000) ||
    (signal !== '' && signal !== lastSignal);

  var sid, visitNo, pageSeq;
  if (isNewSession) {
    sid = genId(22);
    visitNo = prevVisitNo + 1;
    pageSeq = 1;
    prevPath = null;
  } else {
    sid = storedSid;
    visitNo = prevVisitNo || 1;
    pageSeq = prevPageSeq + 1;
  }

  lsSet('enter_sid', sid);
  lsSet('enter_last_active', String(now));
  lsSet('enter_last_signal', signal);
  lsSet('enter_visit_no', String(visitNo));
  lsSet('enter_page_seq', String(pageSeq));
  lsSet('enter_last_path', location.pathname);

  // 1211 출처 보존 — 리디렉트 스텁(/about/, /why.html 등)을 거쳐 왔으면 document.referrer는 스텁
  // 주소다. 스텁이 넘기기 직전 적어 둔 원래 리퍼러(enter_hop)를 쓴다 — 같은 탭·15초 안·도착 경로가
  // 스텁이 보낸 곳과 같고·지금 리퍼러가 우리 사이트이거나 빈 경우만(그 밖엔 진짜 리퍼러 그대로).
  var landingRef = document.referrer || '';
  try {
    var hopRaw = sessionStorage.getItem('enter_hop');
    if (hopRaw) {
      sessionStorage.removeItem('enter_hop');
      var hop = JSON.parse(hopRaw);
      var refIsOwn = landingRef === '' || landingRef.indexOf(location.origin + '/') === 0;
      if (hop && typeof hop.r === 'string' && now - (hop.t || 0) < 15000 && hop.to === location.pathname && refIsOwn) {
        landingRef = hop.r;
      }
    }
  } catch (e) { /* sessionStorage 막힘 — 그냥 document.referrer */ }
  // 세션을 연 페이지의 원래 리퍼러 — 접수 폼이 "유입경로"로 보낸다(지금 페이지 리퍼러는 사이트 안 이동이라 우리 주소).
  if (isNewSession) lsSet('enter_sess_ref', landingRef);
  var sessRef = isNewSession ? landingRef : (lsGet('enter_sess_ref') || '');

  var ctx = {
    referrer: landingRef,
    landing_path: location.pathname,
    raw_query: maskPhoneLike(location.search || ''),
    screen: window.innerWidth + 'x' + window.innerHeight,
    lang: navigator.language || ''
  };
  for (var k in urlVals) { if (urlVals[k]) ctx[k] = urlVals[k]; }

  window.ENTER_TRACK_CTX = { vid: vid, sid: sid, visitNo: visitNo, sessRef: sessRef };

  // ---------- 위치 이름표(data-track-loc 또는 가장 가까운 section id) ----------
  function resolveLoc(el) {
    var withAttr = el.closest ? el.closest('[data-track-loc]') : null;
    if (withAttr) return withAttr.getAttribute('data-track-loc');
    var withSection = el.closest ? el.closest('section[id]') : null;
    if (withSection) return withSection.id;
    var withId = el.closest ? el.closest('[id]') : null;
    return withId ? withId.id : null;
  }
  window.ENTER_TRACK_LOC = resolveLoc;

  // ---------- 이벤트 큐 + 전송(묶어서, sendBeacon 우선 — 지시서 §1-2) ----------
  var queue = [];
  function push(type, fields) {
    var ev = { type: type, path: location.pathname };
    for (var f in fields) { if (fields[f] !== undefined && fields[f] !== null && fields[f] !== '') ev[f] = fields[f]; }
    queue.push(ev);
    if (queue.length >= 20) flush();
  }

  function flush() {
    if (!ENDPOINT || !queue.length) return;
    var batch = { vid: vid, sid: sid, visit_no: visitNo, ctx: ctx, events: queue.splice(0, 20) };
    var body = JSON.stringify(batch);
    var sent = false;
    try {
      if (navigator.sendBeacon) sent = navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'text/plain' }));
    } catch (e) { sent = false; }
    if (!sent && window.fetch) {
      fetch(ENDPOINT, {
        method: 'POST', body: body, headers: { 'Content-Type': 'text/plain' },
        keepalive: true, mode: 'cors', credentials: 'omit'
      }).catch(function () {});
    }
    if (queue.length) flush();
  }
  setInterval(flush, 10000);

  if (isNewSession) push('session_start', {});
  push('pageview', { title: document.title, prev_path: prevPath, seq: pageSeq });

  // ---------- 체류시간·스크롤(지시서 §1-2 engage) ----------
  var lastActivityAt = now;
  var activeSeconds = 0;
  var maxScrollBucket = 0;
  function markActivity() { lastActivityAt = Date.now(); }
  ['mousemove', 'touchstart', 'keydown'].forEach(function (evt) {
    document.addEventListener(evt, markActivity, { passive: true });
  });

  // ---------- 사람 행동 1회 감지(검색어·AI질문 추적강화 지시서 1209 ①) ----------
  // 포인터·스크롤·키 입력 중 하나라도 처음 일어나면 세션당 1번만 'human'을 보낸다.
  // 관리자 쪽 봇 판정(이 이벤트가 한 번도 없으면 봇 의심 후보)에 쓰인다.
  var humanSent = lsGet('enter_human_sid') === sid;
  // 1210 단서 — 무엇으로 처음 움직였는지(마우스/터치/펜/스크롤/키)를 label로 남긴다.
  function humanKind(e) {
    if (!e) return '';
    if (e.pointerType) return e.pointerType === 'touch' || e.pointerType === 'pen' ? e.pointerType : 'mouse';
    if (e.type === 'touchstart') return 'touch';
    if (e.type === 'keydown') return 'key';
    if (e.type === 'scroll') return 'scroll';
    return '';
  }
  function markHuman(e) {
    if (humanSent) return;
    humanSent = true;
    lsSet('enter_human_sid', sid);
    ['pointerdown', 'pointermove', 'scroll', 'keydown', 'touchstart'].forEach(function (evt) {
      window.removeEventListener(evt, markHuman, { passive: true, capture: true });
    });
    push('human', { label: humanKind(e) });
    flush();
  }
  if (!humanSent) {
    ['pointerdown', 'pointermove', 'scroll', 'keydown', 'touchstart'].forEach(function (evt) {
      window.addEventListener(evt, markHuman, { passive: true, capture: true });
    });
  }
  var scrollTicking = false;
  function computeScroll() {
    scrollTicking = false;
    markActivity();
    var doc = document.documentElement;
    var scrollable = Math.max(1, (doc.scrollHeight - doc.clientHeight));
    var pct = Math.min(100, Math.round((window.scrollY / scrollable) * 100));
    var bucket = pct >= 100 ? 100 : pct >= 75 ? 75 : pct >= 50 ? 50 : pct >= 25 ? 25 : 0;
    if (bucket > maxScrollBucket) maxScrollBucket = bucket;
  }
  window.addEventListener('scroll', function () {
    if (scrollTicking) return;
    scrollTicking = true;
    requestAnimationFrame(computeScroll);
  }, { passive: true });

  setInterval(function () {
    if (document.visibilityState === 'visible' && (Date.now() - lastActivityAt) <= 30000) {
      activeSeconds++;
    }
  }, 1000);

  function flushEngage() {
    push('engage', { seq: pageSeq, active_sec: activeSeconds, max_scroll: maxScrollBucket });
  }

  // ---------- 사이트 건강(지시서 §4) — 실사용 속도(LCP/CLS/INP, 지원 브라우저만) ----------
  var perf = {};
  try {
    if (window.PerformanceObserver) {
      var supported = PerformanceObserver.supportedEntryTypes || [];
      if (supported.indexOf('largest-contentful-paint') !== -1) {
        new PerformanceObserver(function (list) {
          var entries = list.getEntries();
          if (entries.length) perf.lcp = Math.round(entries[entries.length - 1].startTime);
        }).observe({ type: 'largest-contentful-paint', buffered: true });
      }
      if (supported.indexOf('layout-shift') !== -1) {
        perf.cls = 0;
        new PerformanceObserver(function (list) {
          list.getEntries().forEach(function (e) { if (!e.hadRecentInput) perf.cls += e.value; });
        }).observe({ type: 'layout-shift', buffered: true });
      }
      if (supported.indexOf('event') !== -1) {
        new PerformanceObserver(function (list) {
          list.getEntries().forEach(function (e) {
            if (e.interactionId && e.duration > (perf.inp || 0)) perf.inp = Math.round(e.duration);
          });
        }).observe({ type: 'event', buffered: true, durationThreshold: 16 });
      }
    }
  } catch (e) { /* 미지원 브라우저 — 조용히 무시 */ }
  var perfSent = false;
  function flushPerf() {
    if (perfSent) return;
    perfSent = true;
    if (perf.lcp) push('perf', { el_kind: 'LCP', label: String(perf.lcp) });
    if (perf.cls !== undefined) push('perf', { el_kind: 'CLS', label: String(Math.round(perf.cls * 1000) / 1000) });
    if (perf.inp) push('perf', { el_kind: 'INP', label: String(perf.inp) });
  }

  // ---------- 사이트 건강 — 실사용 오류(window.onerror·unhandledrejection, 세션당 1회) ----------
  var errSeenKey = 'enter_err_seen_' + sid;
  var errSeen = [];
  try { errSeen = JSON.parse(lsGet(errSeenKey) || '[]'); } catch (e) { errSeen = []; }
  function reportError(kind, message, loc) {
    var sig = kind + '|' + message + '|' + loc;
    if (errSeen.indexOf(sig) !== -1) return;
    errSeen.push(sig);
    if (errSeen.length > 20) errSeen.shift();
    lsSet(errSeenKey, JSON.stringify(errSeen));
    push('error', { el_kind: kind, label: String(message || '').slice(0, 100), href: String(loc || '').slice(0, 500) });
  }
  window.addEventListener('error', function (e) {
    if (!e || (!e.message && !e.error)) return;
    reportError('js', e.message || (e.error && e.error.message) || '알 수 없는 오류', (e.filename || '') + ':' + (e.lineno || 0) + ':' + (e.colno || 0));
  });
  window.addEventListener('unhandledrejection', function (e) {
    var reason = e && e.reason;
    var message = (reason && reason.message) ? reason.message : String(reason);
    reportError('promise', message, location.pathname);
  });

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') { flushEngage(); flushPerf(); flush(); }
  });
  window.addEventListener('pagehide', function () { flushEngage(); flushPerf(); flush(); });

  // ---------- 클릭 위임(지시서 §1-2 click/cta_open/contact/outbound) ----------
  function textLabel(el) {
    var t = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!t) t = el.getAttribute('aria-label') || el.getAttribute('title') || '';
    return t.slice(0, 40) || null;
  }
  function guessKind(el) {
    if (el.closest('[data-track-kind]')) return el.closest('[data-track-kind]').getAttribute('data-track-kind');
    if (el.closest('header, .hp-nav, .hp-nav-mobile, .hp-mega, [data-fn-tabbar]')) return 'nav';
    if (el.closest('details') || el.tagName === 'SUMMARY') return 'faq';
    if (el.closest('[data-tab], [role="tab"]')) return 'tab';
    return el.tagName === 'A' ? 'link' : 'button';
  }

  document.addEventListener('click', function (e) {
    var target = e.target && e.target.closest ? e.target : null;
    if (!target) return;

    var tel = target.closest('a[href^="tel:"]');
    if (tel) {
      if (typeof gtag === 'function') gtag('event', 'click_phone', { location: tel.getAttribute('data-ga-location') || resolveLoc(tel) });
      push('contact', { kind: 'phone', loc: resolveLoc(tel) });
      return;
    }
    var sms = target.closest('[data-lm-sms]');
    if (sms) {
      if (typeof gtag === 'function') gtag('event', 'click_sms', { location: resolveLoc(sms) });
      push('contact', { kind: 'sms', loc: resolveLoc(sms) });
      return;
    }
    var leadTrigger = target.closest('[data-lead-trigger]');
    if (leadTrigger) {
      var loc = resolveLoc(leadTrigger);
      push('click', { el_kind: 'cta', label: textLabel(leadTrigger), loc: loc });
      push('cta_open', { loc: loc });
      return;
    }
    var link = target.closest('a[href]');
    if (link) {
      var href = link.href;
      var isOutbound = false;
      try { isOutbound = new URL(href, location.href).host !== location.host; } catch (e2) { isOutbound = false; }
      if (isOutbound) {
        push('outbound', { href: href.slice(0, 500), loc: resolveLoc(link) });
        return;
      }
    }
    var clickable = target.closest('a, button, [data-track]');
    if (!clickable) return;
    push('click', {
      el_kind: guessKind(clickable),
      label: textLabel(clickable),
      loc: resolveLoc(clickable),
      href: clickable.tagName === 'A' ? clickable.getAttribute('href') : null
    });
  });

  // ---------- 레거시 호환 훅: home-ad.js(인트로)·lead-modal.js(GA4 이벤트명)가 쓰던
  // window.ENTER_TRACK(name, params)는 그대로 GA4로 보내고, 그중 서버 쪽 schema에
  // 의미 있는 몇 개만 구조화해서 같이 적재한다. 세밀한 구조(폼 입력 시작, 접수 id
  // 포함 등)가 필요한 호출은 아래 ENTER_TRACK_EVENT를 직접 쓴다(lead-modal.js). ----------
  window.ENTER_TRACK = function (name, params) {
    if (typeof gtag === 'function') gtag('event', name, params || {});
    if (name.indexOf('intro_') === 0) {
      push('intro', { el_kind: name.slice(6), label: params ? JSON.stringify(params).slice(0, 100) : null });
    } else if (name === 'lead_autoopen') {
      push('cta_open', { loc: 'auto' });
    }
  };
  window.ENTER_TRACK_EVENT = function (type, fields) { push(type, fields || {}); };
})();
