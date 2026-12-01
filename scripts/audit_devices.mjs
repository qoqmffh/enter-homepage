/* 반응형 최적화 지시서(2026-12-01) Phase 1 — 기기별 점검기(영구 도구).
   dist/*.html 전부를 기기 목록(휴대폰·태블릿·노트북·데스크톱·대형모니터·4K·TV)으로
   열어서 가로 스크롤·글자 넘침·터치 영역·글자 크기·고정요소 겹침·이미지·큰 화면
   빈 공간·인트로 겹침을 점검한다. 결과는 기획서/마케팅/점검_1201/audit_devices.md +
   스크린샷. node scripts/audit_devices.mjs [--pages=slug1,slug2] [--devices=name1,name2]
   [--shots=all|sample|violations] (기본 sample) 로 실행. */
import { chromium } from 'playwright';
import { readdirSync, mkdirSync, writeFileSync, readFileSync, statSync, createReadStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const distDir = path.join(root, 'dist');
const outDir = path.join(root, '..', '기획서', '마케팅', '점검_1201');
const shotDir = path.join(outDir, 'shots');
mkdirSync(shotDir, { recursive: true });

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)=(.*)$/);
    return m ? [m[1], m[2]] : [a.replace(/^--/, ''), true];
  })
);
const SHOTS_MODE = args.shots || 'sample'; // all | sample | violations | none

const IOS_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const IPAD_UA = 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const AND_PHONE_UA = 'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
const AND_TABLET_UA = 'Mozilla/5.0 (Linux; Android 14; SM-X610) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

// ---- 기기 목록(지시서 표 그대로, CSS px 기준) ----
const DEVICES = [
  { name: 'xs-320x568', label: '초소형 폰(iPhone SE1급)', w: 320, h: 568, dpr: 2, mobile: true, touch: true, ua: IOS_UA },
  { name: 'fold-cover-344x882', label: '폴드 커버 화면', w: 344, h: 882, dpr: 3, mobile: true, touch: true, ua: AND_PHONE_UA },
  { name: 'kr-360x780', label: '갤럭시 일반(국내 최다)', w: 360, h: 780, dpr: 3, mobile: true, touch: true, ua: AND_PHONE_UA },
  { name: 'iphone-se23-375x667', label: '아이폰 SE2/3', w: 375, h: 667, dpr: 2, mobile: true, touch: true, ua: IOS_UA },
  { name: 'iphone-std-390x844', label: '아이폰 표준(12~14)', w: 390, h: 844, dpr: 3, mobile: true, touch: true, ua: IOS_UA },
  { name: 'iphone15-393x852', label: '아이폰 15/16·픽셀', w: 393, h: 852, dpr: 3, mobile: true, touch: true, ua: IOS_UA },
  { name: 'galaxy-plus-412x915', label: '갤럭시 플러스/울트라', w: 412, h: 915, dpr: 3, mobile: true, touch: true, ua: AND_PHONE_UA },
  { name: 'iphone-promax-430x932', label: '아이폰 Pro Max', w: 430, h: 932, dpr: 3, mobile: true, touch: true, ua: IOS_UA },
  { name: 'iphone-plus-440x956', label: '아이폰 Plus', w: 440, h: 956, dpr: 3, mobile: true, touch: true, ua: IOS_UA },
  { name: 'phone-land-844x390', label: '폰 가로(390계열)', w: 844, h: 390, dpr: 3, mobile: true, touch: true, ua: IOS_UA },
  { name: 'phone-land-915x412', label: '폰 가로(412계열)', w: 915, h: 412, dpr: 3, mobile: true, touch: true, ua: AND_PHONE_UA },
  { name: 'fold-open-690x840', label: '갤럭시 폴드 펼침(세로)', w: 690, h: 840, dpr: 2.6, mobile: true, touch: true, ua: AND_TABLET_UA },
  { name: 'fold-open-840x690', label: '갤럭시 폴드 펼침(가로)', w: 840, h: 690, dpr: 2.6, mobile: true, touch: true, ua: AND_TABLET_UA },
  { name: 'tablet-768x1024', label: '태블릿 세로(iPad mini)', w: 768, h: 1024, dpr: 2, mobile: true, touch: true, ua: IPAD_UA },
  { name: 'tablet-810x1080', label: '태블릿 세로(iPad 10)', w: 810, h: 1080, dpr: 2, mobile: true, touch: true, ua: IPAD_UA },
  { name: 'tablet-820x1180', label: '태블릿 세로(iPad Air)', w: 820, h: 1180, dpr: 2, mobile: true, touch: true, ua: IPAD_UA },
  { name: 'tablet-800x1280', label: '태블릿 세로(Tab S9)', w: 800, h: 1280, dpr: 2, mobile: true, touch: true, ua: AND_TABLET_UA },
  { name: 'tablet-land-1180x820', label: '태블릿 가로(iPad Air)', w: 1180, h: 820, dpr: 2, mobile: true, touch: true, ua: IPAD_UA },
  { name: 'tablet-land-1366x1024', label: '태블릿 가로(iPad Pro 12.9)', w: 1366, h: 1024, dpr: 2, mobile: true, touch: true, ua: IPAD_UA },
  { name: 'laptop-1280x720', label: '노트북 일반', w: 1280, h: 720, dpr: 1, mobile: false, touch: false },
  { name: 'laptop-1366x768', label: '노트북(1366)', w: 1366, h: 768, dpr: 1, mobile: false, touch: false },
  { name: 'laptop-1536x864', label: '노트북(Windows 125%)', w: 1536, h: 864, dpr: 1.25, mobile: false, touch: false },
  { name: 'desktop-1440x900', label: '데스크톱', w: 1440, h: 900, dpr: 1, mobile: false, touch: false },
  { name: 'desktop-1920x1080', label: '데스크톱(FHD)', w: 1920, h: 1080, dpr: 1, mobile: false, touch: false },
  { name: 'monitor-2560x1440', label: '대형 모니터(QHD)', w: 2560, h: 1440, dpr: 1, mobile: false, touch: false },
  { name: 'ultrawide-3440x1440', label: '울트라와이드', w: 3440, h: 1440, dpr: 1, mobile: false, touch: false },
  { name: '4k-3840x2160', label: '4K 100%', w: 3840, h: 2160, dpr: 1, mobile: false, touch: false },
  // touch:true는 Playwright hasTouch(= hover:none 미디어쿼리 재현)용 — TV는 리모컨
  // 조작이라 실제 손가락 44x44 기준 대상은 아니라서 fingerTap:false로 따로 뺀다.
  { name: 'tv-1920x1080', label: 'TV(호버 없음·리모컨)', w: 1920, h: 1080, dpr: 1, mobile: false, touch: true, fingerTap: false },
];

const KEY_DEVICES = new Set([
  'xs-320x568', 'iphone-std-390x844', 'tablet-768x1024', 'tablet-land-1180x820',
  'laptop-1366x768', 'desktop-1920x1080', 'monitor-2560x1440', '4k-3840x2160',
]);

function listHtmlFiles() {
  let files = readdirSync(distDir).filter((f) => f.endsWith('.html')).sort();
  if (args.pages) {
    const want = String(args.pages).split(',');
    files = files.filter((f) => want.includes(f.replace('.html', '')));
  }
  return files;
}
function listDevices() {
  let devs = DEVICES;
  if (args.devices) {
    const want = String(args.devices).split(',');
    devs = devs.filter((d) => want.includes(d.name));
  }
  return devs;
}

// ---- 페이지 안에서 돌리는 점검 함수(문자열이 아니라 실제 함수 — evaluate에 직접 전달) ----
function runChecks(ctx) {
  const isTouch = !!(ctx && ctx.touch);
  const dev_mobile = !!(ctx && ctx.mobile);
  const vw = window.innerWidth, vh = window.innerHeight;
  const violations = [];
  function pushV(type, sev, target, detail) { violations.push({ type, sev, target, detail }); }
  function describe(el) {
    if (!el) return '(unknown)';
    if (el.id) return '#' + el.id;
    const cls = (el.className || '').toString().trim().split(/\s+/).filter(Boolean)[0];
    return (cls ? '.' + cls : el.tagName.toLowerCase());
  }
  function visible(el) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  // 1. 가로 스크롤
  const docW = document.documentElement.scrollWidth;
  const clientW = document.documentElement.clientWidth;
  if (docW > clientW + 1) {
    const offenders = [];
    document.querySelectorAll('body *').forEach((el) => {
      if (offenders.length >= 5) return;
      const r = el.getBoundingClientRect();
      if (r.right > clientW + 2 && visible(el) && getComputedStyle(el).position !== 'fixed') {
        offenders.push(`${describe(el)}(right:${Math.round(r.right)})`);
      }
    });
    pushV('1-hscroll', 'high', 'document', `scrollWidth ${docW} > clientWidth ${clientW} — 범인 후보: ${offenders.join(', ') || '못 찾음'}`);
  }

  // 2. 글자 넘침/잘림 + 버튼 두 줄
  const textSel = 'p,span,a,li,td,th,label,h1,h2,h3,h4,h5,button,dt,dd';
  let textOverflowCount = 0;
  document.querySelectorAll(textSel).forEach((el) => {
    if (!visible(el)) return;
    if (el.children.length > 2) return; // 복합 컨테이너 제외, 텍스트 위주만
    const cs = getComputedStyle(el);
    if (cs.textOverflow === 'ellipsis') return;
    if (el.scrollWidth > el.clientWidth + 2 && cs.overflowX !== 'visible' && cs.whiteSpace !== 'normal') {
      textOverflowCount++;
      if (textOverflowCount <= 5) pushV('2-text-overflow', 'med', describe(el), `scrollWidth ${el.scrollWidth} > clientWidth ${el.clientWidth} ("${(el.textContent || '').trim().slice(0, 24)}")`);
    }
  });
  // 버튼류 두 줄 깨짐 — 패딩으로 높이가 큰 것과 실제 줄바꿈을 구분해야 하므로, 텍스트
  // 노드 자체의 getClientRects()로 실제 줄 수(서로 다른 top 값 개수)를 센다.
  function textLineCount(el) {
    const tops = new Set();
    el.childNodes.forEach((n) => {
      if (n.nodeType !== Node.TEXT_NODE || !n.textContent.trim()) return;
      const range = document.createRange();
      range.selectNodeContents(n);
      Array.from(range.getClientRects()).forEach((r) => { if (r.width > 0) tops.add(Math.round(r.top)); });
    });
    return tops.size;
  }
  let btnWrapCount = 0;
  document.querySelectorAll('button, a.btn, .hp-pill, [class*="btn-"], .sp-board-tab, .info-tabs-pill').forEach((el) => {
    if (!visible(el)) return;
    if (el.children.length > 1) return; // 아이콘+텍스트처럼 복합 구조는 줄 수 판정이 애매해 제외
    const lines = textLineCount(el);
    if (lines >= 2) {
      btnWrapCount++;
      if (btnWrapCount <= 5) pushV('2-btn-wrap', 'med', describe(el), `실제 ${lines}줄로 줄바꿈 ("${(el.textContent || '').trim().slice(0, 20)}")`);
    }
  });

  // 3. 터치 영역 44x44 미만 + 인접 8px 미만 — 실제 손가락으로 누르는 터치 기기에서만
  // 의미 있다(데스크톱·TV는 마우스/리모컨 포인팅이라 작은 텍스트 링크가 정상 UX).
  if (isTouch) {
    const tapSel = 'a[href],button,input,select,textarea,[role="button"],summary,label';
    // 문장 중간에 끼어 흐르는 인라인 링크(자동 용어 링크 등)는 WCAG 2.5.8에서도 타깃
    // 크기 예외다 — 양옆에 실제 텍스트가 붙어 흐르는 <a>만 걸러낸다.
    function isInlineInText(el) {
      if (el.tagName !== 'A') return false;
      const hasTextSibling = (n) => n && n.nodeType === Node.TEXT_NODE && n.textContent.trim().length > 0;
      return hasTextSibling(el.previousSibling) || hasTextSibling(el.nextSibling);
    }
    const tapEls = Array.from(document.querySelectorAll(tapSel)).filter((el) => visible(el) && !isInlineInText(el));
    let smallTapCount = 0;
    const tapRects = [];
    tapEls.forEach((el) => {
      const r = el.getBoundingClientRect();
      tapRects.push({ el, r });
      if ((r.width < 44 || r.height < 44) && r.width > 2 && r.height > 2) {
        smallTapCount++;
        if (smallTapCount <= 8) pushV('3-tap-small', 'high', describe(el), `${Math.round(r.width)}x${Math.round(r.height)}px ("${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 20)}")`);
      }
    });
    let crowdedCount = 0;
    for (let i = 0; i < tapRects.length && crowdedCount < 8; i++) {
      for (let j = i + 1; j < tapRects.length && crowdedCount < 8; j++) {
        const a = tapRects[i].r, b = tapRects[j].r;
        if (tapRects[i].el.contains(tapRects[j].el) || tapRects[j].el.contains(tapRects[i].el)) continue;
        const yOverlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (yOverlap < Math.min(a.height, b.height) * 0.4) continue; // 같은 "줄"이 아니면 패스
        const xGap = a.left < b.left ? b.left - a.right : a.left - b.right;
        if (xGap >= 0 && xGap < 8) {
          crowdedCount++;
          pushV('3-tap-crowded', 'med', `${describe(tapRects[i].el)} / ${describe(tapRects[j].el)}`, `가로 간격 ${Math.round(xGap)}px`);
        }
      }
    }
  }

  // 4. 본문 글자 14px 미만(휴대폰 기준), input 16px 미만
  if (vw < 768) {
    let smallFontCount = 0;
    document.querySelectorAll('p,li,td,span,a,label,dd').forEach((el) => {
      if (!visible(el)) return;
      if (el.closest('small, sup, .source-note, .hp-footer-bottom, [class*="caption"], [class*="footnote"], .hp-mono-muted, .info-toc-page-label, .toc-group-label, .hp-footer-link-desc')) return;
      if (!el.textContent || el.textContent.trim().length < 2) return;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 14) {
        smallFontCount++;
        if (smallFontCount <= 5) pushV('4-font-small', 'med', describe(el), `${fs}px ("${el.textContent.trim().slice(0, 20)}")`);
      }
    });
  }
  if (dev_mobile) {
    document.querySelectorAll('input, textarea, select').forEach((el) => {
      if (!visible(el)) return;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 16) pushV('4-input-zoom', 'high', describe(el), `${fs}px — 아이폰 자동 확대 위험`);
    });
  }

  // 5. 고정 요소 겹침 — "헤더·하단 바·플로팅 메뉴·쿠키/상담 버튼·인트로 안내"로 좁힌다.
  // 인트로 캔버스(.hp-ad-stage/.hp-ad-wipe)가 헤더 아래 깔리는 건 z-index로 의도된
  // 레이어링이라 제외하고, 장식용 커서 팔로워(.cursor-*)도 마우스 위치 추종이라
  // 평가 시점의 좌표가 의미 없어 제외한다.
  const CHROME_SEL = 'header, [data-fn-bottombar], [data-fn-quickmenu], [data-fn-consult], .info-wing, .hp-ad-more-hint, .hp-ad-bottom-hint, .hp-ad-scroll-cta, .hp-ad-skip, .hp-ad-watch-intro, .hp-ad-progress';
  const fixedEls = Array.from(document.querySelectorAll(CHROME_SEL)).filter((el) => {
    const cs = getComputedStyle(el);
    return (cs.position === 'fixed' || cs.position === 'sticky') && visible(el);
  });
  for (let i = 0; i < fixedEls.length; i++) {
    for (let j = i + 1; j < fixedEls.length; j++) {
      if (fixedEls[i].contains(fixedEls[j]) || fixedEls[j].contains(fixedEls[i])) continue;
      const a = fixedEls[i].getBoundingClientRect(), b = fixedEls[j].getBoundingClientRect();
      const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ix > 8 && iy > 8) {
        pushV('5-fixed-overlap', 'high', `${describe(fixedEls[i])} / ${describe(fixedEls[j])}`, `겹침 ${Math.round(ix)}x${Math.round(iy)}px`);
      }
    }
  }

  // 6. 이미지
  let imgNoDim = 0, imgDistort = 0, imgOverflow = 0;
  document.querySelectorAll('img').forEach((img) => {
    if (!visible(img)) return;
    const r = img.getBoundingClientRect();
    if (!img.getAttribute('width') || !img.getAttribute('height')) {
      imgNoDim++;
      if (imgNoDim <= 5) pushV('6-img-nodim', 'low', describe(img), `width/height 속성 없음(src: ${(img.getAttribute('src') || '').slice(-40)})`);
    }
    if (img.naturalWidth && img.naturalHeight && r.width > 4 && r.height > 4) {
      const natRatio = img.naturalWidth / img.naturalHeight;
      const renRatio = r.width / r.height;
      if (Math.abs(natRatio - renRatio) / natRatio > 0.12) {
        imgDistort++;
        if (imgDistort <= 5) pushV('6-img-distort', 'med', describe(img), `원본비율 ${natRatio.toFixed(2)} vs 렌더비율 ${renRatio.toFixed(2)}`);
      }
    }
    if (r.right > clientW + 2) {
      imgOverflow++;
      if (imgOverflow <= 5) pushV('6-img-overflow', 'high', describe(img), `right ${Math.round(r.right)} > ${clientW}`);
    }
  });

  // 7. 큰 화면 빈 공간(>=1920)
  if (vw >= 1920) {
    const main = document.querySelector('main');
    if (main) {
      const kids = Array.from(main.children).filter((el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.height > 40 && cs.display !== 'none' && cs.position !== 'fixed' && /\b(sp|hp)-/.test((el.className || '').toString());
      });
      kids.forEach((el) => {
        const r = el.getBoundingClientRect();
        let widest = 0;
        (function collect(node, depth) {
          if (depth > 2) return;
          Array.from(node.children).forEach((c) => {
            const cr = c.getBoundingClientRect();
            if (cr.width > widest) widest = cr.width;
            collect(c, depth + 1);
          });
        })(el, 0);
        if (widest > 0 && widest / vw < 0.55) {
          pushV('7-wide-empty', 'low', describe(el), `콘텐츠 폭 ${Math.round((widest / vw) * 100)}% of viewport(${vw}px)`);
        }
      });
    }
  }

  // 8. 인트로 스크롤 안내 겹침(홈만, 호출 쪽에서 장면별로 별도 체크)
  const cta = document.querySelector('.hp-ad-scroll-cta');
  const sceneTxt = document.querySelector('.hp-ad-txt');
  if (cta && sceneTxt && getComputedStyle(cta).display !== 'none' && getComputedStyle(sceneTxt).visibility !== 'hidden') {
    const a = cta.getBoundingClientRect(), b = sceneTxt.getBoundingClientRect();
    const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (ix > 8 && iy > 8) pushV('8-intro-overlap', 'high', 'scroll-cta / scene-text', `겹침 ${Math.round(ix)}x${Math.round(iy)}px`);
  }

  return { violations, docW, clientW, vw, vh };
}

const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.xml': 'application/xml', '.txt': 'text/plain' };
// file://로 열면 why.html에서만 "ReferenceError: start is not defined"가 재현되는데
// 같은 파일을 http로 열면 안 난다(2026-12-01 확인) — file:// 고유의 동적 스크립트
// 주입/네트워크 제약 때문으로 보이는 가짜 신호라, 실제 사용자 경험과 똑같이 로컬
// 정적 서버로 서빙해서 연다(880개 조합 전부 이 서버 하나를 공유).
function startStaticServer(dir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p === '/') p = '/index.html';
      let full = path.join(dir, p);
      try {
        const st = statSync(full);
        if (st.isDirectory()) full = path.join(full, 'index.html');
      } catch (e) {
        res.writeHead(404); res.end('not found'); return;
      }
      const ext = path.extname(full);
      // keep-alive로 소켓을 재사용하면 연속 요청(예: index.html 장면 루프 직후 why.html)
      // 사이에 응답이 뒤섞이는 사례를 봤다(2026-12-01) — 요청마다 새 연결을 쓰게 강제한다.
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', Connection: 'close' });
      createReadStream(full).pipe(res);
    });
    server.keepAliveTimeout = 0;
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function newContextFor(browser, dev) {
  return browser.newContext({
    viewport: { width: dev.w, height: dev.h },
    deviceScaleFactor: dev.dpr,
    isMobile: !!dev.mobile,
    hasTouch: !!dev.touch,
    userAgent: dev.ua,
  });
}

async function auditOne(browser, file, dev, baseUrl) {
  const ctx = await newContextFor(browser, dev);
  const page = await ctx.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  const url = baseUrl + '/' + file;
  const slug = file.replace('.html', '');
  const results = [];
  const devCtx = { mobile: !!dev.mobile, touch: dev.fingerTap !== undefined ? !!dev.fingerTap : !!dev.touch };
  try {
    await page.goto(url, { waitUntil: 'load', timeout: 20000 });
    await page.waitForTimeout(400);

    if (slug === 'index') {
      // 인트로: 로딩 끝나길 기다렸다가 디버그 훅으로 3장면 강제 이동(시간 기반 대기보다 안정적).
      await page.waitForFunction(() => window.__adSetProgress, { timeout: 8000 }).catch(() => {});
      if (await page.evaluate(() => !!window.__adSetProgress)) {
        for (const [tag, p] of [['scene-start', 0.01], ['scene-mid', 0.45], ['scene-end', 0.98]]) {
          await page.evaluate((pp) => window.__adSetProgress(pp), p);
          await page.waitForTimeout(150);
          const data = await page.evaluate(runChecks, devCtx);
          data.violations.forEach((v) => results.push({ ...v, page: file, device: dev.name, deviceLabel: dev.label, w: dev.w, h: dev.h, scene: tag }));
          if (SHOTS_MODE !== 'none') {
            await page.screenshot({ path: path.join(shotDir, `index_${dev.name}_${tag}.png`) });
          }
        }
      } else {
        const data = await page.evaluate(runChecks, devCtx);
        data.violations.forEach((v) => results.push({ ...v, page: file, device: dev.name, deviceLabel: dev.label, w: dev.w, h: dev.h }));
      }
    } else {
      const data = await page.evaluate(runChecks, devCtx);
      data.violations.forEach((v) => results.push({ ...v, page: file, device: dev.name, deviceLabel: dev.label, w: dev.w, h: dev.h }));
    }

    pageErrors.forEach((e) => results.push({ type: '0-jserror', sev: 'high', target: 'console', detail: e.slice(0, 160), page: file, device: dev.name, deviceLabel: dev.label, w: dev.w, h: dev.h }));

    const hasViol = results.length > 0;
    const shouldShot = slug !== 'index' && (SHOTS_MODE === 'all' || (SHOTS_MODE === 'sample' && (KEY_DEVICES.has(dev.name) || hasViol)) || (SHOTS_MODE === 'violations' && hasViol));
    if (shouldShot) {
      await page.screenshot({ path: path.join(shotDir, `${slug}_${dev.name}.png`), fullPage: false });
    }
  } catch (e) {
    results.push({ type: '0-error', sev: 'high', target: 'page', detail: String(e).slice(0, 200), page: file, device: dev.name, deviceLabel: dev.label, w: dev.w, h: dev.h });
  } finally {
    await ctx.close();
  }
  return results;
}

async function main() {
  const files = listHtmlFiles();
  const devices = listDevices();
  const server = await startStaticServer(distDir);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const all = [];
  let done = 0;
  const total = files.length * devices.length;

  for (const file of files) {
    for (const dev of devices) {
      const r = await auditOne(browser, file, dev, baseUrl);
      all.push(...r);
      done++;
      if (done % 20 === 0) process.stdout.write(`\r${done}/${total}`);
    }
  }
  console.log(`\r${done}/${total} 완료`);
  await browser.close();
  server.close();

  // ---- 정적 점검(기기 무관, 1회) ----
  const staticChecks = [];
  try {
    const baseHtml = readFileSync(path.join(root, 'templates', 'base.html'), 'utf-8');
    const vpMatch = baseHtml.match(/<meta name="viewport"[^>]*>/);
    staticChecks.push(`viewport 메타: ${vpMatch ? vpMatch[0] : '(못 찾음)'} ${vpMatch && /viewport-fit=cover/.test(vpMatch[0]) ? '' : '→ viewport-fit=cover 없음'}`);
    staticChecks.push(`color-scheme 메타: ${/name="color-scheme"/.test(baseHtml) ? '있음' : '없음'}`);
  } catch (e) { staticChecks.push('base.html 확인 실패: ' + e); }
  try {
    const cssFiles = readdirSync(path.join(root, 'static')).filter((f) => f.endsWith('.css'));
    let vh100 = [];
    cssFiles.forEach((f) => {
      const txt = readFileSync(path.join(root, 'static', f), 'utf-8');
      const matches = txt.match(/\b100vh\b/g);
      if (matches) vh100.push(`${f}(${matches.length})`);
    });
    staticChecks.push(`100vh 사용 파일: ${vh100.join(', ') || '없음'}`);
    const bpSet = new Set();
    cssFiles.forEach((f) => {
      const txt = readFileSync(path.join(root, 'static', f), 'utf-8');
      const ms = txt.match(/@media[^{]*\(\s*(?:min|max)-width\s*:\s*(\d+)px/g) || [];
      ms.forEach((m) => { const n = m.match(/(\d+)px/); if (n) bpSet.add(n[1]); });
    });
    staticChecks.push(`사용 중인 브레이크포인트 값: ${Array.from(bpSet).map(Number).sort((a, b) => a - b).join(', ')}`);
  } catch (e) { staticChecks.push('CSS 브레이크포인트 확인 실패: ' + e); }

  // ---- 리포트 생성 ----
  const sevOrder = { high: 0, med: 1, low: 2 };
  const sorted = [...all].sort((a, b) => (sevOrder[a.sev] ?? 9) - (sevOrder[b.sev] ?? 9));
  const byType = {};
  all.forEach((v) => { byType[v.type] = (byType[v.type] || 0) + 1; });
  const byDevice = {};
  all.forEach((v) => { byDevice[v.device] = (byDevice[v.device] || 0) + 1; });
  const byPage = {};
  all.forEach((v) => { byPage[v.page] = (byPage[v.page] || 0) + 1; });

  const lines = [];
  lines.push('# 반응형 기기별 점검 결과 (Phase 1)');
  lines.push('');
  lines.push(`점검 범위: 페이지 ${files.length}개 × 기기 ${devices.length}개 = ${total}회, 위반 ${all.length}건`);
  lines.push(`스크린샷 모드: ${SHOTS_MODE}(sample = 홈 인트로 3장면 전 기기 + 그 외 페이지는 대표 기기 8종 + 위반 발생 조합)`);
  lines.push('');
  lines.push('## 정적 점검(기기 무관)');
  staticChecks.forEach((s) => lines.push(`- ${s}`));
  lines.push('');
  lines.push('## 유형별 건수');
  lines.push('');
  lines.push('| 유형 | 건수 |');
  lines.push('|---|---|');
  Object.keys(byType).sort().forEach((t) => lines.push(`| ${t} | ${byType[t]} |`));
  lines.push('');
  lines.push('## 기기별 건수');
  lines.push('');
  lines.push('| 기기 | 건수 |');
  lines.push('|---|---|');
  Object.keys(byDevice).sort((a, b) => byDevice[b] - byDevice[a]).forEach((d) => lines.push(`| ${d} | ${byDevice[d]} |`));
  lines.push('');
  lines.push('## 페이지별 건수');
  lines.push('');
  lines.push('| 페이지 | 건수 |');
  lines.push('|---|---|');
  Object.keys(byPage).sort((a, b) => byPage[b] - byPage[a]).forEach((p) => lines.push(`| ${p} | ${byPage[p]} |`));
  lines.push('');
  lines.push('## 상위 위반 (심각도 순, 최대 400건 표시)');
  lines.push('');
  sorted.slice(0, 400).forEach((v) => {
    lines.push(`- [${v.sev}] ${v.type} · ${v.page} · ${v.deviceLabel}(${v.w}x${v.h}, ${v.device})${v.scene ? ' · ' + v.scene : ''} — ${v.target}: ${v.detail}`);
  });
  writeFileSync(path.join(outDir, 'audit_devices.md'), lines.join('\n') + '\n', 'utf-8');

  // JSON도 남긴다(다음 단계에서 재사용·전후 비교용).
  writeFileSync(path.join(outDir, 'audit_devices.json'), JSON.stringify({ generatedAt: new Date().toISOString(), total, count: all.length, violations: all }, null, 2), 'utf-8');

  console.log(`위반 ${all.length}건 — ${path.join(outDir, 'audit_devices.md')}`);
}

main();
