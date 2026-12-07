/* 모바일 앱형화면 지시서(2026-12-01 §1201c-4-2 패턴 A) — 가로 스와이프 카드 공통 점 표시.
   .hp-swipe-row(실제 스와이프 트랙) 바로 뒤에 [data-swipe-dots] 빈 div를 두면, 이 스크립트가
   트랙의 직계 자식 수만큼 점을 만들고 IntersectionObserver로 "지금 가장 많이 보이는 카드"에
   맞춰 점을 켠다. 점 클릭/터치로도 해당 카드로 이동(스크롤 방향 존중, scrollIntoView). */
(function () {
  'use strict';

  var dotsHosts = Array.prototype.slice.call(document.querySelectorAll('[data-swipe-dots]'));
  if (!dotsHosts.length) return;

  dotsHosts.forEach(function (host) {
    var track = host.previousElementSibling;
    if (!track) return;
    var cards = Array.prototype.slice.call(track.children);
    if (cards.length < 2) return;

    host.classList.add('voices-dots');
    host.setAttribute('role', 'tablist');
    var dots = cards.map(function (_, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'voices-dot' + (i === 0 ? ' is-active' : '');
      b.setAttribute('aria-label', (i + 1) + ' / ' + cards.length);
      b.addEventListener('click', function () {
        // 성능_1203 §D-6 — 앵커(#) 이동은 CSS scroll-behavior라 저사양에서도 그대로
        // 부드럽다. 이건 JS가 거는 스크롤이라 저사양에서만 즉시 이동으로 바꾼다.
        var lowPower = document.documentElement.classList.contains('low-power');
        cards[i].scrollIntoView({ behavior: lowPower ? 'auto' : 'smooth', inline: 'start', block: 'nearest' });
      });
      host.appendChild(b);
      return b;
    });

    var ratios = cards.map(function () { return 0; });
    function setActiveFromRatios() {
      var best = 0;
      for (var i = 1; i < ratios.length; i++) if (ratios[i] > ratios[best]) best = i;
      dots.forEach(function (d, i) { d.classList.toggle('is-active', i === best); });
    }

    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          var idx = cards.indexOf(entry.target);
          if (idx !== -1) ratios[idx] = entry.intersectionRatio;
        });
        setActiveFromRatios();
      }, { root: track, threshold: [0, .25, .5, .75, 1] });
      cards.forEach(function (c) { io.observe(c); });
    }

    // 트랙이 실제로 가로 스크롤되지 않는 폭(카드가 1개만 꽉 차지 않거나 데스크톱
    // grid로 바뀐 경우)에는 점을 숨긴다 — resize마다 다시 확인.
    function syncVisibility() {
      var scrollable = track.scrollWidth > track.clientWidth + 4;
      host.style.display = scrollable ? '' : 'none';
    }
    syncVisibility();
    // 성능_1203 §B-3 — resize를 rAF 1회로 묶는다.
    var resizeTicking = false;
    window.addEventListener('resize', function () {
      if (resizeTicking) return;
      resizeTicking = true;
      requestAnimationFrame(function () { resizeTicking = false; syncVisibility(); });
    });
  });
})();
