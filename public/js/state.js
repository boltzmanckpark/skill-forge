/* 앱 전역 상태 + 아주 얇은 이벤트 버스 */

export const state = {
  view: 'explore',
  ready: false,
  bootAt: Date.now(),

  catalog: [],
  facets: null,
  stats: null,
  repos: {},
  source: 'snapshot',
  capturedAt: null,
  liveAt: null,
  liveErrors: [],

  query: '',
  category: 'all',
  agent: 'all',
  sort: 'recommended',

  detailKey: null,
  detail: null,
  detailTab: 'skill',

  library: 'bookmarks',
  lounge: { type: 'all', q: '', composeType: 'request' },

  theme: 'dark',
};

const bus = new EventTarget();

export function emit(type, detail) {
  bus.dispatchEvent(new CustomEvent(type, { detail }));
}

export function on(type, handler) {
  bus.addEventListener(type, (event) => handler(event.detail));
}

/** 카운터: 이 브라우저에서 실제로 누른 값만 센다. */
export function countersFor(slugKey) {
  const store = state.counters || {};
  return store[slugKey] || { upvotes: 0, downloads: 0, comments: 0 };
}

export function opinionCount(slugKey) {
  const list = (state.comments || {})[slugKey] || [];
  return list.length;
}
