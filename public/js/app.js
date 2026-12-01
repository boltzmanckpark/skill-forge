/* 부트스트랩 — 라우팅·테마·데이터 로딩 */

import { state, emit, on } from './state.js';
import { store } from './store.js';
import { $, $$, toast } from './util.js';
import { fetchCatalog } from './api.js';
import { renderExplore, applyCatalog, refreshLocalUploads, updateLibraryCount, renderGrid } from './explore.js';
import { bindDetail, openDetail } from './detail.js';
import { initUpload } from './upload.js';
import { initLounge, renderLounge } from './lounge.js';
import { initBackend } from './backend.js';
import { initLibrary, renderLibrary } from './library.js';

const VIEWS = ['explore', 'upload', 'lounge', 'backend', 'library'];

function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.dataset.theme = theme;
  const icon = $('.theme-icon');
  if (icon) icon.textContent = theme === 'dark' ? '🌙' : '☀️';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#14110f' : '#f6f1e8');
}

function initTheme() {
  const saved = store.theme();
  const prefersLight = window.matchMedia?.('(prefers-color-scheme: light)').matches;
  applyTheme(saved || (prefersLight ? 'light' : 'dark'));
  $('#themeToggle')?.addEventListener('click', () => {
    const next = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    store.setTheme(next);
  });
}

export function setView(view, { silent = false } = {}) {
  if (!VIEWS.includes(view)) view = 'explore';
  state.view = view;
  $$('.view').forEach((section) => section.classList.toggle('is-active', section.id === `view-${view}`));
  $$('.tab').forEach((tab) => {
    const on = tab.dataset.view === view;
    tab.classList.toggle('is-active', on);
    tab.setAttribute('aria-selected', String(on));
  });
  if (!silent) {
    if (location.hash !== `#${view}`) history.replaceState(null, '', `#${view}`);
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  }
  if (view === 'lounge') renderLounge();
  if (view === 'library') renderLibrary();
  if (view === 'upload') initUpload();
  if (view === 'backend') initBackend();
  if (view === 'explore') renderExplore();
}

function initNav() {
  $$('.tab[data-view]').forEach((tab) => {
    tab.addEventListener('click', () => setView(tab.dataset.view));
  });
  document.addEventListener('click', (event) => {
    const nav = event.target.closest('[data-nav]');
    if (nav) {
      event.preventDefault();
      setView(nav.dataset.nav);
      return;
    }
    if (event.target.closest('[data-focus-search]')) {
      setView('explore');
      setTimeout(() => $('#searchInput')?.focus(), 60);
    }
  });
  window.addEventListener('hashchange', () => {
    const view = location.hash.replace('#', '') || 'explore';
    setView(view, { silent: true });
  });
}

async function loadCatalog() {
  try {
    const data = await fetchCatalog();
    applyCatalog(data);
    if (data.source === 'snapshot') {
      console.info(`[SkillForge] 스냅샷 사용 · ${data.capturedAt}`);
    }
    return true;
  } catch (err) {
    const badge = $('#dataBadge');
    if (badge) badge.textContent = `데이터 로드 실패: ${err.message}`;
    toast(`카탈로그를 불러오지 못했습니다: ${err.message}`, 'bad');
    return false;
  }
}

async function boot() {
  initTheme();
  bindDetail();
  initNav();

  try {
    state.counters = store.counts();
    const ok = await loadCatalog();
    if (!ok) {
      state.catalog = store.uploads().map((s) => ({ ...s, _local: true }));
      renderExplore();
    }
    // 나머지 화면은 데이터가 준비된 뒤 초기화한다(카테고리·에이전트 목록 사용).
    initUpload();
    initLounge();
    initBackend();
    initLibrary();
    renderLounge();

    const initial = (location.hash || '').replace('#', '') || 'explore';
    setView(VIEWS.includes(initial) ? initial : 'explore', { silent: true });

    state.ready = true;
    window.__skillForge = state;
    window.__skillForgeReady = true;
    window.__forgeBootAt = Date.now();
  } catch (err) {
    console.error(err);
    window.__skillForgeReady = false;
    toast(`초기화 실패: ${err.message}`, 'bad');
  }
}

on('counters:changed', () => {
  state.counters = store.counts();
  if (state.view === 'explore') renderGrid();
  updateLibraryCount();
});

on('library:changed', () => {
  updateLibraryCount();
  if (state.view === 'library') renderLibrary();
});

on('nav', (view) => setView(view));

on('catalog:local', () => refreshLocalUploads());

let booted = false;
function bootOnce() {
  if (booted) return;
  booted = true;
  boot();
}

document.addEventListener('DOMContentLoaded', bootOnce);
if (document.readyState !== 'loading') bootOnce();

export { openDetail };
