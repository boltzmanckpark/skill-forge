/* 내 보관함 — 북마크·내 등록·추천·의견·라운지 글 */

import { state, emit } from './state.js';
import { store } from './store.js';
import { $, esc, timeAgo, toast, downloadBlob } from './util.js';
import { openDetail } from './detail.js';
import { refreshLocalUploads, updateLibraryCount } from './explore.js';
import { renderLounge } from './lounge.js';

function findSkill(key) {
  return state.catalog.find((s) => s.slugKey === key) || store.uploads().find((s) => s.slugKey === key) || null;
}

function itemHtml({ title, meta, body, actions }) {
  return `<article class="lib-item"><h3>${esc(title)}</h3>${meta ? `<p>${esc(meta)}</p>` : ''}${body ? `<p>${esc(body)}</p>` : ''}<div class="lib-actions">${actions}</div></article>`;
}

export function renderLibrary() {
  const host = $('#libraryList');
  if (!host) return;
  const tab = state.library;
  const items = [];

  if (tab === 'bookmarks') {
    for (const key of store.bookmarks()) {
      const skill = findSkill(key);
      items.push(
        itemHtml({
          title: skill ? skill.ko || skill.name : key,
          meta: skill ? `${skill.repo}${skill.path ? ` · ${skill.path}` : ''}` : '이 카탈로그에 없는 항목',
          body: skill?.summary || '',
          actions: `<button type="button" class="btn btn-tiny" data-open-key="${esc(key)}">상세</button><button type="button" class="btn btn-tiny" data-remove-bookmark="${esc(key)}">빼기</button>`,
        })
      );
    }
  } else if (tab === 'votes') {
    for (const key of Object.keys(store.votes())) {
      const skill = findSkill(key);
      items.push(
        itemHtml({
          title: skill ? skill.ko || skill.name : key,
          meta: skill ? skill.repo : '',
          body: skill?.summary || '',
          actions: `<button type="button" class="btn btn-tiny" data-open-key="${esc(key)}">상세</button><button type="button" class="btn btn-tiny" data-unvote="${esc(key)}">추천 취소</button>`,
        })
      );
    }
  } else if (tab === 'uploads') {
    for (const skill of store.uploads()) {
      items.push(
        itemHtml({
          title: skill.ko || skill.name,
          meta: `${skill.repo || 'local/draft'} · ${timeAgo(skill.createdAt || skill.importedAt)}`,
          body: skill.summary || skill.description || '',
          actions: `<button type="button" class="btn btn-tiny" data-open-key="${esc(skill.slugKey)}">상세</button><button type="button" class="btn btn-tiny" data-remove-upload="${esc(skill.slugKey)}">삭제</button>`,
        })
      );
    }
  } else if (tab === 'comments') {
    const all = store.comments();
    for (const [key, list] of Object.entries(all)) {
      const skill = findSkill(key);
      for (const c of list) {
        items.push(
          itemHtml({
            title: skill ? skill.ko || skill.name : key,
            meta: `${c.author} · ${timeAgo(c.at)}${c.rating ? ` · ${'★'.repeat(c.rating)}` : ''}`,
            body: c.text,
            actions: `<button type="button" class="btn btn-tiny" data-open-key="${esc(key)}">스킬 열기</button>`,
          })
        );
      }
    }
  } else if (tab === 'posts') {
    for (const post of store.posts()) {
      items.push(
        itemHtml({
          title: post.title,
          meta: `${post.type === 'request' ? '요청' : post.type === 'review' ? '후기' : '팁'} · ${post.author} · ${timeAgo(post.at)}`,
          body: post.body,
          actions: `<button type="button" class="btn btn-tiny" data-go-lounge>라운지에서 보기</button><button type="button" class="btn btn-tiny" data-remove-post="${esc(post.id)}">삭제</button>`,
        })
      );
    }
  }

  host.innerHTML = items.length
    ? items.join('')
    : `<p class="lib-empty">아직 ${
        tab === 'bookmarks' ? '북마크한 스킬' : tab === 'votes' ? '추천한 스킬' : tab === 'uploads' ? '등록한 스킬' : tab === 'comments' ? '남긴 의견' : '라운지 글'
      }이 없습니다.</p>`;

  host.querySelectorAll('[data-open-key]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.openKey;
      if (findSkill(key)) openDetail(key);
      else toast('이 스킬은 지금 카탈로그에 없습니다.', 'bad');
    });
  });
  host.querySelectorAll('[data-remove-bookmark]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.toggleBookmark(btn.dataset.removeBookmark);
      updateLibraryCount();
      renderLibrary();
      toast('북마크에서 뺐습니다.');
    });
  });
  host.querySelectorAll('[data-unvote]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.toggleVote(btn.dataset.unvote);
      state.counters = store.counts();
      renderLibrary();
      toast('추천을 취소했습니다.');
    });
  });
  host.querySelectorAll('[data-remove-upload]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!window.confirm('이 스킬을 내 보관함에서 삭제할까요? (원본 GitHub 파일은 그대로입니다)')) return;
      store.removeUpload(btn.dataset.removeUpload);
      refreshLocalUploads();
      renderLibrary();
      toast('삭제했습니다.');
    });
  });
  host.querySelectorAll('[data-remove-post]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.deletePost(btn.dataset.removePost);
      renderLibrary();
      renderLounge();
      toast('글을 삭제했습니다.');
    });
  });
  host.querySelectorAll('[data-go-lounge]').forEach((btn) => {
    btn.addEventListener('click', () => emit('nav', 'lounge'));
  });
}

export function initLibrary() {
  const host = $('#view-library');
  if (!host || host.dataset.bound) return;
  host.dataset.bound = '1';

  $('#libraryTabs')?.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-lib]');
    if (!btn) return;
    state.library = btn.dataset.lib;
    host.querySelectorAll('#libraryTabs .type-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
    renderLibrary();
  });

  $('#exportLibrary')?.addEventListener('click', () => {
    const data = store.exportAll();
    downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), 'skillforge-library.json');
    toast('보관함을 JSON 으로 내보냈습니다.', 'ok');
  });

  $('#importLibrary')?.addEventListener('click', () => $('#importFile')?.click());
  $('#importFile')?.addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const counts = store.importAll(data);
      refreshLocalUploads();
      updateLibraryCount();
      renderLibrary();
      renderLounge();
      toast(`가져왔습니다 · 북마크 ${counts.bookmarks} · 글 ${counts.posts} · 등록 ${counts.uploads}`, 'ok');
    } catch (err) {
      toast(`가져오기 실패: ${err.message}`, 'bad');
    } finally {
      event.target.value = '';
    }
  });
}
