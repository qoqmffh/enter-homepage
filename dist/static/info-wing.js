/* 윙메뉴 왼쪽 여백 이동 지시서(2026-11-30, §1130e) — >=1680px에서 정보마당 메뉴
   패널(.info-wing)을 본문 1200px 컨테이너 "바깥" 왼쪽 여백에, 본문 흐름과 무관하게
   띄운다. 순수 CSS position:sticky는 "본문 밖 여백에 떠 있으면서, 그것도 바닥
   (CTA/푸터) 못 미쳐 멈추는" 동작을 한 번에 표현할 수 없다(sticky의 멈춤 지점은
   자신이 속한 블록 조상의 바닥인데, 윙은 그 어떤 본문 칸에도 속하지 않는다) — 그래서
   스크롤마다 직접 top을 계산한다:
   1) 히어로(본문 첫 섹션 바로 위) 끝에 닿기 전엔 거기서 40px 정도 아래 "자연스러운
      시작 위치"에.
   2) 거기서 더 내리면 헤더+24px 자리에 고정(position:fixed)돼 따라온다.
   3) CTA/푸터 24px 위에 닿으면 거기서 멈춰, 더 내려도 같이 안 내려간다.
   left는 가로 스크롤이 없는 페이지라 뷰포트 기준 한 번 계산해 두면 끝까지 그대로다. */
(function () {
  'use strict';

  var wing = document.querySelector('[data-info-wing]');
  var anchor = document.querySelector('[data-info-wing-anchor]');
  var leftRefEl = document.querySelector('[data-info-wing-leftref]');
  if (!wing || !anchor || !leftRefEl) return;

  // CTA 밴드(.sp-cta)가 없는 템플릿(가이드 챕터·블로그 글은 article.css의
  // .final-cta/.mid-cta를 따로 쓴다) — 그럴 땐 사이트 공통 푸터를 바닥 기준으로 쓴다.
  var boundaryEl = document.querySelector('.sp-cta') || document.querySelector('.hp-footer');

  var mq = window.matchMedia('(min-width:1680px)');
  var HEADER_H = 76, HEADER_GAP = 24, MARGIN = 48, WIDTH = 220, BOUNDARY_GAP = 24;

  var raf = null;
  function schedule() {
    if (raf) return;
    raf = requestAnimationFrame(function () { raf = null; layout(); });
  }

  function layout() {
    if (!mq.matches) return;

    var leftRefRect = leftRefEl.getBoundingClientRect();
    // 1680px 근처(여백이 48+220=268px보다 좁아지는 지점)에서는 48px 간격을 다 못
    // 지키더라도 패널 글자가 화면 밖으로 잘리지 않게 최소 16px는 남긴다.
    var left = Math.max(16, leftRefRect.left - MARGIN - WIDTH);
    wing.style.left = left + 'px';

    var START_GAP = 40; // 히어로 밑선과 최소 40px 간격
    var anchorTop = anchor.getBoundingClientRect().top + START_GAP; // 뷰포트 기준
    var stickyTop = HEADER_H + HEADER_GAP;
    var wingH = wing.offsetHeight;
    var boundaryTop = boundaryEl ? boundaryEl.getBoundingClientRect().top : Infinity;
    var maxTop = boundaryTop - BOUNDARY_GAP - wingH;

    var top = Math.max(stickyTop, anchorTop);
    if (top > maxTop) top = maxTop;

    wing.style.position = 'fixed';
    wing.style.top = top + 'px';
  }

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  window.addEventListener('load', schedule);
  if (mq.addEventListener) mq.addEventListener('change', schedule);
  else if (mq.addListener) mq.addListener(schedule);
  layout();
})();
