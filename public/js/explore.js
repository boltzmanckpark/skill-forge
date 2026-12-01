/* 탐색 화면 — 검색·필터·정렬·카드 */

import { state, emit, countersFor } from './state.js';
import { store } from './store.js';
import { $, $$, esc, fmtNum, fmtDate, timeAgo, toast, categoryEmoji, debounce } from './util.js';
import { fetchCatalog } from './api.js';
import { openDetail } from './detail.js';

const searchInput = () => $('#searchInput');
const grid = () => $('#skillGrid');

export function renderHeroStats() {
  const host = $('#heroStats');
  if (!host) return;
  const stats = state.stats || { skills: 0, repos: 0, stars: 0, collections: 0 };
  const liveLabel = state.source === 'live' ? '실시간 조회' : state.source === 'hybrid' ? '부분 실시간' : '내장 스냅샷';
  host.innerHTML = `
    <div class="ledger-head"><span>허브 현황</span><span>${esc(liveLabel)}</span></div>
    <dl style="margin:0">
      <div class="ledger-row"><dt>공개 스킬</dt><dd>${fmtNum(stats.skills)}<small>종</small></dd></div>
      <div class="ledger-row"><dt>큐레이션 목록</dt><dd>${fmtNum(stats.collections)}<small>종</small></dd></div>
      <div class="ledger-row"><dt>원본 저장소</dt><dd>${fmtNum(stats.repos)}<small>곳</small></dd></div>
      <div class="ledger-row"><dt>합산 GitHub 스타</dt><dd>${fmtNum(stats.stars)}</dd></div>
    </dl>
    <p class="ledger-note">기준 ${esc(fmtDate(state.capturedAt, { withTime: true }))} · 원본은 GitHub Public API</p>
  `;
}

export function renderDataBadge() {
  const badge = $('#dataBadge');
  if (!badge) return;
  badge.dataset.source = state.source;
  if (state.source === 'live') badge.textContent = `GitHub 실시간 · ${fmtDate(state.liveAt, { withTime: true })} 조회`;
  else if (state.source === 'hybrid') badge.textContent = `부분 실시간 · 일부는 스냅샷(${fmtDate(state.capturedAt, { withTime: true })})`;
  else badge.textContent = `스냅샷 · ${fmtDate(state.capturedAt, { withTime: true })} 기준`;
}

export function renderChips() {
  const host = $('#categoryChips');
  if (!host || !state.facets) return;
  host.innerHTML = (state.facets.categories || [])
    .map(
      (cat) => `
      <button type="button" class="chip${state.category === cat.key ? ' is-active' : ''}" data-cat="${esc(cat.key)}" role="tab" aria-selected="${state.category === cat.key}">
        <span>${cat.emoji} ${esc(cat.label)}</span><span class="n">${cat.count}</span>
      </button>`
    )
    .join('');
}

export function renderSelects() {
  const agentSel = $('#agentSelect');
  const sortSel = $('#sortSelect');
  if (agentSel && !agentSel.options.length) {
    agentSel.innerHTML =
      `<option value="all">전체 에이전트</option>` +
      (state.facets?.agents || [])
        .map((a) => `<option value="${esc(a)}">${esc(a)}</option>`)
        .join('');
  }
  if (sortSel && !sortSel.options.length) {
    sortSel.innerHTML = (state.facets?.sorts || [])
      .map((s) => `<option value="${esc(s.key)}">${esc(s.label)}</option>`)
      .join('');
  }
  if (agentSel) agentSel.value = state.agent;
  if (sortSel) sortSel.value = state.sort;
}

export function filteredSkills() {
  const q = state.query.trim().toLowerCase();
  return state.catalog.filter((skill) => {
    if (state.category !== 'all' && skill.category !== state.category) return false;
    if (state.agent !== 'all' && !(skill.agents || []).includes(state.agent)) return false;
    if (!q) return true;
    const hay = [
      skill.name,
      skill.ko,
      skill.description,
      skill.summary,
      skill.repo,
      skill.path,
      (skill.tags || []).join(' '),
      (skill.agents || []).join(' '),
      skill.category,
    ]
      .join(' ')
      .toLowerCase();
    return q.split(/\s+/).every((term) => hay.includes(term));
  });
}

export function sortedSkills(list) {
  const stat = (key) => state.counters[key] || { upvotes: 0, downloads: 0, comments: 0 };
  const byStars = (a, b) => (b.stars || 0) - (a.stars || 0);
  const arr = [...list];
  switch (state.sort) {
    case 'stars':
      arr.sort((a, b) => byStars(a, b) || a.name.localeCompare(b.name));
      break;
    case 'recent':
      arr.sort((a, b) => new Date(b.pushedAt || 0) - new Date(a.pushedAt || 0) || byStars(a, b));
      break;
    case 'downloads':
      arr.sort((a, b) => stat(b.slugKey).downloads - stat(a.slugKey).downloads || byStars(a, b));
      break;
    case 'opinions':
      arr.sort((a, b) => stat(b.slugKey).comments - stat(a.slugKey).comments || byStars(a, b));
      break;
    default:
      arr.sort((a, b) => {
        const score = (s) =>
          (s.featured ? 1000 : 0) +
          stat(s.slugKey).upvotes * 40 +
          stat(s.slugKey).downloads * 6 +
          Math.log10((s.stars || 0) + 10) * 60;
        return score(b) - score(a) || byStars(a, b);
      });
  }
  return arr;
}

function cardHtml(skill) {
  const bookmarked = store.isBookmarked(skill.slugKey);
  const voted = store.isVoted(skill.slugKey);
  const counters = countersFor(skill.slugKey);
  const tags = (skill.tags || []).slice(0, 4);
  const typeBadge = skill.type === 'collection' ? '<span class="card-badge">큐레이션</span>' : '';
  const featured = skill.featured ? '<span class="card-badge">추천</span>' : '';
  return `
  <article class="card" data-key="${esc(skill.slugKey)}" tabindex="0" role="button" aria-label="${esc(skill.ko || skill.name)} 상세 보기">
    <button type="button" class="card-fav${bookmarked ? ' is-on' : ''}" data-fav="${esc(skill.slugKey)}" aria-pressed="${bookmarked}" title="${bookmarked ? '북마크 해제' : '북마크'}">${bookmarked ? '🔖' : '☆'}</button>
    <div class="card-top">
      <span class="card-glyph" aria-hidden="true">${skill.type === 'collection' ? '🗂️' : categoryEmoji(skill.category)}</span>
      <div class="card-titles">
        <div class="card-ko">${esc(skill.ko || skill.name)}</div>
        <div class="card-name">${esc(skill.name)} · ${esc(skill.repo)}</div>
      </div>
    </div>
    <p class="card-summary">${esc(skill.summary || skill.description || '')}</p>
    <div class="card-tags">${featured}${typeBadge}${tags.map((t) => `<span class="tag">#${esc(t)}</span>`).join('')}</div>
    <div class="card-foot">
      <span class="stat star" title="GitHub 스타">★ <b>${fmtNum(skill.stars)}</b></span>
      <span class="stat" title="마지막 푸시">⟳ <b>${esc(timeAgo(skill.pushedAt))}</b></span>
      <button type="button" class="card-up${voted ? ' is-on' : ''}" data-up="${esc(skill.slugKey)}" aria-pressed="${voted}" title="내 추천">👍${counters.upvotes ? ` <b>${counters.upvotes}</b>` : ''}</button>
      <button type="button" class="card-open" data-open="${esc(skill.slugKey)}">상세 →</button>
    </div>
  </article>`;
}

export function renderGrid() {
  const host = grid();
  if (!host) return;
  const list = sortedSkills(filteredSkills());
  host.innerHTML = list.map(cardHtml).join('');
  const empty = $('#emptyState');
  if (empty) empty.hidden = list.length > 0;
  const count = $('#resultsCount');
  if (count) count.textContent = `${list.length} / ${state.catalog.length}종`;
  const title = $('#resultsTitle');
  if (title) {
    const parts = [];
    if (state.category !== 'all') {
      const cat = (state.facets?.categories || []).find((c) => c.key === state.category);
      parts.push(cat ? cat.label : state.category);
    }
    if (state.query) parts.push(`“${state.query}”`);
    if (state.agent !== 'all') parts.push(state.agent);
    title.textContent = parts.length ? parts.join(' · ') : '전체 스킬';
  }
}

export function refreshCardStates() {
  for (const card of $$('.card', grid() || document)) {
    const key = card.dataset.key;
    const fav = card.querySelector('[data-fav]');
    const up = card.querySelector('[data-up]');
    if (fav) {
      const on = store.isBookmarked(key);
      fav.classList.toggle('is-on', on);
      fav.textContent = on ? '🔖' : '☆';
      fav.setAttribute('aria-pressed', String(on));
    }
    if (up) {
      const on = store.isVoted(key);
      const counters = countersFor(key);
      up.classList.toggle('is-on', on);
      up.setAttribute('aria-pressed', String(on));
      up.innerHTML = `👍${counters.upvotes ? ` <b>${counters.upvotes}</b>` : ''}`;
    }
  }
}

export function updateLibraryCount() {
  const el = $('#libCount');
  if (!el) return;
  const bookmarks = store.bookmarks().length;
  const uploads = store.uploads().length;
  el.textContent = String(bookmarks + uploads);
  el.hidden = false;
}

function bindOnce() {
  const host = $('#view-explore');
  if (!host || host.dataset.bound) return;
  host.dataset.bound = '1';

  host.addEventListener('click', async (event) => {
    const up = event.target.closest('[data-up]');
    if (up) {
      event.stopPropagation();
      const key = up.dataset.up;
      const on = store.toggleVote(key);
      state.counters = store.counts();
      const counters = countersFor(key);
      up.classList.toggle('is-on', on);
      up.setAttribute('aria-pressed', String(on));
      up.innerHTML = `👍${counters.upvotes ? ` <b>${counters.upvotes}</b>` : ''}`;
      toast(on ? '추천을 남겼습니다.' : '추천을 취소했습니다.', on ? 'ok' : '');
      return;
    }
    const fav = event.target.closest('[data-fav]');
    if (fav) {
      event.stopPropagation();
      const key = fav.dataset.fav;
      const on = store.toggleBookmark(key);
      fav.classList.toggle('is-on', on);
      fav.textContent = on ? '🔖' : '☆';
      fav.setAttribute('aria-pressed', String(on));
      updateLibraryCount();
      emit('library:changed');
      toast(on ? '북마크에 담았습니다.' : '북마크에서 뺐습니다.', on ? 'ok' : '');
      return;
    }
    const openBtn = event.target.closest('[data-open]');
    const card = event.target.closest('.card');
    if (openBtn || card) {
      const key = (openBtn && openBtn.dataset.open) || (card && card.dataset.key);
      if (key) openDetail(key);
    }
  });

  host.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const card = event.target.closest('.card');
    if (card && event.target === card) {
      event.preventDefault();
      openDetail(card.dataset.key);
    }
  });

  $('#categoryChips')?.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-cat]');
    if (!chip) return;
    state.category = chip.dataset.cat;
    $$('.chip', $('#categoryChips')).forEach((c) => {
      const on = c.dataset.cat === state.category;
      c.classList.toggle('is-active', on);
      c.setAttribute('aria-selected', String(on));
    });
    renderGrid();
  });

  const onSearch = debounce(() => {
    state.query = searchInput().value;
    renderGrid();
  }, 110);
  searchInput()?.addEventListener('input', onSearch);

  $('#agentSelect')?.addEventListener('change', (event) => {
    state.agent = event.target.value;
    renderGrid();
  });
  $('#sortSelect')?.addEventListener('change', (event) => {
    state.sort = event.target.value;
    renderGrid();
  });

  $('#liveRefresh')?.addEventListener('click', async (event) => {
    const btn = event.currentTarget;
    btn.disabled = true;
    btn.textContent = '조회 중…';
    try {
      const data = await fetchCatalog({ live: true });
      applyCatalog(data);
      toast(
        data.source === 'live'
          ? `GitHub 실시간 조회 완료 · 저장소 ${Object.keys(data.repos || {}).length}곳`
          : data.source === 'hybrid'
            ? '일부 저장소만 실시간 조회했습니다(나머지는 스냅샷).'
            : 'GitHub API 한도에 걸려 스냅샷을 유지합니다. 잠시 뒤 다시 시도하세요.',
        data.source === 'snapshot' ? 'bad' : 'ok'
      );
    } catch (err) {
      toast(`갱신 실패: ${err.message}`, 'bad');
    } finally {
      btn.disabled = false;
      btn.textContent = 'GitHub 실시간 갱신';
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === '/' && !/input|textarea|select/i.test(document.activeElement.tagName)) {
      event.preventDefault();
      searchInput()?.focus();
    }
  });
}

export function refreshLocalUploads() {
  const uploads = store.uploads().map((s) => ({ ...s, source: s.source === 'github-import' ? 'github-import' : 'local', _local: true }));
  state.catalog = [...uploads, ...(state.serverSkills || [])];
  renderGrid();
  updateLibraryCount();
}

export function applyCatalog(data) {
  state.serverSkills = data.skills || [];
  const uploads = store.uploads().map((s) => ({ ...s, source: s.source === 'github-import' ? 'github-import' : 'local', _local: true }));
  state.catalog = [...uploads, ...state.serverSkills];
  state.facets = data.facets || state.facets;
  state.stats = data.stats || state.stats;
  state.repos = data.repos || state.repos;
  state.source = data.source || 'snapshot';
  state.capturedAt = data.capturedAt || state.capturedAt;
  state.liveAt = data.liveAt || state.liveAt;
  state.liveErrors = data.liveErrors || [];
  state.counters = store.counts();
  renderHeroStats();
  renderDataBadge();
  renderChips();
  renderSelects();
  renderGrid();
  updateLibraryCount();
}

export function renderExplore() {
  bindOnce();
  renderHeroStats();
  renderDataBadge();
  renderChips();
  renderSelects();
  renderGrid();
  updateLibraryCount();
}
