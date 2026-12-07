/* 모바일 앱형화면 지시서(2026-12-01) §3 — 줄바꿈 전수 검수 도구(영구).
   dist/*.html 전부 x 폰/태블릿 폭 10개에서 "눈에 보이는 모든 텍스트 요소"를 Range API로
   글자 단위 위치를 재서 5개 위반 유형을 점검한다. audit_devices.mjs와 같은 이유(file://
   false-positive·keep-alive 응답 뒤섞임 회피)로 자체 정적 서버를 쓴다.
   영구 도구다 — 지울 때 유의. node scripts/audit_text.mjs로 실행. */
import { chromium } from 'playwright';
import { readdirSync, mkdirSync, writeFileSync, existsSync, statSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const distDir = path.join(root, 'dist');
const outDir = path.join(root, '..', '기획서', '마케팅', '점검_1201');
mkdirSync(outDir, { recursive: true });
const shotsDir = path.join(outDir, 'shots_text');
mkdirSync(shotsDir, { recursive: true });

// 지시서 §3 — 폰(320~430) + 폴드 펼침(690) + 태블릿(768·820).
const WIDTHS = [320, 344, 360, 375, 390, 393, 412, 430, 690, 768, 820];
const VIEWPORT_H = 1000;

const SHOTS_MODE = process.env.AUDIT_TEXT_SHOTS || 'violations'; // all|violations|none
const ONLY_PAGE = process.env.AUDIT_TEXT_PAGE || null; // 디버그용 — 파일명 하나만

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon', '.xml': 'application/xml',
  '.txt': 'text/plain; charset=utf-8',
};

function startStaticServer(dir) {
  const server = http.createServer((req, res) => {
    try {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p === '/') p = '/index.html';
      const full = path.join(dir, p);
      if (!full.startsWith(dir)) { res.writeHead(403); res.end(); return; }
      if (!existsSync(full) || statSync(full).isDirectory()) { res.writeHead(404); res.end(); return; }
      const ext = path.extname(full);
      const body = readFileSync(full);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Connection': 'close' });
      res.end(body);
    } catch (e) {
      res.writeHead(500); res.end(String(e));
    }
  });
  server.keepAliveTimeout = 0;
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

function listHtmlFiles() {
  return readdirSync(distDir).filter((f) => f.endsWith('.html')).sort();
}

// 브라우저 안에서 실행되는 검수 함수 — 지시서 §3-1~5.
function auditTextInPage() {
  const results = [];
  // 지시서 §3-1 "띄어쓰기/문장부호가 아닌 곳이면 위반" — 공백 또는 문장부호 경계는 허용.
  // 줄 끝/시작 어느 쪽이든 이 문자에 해당하면 안전(괄호류는 여는/닫는 모두 포함).
  const SAFE_PUNCT = /[\s.,!?:;、，。！？：；·…"'「」『』（）()\[\]{}\-–—/~※+]/;
  const HANGUL_1_2 = /^[가-힣]{1,2}$/;
  const TITLE_TAGS = new Set(['H1', 'H2']);
  const CARD_TITLE_SEL = 'h3, .sp-card-head h3, .info-hub-card h3, .sp-num-label, .sp-record-tag';
  // FAQ 아코디언 summary는 질문 문장이라 여러 줄이 정상 — 짧은 CTA성 버튼류만 대상.
  const BTN_SEL = 'button, .hp-pill, .fn-bar-btn, .fn-tab, .fn-quick-item';
  // 광고랜딩 지시서(2026-12-07) 검증 중 발견 — apply.html은 모달이 로드 직후 자동으로
  // 열려서(data-lead-autoopen) 스팸 방지용 허니팟(.lm-honeypot, aria-hidden="true")도
  // 같이 렌더링된다. 허니팟은 -9999px 화면 밖으로 치워둔 1x1px 요소라 isVisible()의
  // px 기준은 통과하지만 실제로는 아무도 못 보는 요소라 여기서 아예 제외한다.
  const SKIP_ANCESTOR_SEL = 'script, style, svg, noscript, template, [aria-hidden="true"]';

  function isVisible(el) {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    return true;
  }

  function buildCharRects(el, text) {
    // el의 "직계" 텍스트 노드들을 이어 붙인 가상 인덱스 -> (node, localIdx) 매핑 후
    // 글자 하나씩 Range로 떠서 줄(= rect top 반올림) 그룹을 만든다.
    const map = [];
    for (const n of el.childNodes) {
      if (n.nodeType === 3) {
        for (let i = 0; i < n.data.length; i++) map.push([n, i]);
      }
    }
    if (map.length !== text.length) return null; // 혼합 콘텐츠 등 길이 불일치 -> 포기
    const range = document.createRange();
    const rects = new Array(text.length).fill(null);
    for (let i = 0; i < text.length; i++) {
      const [node, idx] = map[i];
      try {
        range.setStart(node, idx);
        range.setEnd(node, idx + 1);
        const r = range.getClientRects();
        if (r.length) rects[i] = r[0];
      } catch (e) { /* 공백 등 rect 없는 경우 그대로 null */ }
    }
    return rects;
  }

  function lineGroupsFromRects(rects) {
    // rect가 있는 글자만 top 반올림(허용오차 2px)으로 줄 묶음.
    const lines = []; // [{top, idxs:[...]}]
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      if (!r) continue;
      const top = Math.round(r.top);
      let line = lines.find((l) => Math.abs(l.top - top) <= 2);
      if (!line) { line = { top, idxs: [] }; lines.push(line); }
      line.idxs.push(i);
    }
    lines.sort((a, b) => a.top - b.top);
    return lines;
  }

  function describeEl(el) {
    const cls = el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
    return el.tagName.toLowerCase() + cls;
  }

  const candidates = document.querySelectorAll('h1,h2,h3,h4,h5,p,li,dd,dt,span,a,button,summary,td,th,figcaption,blockquote,label,strong,em');
  const seen = new Set();
  for (const el of candidates) {
    if (el.closest(SKIP_ANCESTOR_SEL)) continue;
    if (el.children.length > 0) continue; // 자식 요소 섞인 건 Range 분석 대상 아님(아래서 overflow만 별도 체크)
    const text = el.textContent;
    if (!text || !text.trim()) continue;
    if (!isVisible(el)) continue;
    if (seen.has(el)) continue;
    seen.add(el);

    const sel = describeEl(el);
    const cs = getComputedStyle(el);
    // text-overflow:ellipsis(nowrap)·line-clamp로 "의도된" 자름은 넘침 위반 대상이 아니다.
    const isIntentionalClip = cs.textOverflow === 'ellipsis' || (cs.webkitLineClamp && cs.webkitLineClamp !== 'none');

    // 넘침(가로) — 부모 박스 밖으로.
    if (!isIntentionalClip && el.scrollWidth > el.clientWidth + 1) {
      results.push({ type: 'overflow', sel, text: text.slice(0, 40) });
    }

    const rects = buildCharRects(el, text);
    if (!rects) continue;
    const lines = lineGroupsFromRects(rects);
    if (lines.length === 0) continue;

    // 버튼 글자 두 줄.
    if (el.matches(BTN_SEL) && lines.length > 1) {
      results.push({ type: 'btn_2line', sel, text: text.slice(0, 40), lines: lines.length });
    }

    // 제목 줄 수.
    if (TITLE_TAGS.has(el.tagName) && lines.length >= 4) {
      results.push({ type: 'heading_lines', sel, text: text.slice(0, 40), lines: lines.length });
    } else if (el.matches(CARD_TITLE_SEL) && lines.length >= 3) {
      results.push({ type: 'cardtitle_lines', sel, text: text.slice(0, 40), lines: lines.length });
    }

    if (lines.length < 2) continue;

    // 고아 줄 — 마지막 줄이 한글 1~2자.
    const lastLine = lines[lines.length - 1];
    const lastIdxs = lastLine.idxs;
    const lastText = text.slice(lastIdxs[0], lastIdxs[lastIdxs.length - 1] + 1).trim();
    if (HANGUL_1_2.test(lastText)) {
      results.push({ type: 'orphan', sel, text: text.slice(0, 60), orphan: lastText });
    }

    // 줄 경계마다 — 단어 중간 줄바꿈 / 묶음 깨짐.
    for (let li = 0; li < lines.length - 1; li++) {
      const curIdxs = lines[li].idxs;
      const nextIdxs = lines[li + 1].idxs;
      const endIdx = curIdxs[curIdxs.length - 1];
      const startIdx = nextIdxs[0];
      if (startIdx <= endIdx) continue; // 이상값 방어
      const gap = text.slice(endIdx + 1, startIdx);
      const hasNbsp = gap.includes(' ') || text[endIdx] === ' ' || text[startIdx] === ' ';
      const hasSpace = /\s/.test(gap);
      if (hasNbsp) {
        results.push({
          type: 'bond_broken', sel,
          text: text.slice(Math.max(0, endIdx - 8), startIdx + 8),
          visual: text.slice(Math.max(0, endIdx - 8), endIdx + 1) + '|' + text.slice(startIdx, startIdx + 8),
        });
        continue;
      }
      if (hasSpace) continue; // 정상 — 공백 자리에서 줄바꿈
      // 지시서 §3-1 "띄어쓰기/문장부호가 아닌 곳이면 위반" — 줄 끝(이전) 글자든 줄 시작
      // (다음) 글자든 어느 한쪽이 문장부호(·,()[]/·- 등)면 "문장부호 경계"로 보고 허용한다.
      const chEnd = text[endIdx];
      const chStart = text[startIdx];
      if (SAFE_PUNCT.test(chEnd) || SAFE_PUNCT.test(chStart)) continue;
      results.push({
        type: 'midword', sel,
        text: text.slice(Math.max(0, endIdx - 8), startIdx + 8),
        visual: text.slice(Math.max(0, endIdx - 8), endIdx + 1) + '|' + text.slice(startIdx, startIdx + 8),
      });
    }
  }
  return results;
}

async function auditOne(browser, file, width, baseUrl) {
  const page = await browser.newPage({ viewport: { width, height: VIEWPORT_H } });
  const consoleErrors = [];
  page.on('pageerror', (e) => consoleErrors.push(String(e)));
  const slug = file.replace(/\.html$/, '');
  try {
    await page.goto(`${baseUrl}/${file}`, { waitUntil: 'networkidle', timeout: 30000 });
  } catch (e) {
    await page.close();
    return { violations: [], errors: [`goto 실패: ${e}`] };
  }

  const allViolations = [];
  if (slug === 'index') {
    // 인트로 캔버스 장면별로도 확인(§1201c 폰트 축소 효과 검증 대상).
    for (const p of [0.01, 0.45, 0.98]) {
      await page.evaluate((pp) => { if (window.__adSetProgress) window.__adSetProgress(pp); }, p);
      await page.waitForTimeout(150);
      const vs = await page.evaluate(auditTextInPage);
      for (const v of vs) v.scene = `p=${p}`;
      allViolations.push(...vs);
    }
  } else {
    const vs = await page.evaluate(auditTextInPage);
    allViolations.push(...vs);
  }

  if (allViolations.length && SHOTS_MODE !== 'none') {
    const safeSlug = slug.replace(/[^a-z0-9_-]/gi, '_');
    try {
      await page.screenshot({ path: path.join(shotsDir, `${safeSlug}_${width}.png`), fullPage: true });
    } catch (e) { /* 스크린샷 실패해도 검수 결과는 유지 */ }
  }

  await page.close();
  return { violations: allViolations, errors: consoleErrors };
}

async function main() {
  const { server, port } = await startStaticServer(distDir);
  const baseUrl = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch();

  const files = ONLY_PAGE ? [ONLY_PAGE] : listHtmlFiles();
  const byType = {};
  const detailLines = [];
  let total = 0;
  let pagesWithViolations = new Set();

  for (const file of files) {
    for (const width of WIDTHS) {
      const { violations, errors } = await auditOne(browser, file, width, baseUrl);
      for (const e of errors) {
        detailLines.push(`- [JS오류] ${file} (${width}px) — ${e}`);
      }
      for (const v of violations) {
        total++;
        pagesWithViolations.add(file);
        byType[v.type] = (byType[v.type] || 0) + 1;
        const label = {
          midword: '단어 중간 줄바꿈', orphan: '고아 줄', bond_broken: '묶음 깨짐',
          overflow: '넘침', btn_2line: '버튼 글자 두 줄', heading_lines: '제목 줄 수 과다',
          cardtitle_lines: '카드 제목 줄 수 과다',
        }[v.type] || v.type;
        const sceneTag = v.scene ? ` [${v.scene}]` : '';
        const visual = v.visual ? ` \`${v.visual}\`` : (v.orphan ? ` (마지막 줄: "${v.orphan}")` : '');
        detailLines.push(`- [${label}] ${file} (${width}px)${sceneTag} — ${v.sel}${visual}`);
      }
    }
    process.stdout.write('.');
  }
  console.log('');

  await browser.close();
  server.close();

  const typeLabels = {
    midword: '단어 중간 줄바꿈', orphan: '고아 줄', bond_broken: '묶음 깨짐',
    overflow: '넘침', btn_2line: '버튼 글자 두 줄', heading_lines: '제목 줄 수 과다(h1/h2 4줄+)',
    cardtitle_lines: '카드 제목 줄 수 과다(3줄+)',
  };
  const md = [];
  md.push('# 줄바꿈 전수 검수 결과\n');
  md.push(`총 위반: ${total}건 (${pagesWithViolations.size}개 페이지)\n`);
  md.push('| 유형 | 건수 |');
  md.push('|---|---|');
  for (const [k, label] of Object.entries(typeLabels)) {
    md.push(`| ${label} | ${byType[k] || 0} |`);
  }
  md.push('\n## 상세\n');
  md.push(...detailLines.slice(0, 2000));
  if (detailLines.length > 2000) md.push(`\n...그 외 ${detailLines.length - 2000}건 생략(JSON 참고)`);

  writeFileSync(path.join(outDir, 'audit_text.md'), md.join('\n'), 'utf-8');
  writeFileSync(path.join(outDir, 'audit_text.json'), JSON.stringify({ total, byType, detail: detailLines }, null, 2), 'utf-8');
  console.log(`위반 ${total}건 — ${path.join(outDir, 'audit_text.md')}`);
}

main();
