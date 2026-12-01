/**
 * POST /api/import  { url | repo, path?, raw?, validateOnly? }
 *
 * 경로 A — GitHub 저장소·SKILL.md 주소를 받아 원문을 실시간으로 가져와 파싱·검증한다.
 *          저장소에 SKILL.md 가 여러 개면 candidates 를 돌려주고 사용자가 고른다.
 * 경로 B — 웹 에디터가 만든 SKILL.md 원문(raw)을 그대로 파싱·검증한다.
 */

import { sendJson, readJsonBody, query } from '../lib/http.js';
import { parseTarget, resolveSkillTarget, getRepoMeta } from '../lib/github.js';
import { parseSkillMarkdown } from '../lib/frontmatter.js';

const CATEGORY_RULES = [
  ['docs', /docx|pdf|xlsx|pptx|word|excel|powerpoint|document|문서|스프레드시트|슬라이드|office/i],
  ['browser', /browser|playwright|puppeteer|selenium|scrap|automation|브라우저|자동화|e2e|testing/i],
  ['design', /design|ui|ux|css|figma|typography|palette|theme|art|디자인|타이포|시각/i],
  ['marketing', /marketing|ads|seo|content|copy|research|글쓰기|마케팅|광고|리서치|카피/i],
  ['workflow', /plan|workflow|brainstorm|review|interview|process|계획|워크플로|기획|인터뷰/i],
  ['dev', /code|dev|react|next|api|mcp|git|test|refactor|db|sql|개발|코드/i],
];

function guessCategory(text) {
  for (const [key, re] of CATEGORY_RULES) if (re.test(text)) return key;
  return 'dev';
}

function normalizeTags(raw, limit = 6) {
  if (Array.isArray(raw)) return raw.map((t) => String(t).trim()).filter(Boolean).slice(0, limit);
  if (typeof raw === 'string') return raw.split(/[,\s]+/).map((t) => t.trim()).filter(Boolean).slice(0, limit);
  return [];
}

function slugify(value, fallback = 'skill') {
  const base = String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return base || fallback;
}

function buildSkill({ parsed, meta, branch, path, file, text, files, source }) {
  const slug = slugify(parsed.name || (path ? path.split('/').pop() : meta.name), 'skill');
  const repoFull = meta.full;
  const categoriesText = [parsed.name, parsed.description, (parsed.frontmatter.tags || []), path].flat().join(' ');
  return {
    slugKey: `import-${repoFull.replace('/', '-')}-${slug}`,
    slug,
    name: parsed.name || slug,
    ko: parsed.name || slug,
    description: parsed.description,
    summary: parsed.description.slice(0, 140),
    repo: repoFull,
    repoUrl: meta.htmlUrl,
    ref: branch,
    path: path || '',
    file,
    rawUrl: `https://raw.githubusercontent.com/${repoFull}/${branch}/${file}`,
    blobUrl: `${meta.htmlUrl}/blob/${branch}/${file}`,
    issuesUrl: `${meta.htmlUrl}/issues`,
    category: guessCategory(categoriesText),
    tags: normalizeTags(parsed.frontmatter.tags || parsed.frontmatter.keywords || []).length
      ? normalizeTags(parsed.frontmatter.tags || parsed.frontmatter.keywords || [])
      : [slug],
    agents: Array.isArray(parsed.compatibility)
      ? parsed.compatibility.map(String)
      : ['Claude Code', 'Codex', 'Cursor', 'Gemini CLI', 'Windsurf'],
    type: 'skill',
    featured: false,
    license: parsed.license || meta.license,
    frontmatter: parsed.frontmatter,
    frontmatterRaw: parsed.rawFrontmatter,
    compatibility: parsed.compatibility,
    allowedTools: parsed.allowedTools,
    metadata: parsed.metadata,
    extraFields: parsed.extraFields.map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : String(v)]),
    problems: parsed.problems,
    warnings: parsed.warnings,
    size: parsed.size,
    lines: parsed.lines,
    body: parsed.body,
    bodyTruncated: false,
    files,
    fileList: files,
    stars: meta.stars,
    forks: meta.forks,
    repoLicense: meta.license,
    pushedAt: meta.pushedAt,
    excerpt: parsed.body.replace(/^#.*$/m, '').trim().slice(0, 180),
    source,
    importedAt: new Date().toISOString(),
    text,
  };
}

async function importFromTarget(input) {
  const target = parseTarget(input);
  if (target.error) return { ok: false, status: 400, error: target.error };

  const resolved = await resolveSkillTarget(target);
  if (resolved.error) return { ok: false, status: 404, error: resolved.error, meta: resolved.meta };
  if (resolved.needChoice) {
    return {
      ok: true,
      needChoice: true,
      message: resolved.message,
      repo: resolved.meta.full,
      branch: resolved.branch,
      candidates: resolved.candidates,
      meta: resolved.meta,
      input: String(input),
    };
  }

  const parsed = parseSkillMarkdown(resolved.text);
  const skill = buildSkill({
    parsed,
    meta: resolved.meta,
    branch: resolved.branch,
    path: resolved.path,
    file: resolved.file,
    text: resolved.text,
    files: resolved.files,
    source: 'github-import',
  });

  return {
    ok: true,
    valid: parsed.valid,
    problems: parsed.problems,
    warnings: parsed.warnings,
    skill,
    meta: resolved.meta,
    candidates: resolved.candidates || [],
    fetchedAt: new Date().toISOString(),
  };
}

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const params = query(req);
      const input = params.get('url') || params.get('repo');
      if (!input) return sendJson(res, 400, { ok: false, error: 'url 또는 repo 파라미터가 필요합니다.' });
      const result = await importFromTarget(input);
      return sendJson(res, result.ok ? 200 : result.status || 400, result);
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return sendJson(res, 405, { ok: false, error: 'GET/POST 만 지원합니다.' });
    }

    const body = await readJsonBody(req);

    if (typeof body.raw === 'string' && body.raw.trim()) {
      const parsed = parseSkillMarkdown(body.raw);
      const result = {
        ok: true,
        mode: 'validate',
        valid: parsed.valid,
        problems: parsed.problems,
        warnings: parsed.warnings,
        name: parsed.name,
        description: parsed.description,
        slug: slugify(parsed.name || 'skill'),
        size: parsed.size,
        lines: parsed.lines,
        fields: Object.keys(parsed.frontmatter || {}),
        license: parsed.license,
        compatibility: parsed.compatibility,
        suggestedCategory: guessCategory([parsed.name, parsed.description].join(' ')),
      };
      if (body.validateOnly) return sendJson(res, 200, result);

      const meta = {
        full: body.repo || 'local/draft',
        name: (body.repo || 'local/draft').split('/')[1] || 'draft',
        htmlUrl: body.repo ? `https://github.com/${body.repo}` : '',
        branch: 'main',
        stars: null,
        forks: null,
        license: parsed.license || '미지정',
        pushedAt: new Date().toISOString(),
      };
      const files = Array.isArray(body.files)
        ? body.files.map((f) => ({ path: String(f.path || 'SKILL.md'), size: Buffer.byteLength(String(f.content || '')) }))
        : [{ path: 'SKILL.md', size: parsed.size }];
      const skill = buildSkill({
        parsed,
        meta,
        branch: 'main',
        path: body.path || `skills/${slugify(parsed.name)}`,
        file: 'SKILL.md',
        text: body.raw,
        files,
        source: 'editor',
      });
      return sendJson(res, 200, { ...result, skill });
    }

    const input = body.url || body.repo || body.target;
    if (!input) return sendJson(res, 400, { ok: false, error: 'url·repo·raw 중 하나는 있어야 합니다.' });
    const result = await importFromTarget(input);
    if (!result.ok) return sendJson(res, result.status || 400, result);
    if (body.path && !result.needChoice) result.skill.path = body.path;
    return sendJson(res, 200, result);
  } catch (err) {
    const status = err.status === 403 || err.status === 429 ? 429 : 502;
    return sendJson(res, status, {
      ok: false,
      error:
        status === 429
          ? 'GitHub API 한도에 걸렸습니다. 잠시 뒤 다시 시도해 주세요(익명 호출은 시간당 60회).'
          : String(err.message || err),
    });
  }
}
