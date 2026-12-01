/**
 * 헤드리스 Chrome E2E — node scripts/e2e.js
 *   BASE_URL=https://... node scripts/e2e.js    (라이브 URL 검증)
 *
 * 외부 패키지 없이 Chrome DevTools Protocol(WebSocket)만 쓴다.
 *  · 1920×1200 데스크톱 / 390×844 모바일 실제 렌더
 *  · 검색·카테고리·에이전트 필터·정렬, 상세(SKILL.md 파싱·마크다운·파일·설치·의견),
 *    .zip/SKILL.md 다운로드, GitHub URL 임포트, 새 스킬 작성·등록, 댓글·추천,
 *    라운지 글·댓글, GitHub 백엔드, 다크/라이트, 콘솔 에러 0건, 가로 넘침 0px
 *  · screenshots/ 아래 PNG 저장, e2e-result.json 기록
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { createServer } from '../server.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(ROOT, 'screenshots');
const PORT = 9351;

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/workspace/.cache/puppeteer/chrome/_unz/chrome-linux64/chrome',
  '/workspace/.cache/puppeteer/chrome/linux-131.0.6778.204/chrome-linux64/chrome',
].filter(Boolean);

const LIB_PATH = [
  '/workspace/.tools/chrome-libs/usr/lib/x86_64-linux-gnu',
  '/workspace/.cache/chrome-libs/usr/lib/x86_64-linux-gnu',
].join(':');

function findChrome() {
  for (const candidate of CHROME_CANDIDATES) if (fs.existsSync(candidate)) return candidate;
  throw new Error('Chrome 실행 파일을 찾지 못했습니다. CHROME_PATH 를 지정해 주세요.');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function httpJson(url, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (err) {
          reject(new Error(`JSON 아님: ${data.slice(0, 120)}`));
        }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function waitForChrome() {
  for (let i = 0; i < 80; i += 1) {
    try {
      return await httpJson(`http://127.0.0.1:${PORT}/json/version`);
    } catch (err) {
      await sleep(300);
    }
  }
  throw new Error('Chrome DevTools 에 연결하지 못했습니다.');
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = [];
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else resolve(msg.result);
        return;
      }
      for (const listener of this.listeners) listener(msg);
    });
  }

  send(method, params = {}) {
    const id = (this.id += 1);
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP 타임아웃: ${method}`));
        }
      }, 45000);
    });
  }

  on(listener) {
    this.listeners.push(listener);
  }
}

async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('WebSocket 연결 실패')), { once: true });
  });
  return new CDP(ws);
}

async function evalJs(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) {
    throw new Error(`JS 예외: ${result.exceptionDetails.text} ${JSON.stringify(result.exceptionDetails.exception || {})}`);
  }
  return result.result.value;
}

async function waitFor(cdp, expression, timeoutMs = 25000, label = expression) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const ok = await evalJs(cdp, `(() => { try { return !!(${expression}); } catch (e) { return false; } })()`);
    if (ok) return Date.now() - started;
    await sleep(250);
  }
  throw new Error(`대기 시간 초과: ${label}`);
}

const OVERFLOW_CHECK = `(() => {
  const doc = document.documentElement;
  const clipped = (el) => {
    let node = el.parentElement;
    while (node && node !== document.body) {
      const style = getComputedStyle(node);
      if (['auto', 'scroll', 'hidden'].includes(style.overflowX)) return true;
      node = node.parentElement;
    }
    return false;
  };
  const offenders = [...document.querySelectorAll('body *')]
    .filter((el) => {
      if (el.classList.contains('skip')) return false;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return false;
      if (getComputedStyle(el).position === 'fixed') return false;
      if (clipped(el)) return false;
      return r.right > window.innerWidth + 1 || r.left < -1;
    })
    .slice(0, 5)
    .map((el) => el.tagName.toLowerCase() + '.' + String(el.className || '').split(' ').slice(0, 2).join('.'));
  return { scrollWidth: doc.scrollWidth, innerWidth: window.innerWidth, offenders };
})()`;

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  const EXTERNAL = process.env.BASE_URL || '';
  let server = null;
  let base = EXTERNAL;
  if (!base) {
    server = createServer();
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  }
  const prefix = EXTERNAL ? 'live-' : '';
  console.log(`테스트 대상: ${base}\n`);

  const chrome = findChrome();
  const userDir = fs.mkdtempSync('/tmp/forge-chrome-');
  const child = spawn(
    chrome,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--hide-scrollbars',
      '--mute-audio',
      '--no-first-run',
      '--disable-extensions',
      '--disable-background-networking',
      `--user-data-dir=${userDir}`,
      `--remote-debugging-port=${PORT}`,
      'about:blank',
    ],
    { env: { ...process.env, LD_LIBRARY_PATH: LIB_PATH }, stdio: ['ignore', 'ignore', 'pipe'] }
  );
  child.stderr.on('data', () => {});

  const report = {
    base,
    mode: EXTERNAL ? 'live' : 'local',
    startedAt: new Date().toISOString(),
    checks: [],
    consoleErrors: [],
    screenshots: [],
  };
  let failures = 0;
  const check = (name, ok, detail = '') => {
    report.checks.push({ name, ok, detail });
    if (!ok) failures += 1;
    console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`);
  };

  let cdp = null;
  try {
    await waitForChrome();
    const target = await httpJson(`http://127.0.0.1:${PORT}/json/new?about:blank`, 'PUT');
    cdp = await connect(target.webSocketDebuggerUrl);

    cdp.on((msg) => {
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        report.consoleErrors.push({
          kind: 'console.error',
          text: (msg.params.args || []).map((a) => a.value || a.description || '').join(' '),
        });
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        report.consoleErrors.push({
          kind: 'exception',
          text: `${msg.params.exceptionDetails.text} ${msg.params.exceptionDetails.exception?.description || ''}`,
        });
      }
      if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
        const text = msg.params.entry.text || '';
        const url = msg.params.entry.url || '';
        // 의도적으로 넣은 가짜 PAT(401) 같은, 검증 시나리오의 예상된 실패는 제외한다.
        const expected = /401/.test(text) && /api\.github\.com/.test(url);
        if (!expected && !/favicon|ERR_FAILED|net::/i.test(text)) report.consoleErrors.push({ kind: 'log', text, url });
      }
    });

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');

    async function shot(name) {
      await evalJs(cdp, `document.querySelectorAll('.toast').forEach(t => t.remove())`).catch(() => {});
      await sleep(380);
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      const file = path.join(SHOTS, `${prefix}${name}.png`);
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
      report.screenshots.push(file);
      return fs.statSync(file).size;
    }

    async function setViewport(width, height, mobile) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1,
        mobile,
        screenWidth: width,
        screenHeight: height,
      });
    }

    async function openApp(hash = '') {
      const before = await evalJs(cdp, 'window.__forgeBootAt || 0').catch(() => 0);
      await cdp.send('Page.navigate', { url: `${base}/${hash}` });
      await waitFor(cdp, 'document.readyState === "complete"', 30000, 'load');
      return waitFor(
        cdp,
        `window.__forgeBootAt && window.__forgeBootAt !== ${before} && window.__skillForgeReady === true`,
        45000,
        '앱 부팅'
      );
    }

    const snapshot = () =>
      evalJs(
        cdp,
        `(() => {
          const s = window.__skillForge;
          return {
            view: s.view, query: s.query, category: s.category, agent: s.agent, sort: s.sort,
            total: s.catalog.length, source: s.source, capturedAt: s.capturedAt,
            cards: document.querySelectorAll('#skillGrid .card').length,
            badge: (document.querySelector('#dataBadge') || {}).textContent || '',
            results: (document.querySelector('#resultsCount') || {}).textContent || '',
            title: (document.querySelector('#resultsTitle') || {}).textContent || '',
            detailKey: s.detailKey, detailTab: s.detailTab,
            theme: document.documentElement.dataset.theme,
          };
        })()`
      );

    /* ═════════════ 데스크톱 1920×1200 ═════════════ */
    console.log('[데스크톱] 1920×1200');
    await setViewport(1920, 1200, false);
    const bootMs = await openApp();
    await evalJs(
      cdp,
      `(() => { const keys = Object.keys(localStorage).filter(k => k.startsWith('skillforge:')); keys.forEach(k => localStorage.removeItem(k)); return keys.length; })()`
    );
    const bootCsr = await openApp();
    await waitFor(cdp, 'document.querySelectorAll("#skillGrid .card").length >= 15', 20000, '카드 렌더');

    let snap = await snapshot();
    check(`앱 부팅 ${bootCsr}ms · 카드 ${snap.cards}개 / 카탈로그 ${snap.total}종`, snap.cards >= 15 && snap.total >= 30, `source=${snap.source}`);
    check('데이터 출처·기준시각 표기', /스냅샷|실시간/.test(snap.badge), snap.badge.slice(0, 90));

    let overflow = await evalJs(cdp, OVERFLOW_CHECK);
    check(
      '가로 넘침 0px',
      overflow.scrollWidth <= overflow.innerWidth + 1 && overflow.offenders.length === 0,
      `scrollWidth ${overflow.scrollWidth} / ${overflow.innerWidth}${overflow.offenders.length ? ` · ${overflow.offenders.join(',')}` : ''}`
    );

    let size = await shot('01-desktop-explore');
    check('스크린샷 01 탐색', size > 60000, `${(size / 1024).toFixed(0)}KB`);

    /* 검색 */
    await evalJs(cdp, `(() => { const i = document.querySelector('#searchInput'); i.value = 'pdf'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await waitFor(cdp, `window.__skillForge.query === 'pdf'`, 5000, '검색어 반영');
    await sleep(200);
    const searchState = await evalJs(
      cdp,
      `(() => {
        const s = window.__skillForge;
        const cards = [...document.querySelectorAll('#skillGrid .card')];
        const expected = s.catalog.filter(x => [x.name, x.ko, x.description, x.summary, x.repo, x.path, (x.tags||[]).join(' ')].join(' ').toLowerCase().includes('pdf'));
        return {
          cards: cards.length,
          expected: expected.length,
          allMatch: cards.every(c => expected.some(x => x.slugKey === c.dataset.key)),
          title: document.querySelector('#resultsTitle').textContent,
        };
      })()`
    );
    check(
      `검색 'pdf' → ${searchState.cards}개`,
      searchState.cards >= 1 && searchState.cards === searchState.expected && searchState.allMatch,
      `${searchState.title} · 기대 ${searchState.expected}개`
    );
    size = await shot('02-desktop-search');

    // 검색 초기화
    await evalJs(cdp, `(() => { const i = document.querySelector('#searchInput'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await waitFor(cdp, `window.__skillForge.query === ''`, 5000, '검색 초기화');

    /* 카테고리 */
    await evalJs(cdp, `document.querySelector('[data-cat="design"]').click()`);
    await waitFor(cdp, `window.__skillForge.category === 'design'`, 5000, '카테고리 design');
    const designState = await evalJs(
      cdp,
      `(() => {
        const s = window.__skillForge;
        const design = s.catalog.filter(x => x.category === 'design');
        return { cards: document.querySelectorAll('#skillGrid .card').length, expected: design.length, keys: design.slice(0,3).map(x => x.slugKey) };
      })()`
    );
    check(`카테고리 '디자인·UI' 필터 ${designState.cards}개`, designState.cards === designState.expected && designState.cards >= 3, `${designState.expected}종`);
    size = await shot('03-desktop-category');

    /* 에이전트 */
    await evalJs(cdp, `(() => { const s = document.querySelector('#agentSelect'); s.value = 'Codex'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await waitFor(cdp, `window.__skillForge.agent === 'Codex'`, 5000, '에이전트 Codex');
    const agentCards = await evalJs(cdp, `document.querySelectorAll('#skillGrid .card').length`);
    check(`에이전트 필터 Codex ${agentCards}개`, agentCards >= 3);

    /* 초기화 + 정렬 */
    await evalJs(cdp, `document.querySelector('[data-cat="all"]').click(); (() => { const s = document.querySelector('#agentSelect'); s.value = 'all'; s.dispatchEvent(new Event('change', { bubbles: true })); })();`);
    await waitFor(cdp, `window.__skillForge.agent === 'all' && window.__skillForge.category === 'all'`, 5000, '필터 초기화');
    await evalJs(cdp, `(() => { const s = document.querySelector('#sortSelect'); s.value = 'stars'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await waitFor(cdp, `window.__skillForge.sort === 'stars'`, 5000, '정렬 stars');
    const sorted = await evalJs(
      cdp,
      `(() => {
        const s = window.__skillForge;
        const stars = [...document.querySelectorAll('#skillGrid .card')].map(c => s.catalog.find(x => x.slugKey === c.dataset.key)?.stars || 0);
        return { first: stars[0], last: stars[stars.length - 1], n: stars.length, descending: stars.every((v, i) => i === 0 || stars[i-1] >= v) };
      })()`
    );
    check('GitHub 스타순 정렬', sorted.descending && sorted.first > 0, `${sorted.first} → ${sorted.last}`);

    /* 상세 모달 */
    await evalJs(cdp, `window.__skillForge.sort = 'recommended'; document.querySelector('[data-key="anthropics-skills-docx"] [data-open]').click()`);
    await waitFor(cdp, `window.__skillForge.detailKey === 'anthropics-skills-docx' && !document.querySelector('#detailSheet').hidden`, 8000, '상세 열림');
    await waitFor(cdp, `document.querySelector('#detailSheet .fm-row') && document.querySelector('#detailSheet .md h1, #detailSheet .md h2')`, 25000, 'SKILL.md 렌더');
    const detailState = await evalJs(
      cdp,
      `(() => {
        const sheet = document.querySelector('#detailSheet');
        return {
          title: sheet.querySelector('#detailTitle').textContent,
          fmRows: sheet.querySelectorAll('.fm-row').length,
          headings: sheet.querySelectorAll('.md h1, .md h2, .md h3').length,
          tables: sheet.querySelectorAll('.md table').length,
          codeBlocks: sheet.querySelectorAll('.md pre').length,
          tabs: sheet.querySelectorAll('.sheet-tab').length,
          source: (sheet.querySelector('.sheet-source') || {}).textContent || '',
          badges: sheet.querySelectorAll('.sheet-badges .badge').length,
        };
      })()`
    );
    check(`상세 frontmatter ${detailState.fmRows}행 · 마크다운 제목 ${detailState.headings}개`, detailState.fmRows >= 2 && detailState.headings >= 1, detailState.title);
    size = await shot('04-desktop-detail-skillmd');
    check('스크린샷 04 상세 SKILL.md', size > 50000, `${(size / 1024).toFixed(0)}KB`);

    /* 파일 탭 */
    await evalJs(cdp, `document.querySelector('[data-tab="files"]').click()`);
    await waitFor(cdp, `document.querySelectorAll('#detailSheet .file-row').length > 0`, 8000, '파일 탭');
    const fileCount = await evalJs(cdp, `document.querySelectorAll('#detailSheet .file-row').length`);
    await evalJs(cdp, `document.querySelector('#detailSheet .file-row').click()`);
    await waitFor(cdp, `document.querySelector('#filePreview pre')`, 20000, '파일 미리보기');
    check(`파일 트리 ${fileCount}개 · 미리보기 렌더`, fileCount >= 1);
    size = await shot('05-desktop-detail-files');

    /* 설치 탭 */
    await evalJs(cdp, `document.querySelector('[data-tab="install"]').click()`);
    await waitFor(cdp, `document.querySelectorAll('#detailSheet .install-item pre').length >= 3`, 8000, '설치 탭');
    const installText = await evalJs(cdp, `document.querySelector('#detailSheet').textContent`);
    check('설치 명령 3종 이상 (npx/git/curl)', /npx skills add/.test(installText) && /git clone/.test(installText) && /curl -L/.test(installText));
    size = await shot('06-desktop-detail-install');

    /* 다운로드 (API + 버튼) */
    const zipInfo = await evalJs(
      cdp,
      `fetch('/api/zip?slug=anthropics-skills-docx').then(async r => { const b = new Uint8Array(await r.arrayBuffer()); return { status: r.status, type: r.headers.get('content-type'), bytes: b.length, sig: String.fromCharCode(b[0], b[1]), source: r.headers.get('x-skillforge-source') }; })`
    );
    check(`.zip 다운로드 API ${zipInfo.bytes}B (${zipInfo.type})`, zipInfo.status === 200 && zipInfo.bytes > 4000 && zipInfo.sig === 'PK', `source=${zipInfo.source}`);
    const mdInfo = await evalJs(
      cdp,
      `fetch('/api/zip?slug=anthropics-skills-docx&format=md').then(async r => { const t = await r.text(); return { status: r.status, hasFront: t.startsWith('---'), len: t.length }; })`
    );
    check(`SKILL.md 단건 다운로드 ${mdInfo.len}B`, mdInfo.status === 200 && mdInfo.hasFront);
    await evalJs(cdp, `document.querySelector('[data-tab="skill"]').click(); document.querySelector('#detailSheet [data-download="zip"]').click()`);
    await waitFor(cdp, `[...document.querySelectorAll('.toast')].some(t => /내려받았습니다|다운로드/.test(t.textContent))`, 12000, '다운로드 토스트');
    check('다운로드 버튼 → 번들 생성·저장', true);

    /* 의견 */
    await evalJs(cdp, `document.querySelector('[data-tab="comments"]').click()`);
    await waitFor(cdp, `document.querySelector('#commentText')`, 5000, '의견 탭');
    await evalJs(
      cdp,
      `(() => {
        document.querySelector('#commentAuthor').value = '테스터';
        document.querySelector('[data-star="4"]').click();
        document.querySelector('#commentText').value = '실제 문서 작업에서 표 서식이 잘 유지됐습니다.';
        document.querySelector('[data-comment-submit]').click();
      })()`
    );
    await waitFor(cdp, `document.querySelectorAll('#detailSheet .comment-card').length >= 1`, 8000, '의견 등록');
    const commentInfo = await evalJs(
      cdp,
      `(() => ({ cards: document.querySelectorAll('#detailSheet .comment-card').length, text: document.querySelector('#detailSheet .comment-card .text').textContent, stored: JSON.parse(localStorage.getItem('skillforge:v1:comments') || '{}') }))()`
    );
    check(`의견 등록·저장 (${commentInfo.cards}건)`, /표 서식/.test(commentInfo.text) && Object.keys(commentInfo.stored).length >= 1);

    /* 추천 */
    await evalJs(cdp, `document.querySelector('[data-sheet-up]').click()`);
    const voted = await evalJs(cdp, `JSON.parse(localStorage.getItem('skillforge:v1:votes') || '{}')`);
    check('추천(Upvote) 저장', Object.keys(voted).length >= 1, Object.keys(voted).join(','));
    size = await shot('07-desktop-detail-comments');

    /* 공유 카드 */
    await evalJs(cdp, `document.querySelector('[data-share]').click()`);
    await waitFor(cdp, `window.__forgeShareCard && window.__forgeShareCard.bytes > 5000`, 15000, '공유 카드 PNG');
    const shareInfo = await evalJs(cdp, `window.__forgeShareCard`);
    check(`공유 카드 PNG ${Math.round(shareInfo.bytes / 1024)}KB`, shareInfo.bytes > 5000, shareInfo.slug);

    // 공유 카드 실제 픽셀을 파일로 남겨 검수한다.
    const shareData = await evalJs(
      cdp,
      `import('/js/sharecard.js').then(m => { const c = m.buildShareCanvas(window.__skillForge.detail); return c.toDataURL('image/png'); })`
    );
    if (shareData && shareData.startsWith('data:image/png')) {
      const file = path.join(SHOTS, `${prefix}17-share-card.png`);
      fs.writeFileSync(file, Buffer.from(shareData.split(',')[1], 'base64'));
      report.screenshots.push(file);
      check('공유 카드 1080×1350 렌더', shareData.length > 20000, '17-share-card.png');
    } else {
      check('공유 카드 1080×1350 렌더', false);
    }

    /* 닫기 */
    await evalJs(cdp, `document.querySelector('.sheet-close').click()`);
    await waitFor(cdp, `document.querySelector('#detailSheet').hidden === true`, 5000, '상세 닫기');
    check('상세 시트 닫기 + 스크롤 복원', await evalJs(cdp, `document.body.style.overflow === ''`));

    /* 북마크 */
    await evalJs(cdp, `document.querySelector('#skillGrid .card [data-fav]').click()`);
    const bookmarks = await evalJs(cdp, `JSON.parse(localStorage.getItem('skillforge:v1:bookmarks') || '[]')`);
    check('카드 북마크 저장', Array.isArray(bookmarks) && bookmarks.length >= 1, bookmarks.join(','));

    /* ═════════════ 등록 ═════════════ */
    console.log('\n[등록]');
    await evalJs(cdp, `document.querySelector('[data-view="upload"]').click()`);
    await waitFor(cdp, `window.__skillForge.view === 'upload'`, 5000, '등록 탭');

    await evalJs(
      cdp,
      `(() => { const i = document.querySelector('#importUrl'); i.value = 'anthropics/skills/skills/pdf'; document.querySelector('#importForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true })); })()`
    );
    await waitFor(cdp, `!document.querySelector('#importPreview').hidden || !document.querySelector('#importChoice').hidden`, 40000, 'GitHub 가져오기');
    const importOk = await evalJs(
      cdp,
      `(() => {
        const p = document.querySelector('#importPreview');
        return { visible: !p.hidden, text: p.textContent.slice(0, 200), hint: document.querySelector('#importHint').textContent };
      })()`
    );
    check('GitHub URL 임포트 → 미리보기', importOk.visible && /pdf/i.test(importOk.text), importOk.hint.slice(0, 80));
    size = await shot('08-desktop-import-preview');

    if (importOk.visible) {
      await evalJs(cdp, `document.querySelector('[data-register-import]').click()`);
      await waitFor(cdp, `window.__skillForge.detailKey && !document.querySelector('#detailSheet').hidden`, 8000, '임포트 등록 → 상세');
      const uploads = await evalJs(cdp, `JSON.parse(localStorage.getItem('skillforge:v1:uploads') || '[]').length`);
      check('가져온 스킬 허브 등록', uploads >= 1, `업로드 ${uploads}건`);
      await evalJs(cdp, `document.querySelector('.sheet-close').click()`);
      await sleep(300);
      const localCard = await evalJs(cdp, `[...document.querySelectorAll('#skillGrid .card')].some(c => c.dataset.key.startsWith('import-'))`);
      check('등록 스킬이 탐색 그리드에 노출', localCard);
    }

    /* 새 스킬 작성 */
    await evalJs(
      cdp,
      `(() => {
        const set = (sel, val) => { const el = document.querySelector(sel); el.value = val; el.dispatchEvent(new Event('input', { bubbles: true })); };
        set('#newName', 'weekly-report');
        set('#newKo', '주간 보고서 정리');
        set('#newDesc', 'Use this skill when the user asks to turn raw weekly notes into a structured Korean status report with risks and next steps.');
        set('#newTags', '보고서, 문서');
        set('#newBody', '# 주간 보고서\\n\\n## 절차\\n1. 원문 메모를 읽는다.\\n2. 성과·리스크·다음 단계로 나눈다.\\n3. 표로 정리한다.');
        set('#newScripts', 'scripts/format.sh\\necho format');
      })()`
    );
    await waitFor(cdp, `document.querySelector('#composeValidity').dataset.state === 'ok'`, 20000, '실시간 검증 통과');
    const validity = await evalJs(cdp, `document.querySelector('#composeValidity').textContent`);
    check('웹 에디터 실시간 검증', /등록 가능/.test(validity), validity.slice(0, 80));
    size = await shot('09-desktop-editor-valid');

    await evalJs(cdp, `document.querySelector('#composeRegister').click()`);
    await waitFor(cdp, `window.__skillForge.detailKey === 'local-weekly-report'`, 8000, '작성 스킬 등록');
    await sleep(600);
    const composed = await evalJs(
      cdp,
      `(() => {
        const u = JSON.parse(localStorage.getItem('skillforge:v1:uploads') || '[]');
        const s = u.find(x => x.slug === 'weekly-report');
        return { count: u.length, name: s && s.name, files: s && s.files.length, hasBody: !!(s && s.body), inGrid: [...document.querySelectorAll('#skillGrid .card')].some(c => c.dataset.key === 'local-weekly-report') };
      })()`
    );
    check('새 스킬 등록(스크립트 포함)', composed.count >= 2 && composed.hasBody && composed.files === 2, `${composed.name} · 파일 ${composed.files}`);

    const zipPost = await evalJs(
      cdp,
      `fetch('/api/zip', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ slug: 'weekly-report', name: 'weekly-report', description: '주간 보고서', skillMarkdown: '---\\nname: weekly-report\\ndescription: "test"\\n---\\n\\n# body\\n', files: [{ path: 'scripts/format.sh', content: 'echo hi' }] }) }).then(async r => { const b = new Uint8Array(await r.arrayBuffer()); return { status: r.status, bytes: b.length, sig: String.fromCharCode(b[0], b[1]) }; })`
    );
    check(`에디터 .zip 번들 ${zipPost.bytes}B`, zipPost.status === 200 && zipPost.sig === 'PK');

    const ghLinks = await evalJs(
      cdp,
      `(() => {
        const i = document.querySelector('#targetRepo');
        i.value = 'demo-user/demo-skills';
        i.dispatchEvent(new Event('input', { bubbles: true }));
        return new Promise(r => setTimeout(() => r({
          issue: document.querySelector('#openIssue').href,
          newFile: document.querySelector('#openNewFile').href,
          cmds: document.querySelector('#ghCommands').textContent,
        }), 400));
      })()`
    );
    check(
      'GitHub PR/Issue 링크·명령 생성',
      /github\.com\/demo-user\/demo-skills\/issues\/new/.test(ghLinks.issue) &&
        /demo-user\/demo-skills\/new\/main\?filename=skills%2Fweekly-report/.test(ghLinks.newFile) &&
        /gh pr create/.test(ghLinks.cmds),
      `issue=${String(ghLinks.issue).slice(0, 80)} · new=${String(ghLinks.newFile).slice(0, 80)}`
    );
    // PAT 직접 커밋: 잘못된 토큰일 때의 오류 처리(외부 저장소에 아무것도 쓰지 않는다)
    await evalJs(
      cdp,
      `(() => { const t = document.querySelector('#patToken'); t.value = 'ghp_invalid_token_for_e2e_only'; document.querySelector('#patCommit').click(); })()`
    );
    await waitFor(cdp, `/실패|유효하지/.test(document.querySelector('#patHint').textContent)`, 25000, 'PAT 오류 처리');
    const patHint = await evalJs(cdp, `document.querySelector('#patHint').textContent`);
    check('PAT 커밋 오류 안내', /유효하지|실패/.test(patHint), patHint.slice(0, 60));

    await evalJs(cdp, `document.querySelector('.sheet-close').click()`);
    await sleep(300);

    /* ═════════════ 라운지 ═════════════ */
    console.log('\n[라운지]');
    await evalJs(cdp, `document.querySelector('[data-view="lounge"]').click()`);
    await waitFor(cdp, `window.__skillForge.view === 'lounge'`, 5000, '라운지 탭');
    const seedCount = await evalJs(cdp, `document.querySelectorAll('#loungeList .post').length`);
    check(`라운지 기존 글 ${seedCount}개`, seedCount >= 5);
    size = await shot('10-desktop-lounge');

    await evalJs(
      cdp,
      `(() => {
        document.querySelector('#loungeTitle').value = 'PDF 표 추출 스킬 써보신 분?';
        document.querySelector('#loungeBody').value = '스캔본이 아닌 PDF에서 표만 뽑아 CSV로 만들고 싶습니다. 어떤 조합이 좋을까요?';
        document.querySelector('#loungeAuthor').value = '테스터';
        document.querySelector('#loungeForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      })()`
    );
    await waitFor(cdp, `[...document.querySelectorAll('#loungeList .post-title')].some(t => /PDF 표 추출/.test(t.textContent))`, 6000, '라운지 글 작성');
    await evalJs(cdp, `document.querySelector('#loungeList .post .comment-form input').value = 'xlsx 스킬과 같이 쓰면 좋습니다.'; document.querySelector('#loungeList .post .comment-form').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }))`);
    await waitFor(cdp, `document.querySelectorAll('#loungeList .comment').length >= 1`, 6000, '라운지 댓글');
    const loungeInfo = await evalJs(
      cdp,
      `(() => ({ posts: JSON.parse(localStorage.getItem('skillforge:v1:posts') || '[]').length, comments: document.querySelectorAll('#loungeList .comment').length }))()`
    );
    check('라운지 글·댓글 작성', loungeInfo.posts >= 1 && loungeInfo.comments >= 1, `글 ${loungeInfo.posts} · 댓글 ${loungeInfo.comments}`);
    size = await shot('11-desktop-lounge-post');

    /* ═════════════ GitHub 백엔드 ═════════════ */
    console.log('\n[GitHub 백엔드]');
    await evalJs(cdp, `document.querySelector('[data-view="backend"]').click()`);
    await waitFor(cdp, `window.__skillForge.view === 'backend'`, 5000, '백엔드 탭');
    const yaml = await evalJs(cdp, `document.querySelector('#workflowYaml').textContent`);
    check('인덱싱 워크플로 YAML 제공', /skills-index\.json/.test(yaml) && /actions\/checkout@v4/.test(yaml) && yaml.length > 1500, `${yaml.length}자`);
    check('폴더 규격·인덱스 예시', await evalJs(cdp, `document.querySelector('#indexSample').textContent.includes('skills/pdf-table')`));
    size = await shot('12-desktop-backend');

    /* ═════════════ 보관함 ═════════════ */
    await evalJs(cdp, `document.querySelector('[data-view="library"]').click()`);
    await waitFor(cdp, `window.__skillForge.view === 'library'`, 5000, '보관함 탭');
    await sleep(300);
    const bmCount = await evalJs(cdp, `document.querySelectorAll('#libraryList .lib-item').length`);
    await evalJs(cdp, `document.querySelector('[data-lib="uploads"]').click()`);
    await sleep(300);
    const libCount = await evalJs(cdp, `document.querySelectorAll('#libraryList .lib-item').length`);
    const libTabs = await evalJs(cdp, `document.querySelectorAll('#libraryTabs .type-btn').length`);
    check(`보관함 북마크 ${bmCount}건 · 내 등록 ${libCount}건 (탭 ${libTabs}개)`, bmCount >= 1 && libCount >= 1 && libTabs === 5);

    /* ═════════════ 테마 ═════════════ */
    await evalJs(cdp, `document.querySelector('[data-view="explore"]').click()`);
    await sleep(300);
    const beforeTheme = await evalJs(cdp, `document.documentElement.dataset.theme`);
    await evalJs(cdp, `document.querySelector('#themeToggle').click()`);
    await sleep(400);
    const afterTheme = await evalJs(
      cdp,
      `(() => ({ theme: document.documentElement.dataset.theme, bg: getComputedStyle(document.body).backgroundColor }))()`
    );
    check(`라이트/다크 전환 (${beforeTheme} → ${afterTheme.theme})`, beforeTheme !== afterTheme.theme);
    size = await shot('13-desktop-light');
    await evalJs(cdp, `document.querySelector('#themeToggle').click()`);

    /* ═════════════ 모바일 390×844 ═════════════ */
    console.log('\n[모바일] 390×844');
    await setViewport(390, 844, true);
    await openApp();
    await waitFor(cdp, `document.querySelectorAll('#skillGrid .card').length >= 15`, 20000, '모바일 카드');
    overflow = await evalJs(cdp, OVERFLOW_CHECK);
    check(
      '모바일 가로 넘침 0px',
      overflow.scrollWidth <= overflow.innerWidth + 1 && overflow.offenders.length === 0,
      `${overflow.scrollWidth} / ${overflow.innerWidth}${overflow.offenders.length ? ` · ${overflow.offenders.join(',')}` : ''}`
    );
    size = await shot('14-mobile-explore');
    check('스크린샷 14 모바일 탐색', size > 40000, `${(size / 1024).toFixed(0)}KB`);

    await evalJs(cdp, `document.querySelector('#skillGrid .card [data-open]').click()`);
    await waitFor(cdp, `!document.querySelector('#detailSheet').hidden && document.querySelector('#detailSheet .md')`, 20000, '모바일 상세');
    const sheetBox = await evalJs(
      cdp,
      `(() => { const r = document.querySelector('#detailSheet').getBoundingClientRect(); return { w: Math.round(r.width), inner: window.innerWidth }; })()`
    );
    check(`모바일 상세 시트 폭 ${sheetBox.w}px`, sheetBox.w <= sheetBox.inner + 1);
    size = await shot('15-mobile-detail');
    await evalJs(cdp, `document.querySelector('.sheet-close').click()`);
    await sleep(300);

    await evalJs(cdp, `document.querySelector('[data-view="lounge"]').click()`);
    await sleep(400);
    overflow = await evalJs(cdp, OVERFLOW_CHECK);
    check('모바일 라운지 넘침 0px', overflow.scrollWidth <= overflow.innerWidth + 1, `${overflow.scrollWidth} / ${overflow.innerWidth}`);
    size = await shot('16-mobile-lounge');

    /* 콘솔 에러 */
    check(`콘솔 에러 0건`, report.consoleErrors.length === 0, report.consoleErrors.slice(0, 3).map((e) => e.text.slice(0, 90)).join(' | '));
  } catch (err) {
    failures += 1;
    report.fatal = err.message;
    console.error(`\n✗ 중단: ${err.message}`);
    try {
      if (cdp) {
        const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
        const file = path.join(SHOTS, `${prefix}fatal.png`);
        fs.writeFileSync(file, Buffer.from(data, 'base64'));
        report.screenshots.push(file);
      }
    } catch (e) {
      /* 무시 */
    }
  } finally {
    try {
      child.kill('SIGKILL');
    } catch (e) {
      /* 무시 */
    }
    if (server) server.close();
  }

  report.finishedAt = new Date().toISOString();
  report.passed = report.checks.filter((c) => c.ok).length;
  report.failed = failures;
  report.ok = failures === 0;
  const outName = EXTERNAL ? 'live-e2e-result.json' : 'e2e-result.json';
  fs.writeFileSync(path.join(ROOT, outName), JSON.stringify(report, null, 2));
  console.log(`\n결과: ${report.passed} 통과 / ${report.failed} 실패 · 스크린샷 ${report.screenshots.length}장 → ${outName}`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
