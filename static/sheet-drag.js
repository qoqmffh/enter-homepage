/* 모바일 앱형화면 지시서(2026-12-01 §1201c-4-3) — 바텀시트 "끌어내려 닫기" 공통 유틸.
   lead-modal.js(정책 받기 팝업)·floatnav.js(1:1 상담센터) 둘 다 쓴다(<1024px 전용 —
   그 이상에서는 바텀시트가 아니라 가운데 카드/둥둥 뜬 패널이라 드래그를 안 건다).
   handle(또는 패널 상단)에서 시작한 아래쪽 터치만 반응 — 본문 스크롤(상담 대화
   내역 등)과 안 부딪히게. 패널 높이의 28% 이상 끌거나 빠르게 내리면 닫는다. */
window.initSheetDrag = function (panel, handle, onClose) {
  if (!panel || !handle) return;
  var mq = null;
  try { mq = window.matchMedia('(max-width:1023px)'); } catch (e) {}
  var startY = null, lastY = 0, startedAt = 0, dragging = false;

  function onStart(e) {
    if (mq && !mq.matches) return;
    var t = e.touches ? e.touches[0] : e;
    startY = t.clientY; lastY = startY; startedAt = e.timeStamp || performance.now();
    dragging = true;
    panel.style.transition = 'none';
  }
  function onMove(e) {
    if (!dragging || startY == null) return;
    var t = e.touches ? e.touches[0] : e;
    var dy = t.clientY - startY;
    if (dy < 0) dy = 0; // 위로는 안 끌림(더 보여줄 내용 없음)
    lastY = t.clientY;
    panel.style.transform = 'translateY(' + dy + 'px)';
    if (e.cancelable) e.preventDefault();
  }
  function onEnd(e) {
    if (!dragging || startY == null) return;
    dragging = false;
    panel.style.transition = '';
    var dy = Math.max(0, lastY - startY);
    var dt = Math.max(1, (e.timeStamp || performance.now()) - startedAt);
    var velocity = dy / dt; // px/ms
    var threshold = panel.offsetHeight * 0.28;
    panel.style.transform = '';
    startY = null;
    if (dy >= threshold || velocity >= 0.5) {
      onClose();
    }
  }

  handle.addEventListener('touchstart', onStart, { passive: true });
  handle.addEventListener('touchmove', onMove, { passive: false });
  handle.addEventListener('touchend', onEnd, { passive: true });
  handle.addEventListener('touchcancel', function () { dragging = false; startY = null; panel.style.transition = ''; panel.style.transform = ''; }, { passive: true });
};
