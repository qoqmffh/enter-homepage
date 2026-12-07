/* ENTER 홈 — 인트로 "시안4": 점 한국 지도 + 3D 카메라(EnduroSat 구조), 캔버스 2D.
   기준: 기획서/마케팅/클로드코드_인트로시안4적용_지시서_1120.md +
         기획서/마케팅/인트로시안/시안4/intro4.html("기준 구현" — 카메라 키프레임(KF)·장면
         타이밍·곡선·크기·문구는 대표가 하나하나 확인한 값이므로 임의로 바꾸지 않는다).
   draw()/cam()/proj()/billboard() 등 "장면이 어떻게 그려지는가"는 시안4 포팅 이후 그대로다.
   진행도(P)를 누가 움직이느냐는 그간 두 번 바뀌었다:
     1) 스크롤 입력판(시안4 포팅~2026-11-27) — intro-v3-scroll-driven 태그
     2) 시간 기반 자동재생(2026-11-27 오후~2026-11-30 오전, b283613·ccf04f9) — 대표 결정으로 철회
     3) 스크롤 인터랙션 복귀(2026-11-30 오후, 이 버전) — 휠/터치 델타를 누적해 진행도를
        움직이고, 입력이 멎으면 가장 가까운 장면으로 소프트 스냅한다. 자동재생 관련
        스케줄·플레이어 조작 UI(장면 막대 9칸·일시정지/재생·다시 보기)는 전부 걷어냈다.
   이전(시안3, 선화 스크롤 필름) 버전은 intro-v2-lineart 태그로 남겨 둔다. */

(function () {
  'use strict';

  var html = document.documentElement;
  var stage = document.querySelector('[data-ad-stage]');
  if (!stage) return;

  // 인트로분리_지시서(2026-12-03) §1 — #why가 없으면 이 무대는 홈이 아니라 단독
  // /summary 페이지다. standalone이면: (a) 모바일도 캔버스 인트로를 그대로 재생하고
  // (§1201d-0 모바일 생략은 "홈"에만 적용), (b) why 묶음은 로드할 게 없고,
  // (c) 끝났을 때(스크롤/버튼) 제자리에서 #why를 보여주는 대신 홈(/)으로 이동한다.
  var standalone = !document.getElementById('why');

  // 인트로일방향전환 지시서(2026-11-30) §A-6 — 인트로는 늘 화면을 덮는 막(overlay)일
  // 뿐 문서 길이에 한 번도 끼어들지 않는다(막 전환 전후로 scrollY는 항상 0). 그런데도
  // 브라우저가 새로고침·뒤가기에서 예전 스크롤 위치를 되돌리려 하면 그 틈에 어긋날 수
  // 있어 꺼 둔다.
  try { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; } catch (e) {}

  function safeGet(sel) { return stage.querySelector(sel); }

  var ONE_HOUR = 60 * 60 * 1000;
  var STORE_KEY = 'enter_ad_seen';

  function markSeen() { try { localStorage.setItem(STORE_KEY, String(Date.now())); } catch (e) {} }
  function recentlySeen() {
    try {
      var last = localStorage.getItem(STORE_KEY);
      return !!last && (Date.now() - parseInt(last, 10)) < ONE_HOUR;
    } catch (e) { return false; }
  }

  var params = new URLSearchParams(location.search);
  var forced = params.get('intro') === '1';
  var reduce = html.classList.contains('ad-reduced-motion') && !forced;
  var coarsePointer = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  var returning = !forced && recentlySeen();

  // 모바일 전면 재구성 지시서(2026-12-01 §1201d-0) — <900px는 인트로를 아예 실행
  // 안 한다(?intro=1 강제 제외): 캔버스·이미지·korea-grid.json을 전혀 안 불러오고,
  // ad-pending을 안 달아서 스크롤 잠금도 안 건다. .hp-ad-stage는 기본 display:none
  // (html.ad-pending일 때만 보임, static/home-ad.css)이라 따로 숨길 필요도 없다 —
  // 바로 아래 #why 본문이 처음부터 그냥 보인다. reveal·캐러셀·차트 JS만 끼워 넣는다.
  if (!standalone && !forced && window.matchMedia && window.matchMedia('(max-width:899px)').matches) {
    loadWhyBundle();
    return;
  }

  html.classList.add('ad-pending');

  // ================= DOM refs =================
  var loadingEl = safeGet('[data-ad-loading]');
  var loadingDotsEl = safeGet('[data-ad-loading-dots]');
  var introEl = safeGet('[data-ad-intro]');
  var canvas = safeGet('[data-ad-canvas]');
  var txtRoot = safeGet('[data-ad-txt]');
  var scEls = Array.prototype.slice.call(stage.querySelectorAll('[data-ad-sc]'));
  var endEl = safeGet('[data-ad-end]');
  var endBtns = safeGet('[data-ad-end-btns]');
  var hudEl = safeGet('[data-ad-hud]');
  var enterHomeBtn = safeGet('[data-ad-enter-home]');
  var ctaPrimaryBtn = safeGet('[data-ad-cta-primary]');
  var watchIntroBtn = safeGet('[data-ad-watch-intro]');
  var skipEndBtn = safeGet('[data-ad-skip-end]');
  var scrollCtaEl = safeGet('[data-ad-scroll-cta]');
  var bottomHintEl = safeGet('[data-ad-bottom-hint]');
  var bottomHintLabelEl = safeGet('[data-ad-bottom-hint-label]');
  var progressDots = Array.prototype.slice.call(stage.querySelectorAll('[data-ad-progress-dot]'));
  // §A-4 — 와이프는 이제 무대(stage) 밖의 형제라 document에서 찾는다.
  var wipeLayers = Array.prototype.slice.call(document.querySelectorAll('.hp-ad-wipe-layer'));
  var exitStreaks = safeGet('[data-ad-exit-streaks]');
  var whyEl = document.getElementById('why');

  var copyEl = document.getElementById('hp-ad-copy');
  var COPY = {};
  try { COPY = JSON.parse(copyEl.textContent); } catch (e) {}

  function track(name, data) {
    if (window.ENTER_TRACK) { try { window.ENTER_TRACK(name, data || {}); } catch (e) {} }
  }

  // ================= 상태 =================
  var introDone = false; // 로고 인트로(효과 없음)까지 끝나고 장면 재생이 시작됐는가
  var settled = false;   // 마지막 장면에 도달했는가(§A — 스크롤 잠금은 아직 안 풀림,
                          // 전환이 실제로 일어나야 풀린다)
  var exitArmed = false; // settled 뒤 0.6초 지나 "다음 아래 제스처 = 전환"이 켜졌는가
  var exiting = false;   // 전환(막 걷힘) 애니메이션이 진행 중이거나 끝났는가(한 번만)
  var transitioning = false; // 와이프(주황 띠) 애니메이션 진행 중

  function clamp01(v) { return Math.max(0, Math.min(1, v)); }

  // ================= 캔버스 2D =================
  var cv = canvas, X = cv.getContext('2d');
  var W, H, D, mob, HDR;
  function size() {
    W = window.innerWidth; H = window.innerHeight; mob = W < 700;
    HDR = 76; // 실제 사이트 헤더 높이(static/site.css .hp-header-inner) — 모바일도 동일
    // 성능_1203 §F-2(승인) — 큰 화면일수록 캔버스 내부 픽셀 수가 늘어 그리기 비용이
    // 그대로 뛴다(해상도 제곱에 비례). 짧은 변 기준 1080px을 내부 렌더 해상도 상한으로
    // 두고(그 이상은 브라우저가 CSS 박스 크기로 확대해 채운다), 2560px 이상 뷰포트는
    // DPR도 1로 고정한다. 모바일·일반 1920 창(짧은 변이 원래 1080 이하)은 사실상
    // 그대로다 — 상한이 실제로 깎는 건 2560 이상·세로가 긴 큰 화면뿐이다.
    var dpr = window.devicePixelRatio || 1;
    var cap = Math.min(2, dpr);
    if (W >= 2560) cap = Math.min(cap, 1);
    var shortSide = Math.min(W, H) || 1;
    cap = Math.min(cap, 1080 / shortSide);
    D = Math.max(cap, 0.5);
    cv.width = W * D; cv.height = H * D;
    X.setTransform(D, 0, 0, D, 0, 0);
  }

  var seg = function (p, a, b) { return Math.min(1, Math.max(0, (p - a) / (b - a))); };
  var io = function (t) { return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
  var eo = function (t) { return 1 - Math.pow(1 - t, 4); };
  var lerp = function (a, b, t) { return a + (b - a) * t; };
  var DEG = Math.PI / 180;

  var FONT = function (w, s) { return w + ' ' + s + 'px "Pretendard Variable",Pretendard,"Pretendard Fallback Win","Pretendard Fallback Mac","Pretendard Fallback Android",-apple-system,BlinkMacSystemFont,system-ui,"Apple SD Gothic Neo","Noto Sans KR",sans-serif'; };

  /* ---- 에셋: static/intro/*.webp(속 채움 선화), createImageBitmap으로 미리 디코드 ----
     AS의 h(기준 높이)·gf(바닥 접지 비율)는 기준 구현 값 그대로 — 바꾸지 않는다. */
  var IMG = {};
  var AS = {
    office_enter: { h: 190, gf: .676 },
    store: { h: 160, gf: .725 },
    phone: { h: 170, gf: .996 },
    office_desk: { h: 140, gf: .615 },
    calendar: { h: 150, gf: .975 }
  };
  var names = Object.keys(AS);
  function loadImage(n) {
    return fetch('static/intro/' + n + '.webp')
      .then(function (r) { return r.blob(); })
      .then(function (b) { return createImageBitmap(b); })
      .then(function (bmp) { IMG[n] = bmp; });
  }

  /* ---- 세계: 지도 평면 y=0, 지도 좌표(x,y) -> 세계(X=x*SC, Z=-y*SC) ---- */
  var SC = 1000;
  var GRID = [], hub = null, city = null, LINKS = [];
  function Wp(x, y, h) { h = h || 0; return [x * SC, h, -y * SC]; }

  /* ---- 카메라 키프레임 KF(19개) — 기준 구현 그대로, 임의로 바꾸지 않는다 ----
     [p, 목표x, 목표y(지도), 거리, 내려보는 각(도), 돌아간 각(도), 목표 높이] */
  var KF = [];
  function buildKF() {
    var h = hub, c = city;
    KF = [
      [0.00, .00, .02, 3300, 62, 0, 0],
      [0.09, .00, .02, 3100, 58, -6, 0],
      [0.19, .00, .02, 2900, 55, -10, 0],
      [0.24, h[0], h[1], 900, 38, -18, 60],
      [0.29, h[0], h[1], 820, 34, -24, 60],
      [0.34, c[0], c[1], 760, 30, 12, 50],
      [0.39, c[0], c[1], 700, 28, 18, 50],
      [0.44, c[0], c[1], 360, 14, 22, 70],
      [0.49, c[0], c[1], 330, 12, 24, 70],
      [0.54, h[0], h[1], 640, 26, -30, 50],
      [0.59, h[0], h[1], 600, 24, -34, 50],
      [0.64, .00, .05, 2300, 70, 0, 250],
      [0.69, .00, .05, 2200, 72, 6, 250],
      [0.74, .00, .00, 3200, 50, 20, 0],
      [0.79, .00, .00, 3300, 46, 32, 0],
      [0.84, h[0], h[1], 760, 30, -10, 60],
      [0.89, h[0], h[1], 720, 28, -14, 60],
      [0.96, .00, .00, 4300, 58, 0, 0],
      [1.00, .00, .00, 4400, 60, 4, 0]
    ];
  }

  /* ---- 마우스 기울기: yaw +mx*5°, pitch -my*2.5°. 터치 기기(pointer:coarse)에서는
     끈다(목표를 항상 0으로 둬서 자연히 안 움직임). ---- */
  var MX = 0, MY = 0, mx = 0, my = 0, lastMouseMoveAt = 0;
  function onMouseMove(e) {
    MX = (e.clientX / W - .5) * 2;
    MY = (e.clientY / H - .5) * 2;
    lastMouseMoveAt = performance.now();
    startLoop();
  }
  /* 검증용 훅(기준 구현의 window.__mouse처럼) — 정확한 좌표로 즉시 반영, 시안 비교용. */
  window.__adSetMouse = function (x, y) { MX = x; MY = y; mx = x; my = y; draw(P); };

  function cam(p) {
    var a = KF[0], b = KF[KF.length - 1];
    for (var i = 0; i < KF.length - 1; i++) {
      if (p >= KF[i][0] && p <= KF[i + 1][0]) { a = KF[i]; b = KF[i + 1]; break; }
    }
    var t = io(seg(p, a[0], b[0]));
    var v = a.map(function (x, i) { return lerp(x, b[i], t); });
    return { tx: v[1] * SC, tz: -v[2] * SC, dist: v[3], pitch: (v[4] - my * 2.5) * DEG, yaw: (v[5] + mx * 5) * DEG, ty: v[6] };
  }
  var CX, CY, F, C, FW, RT, UP;
  function setCam(c) {
    var ce = io(seg(P, .91, .96));
    CX = lerp(mob ? W * .5 : W * .64, W * .5, ce);
    CY = lerp(mob ? HDR + (H - HDR) * .66 : HDR + (H - HDR) * .56, HDR + (H - HDR) * (mob ? .66 : .60), ce);
    F = (mob ? W * 1.5 : H * 1.25);
    var T = [c.tx, c.ty, c.tz];
    C = [T[0] + c.dist * Math.sin(c.yaw) * Math.cos(c.pitch), T[1] + c.dist * Math.sin(c.pitch), T[2] + c.dist * Math.cos(c.yaw) * Math.cos(c.pitch)];
    var f = [T[0] - C[0], T[1] - C[1], T[2] - C[2]];
    var fl = Math.hypot(f[0], f[1], f[2]);
    FW = f.map(function (v) { return v / fl; });
    var r = [-FW[2], 0, FW[0]];
    var rl = Math.hypot(r[0], r[1], r[2]);
    RT = r.map(function (v) { return v / rl; });
    UP = [RT[1] * FW[2] - RT[2] * FW[1], RT[2] * FW[0] - RT[0] * FW[2], RT[0] * FW[1] - RT[1] * FW[0]];
  }
  function proj(Pt) {
    var d = [Pt[0] - C[0], Pt[1] - C[1], Pt[2] - C[2]];
    var z = d[0] * FW[0] + d[1] * FW[1] + d[2] * FW[2];
    if (z < 10) return null;
    var x = d[0] * RT[0] + d[1] * RT[1] + d[2] * RT[2], y = d[0] * UP[0] + d[1] * UP[1] + d[2] * UP[2];
    return [CX + F * x / z, CY - F * y / z, F / z, z];
  }

  /* 그림을 지도 위에 세운다(항상 화면을 향함). pop: 0->1 솟아오름 */
  function billboard(n, mapx, mapy, a, pop, dx) {
    pop = pop === undefined ? 1 : pop; dx = dx || 0;
    var Am = AS[n], im = IMG[n];
    var q = proj(Wp(mapx, mapy));
    if (!q || !im || a <= .003) return null;
    var s = q[2], h = Am.h / Am.gf * s * (.6 + .4 * pop), w = h * im.width / im.height;
    var x = q[0] + dx * s, y = q[1];
    X.globalAlpha = a * pop; X.drawImage(im, x - w / 2, y - h * Am.gf, w, h); X.globalAlpha = 1;
    return { x: x - w / 2, y: y - h * Am.gf, w: w, h: h, s: s };
  }

  function arcPts(a, b, lift, n) {
    n = n || 40;
    var A = Wp(a[0], a[1]), B = Wp(b[0], b[1]);
    var L = Math.hypot(B[0] - A[0], B[2] - A[2]);
    var o = [];
    for (var i = 0; i <= n; i++) {
      var t = i / n;
      o.push([lerp(A[0], B[0], t), Math.sin(t * Math.PI) * L * lift, lerp(A[2], B[2], t)]);
    }
    return o;
  }
  function strokePath(pts, u, col, w, a) {
    var pr = [];
    var n = Math.max(1, Math.floor(pts.length * u));
    for (var i = 0; i < n; i++) { var q = proj(pts[i]); if (q) pr.push(q); }
    if (pr.length < 2 || a <= 0) return pr;
    X.globalAlpha = a; X.strokeStyle = col; X.lineWidth = w;
    X.beginPath();
    pr.forEach(function (q, i) { if (i) X.lineTo(q[0], q[1]); else X.moveTo(q[0], q[1]); });
    X.stroke(); X.globalAlpha = 1;
    return pr;
  }

  /* ---- 글자 리빌: 줄마다 차례로(step .0085) ---- */
  function reveal(el, in0, in1, out0, out1, p) {
    if (!el) return;
    var ls = el.querySelectorAll('.hp-ad-m>span');
    el.style.visibility = (p >= in0 - .001 && p <= out1 + .001) ? 'visible' : 'hidden';
    var step = .0085, dur = Math.max(.016, in1 - in0);
    for (var i = 0; i < ls.length; i++) {
      var st = in0 + i * step;
      var a = eo(seg(p, st, st + dur)), b = io(seg(p, out0, out1));
      ls[i].style.transform = 'translate3d(0,' + ((1 - a) * 105 - b * 105) + '%,0)';
      ls[i].style.opacity = String(Math.min(1, a * 1.3) * (1 - b));
    }
  }

  var GS = 0.024;
  function draw(p) {
    P = p; X.clearRect(0, 0, W, H); if (!hub) return;
    var c = cam(p); setCam(c);
    if (coarsePointer || mob) { txtRoot.style.transform = 'none'; }
    else { txtRoot.style.transform = 'translate(' + (-mx * 6) + 'px,calc(-50% + ' + (-my * 4) + 'px))'; }

    var deskA = seg(p, .52, .545) * (1 - seg(p, .61, .625)), calA = seg(p, .82, .84) * (1 - seg(p, .905, .92));
    // 한 번에 주인공 하나: 초점 그림 외에는 숨긴다
    var offA = (1 - seg(p, .32, .345)) + seg(p, .93, .97), stA = seg(p, .30, .32) * (1 - seg(p, .42, .44)), phA = seg(p, .425, .445) * (1 - seg(p, .53, .545));
    var offAA = Math.min(1, offA) * (1 - Math.max(deskA, calA));

    /* ===== 1. 점 지도(항상) ===== */
    var lit = seg(p, .02, .09), yrs = seg(p, .11, .19);
    var pts = [];
    for (var gi = 0; gi < GRID.length; gi++) {
      var g = GRID[gi];
      var q = proj(Wp(g[0], g[1]));
      if (!q || q[0] < -20 || q[0] > W + 20 || q[1] < HDR - 20 || q[1] > H + 20) continue;
      var sweep = (1 - (g[1] + 1) / 2), p1 = g[2] < .35 ? eo(seg(lit * 1.12, sweep, sweep + .10)) : 0, t2 = g[3] / 1.15, p2 = g[2] < .72 ? eo(seg(yrs, t2, t2 + .10)) : 0;
      pts.push([q, Math.max(p1, p2)]);
    }
    var sp = Math.max(1, GS * SC * 0.9);
    var zT = c.dist;
    for (var pi = 0; pi < pts.length; pi++) {
      var qq = pts[pi][0], pop = pts[pi][1];
      var s = qq[2], rG = Math.min(mob ? 1.6 : 2.2, Math.max(.6, sp * .20 * s)), rO = Math.min(mob ? 2.5 : 3.6, Math.max(1, sp * .31 * s));
      var near = Math.min(1, Math.max(0, (qq[3] - zT * .35) / (zT * .35)));
      var nearA = near; if (nearA <= .01) continue;
      X.globalAlpha = .32 * (1 - pop) * nearA; X.fillStyle = '#8A8A8F'; X.beginPath(); X.arc(qq[0], qq[1], rG, 0, 7); X.fill();
      if (pop > 0) { X.globalAlpha = Math.min(1, pop * 1.4) * nearA; X.fillStyle = '#E36B2C'; X.beginPath(); X.arc(qq[0], qq[1], rO * (.35 + .65 * pop), 0, 7); X.fill(); }
    }
    X.globalAlpha = 1;

    /* ===== 2. 정산 90회 — 지도를 두르는 궤도 눈금 ===== */
    var ringOn = seg(p, .71, .785), ringA = p < .7 ? 0 : (p < .93 ? (1 - seg(p, .80, .82)) : seg(p, .93, .97));
    if (ringA > 0) {
      var RR = 1250;
      for (var ri = 0; ri < 90; ri++) {
        var on = p >= .93 ? 1 : eo(seg(ringOn, ri / 90 * .8, ri / 90 * .8 + .2)); if (on <= 0) continue;
        var ra2 = ri / 90 * Math.PI * 2 - Math.PI / 2, big = ri % 10 === 9;
        var L = (big ? 110 : 55) * on;
        var A = [Math.cos(ra2) * RR, 0, Math.sin(ra2) * RR], B = [Math.cos(ra2) * (RR + L), 0, Math.sin(ra2) * (RR + L)];
        var qa = proj(A), qb = proj(B); if (!qa || !qb) continue;
        X.globalAlpha = ringA; X.strokeStyle = big ? '#E36B2C' : 'rgba(110,110,115,.7)'; X.lineWidth = big ? 2 : 1.1;
        X.beginPath(); X.moveTo(qa[0], qa[1]); X.lineTo(qb[0], qb[1]); X.stroke();
      }
      X.globalAlpha = 1;
      var raLab = seg(p, .76, .785) * (1 - seg(p, .79, .80));
      if (raLab > 0) {
        var qLab = proj([0, 0, -RR - 180]);
        if (qLab) {
          X.globalAlpha = raLab; X.font = FONT(700, 13); X.fillStyle = '#6E6259'; X.textAlign = 'center';
          X.fillText(COPY.settlementLabel || '2025.01 → 2026.10 · 정산 90회', qLab[0], qLab[1]);
          X.globalAlpha = 1;
        }
      }
    }
    /* ===== 3. 연결선: ENTER -> 전국 거래처(호) ===== */
    var linkA = eo(seg(p, .22, .27));
    var dimL = (p > .40 && p < .93) ? (1 - .8 * seg(p, .40, .42)) : 1;
    if (linkA > 0) {
      LINKS.forEach(function (L, i) {
        var u = p >= .95 ? 1 : eo(seg(p, .22 + i * .0012, .27 + i * .0012));
        var hi = (L.main && p >= .29 && p < .41);
        strokePath(L.pts, u, hi ? '#E36B2C' : 'rgba(227,107,44,.38)', hi ? 2.2 : 1, linkA * (hi ? 1 : dimL));
      });
    }
    // 4장면: 주요 연결선을 따라 이동하는 한 건(접수)
    if (p > .29 && p < .345) {
      var tDot = io(seg(p, .29, .34));
      var L0 = LINKS[0];
      if (L0) {
        var qDot = proj(L0.pts[Math.floor(tDot * (L0.pts.length - 1))]);
        if (qDot) { X.fillStyle = '#E36B2C'; X.beginPath(); X.arc(qDot[0], qDot[1], 5, 0, 7); X.fill(); }
      }
    }
    /* ===== 4. 지도 위 그림들 ===== */
    var off = billboard('office_enter', hub[0], hub[1], offAA, eo(seg(p, .215, .25)));
    var st = billboard('store', city[0], city[1], stA, eo(seg(p, .30, .335)));
    var ph = billboard('phone', city[0], city[1], phA, eo(seg(p, .425, .455)), 0);
    var dk = billboard('office_desk', hub[0], hub[1], deskA, eo(seg(p, .525, .55)), 0);
    var cl = billboard('calendar', hub[0], hub[1], calA, eo(seg(p, .82, .85)), 0);
    // 라벨(작게, 그림 위)
    var tags = COPY.tags || {};
    var tag = function (t, x, y, a) {
      if (a <= 0) return;
      X.globalAlpha = a; X.font = FONT(800, 12); var tw = X.measureText(t).width;
      X.fillStyle = '#1F1A17'; X.beginPath(); X.roundRect(x - tw / 2 - 8, y - 22, tw + 16, 20, 10); X.fill();
      X.fillStyle = '#FBF8F4'; X.textAlign = 'center'; X.fillText(t, x, y - 8); X.globalAlpha = 1;
    };
    if (off) tag(tags.hq || 'ENTER 본사', off.x + off.w / 2, off.y - 6, offAA * seg(p, .23, .25));
    if (st) tag(tags.city || '거래처 판매점', st.x + st.w / 2, st.y - 6, stA * seg(p, .32, .34));
    // 휴대폰 속 대화
    if (ph && ph.w > 150) {
      var phAlpha = seg(p, .43, .45) * (1 - seg(p, .53, .545));
      var sx = ph.x + ph.w * .275, sy = ph.y + ph.h * .07, sw = ph.w * .39, fs = Math.round(Math.max(11, sw * .068)), lh = Math.round(fs * 1.45), pad = Math.round(fs * .8);
      X.globalAlpha = phAlpha; X.font = FONT(600, fs); X.fillStyle = '#1F1A17'; X.textAlign = 'center';
      X.fillText(COPY.phoneTitle || 'ENTER 업무방', sx + sw / 2, sy + fs * 1.3);
      X.fillStyle = '#E8DFD6'; X.fillRect(sx, sy + fs * 2.2, sw, 1); X.textAlign = 'left'; X.font = FONT(500, fs);
      var msgs = COPY.phoneMsgs || []; var maxW = sw * .78 - pad * 2; var yy = sy + fs * 3.2;
      var wrap = function (t) {
        var o = [], l = '';
        var words = t.split(' ');
        for (var wi = 0; wi < words.length; wi++) {
          var s2 = l ? l + ' ' + words[wi] : words[wi];
          if (X.measureText(s2).width > maxW && l) { o.push(l); l = words[wi]; } else l = s2;
        }
        o.push(l); return o;
      };
      for (var mi = 0; mi < msgs.length; mi++) {
        var m = msgs[mi];
        var b2 = eo(seg(p, .445 + mi * .012, .456 + mi * .012)) * phAlpha; if (b2 <= 0) continue;
        var ls2 = wrap(m[1]);
        var bw = 0; for (var li = 0; li < ls2.length; li++) bw = Math.max(bw, X.measureText(ls2[li]).width);
        var tw2 = bw + pad * 2, bh = ls2.length * lh + pad * 1.1;
        var bx = m[0] === 'me' ? sx + sw - tw2 - sw * .05 : sx + sw * .05, by = yy + (1 - b2) * 8;
        X.globalAlpha = b2; X.fillStyle = m[0] === 'me' ? '#E36B2C' : '#F1EAE3';
        X.beginPath(); X.roundRect(bx, by, tw2, bh, Math.min(16, bh / 2)); X.fill();
        X.fillStyle = m[0] === 'me' ? '#fff' : '#1F1A17';
        for (var k2 = 0; k2 < ls2.length; k2++) X.fillText(ls2[k2], bx + pad, by + pad * .55 + lh * (k2 + .78));
        yy += bh + fs * .7;
      }
      X.globalAlpha = 1;
    }
    if (dk) {
      var dkA = seg(p, .545, .56) * (1 - seg(p, .605, .62));
      var dkCopy = COPY.desk || {};
      X.globalAlpha = dkA; X.font = FONT(700, 13); X.fillStyle = '#1F1A17'; X.textAlign = 'center';
      X.fillText(dkCopy.received || '접수 담당', dk.x + dk.w * .27, dk.y - 10);
      X.fillText(dkCopy.reply || '회신 담당', dk.x + dk.w * .73, dk.y - 10);
      X.fillStyle = '#E36B2C'; X.fillText(dkCopy.note || '평균 10분 내외 전달', dk.x + dk.w * .5, dk.y + dk.h * AS.office_desk.gf + 24);
      X.globalAlpha = 1;
    }
    /* ===== 5. 하루(시계) — 지도 위 공중 ===== */
    var ca = seg(p, .61, .635) * (1 - seg(p, .70, .715));
    if (ca > 0) {
      var qClock = proj([0, 520, -50]);
      if (qClock) {
        var Rc = Math.min(mob ? W * .26 : H * .2, 200);
        var tt = io(seg(p, .635, .685)), hrs = 9 + 9 * tt;
        var ck = COPY.clock || {};
        X.save(); X.globalAlpha = ca; X.translate(qClock[0], qClock[1]);
        X.fillStyle = 'rgba(251,248,244,.92)'; X.beginPath(); X.arc(0, 0, Rc, 0, 7); X.fill();
        X.strokeStyle = '#6E6E73'; X.lineWidth = 1.6; X.stroke();
        for (var ti = 0; ti < 12; ti++) {
          var ta = ti / 12 * Math.PI * 2;
          X.beginPath(); X.moveTo(Math.sin(ta) * Rc * .84, -Math.cos(ta) * Rc * .84); X.lineTo(Math.sin(ta) * Rc * .93, -Math.cos(ta) * Rc * .93); X.stroke();
        }
        var a9 = (9 / 12) * Math.PI * 2 - Math.PI / 2, aN = ((hrs % 12) / 12) * Math.PI * 2 - Math.PI / 2 + (hrs >= 12 ? Math.PI * 2 : 0);
        X.strokeStyle = '#E36B2C'; X.lineWidth = 3; X.lineCap = 'round'; X.beginPath(); X.arc(0, 0, Rc * 1.07, a9, aN); X.stroke(); X.lineCap = 'butt';
        var ah = ((hrs % 12) / 12) * Math.PI * 2, am = (hrs % 1) * Math.PI * 2;
        X.strokeStyle = '#1F1A17'; X.lineWidth = 2.4; X.beginPath(); X.moveTo(0, 0); X.lineTo(Math.sin(ah) * Rc * .5, -Math.cos(ah) * Rc * .5); X.stroke();
        X.lineWidth = 1.4; X.beginPath(); X.moveTo(0, 0); X.lineTo(Math.sin(am) * Rc * .76, -Math.cos(am) * Rc * .76); X.stroke();
        X.font = FONT(600, 13); X.fillStyle = '#6E6259'; X.textAlign = 'right';
        X.fillText(ck.start_desktop || '09:00 업무 시작', -Rc * 1.16, 4);
        var dn = eo(seg(p, .683, .695));
        if (dn > 0) {
          X.globalAlpha = ca * dn; X.fillStyle = '#E36B2C'; X.font = FONT(700, 13); X.textAlign = 'center';
          X.fillText(ck.end || '18:00 사은품 입금', 0, Rc * 1.07 + 24);
          X.beginPath(); X.arc(0, Rc * 1.07, 5, 0, 7); X.fill();
        }
        X.restore();
      }
    }
    /* ===== 6. 정산 칩(달력 아래) ===== */
    if (cl) {
      var chipA = seg(p, .84, .855) * (1 - seg(p, .9, .915));
      var chips = COPY.chips || [];
      var cw = mob ? 96 : 132, gap = mob ? 12 : 24, tot = cw * 3 + gap * 2;
      var cx = cl.x + cl.w / 2 - tot / 2, cy = cl.y + cl.h * AS.calendar.gf + 20;
      X.font = FONT(700, 14); X.textAlign = 'center';
      for (var ci = 0; ci < chips.length; ci++) {
        var b3 = eo(seg(p, .85 + ci * .01, .862 + ci * .01)) * chipA;
        if (b3 > 0) {
          X.globalAlpha = b3; X.fillStyle = ci === 2 ? '#E36B2C' : '#EFE8E1'; X.beginPath(); X.roundRect(cx, cy, cw, 36, 18); X.fill();
          X.fillStyle = ci === 2 ? '#fff' : '#1F1A17'; X.fillText(chips[ci], cx + cw / 2, cy + 23);
        }
        cx += cw + gap;
      }
      X.globalAlpha = 1;
    }
    /* ===== ENTER 표시(지도 단계) ===== */
    var hq = proj(Wp(hub[0], hub[1])), ha = 1 - seg(p, .2, .225);
    if (hq && ha > 0) {
      var pinLabel = COPY.mapPin || 'ENTER';
      X.globalAlpha = ha; X.font = FONT(800, 12); var tw3 = X.measureText(pinLabel).width;
      X.fillStyle = '#1F1A17'; X.beginPath(); X.roundRect(hq[0] + 14, hq[1] - 10, tw3 + 14, 20, 10); X.fill();
      X.fillStyle = '#FBF8F4'; X.textAlign = 'left'; X.fillText(pinLabel, hq[0] + 21, hq[1] + 4);
      X.beginPath(); X.arc(hq[0], hq[1], 9, 0, 7); X.fill();
      X.strokeStyle = '#1F1A17'; X.lineWidth = 1.6; X.stroke();
      X.fillStyle = '#E36B2C'; X.beginPath(); X.arc(hq[0], hq[1], 4, 0, 7); X.fill(); X.globalAlpha = 1;
    }
    /* ===== 글자 칸 가독성 ===== */
    if (p < .92) {
      if (!mob) {
        var gH = X.createLinearGradient(0, 0, W * .46, 0);
        gH.addColorStop(0, 'rgba(251,248,244,1)'); gH.addColorStop(.68, 'rgba(251,248,244,.93)'); gH.addColorStop(1, 'rgba(251,248,244,0)');
        X.fillStyle = gH; X.fillRect(0, HDR, W * .46, H - HDR);
      } else {
        var gV = X.createLinearGradient(0, 0, 0, H * .48);
        gV.addColorStop(0, 'rgba(251,248,244,1)'); gV.addColorStop(.8, 'rgba(251,248,244,.95)'); gV.addColorStop(1, 'rgba(251,248,244,0)');
        X.fillStyle = gV; X.fillRect(0, 0, W, H * .48);
      }
    } else {
      var aEnd = io(seg(p, .92, .96)), cxE = W / 2, cyE = HDR + (H - HDR) * .30, rr = Math.min(W * .42, 520);
      X.save(); X.translate(cxE, cyE); X.scale(1, .55);
      var gE = X.createRadialGradient(0, 0, 0, 0, 0, rr);
      gE.addColorStop(0, 'rgba(251,248,244,' + (aEnd * .92) + ')');
      gE.addColorStop(.55, 'rgba(251,248,244,' + (aEnd * .75) + ')');
      gE.addColorStop(1, 'rgba(251,248,244,0)');
      X.fillStyle = gE; X.fillRect(-rr, -rr, rr * 2, rr * 2);
      X.restore();
    }
    /* ===== 문구 ===== */
    for (var si = 0; si < 9; si++) {
      var a5 = si * .1;
      reveal(scEls[si], a5 + .008, a5 + .030, a5 + .086, a5 + .097, p);
    }
    var cnt = function (i, to, a6, b4) {
      var el = stage.querySelector('[data-ad-n="' + i + '"]');
      if (el) el.textContent = Math.round(to * eo(seg(p, a6, b4))).toLocaleString('en-US');
    };
    cnt(0, 3000, .02, .08); cnt(2, 4000, .22, .28); cnt(5, 10, .52, .56);
    var yEl = stage.querySelector('[data-ad-n="1"]');
    if (yEl) {
      yEl.textContent = String(Math.round(lerp(2010, 2026, seg(p, .12, .19))));
      var smallEl = scEls[1] && scEls[1].querySelector('small');
      if (smallEl) smallEl.textContent = p < .19 ? '년' : '년까지';
    }
    var tEl = stage.querySelector('[data-ad-n="6"]');
    if (tEl) {
      var hh2 = 9 + 9 * io(seg(p, .635, .685));
      var hh = Math.floor(hh2 + 1e-6), mm = Math.floor((hh2 - hh) * 60 / 10) * 10;
      tEl.textContent = String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
    }
    reveal(endEl, .935, .955, 2, 3, p);
    if (endBtns) {
      var btnsOp = eo(seg(p, .96, .985));
      endBtns.style.opacity = btnsOp;
      endBtns.style.pointerEvents = p >= .985 ? 'auto' : 'none';
    }
    if (hudEl) {
      var scn = Math.min(9, Math.floor(p * 10) + 1);
      hudEl.innerHTML = p < .9 ? ('<b>' + String(scn).padStart(2, '0') + '</b> / 09') : '';
    }
    updateProgressDots(p);
  }

  // ================= 오른쪽 가장자리 장면 진행 점 9개 =================
  function updateProgressDots(p) {
    if (!progressDots.length) return;
    var scene = Math.min(8, Math.floor(p * 10 + 1e-6));
    for (var i = 0; i < progressDots.length; i++) {
      progressDots[i].classList.toggle('is-current', i === scene);
      progressDots[i].classList.toggle('is-done', i < scene);
    }
  }

  // ================= 스크롤 속도 예전값 복원 지시서(2026-11-30) =================
  // 10000px까지 늘려도 "아직 너무 빠르다"는 대표 피드백 — 숫자를 감으로 더 조정하지
  // 않고, 자동재생으로 바꾸기 직전(aadc331)의 입력 방식을 그대로 가져왔다:
  // BASE/DETENT/advance()/tick()의 상수·로직은 전부 그 커밋 그대로다(굴린 만큼만
  // 움직이고, 멈추면 그 자리에 선다 — 소프트 스냅·관성·누적총량(TOTAL_PX) 전부 폐기).
  // STOPS는 advance()의 멈춤점(DETENT) 판정에 여전히 쓴다.
  var STOPS = [0.082, 0.182, 0.282, 0.382, 0.482, 0.582, 0.682, 0.782, 0.882];
  var BASE = 28000;   // 처음~끝 휠 합계(aadc331 그대로)
  var DETENT = 420;   // 각 STOPS에서 멈추고, 같은 방향으로 이만큼(휠 3~4칸) 더 굴려야 다음 장면
  var LERP = 0.14;    // 화면 따라가기(aadc331 그대로, draw(P + (target-P)*.14))

  var target = 0, P = 0, raf = null;
  var seenScenes = {};
  var hold = -1, holdDir = 0, holdAcc = 0; // advance()의 멈춤점 상태(aadc331 그대로)

  function tick() {
    var dm = Math.abs(MX - mx) + Math.abs(MY - my);
    // 성능_1203 §E — 지수 감쇠(mx += (MX-mx)*.06)는 문턱을 아무리 좁혀도 "다가갈수록
    // 느려지는" 특성상 저사양(CPU 6x 기준 실측 프레임당 ~100ms+)에서 꼬리가 몇 초씩
    // 간다(실측: 마우스를 멈춘 뒤에도 유휴 10초 중 최대 9.9초가 작업 중이었다 — 전혀
    // 유휴가 아니었음). 마지막 실제 마우스 입력에서 350ms 넘게 지났으면 그냥
    // mx/my를 목표값으로 스냅해 꼬리를 바로 끊는다 — 350ms 전에 이미 거의 다 따라간
    // 상태라(육안상 0.35초 더 끄는 것과 차이 없음) 체감 차이가 없다.
    if (dm > 1e-4 && performance.now() - lastMouseMoveAt > 350) {
      mx = MX; my = MY; dm = 0;
    } else {
      mx += (MX - mx) * .06; my += (MY - my) * .06;
    }
    var moving = Math.abs(target - P) > 1e-5 || dm > 1e-4;
    if (moving) {
      draw(P + (target - P) * LERP);
      maybeFireSceneEvent(P);
      if (!settled && P >= 0.999) { settleAtEnd(false); return; }
      raf = requestAnimationFrame(tick);
    } else {
      P = target; draw(P);
      maybeFireSceneEvent(P);
      if (!settled && P >= 0.999) { settleAtEnd(false); return; }
      raf = null;
    }
  }
  function startLoop() { if (!raf) raf = requestAnimationFrame(tick); }
  function stopLoop() { if (raf) { cancelAnimationFrame(raf); raf = null; } }

  // 성능_1203 §F-2 — 탭이 숨겨지면 즉시 멈춘다(브라우저가 백그라운드 탭의 rAF를
  // 알아서 멈춰 주지만, 돌아왔을 때 쌓인 델타로 한 번에 몰려 그리는 것을 막기 위해
  // 명시적으로 끊는다). 숨긴 동안 target이 그대로라 보이는 그림은 달라지지 않는다.
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stopLoop();
    else if (Math.abs(target - P) > 1e-5) startLoop();
  });

  function maybeFireSceneEvent(p) {
    var scene = Math.floor(p * 10 + 1e-6);
    if (scene >= 0 && scene <= 8 && !seenScenes[scene] && p >= scene * .1 + .008) {
      seenScenes[scene] = true;
      track('intro_scene', { scene: scene + 1 });
    }
  }

  // "굴린 만큼만" — 멈춤점(STOPS)에 닿으면 서고, 같은 방향으로 DETENT만큼 더 굴려야
  // 넘어간다(aadc331 그대로).
  function advance(d) {
    if (!d) return;
    var dir = d > 0 ? 1 : -1;
    if (hold >= 0) {
      if (dir !== holdDir) { hold = -1; holdAcc = 0; }
      else {
        holdAcc += Math.abs(d);
        if (holdAcc < DETENT) return;
        var rest = holdAcc - DETENT; hold = -1; holdAcc = 0;
        target = clamp01(target + dir * rest / BASE);
        return;
      }
    }
    var nt = clamp01(target + d / BASE);
    for (var i = 0; i < STOPS.length; i++) {
      var s = STOPS[i];
      if ((dir > 0 && target < s - 1e-6 && nt >= s) || (dir < 0 && target > s + 1e-6 && nt <= s)) {
        target = s; hold = s; holdDir = dir; holdAcc = Math.abs(nt - s) * BASE;
        if (holdAcc >= DETENT) { var r = holdAcc - DETENT; hold = -1; holdAcc = 0; target = clamp01(s + dir * r / BASE); }
        return;
      }
    }
    target = nt;
  }
  function jumpScene(dir) {
    if (!introDone || settled || exiting || transitioning) return;
    var idx = target * 10;
    var newIdx = dir > 0 ? Math.floor(idx + 1e-6) + 1 : Math.ceil(idx - 1e-6) - 1;
    if (newIdx >= 10) { goToEnd(false); return; }
    target = clamp01(Math.round(newIdx) / 10);
    noteInput();
    startLoop();
  }

  function goToEnd(isSkip) {
    stopLoop();
    target = 1; P = 1; draw(1);
    if (isSkip) track('intro_skip', {});
    settleAtEnd(isSkip);
  }

  function noteInput() {
    cancelNudgeCycle();
    if (!ctaDismissed && target > 0.02) dismissScrollCta();
  }

  // ================= 모바일 스와이프 핫픽스(2026-12-01, §1201b) =================
  // "스와이프를 너무 많이 해야 한다"는 대표 피드백 — PC 휠(advance/BASE/DETENT, aadc331
  // 값)은 그대로 두고, 터치 입력만 "한 번 쓸면 장면 하나" 방식으로 바꾼다. 기기 종류가
  // 아니라 들어온 이벤트 종류로 판단한다(터치스크린 노트북이 휠을 쓰면 그냥 onWheel).
  // SCENE_POS[0..8]=STOPS, [9]=1(끝 카드) — 장면 "사이" 값도 선형보간해 쓴다(미리보기용).
  var SCENE_POS = STOPS.concat([1]);
  function nearestSceneIndex(p) {
    var best = 0, bd = Infinity;
    for (var i = 0; i < SCENE_POS.length; i++) { var d = Math.abs(p - SCENE_POS[i]); if (d < bd) { bd = d; best = i; } }
    return best;
  }
  var touchTweenActive = false, touchTweenFrom = 0, touchTweenTo = 0, touchTweenStart = 0, touchTweenDur = 0, touchTweenCb = null;
  function tweenStep(now) {
    if (!touchTweenStart) touchTweenStart = now;
    var t = Math.min(1, (now - touchTweenStart) / touchTweenDur);
    var v = touchTweenFrom + (touchTweenTo - touchTweenFrom) * eo(t);
    target = v; draw(v); maybeFireSceneEvent(v);
    if (t < 1) {
      raf = requestAnimationFrame(tweenStep);
    } else {
      touchTweenActive = false; raf = null;
      target = touchTweenTo; P = touchTweenTo; draw(touchTweenTo);
      if (!settled && touchTweenTo >= 0.999) { settleAtEnd(false); return; }
      var cb = touchTweenCb; touchTweenCb = null;
      if (cb) cb();
    }
  }
  function tweenTo(toVal, dur, onDone) {
    stopLoop();
    touchTweenFrom = P; touchTweenTo = toVal; touchTweenStart = 0; touchTweenDur = dur; touchTweenCb = onDone; touchTweenActive = true;
    raf = requestAnimationFrame(tweenStep);
  }
  var touchGestureScene = 0, touchQueuedDir = 0;
  function commitSwipe(dir) {
    var nextScene = Math.max(0, touchGestureScene + dir);
    touchGestureScene = nextScene;
    noteInput();
    if (nextScene >= 9) { tweenTo(1, 450, runQueuedTouch); return; }
    tweenTo(SCENE_POS[nextScene], 450, runQueuedTouch);
  }
  function runQueuedTouch() {
    if (touchQueuedDir) { var d = touchQueuedDir; touchQueuedDir = 0; commitSwipe(d); }
  }

  // ================= §3 첫 화면 "스크롤 내려보세요" — 크고 강하게 =================
  var ctaDismissed = false;
  var ctaShownAt = 0;
  var nudgeTimer = null, nudgeCount = 0;

  function showScrollCta() {
    if (ctaDismissed) return;
    ctaShownAt = performance.now();
    if (scrollCtaEl) scrollCtaEl.classList.add('is-in');
    scheduleNudge();
  }
  function scheduleNudge() {
    clearTimeout(nudgeTimer);
    if (ctaDismissed || nudgeCount >= 3) return;
    nudgeTimer = setTimeout(doNudge, nudgeCount === 0 ? 3000 : 5000);
  }
  function cancelNudgeCycle() { clearTimeout(nudgeTimer); }
  function doNudge() {
    if (ctaDismissed || settled || exiting || transitioning) return;
    nudgeCount++;
    if (scrollCtaEl) {
      scrollCtaEl.classList.add('is-nudging');
      setTimeout(function () { if (scrollCtaEl) scrollCtaEl.classList.remove('is-nudging'); }, 650);
    }
    var base = target;
    target = clamp01(base + 0.03);
    startLoop();
    setTimeout(function () { target = clamp01(base); startLoop(); }, 600);
    scheduleNudge();
  }
  function dismissScrollCta() {
    if (ctaDismissed) return;
    ctaDismissed = true;
    cancelNudgeCycle();
    if (scrollCtaEl) scrollCtaEl.classList.remove('is-in', 'is-nudging');
    if (scrollCtaEl) scrollCtaEl.classList.add('is-out');
    if (bottomHintEl) bottomHintEl.classList.add('is-armed');
    track('intro_first_scroll', { ms: Math.round(performance.now() - ctaShownAt) });
  }

  // ================= §A 끝 장면 도달 — 아직 전환은 아니다 =================
  // 지시서(2026-11-30 오전) §A — 끝 장면에 닿아도 스크롤 잠금은 그대로 둔다(인트로는
  // 문서에 한 번도 안 끼어드는 막이라 풀 이유가 없다). 여기서 하는 일은 "끝났다"는
  // 표시와 0.6초 뒤 "다음 아래 제스처=전환" 무장뿐, 실제 전환(beginExit)은 별도다.
  function settleAtEnd(viaSkip) {
    if (settled) return;
    settled = true;
    stopLoop();
    target = 1; P = 1; draw(1);
    stage.classList.add('hp-ad-stage--settled');
    hideLoading();
    introEl.classList.add('hp-ad-intro--done');
    stage.classList.add('hp-ad-stage--film');
    markSeen();
    if (!viaSkip) track('intro_complete', {});
    loadWhyBundle();
    cancelNudgeCycle();
    if (scrollCtaEl) scrollCtaEl.classList.remove('is-in', 'is-nudging', 'is-out');
    // §3 "마지막 장면 도착 시 아래 안내가 '계속 내리면 홈으로 ↓'로 바뀐다" — 스크롤을
    // 한 번도 안 했어도(건너뛰기로 바로 왔어도) 여기서 확실히 보여준다.
    if (bottomHintEl) bottomHintEl.classList.add('is-armed', 'is-settled');
    if (bottomHintLabelEl) bottomHintLabelEl.textContent = '계속 내리면 홈으로 ↓';
    exitArmed = false;
    setTimeout(function () { exitArmed = true; }, 600);
  }

  var whyBundleLoaded = false;
  function loadWhyBundle() {
    // §B-4 "인트로가 끝난 뒤에 초기화" — why 섹션의 리빌·캐러셀·차트·trail 스크립트는
    // 재생 중엔 아예 안 받다가(메인 스레드 안 나눠 씀), 끝난 뒤 한 번만 끼워 넣는다.
    // standalone(/summary)엔 why 묶음도 #hp-why-bundle-hrefs도 없다 — 불러올 게 없다.
    if (standalone || whyBundleLoaded) return;
    whyBundleLoaded = true;
    var hrefsEl = document.getElementById('hp-why-bundle-hrefs');
    var hrefs = {};
    try { hrefs = JSON.parse(hrefsEl.textContent); } catch (e) {}
    if (hrefs.css) {
      var link = document.createElement('link');
      link.rel = 'stylesheet'; link.href = hrefs.css;
      document.head.appendChild(link);
    }
    if (hrefs.js) {
      var script = document.createElement('script');
      script.src = hrefs.js; script.defer = true;
      document.head.appendChild(script);
    }
  }

  // ================= §4 홈으로 넘어가기(일방향) — 여기서만 스크롤 잠금이 풀리고
  // 막이 사라진다 =================
  // 인트로는 position:fixed 막일 뿐 문서 길이에 한 번도 안 끼었으므로 scrollY는 이
  // 함수를 부르기 전부터 이미 0이다 — 따로 스크롤할 필요가 없다. 할 일은: 막을
  // 떠나보내는 연출(또는 와이프가 대신 덮어 줬다면 그냥 숨김) + 입력·루프 전부 해제
  // + 스크롤 잠금 해제.
  function finishExit() {
    // standalone(/summary) — 제자리에 보여줄 #why가 없으니 홈으로 이동한다. 이 시점은
    // beginExit의 "슈우웅" 전환이 다 끝난 뒤(§4) 또는 wipeToWhy가 화면을 완전히 덮은
    // 뒤(coverDoneAt+30)라 전환 중간에 끊기는 것처럼 보이지 않는다.
    if (standalone) { location.href = '/'; return; }
    detachPlaybackInput();
    window.removeEventListener('resize', onResize);
    stopCanvas();
    cancelNudgeCycle();
    stage.style.display = 'none';
    html.classList.remove('ad-pending', 'hp-ad-exit-active');
    if (exitStreaks) exitStreaks.classList.remove('is-active');
  }

  // 스크롤/스와이프/↓키로 트리거된 전환 — "슈우웅" 올라가며 사라지고 #why가 아래서
  // 살짝 올라와 자리잡는다(§4). reduced-motion은 0.2초 페이드로 대체.
  function beginExit(via) {
    if (exiting || !settled) return;
    exiting = true;
    track('intro_exit', { via: via });
    if (bottomHintEl) bottomHintEl.classList.remove('is-armed', 'is-settled');
    var dur = reduce ? 200 : 700;
    if (!reduce && exitStreaks) exitStreaks.classList.add('is-active');
    html.classList.add('hp-ad-exit-active');
    stage.classList.add('hp-ad-stage--exiting');
    setTimeout(finishExit, dur + 30);
  }

  // 와이프(주황 띠)로 화면을 완전히 덮은 채 전환을 끝낸다 — 이미 불투명하게 덮여 있으니
  // §4의 슈우웅 연출(translateY·블러·잔선)은 필요 없다, 덮인 동안 막만 치우면 된다.
  function wipeToWhy() {
    if (transitioning || exiting) return;
    transitioning = true;
    if (!settled) goToEnd(false);

    // 2026-11-30 발견: 덮는 애니메이션(스태거 60ms*2 + 0.36s)이 실제로 다 끝나기
    // 전(기존엔 340ms에 이미 걷기 시작 — 마지막 층은 480ms에야 다 덮임)에 걷기
    // 시작을 걸어서, 화면을 한 번도 완전히 못 덮고 중간에 방향만 바뀌던 버그가
    // 있었다. 다 덮인 뒤(500ms) 아주 잠깐 멈췄다가(COVER_HOLD) 걷기 시작하게 고쳤다.
    var COVER_STAGGER = 60, COVER_DUR = 360, COVER_HOLD = 150;
    var coverDoneAt = COVER_STAGGER * (wipeLayers.length - 1) + COVER_DUR; // 마지막 층 다 덮이는 시점
    var uncoverStartAt = coverDoneAt + COVER_HOLD;
    var UNCOVER_STAGGER = 60, UNCOVER_DUR = 500;
    var uncoverDoneAt = uncoverStartAt + UNCOVER_STAGGER * (wipeLayers.length - 1) + UNCOVER_DUR;

    wipeLayers.forEach(function (layer, i) {
      setTimeout(function () {
        layer.style.transition = 'transform ' + (COVER_DUR / 1000) + 's cubic-bezier(.7,0,.3,1)';
        layer.style.transform = 'translateX(0)';
      }, i * COVER_STAGGER);
    });

    // 완전히 덮인 뒤(coverDoneAt + 여유 30ms)에 바뀐다. 덮이기 전에 바뀌면 사용자가
    // 바뀌는 순간을 볼 수 있다("깜빡임").
    setTimeout(function () {
      exiting = true;
      track('intro_exit', { via: 'button' });
      finishExit();
    }, coverDoneAt + 30);

    setTimeout(function () {
      wipeLayers.forEach(function (layer, i) {
        setTimeout(function () {
          layer.style.transition = 'transform ' + (UNCOVER_DUR / 1000) + 's cubic-bezier(.7,0,.3,1)';
          layer.style.transform = 'translateX(100%)';
        }, i * UNCOVER_STAGGER);
      });
    }, uncoverStartAt);

    setTimeout(function () {
      transitioning = false;
      wipeLayers.forEach(function (layer) { layer.style.transition = ''; layer.style.transform = 'translateX(-100%)'; });
    }, uncoverDoneAt + 20);
  }

  // ================= 입력: 휠은 자동재생 이전(aadc331) 그대로 — advance()로 "굴린
  // 만큼만"(누적·소프트 스냅·관성 없음). 터치는 §1201b 핫픽스로 "한 번 쓸면 장면
  // 하나"(아래 touchend 참고). 화살표/스페이스는 장면 단위 이동. 끝 장면에서 0.6초
  // 뒤 "다음(아래)" 방향 제스처 한 번 = 전환(§4, 1130b 그대로). =====
  var touchY = 0;
  function onWheel(e) {
    if (exiting || transitioning) return;
    if (settled) {
      if (!exitArmed) { e.preventDefault(); return; }
      if (e.deltaY > 0) { e.preventDefault(); beginExit('scroll'); }
      else { e.preventDefault(); } // 위로는 더 보여줄 장면이 없다 — 그냥 막는다
      return;
    }
    if (!introDone) return;
    e.preventDefault();
    var d = e.deltaY;
    if (e.deltaMode === 1) d *= 16;
    d = Math.max(-120, Math.min(120, d));
    advance(d);
    noteInput();
    startLoop();
  }
  // §1201b — touchstart에서 제스처 기준 장면을 한 번만 정한다(이동 애니메이션 중이면
  // 그 목적지 장면을 기준으로 — 그래야 애니메이션 중 들어온 새 제스처도 "1장면만" 규칙이
  // 깨지지 않는다). touchmove는 애니메이션 중엔 미리보기를 안 하고(샘플만 쌓아 둔다),
  // 아니면 화면 높이 60%=장면 1개 비율로 직접 따라간다(현재 장면 ±1로 clamp).
  var touchSamples = [];
  function onTouchStart(e) {
    if (!e.touches.length) return;
    touchY = e.touches[0].clientY;
    touchSamples = [{ t: e.timeStamp || performance.now(), y: touchY }];
    if (!introDone || settled || exiting || transitioning) return;
    touchGestureScene = touchTweenActive ? nearestSceneIndex(touchTweenTo) : nearestSceneIndex(target);
  }
  function onTouchMove(e) {
    if (exiting || transitioning || !e.touches.length) return;
    var y = e.touches[0].clientY;
    var dy = touchY - y; // +면 위로 쓸기(전진)
    if (settled) {
      if (!exitArmed) { e.preventDefault(); return; }
      if (Math.abs(dy) < 24) return;
      touchY = y;
      if (dy > 0) { e.preventDefault(); beginExit('scroll'); } else { e.preventDefault(); }
      return;
    }
    if (!introDone) return;
    e.preventDefault();
    // 속도 계산용 최근 샘플만(release 직전 "휙" 동작이 중요 — 전체 평균이 아니라).
    touchSamples.push({ t: e.timeStamp || performance.now(), y: y });
    if (touchSamples.length > 6) touchSamples.shift();
    if (touchTweenActive) return; // 애니메이션 중엔 미리보기 없음 — touchend에서 예약만
    noteInput();
    // 미리보기 거리는 반드시 제스처 "시작점"(touchY, touchstart에서 한 번만 찍힘) 기준 —
    // touchSamples는 롤링 윈도우라 여기 쓰면 기준점이 계속 밀려 60% 공식이 틀어진다.
    var dyStart = touchY - y;
    var frac = dyStart / (window.innerHeight * 0.6);
    var idx = touchGestureScene + Math.max(-1, Math.min(1, frac));
    idx = Math.max(0, Math.min(9, idx));
    var lo = Math.floor(idx), hi = Math.min(9, lo + 1), f = idx - lo;
    var p = SCENE_POS[lo] + (SCENE_POS[hi] - SCENE_POS[lo]) * f;
    target = p; draw(p);
  }
  // §1201b — 손을 뗄 때 판정: 거리 12%(화면 높이) 또는 속도 0.35px/ms 이상이면 다음/이전
  // 장면으로 0.45초 이동, 아니면 원래 장면으로 0.3초 되돌아간다. 애니메이션 중에 뗀
  // 경우는 그 결과를 "예약"만 해 뒀다가 지금 진행 중인 이동이 끝나면 이어서 처리한다
  // (한 번에 2장면 이상 안 넘어가게).
  function onTouchEnd(e) {
    if (!introDone || settled || exiting || transitioning || !touchSamples.length) { touchSamples = []; return; }
    // 거리는 제스처 전체(touchY = touchstart 지점) 기준, 속도는 최근 샘플(롤링 윈도우,
    // 손 뗄 때의 "휙" 하는 마지막 움직임)만 — 느리고 긴 드래그가 속도 때문에 거리
    // 조건까지 무시되면 안 된다.
    var lastKnownY = touchSamples[touchSamples.length - 1].y;
    var dy = touchY - lastKnownY; // +면 위로 쓸기(전진)
    var first = touchSamples[0], last = touchSamples[touchSamples.length - 1];
    var dt = Math.max(1, last.t - first.t);
    var vy = Math.abs(first.y - last.y) / dt;
    var qualifies = Math.abs(dy) >= window.innerHeight * 0.12 || vy >= 0.35;
    var dir = dy > 0 ? 1 : (dy < 0 ? -1 : 0);
    touchSamples = [];
    if (touchTweenActive) {
      if (qualifies && dir) touchQueuedDir = dir;
      return;
    }
    if (!qualifies || !dir) { tweenTo(SCENE_POS[touchGestureScene], 300, null); return; }
    commitSwipe(dir);
  }
  function onKey(e) {
    if (exiting || transitioning) return;
    var isDown = e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' ';
    var isUp = e.key === 'ArrowUp' || e.key === 'PageUp';
    if (!isDown && !isUp) return;
    if (settled) {
      e.preventDefault();
      if (!exitArmed) return;
      if (isDown) beginExit('scroll');
      return;
    }
    if (!introDone) return;
    e.preventDefault();
    jumpScene(isDown ? 1 : -1);
  }
  function attachPlaybackInput() {
    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });
    window.addEventListener('keydown', onKey);
    if (!coarsePointer) window.addEventListener('mousemove', onMouseMove);
  }
  function detachPlaybackInput() {
    window.removeEventListener('wheel', onWheel);
    window.removeEventListener('touchstart', onTouchStart);
    window.removeEventListener('touchmove', onTouchMove);
    window.removeEventListener('touchend', onTouchEnd);
    window.removeEventListener('touchcancel', onTouchEnd);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('mousemove', onMouseMove);
  }

  var resizeTimer = null;
  function onResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () { size(); draw(P); }, 100);
  }
  window.addEventListener('resize', onResize);

  if (skipEndBtn) skipEndBtn.addEventListener('click', function () { goToEnd(true); });

  if (enterHomeBtn) {
    enterHomeBtn.addEventListener('click', function () {
      track('intro_cta', { button: 'home' });
      wipeToWhy();
    });
  }
  if (ctaPrimaryBtn) {
    ctaPrimaryBtn.addEventListener('click', function (e) {
      if (ctaPrimaryBtn.getAttribute('href') === '#') e.preventDefault();
      track('intro_cta', { button: 'kakao' });
    });
  }
  if (watchIntroBtn) {
    watchIntroBtn.addEventListener('click', function () {
      // 명시적으로 누른 것이므로 reduced-motion 설정을 이 세션에서만 넘어간다
      // ("원하면 누르는 버튼" — 다시 봐도 또 정적으로 돌아가면 안 된다).
      reduce = false;
      watchIntroBtn.classList.remove('is-visible');
      html.classList.add('ad-pending');
      stage.classList.remove('hp-ad-stage--settled');
      settled = false; exitArmed = false; exiting = false;
      target = 0; P = 0; hold = -1; holdDir = 0; holdAcc = 0;
      touchTweenActive = false; touchQueuedDir = 0; touchGestureScene = 0; touchSamples = [];
      ctaDismissed = false; nudgeCount = 0; seenScenes = {};
      if (bottomHintEl) bottomHintEl.classList.remove('is-armed', 'is-settled');
      if (bottomHintLabelEl) bottomHintLabelEl.textContent = '';
      window.scrollTo({ top: 0, behavior: 'auto' });
      attachPlaybackInput();
      playIntroSequence(0.3);
    });
  }

  // ================= §1 로딩 — 퍼센트 바 대신, 0.6초 넘게 걸릴 때만 점 3개 =================
  var LOAD_MIN_MS = returning ? 0 : 600, LOAD_MAX_MS = 8000;
  var loadingDotsTimer = null;
  function hideLoading() {
    clearTimeout(loadingDotsTimer);
    if (!loadingEl) return;
    loadingEl.classList.add('hp-ad-loading--done');
  }

  // ================= 인트로(로고, 효과 없음) -> 스크롤 대기 시작 =================
  // introMs: 로고를 보여 주는 길이. 재방문(returning)이면 0.3초로 짧게, 처음이면
  // 기존 타이밍(700+1100+700+1000ms) 그대로.
  function playIntroSequence(shortMs) {
    attachPlaybackInput();
    var fadeIn = shortMs ? 150 : 700, hold = shortMs ? 0 : 1100, fadeOut = shortMs ? 150 : 700, settle = shortMs ? 0 : 1000;
    requestAnimationFrame(function () { introEl.classList.add('hp-ad-intro--in'); });
    setTimeout(function () {
      introEl.classList.remove('hp-ad-intro--in');
      introEl.classList.add('hp-ad-intro--out');
    }, fadeIn + hold);
    setTimeout(function () {
      introEl.classList.add('hp-ad-intro--done');
      stage.classList.add('hp-ad-stage--film');
    }, fadeIn + hold + fadeOut);
    setTimeout(function () {
      introDone = true;
      if (reduce) {
        goToEnd(false);
        if (watchIntroBtn) watchIntroBtn.classList.add('is-visible');
      } else {
        target = 0; P = 0; draw(0);
        // §3 "로고 인트로가 끝나고 첫 장면이 뜨는 순간 0.3초 뒤 등장"
        setTimeout(showScrollCta, 300);
      }
    }, fadeIn + hold + fadeOut + settle);
  }

  function stopCanvas() {
    if (raf) { cancelAnimationFrame(raf); raf = null; }
    clearTimeout(resizeTimer);
  }
  window.addEventListener('pagehide', stopCanvas);

  // ================= 시작: 에셋(webp 5장 + 지도 json) + 폰트 로딩 후 첫 렌더 =================
  size();
  var loadStartedAt = performance.now();
  loadingDotsTimer = setTimeout(function () {
    if (loadingDotsEl) loadingDotsEl.classList.add('is-visible');
  }, 600);

  var fontsReady = (document.fonts && document.fonts.ready) ? document.fonts.ready : Promise.resolve();

  var assetsPromise = Promise.all([
    Promise.all(names.map(loadImage)),
    fetch('static/intro/korea-grid.json').then(function (r) {
      if (!r.ok) throw new Error('korea-grid fetch failed');
      return r.json();
    }),
    fontsReady
  ]);

  function installDebugHooks() {
    /* 검증용 훅(기준 구현 intro4.html의 window.render처럼) — 정확한 진행도로 캡처해
       시안과 비교할 때만 쓴다. 평소 사용자 흐름에는 전혀 관여하지 않는다. */
    window.__adSetProgress = function (p) {
      introEl.classList.remove('hp-ad-intro--in', 'hp-ad-intro--out');
      introEl.classList.add('hp-ad-intro--done');
      stage.classList.add('hp-ad-stage--film');
      introDone = true; target = p; P = p; draw(p);
    };
    window.__adDebugP = function () { return P; };
    window.__adDebugTarget = function () { return target; };
    window.__adDebugState = function () {
      return {
        introDone: introDone, settled: settled, exiting: exiting, exitArmed: exitArmed,
        ctaDismissed: ctaDismissed, nudgeCount: nudgeCount, hub: !!hub
      };
    };
  }

  function proceedToIntro() {
    var elapsed = performance.now() - loadStartedAt;
    var wait = Math.max(0, LOAD_MIN_MS - elapsed);
    setTimeout(function () {
      hideLoading();
      buildKF();
      draw(0);
      installDebugHooks();
      setTimeout(function () { playIntroSequence(returning ? 0.3 : 0); }, 300);
    }, wait);
  }

  var settledBeforeLoad = false;
  Promise.race([
    assetsPromise.then(function (results) { return { ok: true, grid: results[1] }; }),
    new Promise(function (resolve) { setTimeout(resolve, LOAD_MAX_MS); }).then(function () { return { ok: false }; })
  ])
    .then(function (result) {
      track('intro_load_ms', { ms: Math.round(performance.now() - loadStartedAt) });
      if (result.ok) applyLoadedData(result.grid);
      if (!hub) {
        // 8초가 지나도 지도 데이터(grid.json)를 못 받았다 — 더 기다리지 않는다(리디렉션
        // 금지). 뒤늦게 도착하면 배경에서 계속 그릴 준비만 해 두고, 지금은 보여줄
        // 캔버스가 없으니 자리를 접어 바로 아래 왜 ENTER 본문부터 보이게 한다.
        assetsPromise.then(function (results) {
          if (settledBeforeLoad) return;
          applyLoadedData(results[1]);
          if (hub) { buildKF(); draw(target); }
        }).catch(function () {});
        settledBeforeLoad = true;
        forceSettleBroken();
        return;
      }
      proceedToIntro();
    })
    .catch(function () {
      settledBeforeLoad = true;
      forceSettleBroken();
    });

  function applyLoadedData(gridData) {
    if (!gridData || hub) return;
    hub = gridData.hub;
    GRID = gridData.grid;
    city = gridData.city;
    LINKS = gridData.links.map(function (l) {
      return { pts: arcPts(l.a, l.b, l.lift, l.n), main: l.main };
    });
    // hub가 서자마자 바로 짓는다 — draw()는 hub만 보고 cam()을 부르는데, cam()은 KF가
    // 비어 있으면 KF[0]이 undefined라 그 안의 a[0]에서 죽는다. hub를 세운 뒤(여기) 실제
    // 재생 시작(proceedToIntro, 최소 표시 시간만큼 늦게 옴) 사이에 리사이즈 한 번만
    // 끼어도(onResize가 바로 draw(P)를 부름) 재현되는 걸 확인했다(2026-11-27) — 그 틈을
    // 아예 없앤다.
    buildKF();
  }

  // 자산을 끝내 못 받은 극히 드문 경우(404 등 진짜 실패) — "리디렉션 금지"를 그대로
  // 지켜 어디로도 보내지 않는다. 더 보여줄 캔버스가 없으니 그 자리를 접어 두고
  // (스크롤 잠금도 풀어) 바로 아래 왜 ENTER 본문부터 보이게 한다.
  function forceSettleBroken() {
    hideLoading();
    if (standalone) { location.href = '/'; return; }
    html.classList.remove('ad-pending');
    stage.style.display = 'none';
  }
})();
