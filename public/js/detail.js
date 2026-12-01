/* 스킬 상세 시트 */

import { state, emit } from './state.js';
import { store } from './store.js';
import { $, esc, fmtNum, fmtDate, fmtBytes, timeAgo, toast, copyText, downloadBlob, categoryLabel, categoryEmoji } from './util.js';
import { fetchSkillDetail, fetchZip, fetchSkillMarkdown, buildZip, fetchRepoFile } from './api.js';
import { renderMarkdown } from './markdown.js';
import { shareCard } from './sharecard.js';

let lastFocus = null;
let liveTimer = null;

function sheet() {
  return $('#detailSheet');
}

function skillMarkdown(skill) {
  if (skill.text) return skill.text;
  const fm = (skill.frontmatterRaw || '').trim();
  if (fm) return `---\n${fm}\n---\n\n${skill.body || ''}\n`;
  return `---\nname: ${skill.name}\ndescription: ${JSON.stringify(skill.description || '')}\n---\n\n${skill.body || ''}\n`;
}

export function openDetail(slugKey) {
  const skill = state.catalog.find((s) => s.slugKey === slugKey);
  if (!skill) return;
  lastFocus = document.activeElement;
  state.detailKey = slugKey;
  state.detail = { ...skill, body: skill.body || '', _loading: !skill.body };
  state.detailTab = 'skill';
  showSheet(true);
  renderSheet();
  sheet()?.querySelector('.sheet-close')?.focus();

  if (!skill._local && skill.source !== 'local') loadDetail(slugKey);
}

async function loadDetail(slugKey) {
  try {
    const data = await fetchSkillDetail(slugKey, { live: true });
    if (state.detailKey !== slugKey) return;
    const local = state.catalog.find((s) => s.slugKey === slugKey) || {};
    state.detail = { ...local, ...data.skill, _loading: false, _source: data.source, _liveError: data.liveError };
    renderSheet();
  } catch (err) {
    if (state.detailKey !== slugKey) return;
    state.detail = { ...(state.detail || {}), _loading: false, _error: err.message };
    renderSheet();
  }
}

export function closeDetail() {
  state.detailKey = null;
  state.detail = null;
  showSheet(false);
  if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
}

function showSheet(open) {
  const backdrop = $('#sheetBackdrop');
  const panel = sheet();
  if (!backdrop || !panel) return;
  backdrop.hidden = !open;
  panel.hidden = !open;
  document.body.style.overflow = open ? 'hidden' : '';
}

function fmRows(skill) {
  const rows = [];
  if (skill.name) rows.push(['name', skill.name]);
  if (skill.description) rows.push(['description', skill.description]);
  if (skill.license) rows.push(['license', skill.license]);
  if (skill.compatibility) rows.push(['compatibility', typeof skill.compatibility === 'string' ? skill.compatibility : JSON.stringify(skill.compatibility)]);
  if (skill.allowedTools) rows.push(['allowed-tools', typeof skill.allowedTools === 'string' ? skill.allowedTools : JSON.stringify(skill.allowedTools)]);
  const metadata = skill.metadata && typeof skill.metadata === 'object' ? skill.metadata : null;
  if (metadata) {
    for (const [k, v] of Object.entries(metadata)) rows.push([`metadata.${k}`, typeof v === 'object' ? JSON.stringify(v) : String(v)]);
  }
  for (const pair of skill.extraFields || []) {
    if (Array.isArray(pair) && pair.length === 2) rows.push([String(pair[0]), String(pair[1])]);
  }
  return rows;
}

function tabBody(skill) {
  const tab = state.detailTab;
  if (tab === 'files') return filesTab(skill);
  if (tab === 'install') return installTab(skill);
  if (tab === 'comments') return commentsTab(skill);
  return skillTab(skill);
}

function skillTab(skill) {
  if (skill._loading) return `<div class="md"><p class="hint">SKILL.md 를 불러오는 중…</p></div>`;
  const rows = fmRows(skill);
  const problems = (skill.problems || []).length
    ? `<div class="validity" data-state="bad"><strong>검증 경고 ${skill.problems.length}건</strong><span>${esc(skill.problems.join(' / '))}</span></div>`
    : '';
  const sourceLine =
    skill._source === 'live'
      ? 'GitHub 원문 실시간 조회'
      : skill._source === 'snapshot'
        ? `스냅샷 ${fmtDate(state.capturedAt, { withTime: true })}`
        : skill.source === 'local'
          ? '이 브라우저에서 만든 스킬'
          : '';
  return `
    ${problems}
    <div class="fm-card">
      <h4>frontmatter</h4>
      ${rows.map(([k, v]) => `<div class="fm-row"><span class="fm-key">${esc(k)}</span><span class="fm-val">${esc(v)}</span></div>`).join('') || '<p class="hint">frontmatter 가 없습니다.</p>'}
    </div>
    <div class="sheet-source hint">${esc(sourceLine)} · ${esc(fmtBytes(skill.size))} · ${esc(String(skill.lines || 0))}줄${skill.bodyTruncated ? ' · 앞부분만 표시(원문은 GitHub)' : ''}</div>
    <div class="md">${renderMarkdown(skill.body || skill.summary || '')}</div>
  `;
}

function filesTab(skill) {
  const files = skill.fileList || skill.files || [];
  if (!files.length) {
    return `<p class="hint">파일 목록을 가져오지 못했습니다. <a href="${esc(skill.repoUrl || '#')}" target="_blank" rel="noopener">GitHub에서 보기 ↗</a></p>`;
  }
  return `
    <p class="hint">저장소의 <code>${esc(skill.path || '/')}</code> 아래 파일 ${files.length}개 · 파일을 누르면 내용을 미리 봅니다.</p>
    <div class="file-list" id="fileList">
      ${files
        .map(
          (f) => `<button type="button" class="file-row" data-file="${esc(f.path)}"><span class="fname">${esc(f.path)}</span><span class="fsize">${esc(fmtBytes(f.size))}</span></button>`
        )
        .join('')}
    </div>
    <div id="filePreview"></div>
  `;
}

function installTab(skill) {
  const repo = skill.repo;
  const cmds = [
    ['skills CLI로 설치', `npx skills add ${repo}${skill.type === 'collection' ? '' : ` --skill ${skill.name}`}`],
    ['저장소 클론', `git clone https://github.com/${repo}.git\ncd ${repo.split('/')[1]}${skill.path ? `\ncd ${skill.path}` : ''}`],
    ['파일만 내려받기', `curl -L ${skill.rawUrl || `https://raw.githubusercontent.com/${repo}/${skill.ref}/${skill.file}`} -o SKILL.md`],
    ['에이전트 스킬 폴더로 복사', `mkdir -p ~/.claude/skills/${skill.slug}\ncp SKILL.md ~/.claude/skills/${skill.slug}/SKILL.md`],
  ];
  return `
    <div class="install-block">
      <p class="hint">SKILL.md 를 읽는 에이전트(Claude Code·Codex·Cursor·Gemini CLI·Windsurf) 어디서든 같은 파일을 씁니다.</p>
      ${cmds
        .map(
          ([label, cmd]) => `
        <div class="install-item">
          <h4>${esc(label)} <button type="button" class="copy-btn" data-copy="${esc(cmd)}">복사</button></h4>
          <pre class="code">${esc(cmd)}</pre>
        </div>`
        )
        .join('')}
      <div class="install-item">
        <h4>번들(.zip)로 받기</h4>
        <p class="hint" style="margin-bottom:8px">SKILL.md + README.md + install.sh 가 들어 있는 표준 ZIP 입니다.</p>
        <div class="row-actions wrap">
          <button type="button" class="btn btn-tiny" data-download="zip">⬇ .zip 내려받기</button>
          <button type="button" class="btn btn-tiny" data-download="md">⬇ SKILL.md</button>
        </div>
      </div>
    </div>
  `;
}

function commentsTab(skill) {
  const list = store.commentsFor(skill.slugKey);
  return `
    <div class="comments">
      <div class="review-form">
        <div class="row-actions" style="justify-content:space-between">
          <strong style="font-size:13.5px">의견 남기기</strong>
          <span class="hint">이 브라우저에만 저장됩니다</span>
        </div>
        <div class="row-actions wrap">
          <input id="commentAuthor" class="mini-search" type="text" maxlength="24" placeholder="닉네임(선택)" style="min-width:0;flex:1 1 140px">
          <div class="star-input" id="commentRating" role="group" aria-label="별점">
            ${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-star="${n}" aria-label="${n}점">★</button>`).join('')}
          </div>
        </div>
        <textarea id="commentText" rows="3" maxlength="800" placeholder="써 본 느낌, 잘 맞는 작업, 주의할 점…" style="width:100%;background:var(--bg-soft);border:1px solid var(--line);border-radius:9px;padding:10px 12px;color:var(--text);font:inherit;font-size:13.4px"></textarea>
        <div class="row-actions wrap">
          <button type="button" class="btn btn-primary btn-tiny" data-comment-submit>의견 등록</button>
          <a class="btn btn-tiny" href="${esc(skill.issuesUrl || skill.repoUrl || '#')}" target="_blank" rel="noopener">GitHub Issues로도 남기기 ↗</a>
        </div>
      </div>
      ${list.length
        ? list
            .map(
              (c) => `
        <div class="comment-card">
          <span class="who">${esc(c.author)}</span><span class="when">${esc(timeAgo(c.at))}</span>
          ${c.rating ? `<span class="rating">${'★'.repeat(c.rating)}${'☆'.repeat(5 - c.rating)}</span>` : ''}
          <div class="text">${esc(c.text)}</div>
          <div class="c-actions">
            <button type="button" class="card-up${c.liked ? ' is-on' : ''}" data-comment-like="${esc(c.id)}">👍 ${c.likes || 0}</button>
          </div>
        </div>`
            )
            .join('')
        : '<p class="hint">아직 의견이 없습니다. 첫 의견을 남겨 보세요.</p>'}
    </div>
  `;
}

export function renderSheet() {
  const skill = state.detail;
  const host = $('#detailBody');
  if (!host || !skill) return;
  const bookmarked = store.isBookmarked(skill.slugKey);
  const voted = store.isVoted(skill.slugKey);
  const commentCount = store.commentsFor(skill.slugKey).length;
  const typeLabel = skill.type === 'collection' ? '큐레이션' : '스킬';
  const sourceBadge =
    skill._source === 'live'
      ? '<span class="badge ok">GitHub 실시간</span>'
      : skill._source === 'snapshot'
        ? '<span class="badge">스냅샷</span>'
        : skill.source === 'local'
          ? '<span class="badge">내 등록</span>'
          : '';

  host.innerHTML = `
    <div class="sheet-head">
      <div class="sheet-top">
        <span class="card-glyph" aria-hidden="true" style="width:38px;height:38px;font-size:18px">${skill.type === 'collection' ? '🗂️' : categoryEmoji(skill.category)}</span>
        <div class="sheet-titles">
          <h2 id="detailTitle">${esc(skill.ko || skill.name)}</h2>
          <div class="sheet-repo">${esc(skill.name)} · ${esc(skill.repo)}${skill.path ? ` · ${esc(skill.path)}` : ''}</div>
        </div>
        <button type="button" class="sheet-close" data-close aria-label="닫기">✕</button>
      </div>
      <div class="sheet-badges">
        <span class="badge hot">${esc(categoryLabel(skill.category))}</span>
        <span class="badge">${typeLabel}</span>
        <span class="badge">★ ${fmtNum(skill.stars)}</span>
        <span class="badge">⑂ ${fmtNum(skill.forks)}</span>
        <span class="badge">${esc(skill.license || '라이선스 미표기')}</span>
        ${sourceBadge}
      </div>
      <div class="sheet-tabs" role="tablist">
        <button type="button" class="sheet-tab${state.detailTab === 'skill' ? ' is-active' : ''}" data-tab="skill">SKILL.md</button>
        <button type="button" class="sheet-tab${state.detailTab === 'files' ? ' is-active' : ''}" data-tab="files">파일 ${(skill.fileList || skill.files || []).length}</button>
        <button type="button" class="sheet-tab${state.detailTab === 'install' ? ' is-active' : ''}" data-tab="install">설치</button>
        <button type="button" class="sheet-tab${state.detailTab === 'comments' ? ' is-active' : ''}" data-tab="comments">의견 ${commentCount}</button>
      </div>
    </div>
    <div class="sheet-actions">
      <button type="button" class="btn btn-tiny${voted ? ' is-on' : ''}" data-sheet-up>👍 추천${voted ? ' 취소' : ''}</button>
      <button type="button" class="btn btn-tiny" data-sheet-fav>${bookmarked ? '🔖 북마크됨' : '☆ 북마크'}</button>
      <button type="button" class="btn btn-tiny" data-download="zip">⬇ .zip</button>
      <button type="button" class="btn btn-tiny" data-download="md">⬇ SKILL.md</button>
      <button type="button" class="btn btn-tiny" data-share>🖼 공유 카드</button>
      <a class="btn btn-tiny" href="${esc(skill.blobUrl || skill.repoUrl || '#')}" target="_blank" rel="noopener">GitHub ↗</a>
      <a class="btn btn-tiny" href="${esc(skill.issuesUrl || '#')}" target="_blank" rel="noopener">Issues ↗</a>
    </div>
    <div class="sheet-body" data-tab-body>${tabBody(skill)}</div>
  `;
}

async function doDownload(kind) {
  const skill = state.detail;
  if (!skill) return;
  const isLocal = skill.source === 'local' || skill._local;
  try {
    let blob;
    if (isLocal) {
      if (kind === 'md') blob = new Blob([skillMarkdown(skill)], { type: 'text/markdown;charset=utf-8' });
      else
        blob = await buildZip({
          slug: skill.slug,
          name: skill.name,
          description: skill.description,
          ko: skill.ko,
          summary: skill.summary,
          repo: skill.repo,
          category: skill.category,
          license: skill.license,
          skillMarkdown: skillMarkdown(skill),
          files: skill.scriptFiles || [],
        });
    } else {
      blob = kind === 'md' ? await fetchSkillMarkdown(skill.slugKey) : await fetchZip(skill.slugKey);
    }
    downloadBlob(blob, kind === 'md' ? `${skill.slug}-SKILL.md` : `${skill.slug}.zip`);
    store.addDownload(skill.slugKey);
    state.counters = store.counts();
    emit('counters:changed');
    toast(kind === 'md' ? 'SKILL.md 를 내려받았습니다.' : '.zip 번들을 내려받았습니다(SKILL.md + README.md + install.sh).', 'ok');
  } catch (err) {
    toast(`다운로드 실패: ${err.message}`, 'bad');
  }
}

export function bindDetail() {
  const panel = sheet();
  if (!panel || panel.dataset.bound) return;
  panel.dataset.bound = '1';

  panel.addEventListener('click', async (event) => {
    const target = event.target;

    if (target.closest('[data-close]') || target === panel) {
      closeDetail();
      return;
    }

    const tab = target.closest('[data-tab]');
    if (tab) {
      state.detailTab = tab.dataset.tab;
      renderSheet();
      return;
    }

    const copyBtn = target.closest('[data-copy]');
    if (copyBtn) {
      const ok = await copyText(copyBtn.dataset.copy);
      toast(ok ? '복사했습니다.' : '복사에 실패했습니다. 직접 선택해 주세요.', ok ? 'ok' : 'bad');
      return;
    }

    const dl = target.closest('[data-download]');
    if (dl) {
      doDownload(dl.dataset.download);
      return;
    }

    if (target.closest('[data-share]')) {
      shareCard(state.detail);
      return;
    }

    if (target.closest('[data-sheet-up]')) {
      const key = state.detail.slugKey;
      const on = store.toggleVote(key);
      state.counters = store.counts();
      renderSheet();
      emit('counters:changed');
      toast(on ? '추천했습니다.' : '추천을 취소했습니다.', on ? 'ok' : '');
      return;
    }

    if (target.closest('[data-sheet-fav]')) {
      const key = state.detail.slugKey;
      const on = store.toggleBookmark(key);
      renderSheet();
      emit('library:changed');
      toast(on ? '북마크에 담았습니다.' : '북마크에서 뺐습니다.', on ? 'ok' : '');
      return;
    }

    const star = target.closest('[data-star]');
    if (star) {
      const rating = Number(star.dataset.star);
      panel.dataset.rating = String(rating);
      panel.querySelectorAll('[data-star]').forEach((b) => {
        b.classList.toggle('is-on', Number(b.dataset.star) <= rating);
      });
      return;
    }

    if (target.closest('[data-comment-submit]')) {
      const text = panel.querySelector('#commentText')?.value.trim();
      const author = panel.querySelector('#commentAuthor')?.value.trim();
      const rating = Number(panel.dataset.rating || 0);
      if (!text || text.length < 4) {
        toast('의견을 4자 이상 적어 주세요.', 'bad');
        return;
      }
      store.addComment(state.detail.slugKey, { author, text, rating });
      panel.dataset.rating = '';
      state.counters = store.counts();
      renderSheet();
      emit('counters:changed');
      toast('의견을 남겼습니다.', 'ok');
      return;
    }

    const like = target.closest('[data-comment-like]');
    if (like) {
      store.toggleCommentLike(state.detail.slugKey, like.dataset.commentLike);
      renderSheet();
      return;
    }

    const fileBtn = target.closest('[data-file]');
    if (fileBtn) {
      const skill = state.detail;
      const preview = panel.querySelector('#filePreview');
      if (!preview) return;
      preview.innerHTML = `<p class="hint" style="margin-top:12px">${esc(fileBtn.dataset.file)} 불러오는 중…</p>`;
      try {
        const data = await fetchRepoFile({ owner: skill.repo.split('/')[0], repo: skill.repo.split('/')[1], path: `${skill.path ? `${skill.path}/` : ''}${fileBtn.dataset.file}`, ref: skill.ref });
        preview.innerHTML = `<pre class="code" style="margin-top:12px;max-height:420px;overflow:auto">${esc(data.content)}</pre>`;
      } catch (err) {
        preview.innerHTML = `<p class="hint" style="margin-top:12px">불러오지 못했습니다: ${esc(err.message)}</p>`;
      }
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && state.detailKey) closeDetail();
  });

  $('#sheetBackdrop')?.addEventListener('click', closeDetail);
}

export function openSkillByKey(key) {
  openDetail(key);
}
