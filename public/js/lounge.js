/* 커뮤니티 라운지 — 요청·후기·팁 게시판 (localStorage) */

import { state } from './state.js';
import { store } from './store.js';
import { $, esc, timeAgo, toast, debounce } from './util.js';

const TYPES = {
  request: { label: '🙋 스킬 요청', cls: 'request' },
  review: { label: '⭐ 사용 후기', cls: 'review' },
  tip: { label: '💡 프롬프트 팁', cls: 'tip' },
};

const SEED = [
  {
    id: 'seed-1',
    type: 'request',
    title: '엑셀 표를 PPT 슬라이드로 옮겨주는 스킬 있나요?',
    body: '매주 실적 표를 엑셀에서 관리하는데, 보고용 PPT로 옮기는 작업이 반복됩니다. 표 서식은 유지하고 슬라이드마다 한 표씩 들어가면 좋겠어요. 비슷한 스킬 아시면 알려주세요.',
    author: '예시 · 기획자K',
    at: '2026-11-27T09:12:00+09:00',
    likes: 4,
    seed: true,
    comments: [
      { id: 'seed-1-c1', author: '예시 · 데이터D', text: 'xlsx 로 읽고 pptx 로 쓰는 스킬을 이어 붙이면 됩니다. 두 스킬 다 이 허브에 있어요.', at: '2026-11-27T11:40:00+09:00' },
    ],
  },
  {
    id: 'seed-2',
    type: 'review',
    title: 'frontend-design 스킬로 랜딩 페이지 톤이 확 달라졌습니다',
    body: '“템플릿처럼 보이지 않게” 하는 규칙이 구체적이라 좋았어요. 타이포그래피 스케일과 금지 패턴 목록만 읽어도 결과물이 달라집니다. 다만 브랜드 색이 정해져 있으면 먼저 알려주는 게 좋습니다.',
    author: '예시 · 프론트S',
    at: '2026-11-28T14:05:00+09:00',
    likes: 9,
    seed: true,
    comments: [],
  },
  {
    id: 'seed-3',
    type: 'tip',
    title: 'SKILL.md 는 “언제 쓰는지”를 첫 문장에 쓰면 잘 걸립니다',
    body: 'description 첫 문장을 “Use this skill when…” 형태로 쓰면 에이전트가 상황 판단을 잘합니다. 트리거 단어(파일 확장자, 요청 표현)를 뒤에 나열하는 것도 효과가 있었어요.',
    author: '예시 · 스킬장인',
    at: '2026-11-29T08:20:00+09:00',
    likes: 12,
    seed: true,
    comments: [],
  },
  {
    id: 'seed-4',
    type: 'request',
    title: '사내 문서 검색(노션·드라이브) 스킬 요청',
    body: '회의록과 기획서가 노션·드라이브에 흩어져 있습니다. 키워드로 찾아 인용까지 해 주는 스킬이 필요해요. OAuth 권한은 어떻게 두는 게 좋을까요?',
    author: '예시 · 운영J',
    at: '2026-11-30T10:44:00+09:00',
    likes: 3,
    seed: true,
    comments: [],
  },
  {
    id: 'seed-5',
    type: 'review',
    title: 'webapp-testing + agent-browser 조합 후기',
    body: '로컬 서버를 띄우고 Playwright로 클릭·스크린샷까지 확인하는 흐름이 안정적이었습니다. 콘솔 에러 수집을 테스트 조건에 넣어 두면 회귀를 빨리 잡습니다.',
    author: '예시 · QA_H',
    at: '2026-11-30T18:31:00+09:00',
    likes: 6,
    seed: true,
    comments: [],
  },
];

function materialize(post) {
  const exists = store.posts().some((p) => p.id === post.id);
  if (exists) return store.posts().find((p) => p.id === post.id);
  const copy = JSON.parse(JSON.stringify(post));
  copy.seed = true;
  store.addPost(copy);
  return copy;
}

function allPosts() {
  const user = store.posts();
  const ids = new Set(user.map((p) => p.id));
  const seeds = SEED.filter((s) => !ids.has(s.id));
  return [...user, ...seeds].sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0));
}

function visiblePosts() {
  const q = state.lounge.q.trim().toLowerCase();
  return allPosts().filter((post) => {
    if (state.lounge.type !== 'all' && post.type !== state.lounge.type) return false;
    if (!q) return true;
    const hay = [post.title, post.body, post.author, ...(post.comments || []).map((c) => c.text)].join(' ').toLowerCase();
    return hay.includes(q);
  });
}

function postHtml(post) {
  const type = TYPES[post.type] || TYPES.request;
  const comments = post.comments || [];
  return `
    <article class="post" data-post="${esc(post.id)}">
      <div class="post-head">
        <span class="post-type" data-type="${esc(type.cls)}">${type.label}</span>
        <h3 class="post-title">${esc(post.title)}</h3>
        ${post.seed ? '<span class="stamp">예시</span>' : ''}
      </div>
      <p class="post-body">${esc(post.body)}</p>
      <div class="post-meta">
        <span>${esc(post.author || '익명')}</span><span>·</span><span>${esc(timeAgo(post.at))}</span>
        <div class="post-actions">
          <button type="button" class="card-up${post.liked ? ' is-on' : ''}" data-like="${esc(post.id)}">👍 ${post.likes || 0}</button>
          <button type="button" class="card-up" data-toggle-comments="${esc(post.id)}">💬 ${comments.length}</button>
          ${post.seed ? '' : `<button type="button" class="card-up" data-delete="${esc(post.id)}">삭제</button>`}
        </div>
      </div>
      <div class="post-comments" data-comments="${esc(post.id)}" ${comments.length ? '' : 'hidden'}>
        ${comments
          .map(
            (c) => `<div class="comment"><span class="comment-who">${esc(c.author)}</span><span class="comment-text">${esc(c.text)}</span></div>`
          )
          .join('')}
        <form class="comment-form" data-comment-form="${esc(post.id)}">
          <input type="text" name="text" maxlength="300" placeholder="댓글 남기기" aria-label="댓글">
          <button type="submit" class="btn btn-tiny">등록</button>
        </form>
      </div>
    </article>
  `;
}

export function renderLounge() {
  const list = $('#loungeList');
  if (!list) return;
  const posts = visiblePosts();
  list.innerHTML = posts.length
    ? posts.map(postHtml).join('')
    : `<div class="empty"><p class="empty-emoji">💬</p><h3>아직 글이 없습니다</h3><p>첫 글을 남겨 보세요.</p></div>`;

  const filter = $('#loungeFilter');
  if (filter && !filter.children.length) {
    const counts = allPosts();
    const opts = [{ key: 'all', label: '전체' }, ...Object.entries(TYPES).map(([key, v]) => ({ key, label: v.label }))];
    filter.innerHTML = opts
      .map((o) => {
        const n = o.key === 'all' ? counts.length : counts.filter((p) => p.type === o.key).length;
        return `<button type="button" class="chip${state.lounge.type === o.key ? ' is-active' : ''}" data-ltype="${o.key}">${esc(o.label)} <span class="n">${n}</span></button>`;
      })
      .join('');
  }
}

export function initLounge() {
  const host = $('#view-lounge');
  if (!host || host.dataset.bound) return;
  host.dataset.bound = '1';

  $('#loungeType')?.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-type]');
    if (!btn) return;
    state.lounge.composeType = btn.dataset.type;
    host.querySelectorAll('#loungeType .type-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
  });

  $('#loungeForm')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const title = $('#loungeTitle').value.trim();
    const body = $('#loungeBody').value.trim();
    const author = $('#loungeAuthor').value.trim();
    if (title.length < 2 || body.length < 4) {
      toast('제목과 내용을 조금 더 적어 주세요.', 'bad');
      return;
    }
    store.addPost({
      id: `p-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: state.lounge.composeType,
      title,
      body,
      author: author || '익명',
      at: new Date().toISOString(),
      likes: 0,
      liked: false,
      comments: [],
    });
    $('#loungeTitle').value = '';
    $('#loungeBody').value = '';
    $('#loungeFilter').innerHTML = '';
    renderLounge();
    toast('글을 남겼습니다.', 'ok');
  });

  $('#loungeSearch')?.addEventListener(
    'input',
    debounce((event) => {
      state.lounge.q = event.target.value;
      renderLounge();
    }, 140)
  );

  $('#loungeFilter')?.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-ltype]');
    if (!chip) return;
    state.lounge.type = chip.dataset.ltype;
    host.querySelectorAll('#loungeFilter .chip').forEach((c) => c.classList.toggle('is-active', c === chip));
    renderLounge();
  });

  $('#loungeList')?.addEventListener('click', (event) => {
    const like = event.target.closest('[data-like]');
    if (like) {
      const post = materialize(SEED.find((s) => s.id === like.dataset.like) || store.posts().find((p) => p.id === like.dataset.like));
      if (!post) return;
      store.togglePostLike(post.id);
      renderLounge();
      return;
    }
    const toggle = event.target.closest('[data-toggle-comments]');
    if (toggle) {
      const box = host.querySelector(`[data-comments="${CSS.escape(toggle.dataset.toggleComments)}"]`);
      if (box) box.hidden = !box.hidden;
      return;
    }
    const del = event.target.closest('[data-delete]');
    if (del) {
      const post = store.posts().find((p) => p.id === del.dataset.delete);
      if (!post) return;
      if (window.confirm(`‘${post.title}’ 글을 삭제할까요?`)) {
        store.deletePost(post.id);
        $('#loungeFilter').innerHTML = '';
        renderLounge();
        toast('글을 삭제했습니다.');
      }
    }
  });

  $('#loungeList')?.addEventListener('submit', (event) => {
    const form = event.target.closest('[data-comment-form]');
    if (!form) return;
    event.preventDefault();
    const id = form.dataset.commentForm;
    const text = form.querySelector('input[name="text"]').value.trim();
    if (text.length < 2) {
      toast('댓글을 2자 이상 적어 주세요.', 'bad');
      return;
    }
    const seed = SEED.find((s) => s.id === id);
    if (seed) materialize(seed);
    store.addPostComment(id, { author: '나', text });
    renderLounge();
    toast('댓글을 남겼습니다.', 'ok');
  });
}
