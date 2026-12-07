/* 성능 최적화 지시서(2026-12-03, 1203e) §2 — 성능 측정·회귀 방지 도구.
   저사양 PC/대화면(TV·4K) 대용 측정: 헤드리스 크롬(소프트웨어 합성) + CPU 6x 감속 + DPR 1.
   페이지별·해상도별로 ①첫 로딩 ②스크롤 ③마우스 원 그리기 ④메가메뉴 열고닫기 ⑤유휴 10초를
   한 세션 안에서 순서대로 실행하며 다음을 수집한다:
     - CDP page-level Tracing(categories: devtools.timeline,blink,cc,viz,toplevel)으로
       실제 Display::DrawAndSwap(Viz 프로세스)·RasterTask(래스터 워커 스레드)·Paint 이벤트를
       그대로 캡처 — 헤드리스 크롬은 페이지 단위 CDP Tracing이 Viz/래스터 프로세스까지
       한 트레이스 버퍼로 묶여 나온다(실측 확인됨). "프레임당 그리기 비용"은
       Display::DrawAndSwap 1건을 프레임 1개로 보고 그 구간 dur 평균(+RasterTask 총합)으로 낸다.
     - 프레임 전달 간격(실측 rAF 간격, 60fps=16.7ms 기준)으로 스크롤·마우스 드롭률 보조 측정.
     - CDP Performance.getMetrics()의 LayoutCount/RecalcStyleCount 델타(스크롤·마우스·메뉴 중)
     - PerformanceObserver: longtask(로딩 중/유휴 중), layout-shift(CLS 누적),
       largest-contentful-paint(근사 LCP)
     - 유휴 10초 중 페이지 자체 rAF 호출 횟수(진짜 유휴인지 확인용 — 측정 루프 자체는 그 구간엔 rAF를 안 씀)
     - 전송 바이트(리소스 타입별 합계), DOM 요소 수
   영구 도구다(스크래치 아님). 실행: node scripts/perf_audit.mjs [--pages p1,p2] [--out baseline|after]
   결과: 기획서\마케팅\성능_1203\<out>.md + <out>.json(원자료)
   주의(Git Bash): --pages 값에 /로 시작하는 경로를 쓰면 Git Bash가 Windows 경로로 멋대로
   변환해 매칭이 깨진다 — 페이지 라벨(한글)로 넘길 것. */
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const outDir = path.join(root, '..', '기획서', '마케팅', '성능_1203');
mkdirSync(outDir, { recursive: true });

const BASE = process.env.PERF_BASE_URL || 'http://localhost:5959';

const PAGES = [
  { label: '홈', path: '/index.html' },
  { label: '취급상품', path: '/products.html' },
  { label: '정산과 보안', path: '/settlement.html' },
  { label: '회사소개', path: '/about.html' },
  { label: '거래 시작', path: '/start.html' },
  { label: 'FAQ', path: '/faq.html' },
  { label: '블로그(글1)', path: '/blog-startup-overview.html' },
  { label: 'ENTER 한눈에 보기', path: '/summary.html' },
];

const VIEWPORTS = [
  { name: '1920', width: 1920, height: 1080 },
  { name: '2560', width: 2560, height: 1440 },
  { name: '3840', width: 3840, height: 2160 },
];

const CPU_THROTTLE = 6;
const IDEAL_FRAME_MS = 1000 / 60;
const DROP_THRESHOLD_MS = IDEAL_FRAME_MS * 1.5; // 25ms

// 예산(지시서 §H) — 소프트웨어 렌더 기준
const BUDGET = {
  frameIntervalMs4k: 5, // 지시서 §H: 프레임당 그리기 4K ≤5ms(소프트웨어 렌더 기준)
  scrollDropPct: 2,
  homeHtmlKB: 90,
  homeDomCount: 1200,
  loadLongTaskMs6x: 200,
  idleTaskMs: 50,
  cls: 0,
};

function resourceCategory(req) {
  const t = req.resourceType();
  if (t === 'document') return 'html';
  if (t === 'stylesheet') return 'css';
  if (t === 'script') return 'js';
  if (t === 'image') return 'image';
  if (t === 'font') return 'font';
  return 'other';
}

const TRACE_CATEGORIES = 'disabled-by-default-devtools.timeline,devtools.timeline,blink,cc,disabled-by-default-cc.debug,viz,toplevel';

async function withTracing(cdp, action) {
  const events = [];
  const onData = (e) => events.push(...e.value);
  cdp.on('Tracing.dataCollected', onData);
  await cdp.send('Tracing.start', { categories: TRACE_CATEGORIES, transferMode: 'ReportEvents' });
  await action();
  const done = new Promise((resolve) => cdp.once('Tracing.tracingComplete', resolve));
  await cdp.send('Tracing.end');
  await done;
  cdp.off('Tracing.dataCollected', onData);
  return events;
}

function summarizeDraw(events) {
  const draws = events.filter((e) => e.name === 'Display::DrawAndSwap' && e.ph === 'X');
  const rasters = events.filter((e) => e.name === 'RasterTask' && e.ph === 'X');
  const paints = events.filter((e) => e.name === 'Paint' && e.ph === 'X');
  const sum = (arr) => arr.reduce((a, b) => a + b.dur, 0) / 1000; // us -> ms
  const avg = (arr) => (arr.length ? sum(arr) / arr.length : 0);
  return {
    frameCount: draws.length,
    drawAndSwapAvgMs: avg(draws),
    rasterTotalMs: sum(rasters),
    rasterAvgMs: avg(rasters),
    paintTotalMs: sum(paints),
  };
}

async function collectFrameTimings(page, cdp, action) {
  await page.evaluate(() => {
    window.__frameTimes = [];
    window.__frameRunning = true;
    function tick(t) {
      window.__frameTimes.push(t);
      if (window.__frameRunning) window.__rafHandle = requestAnimationFrame(tick);
    }
    window.__rafHandle = requestAnimationFrame(tick);
  });
  const traceEvents = await withTracing(cdp, action);
  const times = await page.evaluate(() => {
    window.__frameRunning = false;
    cancelAnimationFrame(window.__rafHandle);
    return window.__frameTimes;
  });
  const intervals = [];
  for (let i = 1; i < times.length; i++) intervals.push(times[i] - times[i - 1]);
  const avg = intervals.length ? intervals.reduce((a, b) => a + b, 0) / intervals.length : 0;
  const dropped = intervals.filter((v) => v > DROP_THRESHOLD_MS).length;
  const dropPct = intervals.length ? (dropped / intervals.length) * 100 : 0;
  return { avgIntervalMs: avg, dropPct, frameCount: times.length, draw: summarizeDraw(traceEvents) };
}

async function measurePage(browser, pageDef, viewport) {
  const ctx = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: 1,
  });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Performance.enable');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU_THROTTLE });

  const transfer = { html: 0, css: 0, js: 0, image: 0, font: 0, other: 0 };
  page.on('response', async (res) => {
    try {
      const req = res.request();
      const cat = resourceCategory(req);
      const len = res.headers()['content-length'];
      if (len) transfer[cat] += parseInt(len, 10);
    } catch {}
  });

  await page.addInitScript(() => {
    window.__longtasks = [];
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) window.__longtasks.push({ start: e.startTime, dur: e.duration });
      }).observe({ type: 'longtask', buffered: true });
    } catch {}
    window.__clsValue = 0;
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) if (!e.hadRecentInput) window.__clsValue += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
    } catch {}
    window.__lcp = 0;
    try {
      new PerformanceObserver((list) => {
        const entries = list.getEntries();
        const last = entries[entries.length - 1];
        if (last) window.__lcp = last.startTime;
      }).observe({ type: 'largest-contentful-paint', buffered: true });
    } catch {}
    window.__pageRafCalls = 0;
    const nativeRaf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = function (cb) {
      window.__pageRafCalls++;
      return nativeRaf(cb);
    };
  });

  const navStart = Date.now();
  await page.goto(BASE + pageDef.path, { waitUntil: 'load' });
  const loadMs = Date.now() - navStart;
  await page.waitForTimeout(1500); // 로딩 직후 안정화 대기 + 지연 스크립트 포착

  const domCount = await page.evaluate(() => document.getElementsByTagName('*').length);
  const htmlBytes = transfer.html;

  const loadLongtasks = await page.evaluate(() => window.__longtasks.slice());
  const loadLongtaskTotalMs = loadLongtasks.reduce((a, b) => a + b.dur, 0);

  // ② 스크롤 — 끝까지 일정 속도로
  const metricsBeforeScroll = await cdp.send('Performance.getMetrics');
  const scrollTiming = await collectFrameTimings(page, cdp, async () => {
    await page.evaluate(() => {
      return new Promise((resolve) => {
        const total = document.body.scrollHeight - window.innerHeight;
        const duration = 2000;
        const start = performance.now();
        function step(t) {
          const p = Math.min(1, (t - start) / duration);
          window.scrollTo(0, total * p);
          if (p < 1) requestAnimationFrame(step);
          else resolve();
        }
        requestAnimationFrame(step);
      });
    });
  });
  const metricsAfterScroll = await cdp.send('Performance.getMetrics');

  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(200);

  // ③ 마우스로 원 그리기 3초
  const metricsBeforeMouse = await cdp.send('Performance.getMetrics');
  const cx = viewport.width / 2, cy = viewport.height / 2, r = Math.min(viewport.width, viewport.height) / 4;
  const mouseTiming = await collectFrameTimings(page, cdp, async () => {
    const steps = 60;
    for (let i = 0; i <= steps; i++) {
      const angle = (i / steps) * Math.PI * 2;
      await page.mouse.move(cx + r * Math.cos(angle), cy + r * Math.sin(angle));
      await page.waitForTimeout(50);
    }
  });
  const metricsAfterMouse = await cdp.send('Performance.getMetrics');

  // ④ 메가메뉴 열고 닫기
  let menuTiming = null;
  const metricsBeforeMenu = await cdp.send('Performance.getMetrics');
  const menuBtn = page.locator('.hp-nav-group--infohub');
  if (await menuBtn.count()) {
    const t0 = Date.now();
    await menuBtn.click();
    await page.waitForTimeout(350);
    await menuBtn.click();
    await page.waitForTimeout(350);
    menuTiming = { durationMs: Date.now() - t0 };
  }
  const metricsAfterMenu = await cdp.send('Performance.getMetrics');

  // ⑤ 유휴 10초 — 측정 루프 자체는 rAF를 쓰지 않는다(페이지 자체 호출만 셈)
  await page.evaluate(() => {
    window.__pageRafCalls = 0;
    window.__idleLongtaskStart = window.__longtasks.length;
  });
  const idleLongBefore = await cdp.send('Performance.getMetrics');
  await page.waitForTimeout(10000);
  const idleLongAfter = await cdp.send('Performance.getMetrics');
  const idleResult = await page.evaluate(() => ({
    rafCalls: window.__pageRafCalls,
    longtasks: window.__longtasks.slice(window.__idleLongtaskStart),
  }));
  const idleTaskMs = idleResult.longtasks.reduce((a, b) => a + b.dur, 0);

  const cls = await page.evaluate(() => window.__clsValue);
  const lcp = await page.evaluate(() => window.__lcp);

  function metricDelta(before, after, name) {
    const b = before.metrics.find((m) => m.name === name)?.value || 0;
    const a = after.metrics.find((m) => m.name === name)?.value || 0;
    return a - b;
  }

  await ctx.close();

  return {
    page: pageDef.label,
    path: pageDef.path,
    viewport: viewport.name,
    loadMs,
    htmlKB: htmlBytes / 1024,
    domCount,
    transfer,
    totalTransferKB: Object.values(transfer).reduce((a, b) => a + b, 0) / 1024,
    loadLongtask: { count: loadLongtasks.length, totalMs: loadLongtaskTotalMs },
    scroll: {
      ...scrollTiming,
      layoutDelta: metricDelta(metricsBeforeScroll, metricsAfterScroll, 'LayoutCount'),
      recalcDelta: metricDelta(metricsBeforeScroll, metricsAfterScroll, 'RecalcStyleCount'),
    },
    mouse: {
      ...mouseTiming,
      layoutDelta: metricDelta(metricsBeforeMouse, metricsAfterMouse, 'LayoutCount'),
      recalcDelta: metricDelta(metricsBeforeMouse, metricsAfterMouse, 'RecalcStyleCount'),
    },
    menu: menuTiming
      ? {
          ...menuTiming,
          layoutDelta: metricDelta(metricsBeforeMenu, metricsAfterMenu, 'LayoutCount'),
          recalcDelta: metricDelta(metricsBeforeMenu, metricsAfterMenu, 'RecalcStyleCount'),
        }
      : null,
    idle: { rafCalls: idleResult.rafCalls, taskMs: idleTaskMs },
    cls,
    lcpMs: lcp,
  };
}

function fmt(n, d = 1) {
  return typeof n === 'number' ? n.toFixed(d) : n;
}

function buildReport(results) {
  let md = `# 성능 측정 결과 (${new Date().toISOString().slice(0, 10)})\n\n`;
  md += `측정 조건: 헤드리스 크롬, CPU ${CPU_THROTTLE}x 감속, DPR 1. 서버: ${BASE}\n\n`;

  for (const vp of VIEWPORTS) {
    md += `## ${vp.name} (${vp.width}x${vp.height})\n\n`;
    md += `| 페이지 | 프레임 그리기(DrawAndSwap) 평균 | RasterTask 총합 | 스크롤 드롭% | 마우스 드롭% | 로딩 Long Task | 유휴10초 작업합 | 유휴 rAF호출 | DOM수 | HTML KB | 전송 총 KB | CLS | LCP ms |\n`;
    md += `|---|---|---|---|---|---|---|---|---|---|---|---|---|\n`;
    for (const r of results.filter((x) => x.viewport === vp.name)) {
      md += `| ${r.page} | ${fmt(r.scroll.draw.drawAndSwapAvgMs, 2)}ms | ${fmt(r.scroll.draw.rasterTotalMs, 1)}ms | ${fmt(r.scroll.dropPct)}% | ${fmt(r.mouse.dropPct)}% | ${r.loadLongtask.count}개/${fmt(r.loadLongtask.totalMs, 0)}ms | ${fmt(r.idle.taskMs, 0)}ms | ${r.idle.rafCalls} | ${r.domCount} | ${fmt(r.htmlKB)} | ${fmt(r.totalTransferKB)} | ${fmt(r.cls, 3)} | ${fmt(r.lcpMs, 0)} |\n`;
    }
    md += '\n';
  }

  md += `## 성능 예산 점검 (지시서 §H)\n\n`;
  md += `| 항목 | 기준 | 결과 | 통과 |\n|---|---|---|---|\n`;
  const home3840 = results.find((r) => r.path === '/index.html' && r.viewport === '3840');
  if (home3840) {
    const pass1 = home3840.scroll.draw.drawAndSwapAvgMs <= BUDGET.frameIntervalMs4k;
    md += `| 홈 3840 프레임 그리기(DrawAndSwap) 평균 | ≤${BUDGET.frameIntervalMs4k}ms | ${fmt(home3840.scroll.draw.drawAndSwapAvgMs, 2)}ms | ${pass1 ? 'PASS' : 'FAIL'} |\n`;
    const pass2 = home3840.scroll.dropPct <= BUDGET.scrollDropPct;
    md += `| 홈 3840 스크롤 드롭률 | ≤${BUDGET.scrollDropPct}% | ${fmt(home3840.scroll.dropPct)}% | ${pass2 ? 'PASS' : 'FAIL'} |\n`;
    const pass3 = home3840.htmlKB <= BUDGET.homeHtmlKB;
    md += `| 홈 HTML 크기 | ≤${BUDGET.homeHtmlKB}KB | ${fmt(home3840.htmlKB)}KB | ${pass3 ? 'PASS' : 'FAIL'} |\n`;
    const pass4 = home3840.domCount <= BUDGET.homeDomCount;
    md += `| 홈 DOM 수 | ≤${BUDGET.homeDomCount} | ${home3840.domCount} | ${pass4 ? 'PASS' : 'FAIL'} |\n`;
    const pass5 = home3840.loadLongtask.totalMs <= BUDGET.loadLongTaskMs6x;
    md += `| 홈 로딩 Long Task 합(6x) | ≤${BUDGET.loadLongTaskMs6x}ms | ${fmt(home3840.loadLongtask.totalMs, 0)}ms | ${pass5 ? 'PASS' : 'FAIL'} |\n`;
    const pass6 = home3840.idle.taskMs <= BUDGET.idleTaskMs;
    md += `| 홈 유휴10초 작업 합 | ≤${BUDGET.idleTaskMs}ms | ${fmt(home3840.idle.taskMs, 0)}ms | ${pass6 ? 'PASS' : 'FAIL'} |\n`;
    const pass7 = home3840.cls <= BUDGET.cls + 0.001;
    md += `| 홈 CLS | =${BUDGET.cls} | ${fmt(home3840.cls, 3)} | ${pass7 ? 'PASS' : 'FAIL'} |\n`;
  }
  md += `\n(※ "프레임 그리기"는 스크롤 중 CDP 트레이싱으로 잡은 실제 Display::DrawAndSwap(Viz 프로세스) 이벤트 dur 평균. RasterTask 총합은 같은 구간 래스터 워커 스레드 작업 시간 합. 드롭%는 실측 rAF 전달 간격이 60fps 기준(16.7ms)의 1.5배를 넘는 비율.)\n`;

  return md;
}

async function main() {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const outName = outIdx >= 0 ? args[outIdx + 1] : 'baseline';
  const pagesIdx = args.indexOf('--pages');
  let pagesToRun = PAGES;
  if (pagesIdx >= 0) {
    const names = args[pagesIdx + 1].split(',');
    pagesToRun = PAGES.filter((p) => names.includes(p.path) || names.includes(p.label));
  }

  const browser = await chromium.launch({ args: ['--disable-gpu', '--force-color-profile=srgb'] });
  const results = [];
  for (const vp of VIEWPORTS) {
    for (const pg of pagesToRun) {
      process.stdout.write(`measuring ${pg.label} @ ${vp.name}...\n`);
      const r = await measurePage(browser, pg, vp);
      results.push(r);
    }
  }
  await browser.close();

  writeFileSync(path.join(outDir, `${outName}.json`), JSON.stringify(results, null, 2), 'utf-8');
  writeFileSync(path.join(outDir, `${outName}.md`), buildReport(results), 'utf-8');
  console.log(`결과: ${path.join(outDir, outName + '.md')}`);
}

main();
