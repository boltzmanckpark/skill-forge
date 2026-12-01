/**
 * localStorage 저장소 — 브라우저에만 남는 사용자 데이터.
 * 서버에는 아무것도 저장되지 않는다(정적 허브 + 무상태 API).
 */

const NS = 'skillforge:v1:';

const KEYS = {
  bookmarks: `${NS}bookmarks`,
  votes: `${NS}votes`,
  downloads: `${NS}downloads`,
  comments: `${NS}comments`,
  posts: `${NS}posts`,
  uploads: `${NS}uploads`,
  theme: `${NS}theme`,
  targetRepo: `${NS}target-repo`,
  seedVersion: `${NS}seed-version`,
};

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch (err) {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (err) {
    return false;
  }
}

export const store = {
  KEYS,

  bookmarks: () => read(KEYS.bookmarks, []),
  setBookmarks: (list) => write(KEYS.bookmarks, list),
  isBookmarked(key) {
    return this.bookmarks().includes(key);
  },
  toggleBookmark(key) {
    const list = this.bookmarks();
    const idx = list.indexOf(key);
    if (idx >= 0) list.splice(idx, 1);
    else list.unshift(key);
    this.setBookmarks(list);
    return idx < 0;
  },

  votes: () => read(KEYS.votes, {}),
  isVoted(key) {
    return Boolean(this.votes()[key]);
  },
  toggleVote(key) {
    const votes = this.votes();
    const next = !votes[key];
    if (next) votes[key] = Date.now();
    else delete votes[key];
    write(KEYS.votes, votes);
    return next;
  },

  downloads: () => read(KEYS.downloads, {}),
  addDownload(key) {
    const counts = this.downloads();
    counts[key] = (counts[key] || 0) + 1;
    write(KEYS.downloads, counts);
    return counts[key];
  },

  comments: () => read(KEYS.comments, {}),
  commentsFor: (key) => read(KEYS.comments, {})[key] || [],
  addComment(key, { author, text, rating }) {
    const all = this.comments();
    const list = all[key] || [];
    list.unshift({
      id: `c-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      author: (author || '').trim() || '익명',
      text: String(text || '').trim(),
      rating: Number(rating) || 0,
      at: new Date().toISOString(),
      likes: 0,
      liked: false,
    });
    all[key] = list;
    write(KEYS.comments, all);
    return list;
  },
  toggleCommentLike(key, id) {
    const all = this.comments();
    const list = all[key] || [];
    const target = list.find((c) => c.id === id);
    if (!target) return null;
    target.liked = !target.liked;
    target.likes = Math.max(0, (target.likes || 0) + (target.liked ? 1 : -1));
    all[key] = list;
    write(KEYS.comments, all);
    return target;
  },

  posts: () => read(KEYS.posts, []),
  setPosts: (list) => write(KEYS.posts, list),
  addPost(post) {
    const list = this.posts();
    list.unshift(post);
    this.setPosts(list);
    return list;
  },
  addPostComment(postId, { author, text }) {
    const list = this.posts();
    const post = list.find((p) => p.id === postId);
    if (!post) return null;
    post.comments = post.comments || [];
    post.comments.push({
      id: `pc-${Date.now()}`,
      author: (author || '').trim() || '익명',
      text: String(text || '').trim(),
      at: new Date().toISOString(),
    });
    this.setPosts(list);
    return post;
  },
  togglePostLike(postId) {
    const list = this.posts();
    const post = list.find((p) => p.id === postId);
    if (!post) return null;
    post.liked = !post.liked;
    post.likes = Math.max(0, (post.likes || 0) + (post.liked ? 1 : -1));
    this.setPosts(list);
    return post;
  },
  deletePost(postId) {
    this.setPosts(this.posts().filter((p) => p.id !== postId));
  },

  uploads: () => read(KEYS.uploads, []),
  addUpload(skill) {
    const list = this.uploads().filter((s) => s.slugKey !== skill.slugKey);
    list.unshift(skill);
    write(KEYS.uploads, list);
    return list;
  },
  removeUpload(key) {
    write(KEYS.uploads, this.uploads().filter((s) => s.slugKey !== key));
  },

  theme: () => read(KEYS.theme, null),
  setTheme: (theme) => write(KEYS.theme, theme),

  targetRepo: () => read(KEYS.targetRepo, ''),
  setTargetRepo: (value) => write(KEYS.targetRepo, value),

  /** 보관함 전체를 JSON 으로 내보낸다. */
  exportAll() {
    return {
      app: 'SkillForge',
      version: 1,
      exportedAt: new Date().toISOString(),
      bookmarks: this.bookmarks(),
      votes: this.votes(),
      downloads: this.downloads(),
      comments: this.comments(),
      posts: this.posts(),
      uploads: this.uploads(),
    };
  },

  importAll(data) {
    if (!data || typeof data !== 'object') throw new Error('JSON 형식이 아닙니다.');
    const count = { bookmarks: 0, posts: 0, uploads: 0, comments: 0 };
    if (Array.isArray(data.bookmarks)) {
      const merged = [...new Set([...this.bookmarks(), ...data.bookmarks.filter((k) => typeof k === 'string')])];
      write(KEYS.bookmarks, merged);
      count.bookmarks = merged.length;
    }
    if (data.votes && typeof data.votes === 'object') {
      write(KEYS.votes, { ...this.votes(), ...data.votes });
    }
    if (data.downloads && typeof data.downloads === 'object') {
      write(KEYS.downloads, { ...this.downloads(), ...data.downloads });
    }
    if (data.comments && typeof data.comments === 'object') {
      write(KEYS.comments, { ...this.comments(), ...data.comments });
      count.comments = Object.keys(data.comments).length;
    }
    if (Array.isArray(data.posts)) {
      const ids = new Set(this.posts().map((p) => p.id));
      const merged = [...this.posts(), ...data.posts.filter((p) => p && p.id && !ids.has(p.id))];
      this.setPosts(merged);
      count.posts = merged.length;
    }
    if (Array.isArray(data.uploads)) {
      const keys = new Set(this.uploads().map((s) => s.slugKey));
      const merged = [...this.uploads(), ...data.uploads.filter((s) => s && s.slugKey && !keys.has(s.slugKey))];
      write(KEYS.uploads, merged);
      count.uploads = merged.length;
    }
    return count;
  },

  counts() {
    const votes = this.votes();
    const downloads = this.downloads();
    const comments = this.comments();
    const out = {};
    for (const key of new Set([...Object.keys(votes), ...Object.keys(downloads), ...Object.keys(comments)])) {
      out[key] = {
        upvotes: votes[key] ? 1 : 0,
        downloads: downloads[key] || 0,
        comments: (comments[key] || []).length,
      };
    }
    return out;
  },
};
