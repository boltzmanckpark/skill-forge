/* 서버 API 호출 래퍼 */

async function jsonRequest(url, options = {}) {
  const res = await fetch(url, {
    headers: { accept: 'application/json', ...(options.body ? { 'content-type': 'application/json' } : {}) },
    ...options,
  });
  let data = null;
  try {
    data = await res.json();
  } catch (err) {
    data = null;
  }
  if (!res.ok) {
    const message = (data && (data.error || data.message)) || `HTTP ${res.status}`;
    const error = new Error(message);
    error.status = res.status;
    error.data = data;
    throw error;
  }
  return data;
}

export async function fetchCatalog({ live = false } = {}) {
  return jsonRequest(`/api/skills${live ? '?live=1' : ''}`, { credentials: 'same-origin' });
}

export async function fetchSkillDetail(slugKey, { live = true } = {}) {
  return jsonRequest(`/api/skills?slug=${encodeURIComponent(slugKey)}${live ? '&live=1' : ''}`);
}

export async function importFromUrl(input) {
  return jsonRequest('/api/import', {
    method: 'POST',
    body: JSON.stringify({ url: input }),
  });
}

export async function validateMarkdown(raw) {
  return jsonRequest('/api/import', {
    method: 'POST',
    body: JSON.stringify({ raw, validateOnly: true }),
  });
}

export async function registerRaw({ raw, files, repo }) {
  return jsonRequest('/api/import', {
    method: 'POST',
    body: JSON.stringify({ raw, files, repo }),
  });
}

export async function fetchRepoFile({ owner, repo, path, ref }) {
  const params = new URLSearchParams({ mode: 'file', owner, repo, path });
  if (ref) params.set('ref', ref);
  return jsonRequest(`/api/readme?${params.toString()}`);
}

export async function fetchRepoTree({ owner, repo, path = '', ref }) {
  const params = new URLSearchParams({ mode: 'tree', owner, repo, path });
  if (ref) params.set('ref', ref);
  return jsonRequest(`/api/readme?${params.toString()}`);
}

export async function fetchRepoMeta({ owner, repo }) {
  const params = new URLSearchParams({ mode: 'repo', owner, repo });
  return jsonRequest(`/api/readme?${params.toString()}`);
}

export async function fetchIndex({ owner, repo }) {
  const params = new URLSearchParams({ mode: 'index', owner, repo });
  return jsonRequest(`/api/readme?${params.toString()}`);
}

async function blobRequest(url, options) {
  const res = await fetch(url, options);
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      message = data.error || message;
    } catch (err) {
      /* 응답이 JSON 이 아닐 수 있다 */
    }
    throw new Error(message);
  }
  return res.blob();
}

/** 카탈로그(스냅샷) 스킬의 .zip 번들 */
export function fetchZip(slugKey) {
  return blobRequest(`/api/zip?slug=${encodeURIComponent(slugKey)}`);
}

/** 카탈로그 스킬의 SKILL.md 원문 */
export function fetchSkillMarkdown(slugKey) {
  return blobRequest(`/api/zip?slug=${encodeURIComponent(slugKey)}&format=md`);
}

/** 사용자가 만들거나 가져온 스킬의 .zip 번들 */
export function buildZip(payload) {
  return blobRequest('/api/zip', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
}
