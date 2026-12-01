/**
 * 카탈로그 조회·검색·필터·정렬 (스냅샷 기반).
 * 런타임 실시간 값은 호출부가 mergeLiveMeta 로 덮어쓴다.
 */

import snapshot from '../data/catalog.js';

export const CATEGORIES = [
  { key: 'all', label: '전체', emoji: '🧩' },
  { key: 'dev', label: '개발·코딩', emoji: '🛠️' },
  { key: 'browser', label: '브라우저·자동화', emoji: '🌐' },
  { key: 'design', label: '디자인·UI', emoji: '🎨' },
  { key: 'docs', label: '문서·오피스', emoji: '📄' },
  { key: 'workflow', label: '워크플로우', emoji: '🔁' },
  { key: 'marketing', label: '마케팅·리서치', emoji: '📣' },
  { key: 'curation', label: '큐레이션', emoji: '🗂️' },
];

export const AGENTS = ['Claude Code', 'Codex', 'Cursor', 'Gemini CLI', 'Windsurf'];

export const SORTS = [
  { key: 'recommended', label: '추천순' },
  { key: 'downloads', label: '다운로드순' },
  { key: 'stars', label: 'GitHub 스타순' },
  { key: 'recent', label: '최신 업데이트순' },
  { key: 'opinions', label: '의견 많은순' },
];

const CATEGORY_KEYS = new Set(CATEGORIES.map((c) => c.key));

export function getSnapshot() {
  return snapshot;
}

export function getCapturedAt() {
  return snapshot.capturedAt;
}

export function getRepos() {
  return snapshot.repos;
}

/** 목록 응답에는 무거운 본문을 넣지 않는다. */
export function toListItem(skill) {
  return {
    slugKey: skill.slugKey,
    slug: skill.slug,
    name: skill.name,
    ko: skill.ko,
    description: skill.description,
    summary: skill.summary,
    repo: skill.repo,
    repoUrl: skill.repoUrl,
    path: skill.path,
    file: skill.file,
    ref: skill.ref,
    blobUrl: skill.blobUrl,
    rawUrl: skill.rawUrl,
    issuesUrl: skill.issuesUrl,
    category: skill.category,
    tags: skill.tags,
    agents: skill.agents,
    type: skill.type,
    featured: skill.featured,
    license: skill.license,
    size: skill.size,
    lines: skill.lines,
    files: (skill.files || []).length,
    stars: skill.repoMeta?.stars ?? null,
    forks: skill.repoMeta?.forks ?? null,
    pushedAt: skill.repoMeta?.pushedAt ?? null,
    repoLicense: skill.repoMeta?.license ?? null,
    excerpt: (skill.body || '').replace(/^#.*$/m, '').trim().slice(0, 180),
  };
}

export function toDetail(skill) {
  return {
    ...toListItem(skill),
    body: skill.body,
    bodyTruncated: !!skill.bodyTruncated,
    frontmatter: skill.frontmatter,
    frontmatterRaw: skill.frontmatterRaw,
    compatibility: skill.compatibility,
    allowedTools: skill.allowedTools,
    metadata: skill.metadata,
    extraFields: skill.extraFields,
    problems: skill.problems || [],
    warnings: skill.warnings || [],
    fileList: skill.files || [],
  };
}

export function allSkills() {
  return snapshot.skills;
}

export function findByKey(slugKey) {
  return snapshot.skills.find((s) => s.slugKey === slugKey || s.slug === slugKey) || null;
}

export function getFacets() {
  const counts = {};
  for (const skill of snapshot.skills) counts[skill.category] = (counts[skill.category] || 0) + 1;
  return {
    categories: CATEGORIES.map((c) => ({ ...c, count: c.key === 'all' ? snapshot.skills.length : counts[c.key] || 0 })),
    agents: AGENTS,
    sorts: SORTS,
  };
}

export function getStats() {
  const skills = snapshot.skills;
  const repos = new Set(skills.map((s) => s.repo));
  const stars = Object.values(snapshot.repos).reduce((sum, r) => sum + (r.stars || 0), 0);
  return {
    skills: skills.filter((s) => s.type === 'skill').length,
    collections: skills.filter((s) => s.type === 'collection').length,
    total: skills.length,
    repos: repos.size,
    stars,
    files: skills.reduce((sum, s) => sum + (s.files?.length || 0), 0),
  };
}

export function normalizeQuery(params) {
  const q = (params.get('q') || '').trim().toLowerCase();
  const category = params.get('category') || 'all';
  const agent = params.get('agent') || 'all';
  const sort = params.get('sort') || 'recommended';
  return {
    q,
    category: CATEGORY_KEYS.has(category) ? category : 'all',
    agent: AGENTS.includes(agent) ? agent : 'all',
    sort: SORTS.some((s) => s.key === sort) ? sort : 'recommended',
  };
}

export function matches(skill, query) {
  if (query.category !== 'all' && skill.category !== query.category) return false;
  if (query.agent !== 'all' && !(skill.agents || []).includes(query.agent)) return false;
  if (!query.q) return true;
  const haystack = [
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
  return query.q.split(/\s+/).every((term) => haystack.includes(term));
}

/** 순수 정렬 — 추천·다운로드·의견 수는 클라이언트가 실제 집계값을 넘겨준다. */
export function sortSkills(list, sortKey, counters = {}) {
  const stats = (slugKey) => counters[slugKey] || { upvotes: 0, downloads: 0, comments: 0 };
  const arr = [...list];
  const byStars = (a, b) => (b.stars || 0) - (a.stars || 0);
  switch (sortKey) {
    case 'stars':
      arr.sort((a, b) => (b.stars || 0) - (a.stars || 0) || a.name.localeCompare(b.name));
      break;
    case 'recent':
      arr.sort((a, b) => new Date(b.pushedAt || 0) - new Date(a.pushedAt || 0) || byStars(a, b));
      break;
    case 'downloads':
      arr.sort((a, b) => {
        const diff = stats(b.slugKey).downloads - stats(a.slugKey).downloads;
        return diff || byStars(a, b);
      });
      break;
    case 'opinions':
      arr.sort((a, b) => {
        const diff = stats(b.slugKey).comments - stats(a.slugKey).comments;
        return diff || byStars(a, b);
      });
      break;
    default:
      arr.sort((a, b) => {
        const score = (s) =>
          (s.featured ? 1000 : 0) +
          stats(s.slugKey).upvotes * 40 +
          stats(s.slugKey).downloads * 6 +
          Math.log10((s.stars || 0) + 10) * 60;
        const diff = score(b) - score(a);
        return diff || byStars(a, b);
      });
  }
  return arr;
}

export function search({ q, category, agent, sort } = {}, counters = {}) {
  const list = snapshot.skills.filter((s) => matches(s, { q: (q || '').toLowerCase(), category: category || 'all', agent: agent || 'all' }));
  return sortSkills(list, sort || 'recommended', counters);
}

export { CATEGORY_KEYS };
