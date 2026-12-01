/**
 * GitHub 공개 API / raw.githubusercontent.com 접근 계층.
 *
 * · 토큰 없이 익명으로 호출한다(공개 저장소만 읽는다).
 *   환경변수 GITHUB_TOKEN 이 있으면 한도가 늘어난다(선택).
 * · 프로세스 메모리 캐시로 같은 인스턴스 안의 중복 호출을 줄인다.
 * · 한도 초과(403/429)는 예외로 던져 호출부가 스냅샷으로 폴백하게 한다.
 */

const UA = 'SkillForge/1.0 (+agent skill hub)';
const API = 'https://api.github.com';
const RAW = 'https://raw.githubusercontent.com';

const memory = new Map();
const rate = { remaining: null, limit: null, resetAt: null, lastStatus: null, lastAt: null };

function token() {
  return process.env.GITHUB_TOKEN || process.env.GITHUB_API_TOKEN || '';
}

function cacheGet(key) {
  const hit = memory.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expires) {
    memory.delete(key);
    return null;
  }
  return hit.value;
}

function cacheSet(key, value, ttlMs) {
  memory.set(key, { value, expires: Date.now() + ttlMs });
  if (memory.size > 300) {
    const oldest = [...memory.entries()].sort((a, b) => a[1].expires - b[1].expires)[0];
    if (oldest) memory.delete(oldest[0]);
  }
}

async function request(url, { raw = false, timeoutMs = 12000, accept } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = { 'user-agent': UA };
    if (accept) headers.accept = accept;
    if (!raw) headers.accept = headers.accept || 'application/vnd.github+json';
    if (token() && !raw) headers.authorization = `Bearer ${token()}`;
    const res = await fetch(url, { headers, signal: controller.signal, redirect: 'follow' });
    rate.lastStatus = res.status;
    rate.lastAt = new Date().toISOString();
    const remaining = res.headers.get('x-ratelimit-remaining');
    if (remaining !== null) {
      rate.remaining = Number(remaining);
      rate.limit = Number(res.headers.get('x-ratelimit-limit'));
      const reset = res.headers.get('x-ratelimit-reset');
      if (reset) rate.resetAt = new Date(Number(reset) * 1000).toISOString();
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const err = new Error(`GitHub ${res.status} ${res.statusText} ${text.slice(0, 140)}`);
      err.status = res.status;
      throw err;
    }
    return { res, body: raw ? await res.text() : await res.json() };
  } finally {
    clearTimeout(timer);
  }
}

export function getRateState() {
  return { ...rate, authenticated: Boolean(token()) };
}

/* ---------------------------------------------------------------- */
/* 입력 해석: URL / owner/repo / blob 링크 / raw 링크                  */
/* ---------------------------------------------------------------- */

const SKILL_FILE = 'SKILL.md';

export function parseTarget(input) {
  const text = String(input || '').trim();
  if (!text) return { error: '주소나 owner/repo 를 입력해 주세요.' };

  let ref = null;
  let path = '';
  let owner = '';
  let repo = '';

  if (/^https?:\/\//i.test(text)) {
    let url;
    try {
      url = new URL(text);
    } catch (err) {
      return { error: '올바른 URL 이 아닙니다.' };
    }
    const host = url.hostname.replace(/^www\./, '');
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    if (host === 'github.com') {
      if (parts.length < 2) return { error: 'GitHub 주소에 owner/repo 가 필요합니다.' };
      owner = parts[0];
      repo = parts[1].replace(/\.git$/, '');
      if (parts[2] === 'blob' || parts[2] === 'tree' || parts[2] === 'raw') {
        ref = parts[3] || null;
        path = parts.slice(4).join('/');
      } else if (parts[2]) {
        return { error: '저장소·파일(blob)·폴더(tree) 주소만 지원합니다.' };
      }
    } else if (host === 'raw.githubusercontent.com') {
      owner = parts[0] || '';
      repo = parts[1] || '';
      ref = parts[2] || null;
      path = parts.slice(3).join('/');
      if (!/\/SKILL\.md$/i.test(path) && path && !path.endsWith('/')) {
        path = path;
      }
    } else {
      return { error: 'github.com 또는 raw.githubusercontent.com 주소만 지원합니다.' };
    }
  } else {
    const cleaned = text.replace(/^github\.com\//i, '').replace(/^\/+/, '');
    const parts = cleaned.split('/').filter(Boolean);
    if (parts.length < 2) return { error: 'owner/repo 형식으로 입력해 주세요. (예: anthropics/skills/skills/docx)' };
    owner = parts[0];
    repo = parts[1].replace(/\.git$/, '');
    path = parts.slice(2).join('/');
  }

  if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
    return { error: 'owner/repo 이름이 올바르지 않습니다.' };
  }
  if (path.endsWith('.md') && !/SKILL\.md$/i.test(path)) {
    return { error: 'SKILL.md 파일만 가져올 수 있습니다.' };
  }
  if (/SKILL\.md$/i.test(path)) path = path.replace(/\/?SKILL\.md$/i, '');
  path = path.replace(/\/+$/, '');

  return { owner, repo, full: `${owner}/${repo}`, ref, path, file: SKILL_FILE };
}

/* ---------------------------------------------------------------- */
/* 조회                                                              */
/* ---------------------------------------------------------------- */

const LICENSE_NAMES = { mit: 'MIT', 'apache-2.0': 'Apache-2.0', 'bsd-3-clause': 'BSD-3-Clause', cc0: 'CC0-1.0' };

function normalizeRepoMeta(meta) {
  const spdx = meta.license?.spdx_id || null;
  return {
    full: meta.full_name,
    owner: meta.owner?.login || meta.full_name?.split('/')[0],
    name: meta.name,
    branch: meta.default_branch || 'main',
    stars: meta.stargazers_count ?? 0,
    forks: meta.forks_count ?? 0,
    watchers: meta.subscribers_count ?? null,
    openIssues: meta.open_issues_count ?? 0,
    license: meta.license ? LICENSE_NAMES[String(spdx).toLowerCase()] || spdx : '저장소 정책',
    licenseSpdx: spdx,
    description: meta.description || '',
    topics: meta.topics || [],
    homepage: meta.homepage || '',
    archived: !!meta.archived,
    pushedAt: meta.pushed_at,
    updatedAt: meta.updated_at,
    createdAt: meta.created_at,
    htmlUrl: meta.html_url || `https://github.com/${meta.full_name}`,
    avatarUrl: meta.owner?.avatar_url || '',
  };
}

export async function getRepoMeta(full, { ttlMs = 15 * 60 * 1000 } = {}) {
  const key = `repo:${full}`;
  const cached = cacheGet(key);
  if (cached) return { ...cached, cached: true };
  const { body } = await request(`${API}/repos/${full}`);
  const meta = normalizeRepoMeta(body);
  cacheSet(key, meta, ttlMs);
  return { ...meta, cached: false };
}

export async function getTree(full, branch, { ttlMs = 30 * 60 * 1000 } = {}) {
  const key = `tree:${full}@${branch}`;
  const cached = cacheGet(key);
  if (cached) return cached;
  const { body } = await request(`${API}/repos/${full}/git/trees/${branch}?recursive=1`);
  const files = (body.tree || [])
    .filter((n) => n.type === 'blob')
    .map((n) => ({ path: n.path, size: n.size || 0 }));
  cacheSet(key, files, ttlMs);
  return files;
}

export async function getRawFile(full, branch, path, { timeoutMs = 12000 } = {}) {
  const url = `${RAW}/${full}/${branch}/${encodeURI(path).replace(/#/g, '%23')}`;
  const key = `raw:${url}`;
  const cached = cacheGet(key);
  if (cached) return { text: cached, url, cached: true };
  const { body } = await request(url, { raw: true, timeoutMs });
  cacheSet(key, body, 10 * 60 * 1000);
  return { text: body, url, cached: false };
}

/** 저장소 루트에서 SKILL.md 를 찾는다(루트 → skills/* → 1단계 하위). */
export async function discoverSkillPaths(full, branch) {
  const files = await getTree(full, branch);
  const skillFiles = files.filter((f) => /(^|\/)SKILL\.md$/.test(f.path));
  const dirs = skillFiles.map((f) => f.path.replace(/\/?SKILL\.md$/, ''));
  return { files, dirs };
}

function fallbackMeta(full) {
  const [owner, name] = full.split('/');
  return {
    full,
    owner,
    name,
    branch: 'main',
    stars: null,
    forks: null,
    watchers: null,
    openIssues: 0,
    license: '확인 불가(API 한도)',
    licenseSpdx: null,
    description: '',
    topics: [],
    homepage: '',
    archived: false,
    pushedAt: null,
    updatedAt: null,
    createdAt: null,
    htmlUrl: `https://github.com/${full}`,
    avatarUrl: '',
    metaAvailable: false,
  };
}

/** 메타 조회가 한도로 실패해도 raw 파일 읽기는 계속할 수 있게 한다. */
export async function tryRepoMeta(full) {
  try {
    const meta = await getRepoMeta(full);
    return { meta: { ...meta, metaAvailable: true }, error: null };
  } catch (err) {
    return { meta: fallbackMeta(full), error: String(err.message || err).slice(0, 160) };
  }
}

export async function resolveSkillTarget(target, { maxTries = 6 } = {}) {
  const { meta } = await tryRepoMeta(target.full);
  const branch = target.ref || meta.branch; 
  let path = target.path;

  const list = [];
  if (!path) {
    let dirs = [];
    try {
      ({ dirs } = await discoverSkillPaths(target.full, branch));
    } catch (err) {
      return {
        error: '저장소 폴더 목록을 가져오지 못했습니다(GitHub API 한도). SKILL.md 가 있는 경로를 함께 지정해 주세요. 예: owner/repo/skills/스킬이름',
        meta,
        branch,
      };
    }
    list.push(...dirs.slice(0, 200));
    const root = dirs.find((d) => d === '') !== undefined;
    if (root) path = '';
    else if (list.length === 1) path = list[0];
    else if (list.length > 1) {
      return { needChoice: true, meta, branch, candidates: list, message: 'SKILL.md 가 여러 개입니다. 사용할 스킬 폴더를 고르세요.' };
    } else {
      return { error: '이 저장소에서 SKILL.md 를 찾지 못했습니다.', meta, branch };
    }
  }

  const tries = [path];
  if (path && !path.endsWith('SKILL.md')) tries.push(`${path}/SKILL.md`);
  const found = tries.find((p) => /SKILL\.md$/.test(p)) || `${path}/SKILL.md`;

  const { text } = await getRawFile(target.full, branch, found);
  const files = await getTree(target.full, branch).catch(() => []);
  const dir = path;
  const skillFiles = files
    .filter((f) => (dir ? f.path.startsWith(`${dir}/`) : true) && f.path.split('/').length <= dir.split('/').length + 3)
    .map((f) => ({ path: dir ? f.path.slice(dir.length + 1) : f.path, size: f.size }))
    .filter((f) => f.path && !f.path.startsWith('../'))
    .slice(0, 80);

  return {
    ok: true,
    meta,
    branch,
    path: dir,
    file: found,
    text,
    files: skillFiles,
    candidates: list.slice(0, 24),
  };
}

/** skills-index.json 같은 저장소 파일을 읽는다(404 는 null). */
export async function getRepoFileJson(full, path, branch) {
  const meta = await getRepoMeta(full);
  const ref = branch || meta.branch;
  try {
    const { text } = await getRawFile(full, ref, path);
    return { ok: true, ref, data: JSON.parse(text), text };
  } catch (err) {
    return { ok: false, ref, error: err.message };
  }
}

export const GITHUB_API = API;
export const GITHUB_RAW = RAW;
