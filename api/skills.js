/**
 * GET /api/skills                         → 카탈로그 목록(스냅샷 + 선택적 실시간 보강)
 * GET /api/skills?live=1                  → GitHub 저장소 메타를 그때 조회해 병합
 * GET /api/skills?slug=docx               → 상세(SKILL.md 본문·frontmatter·파일 트리)
 * GET /api/skills?slug=docx&live=1        → 상세 + GitHub 원문 재조회
 */

import { sendJson, query, isoKst } from '../lib/http.js';
import {
  allSkills,
  findByKey,
  getFacets,
  getStats,
  getCapturedAt,
  getRepos,
  toListItem,
  toDetail,
  matches,
  sortSkills,
} from '../lib/catalog.js';
import { getRepoMeta, getRawFile, getRateState } from '../lib/github.js';
import { parseSkillMarkdown } from '../lib/frontmatter.js';

function mergeLiveMeta(items, liveRepos) {
  return items.map((skill) => {
    const live = liveRepos[skill.repo];
    if (!live) return skill;
    return {
      ...skill,
      repoMeta: {
        ...skill.repoMeta,
        stars: live.stars,
        forks: live.forks,
        license: live.license,
        pushedAt: live.pushedAt,
        description: live.description,
        archived: live.archived,
        openIssues: live.openIssues,
      },
      stars: live.stars,
      forks: live.forks,
      pushedAt: live.pushedAt,
    };
  });
}

async function refreshRepos(repos, budgetMs = 7000) {
  const started = Date.now();
  const out = {};
  const results = await Promise.allSettled(
    repos.map(async (full) => {
      const remaining = budgetMs - (Date.now() - started);
      if (remaining <= 500) throw new Error('시간 예산 초과');
      const meta = await getRepoMeta(full, { ttlMs: 10 * 60 * 1000 });
      return [full, meta];
    })
  );
  const errors = [];
  for (const [i, r] of results.entries()) {
    if (r.status === 'fulfilled') out[r.value[0]] = r.value[1];
    else errors.push({ repo: repos[i], error: String(r.reason?.message || r.reason).slice(0, 160) });
  }
  return { repos: out, errors };
}

export default async function handler(req, res) {
  const params = query(req);
  const slug = params.get('slug');
  const live = params.get('live') === '1';

  try {
    if (slug) {
      const skill = findByKey(slug);
      if (!skill) return sendJson(res, 404, { ok: false, error: '해당 스킬을 찾지 못했습니다.' });
      const detail = toDetail(skill);
      let source = 'snapshot';
      let liveMeta = null;
      let liveBody = null;
      let liveError = null;

      if (live && skill.type === 'skill') {
        try {
          const raw = await getRawFile(skill.repo, skill.ref, skill.file);
          const parsed = parseSkillMarkdown(raw.text);
          try {
            liveMeta = await getRepoMeta(skill.repo);
          } catch (metaErr) {
            liveMeta = null;
          }
          liveBody = {
            body: parsed.body,
            frontmatter: parsed.frontmatter,
            description: parsed.description,
            name: parsed.name,
            size: parsed.size,
            lines: parsed.lines,
            problems: parsed.problems,
          };
          source = parsed.valid ? 'live' : 'snapshot';
        } catch (err) {
          const metaErr = String(err.message || err).slice(0, 200);
          liveError = /403|429|rate limit/i.test(metaErr)
            ? 'GitHub API 한도로 원문 재조회를 건너뛰고 스냅샷을 표시합니다.'
            : metaErr;
        }
      }

      if (liveBody) {
        detail.body = liveBody.body;
        detail.bodyTruncated = false;
        detail.frontmatter = liveBody.frontmatter;
        detail.description = liveBody.description || detail.description;
        detail.size = liveBody.size;
        detail.lines = liveBody.lines;
        detail.problems = liveBody.problems;
      }
      if (liveMeta) {
        detail.stars = liveMeta.stars;
        detail.forks = liveMeta.forks;
        detail.pushedAt = liveMeta.pushedAt;
        detail.repoLicense = liveMeta.license;
      }

      return sendJson(res, 200, {
        ok: true,
        source,
        liveError,
        capturedAt: getCapturedAt(),
        generatedAt: isoKst(),
        skill: detail,
        rate: getRateState(),
      });
    }

    const items = allSkills().slice();
    let source = 'snapshot';
    let liveErrors = [];
    let liveAt = null;

    if (live) {
      const repos = [...new Set(items.map((s) => s.repo))];
      const result = await refreshRepos(repos);
      const merged = mergeLiveMeta(items, result.repos);
      items.length = 0;
      items.push(...merged);
      liveErrors = result.errors;
      const okCount = Object.keys(result.repos).length;
      source = okCount === repos.length ? 'live' : okCount > 0 ? 'hybrid' : 'snapshot';
      if (okCount > 0) liveAt = isoKst();
    }

    const q = (params.get('q') || '').trim();
    const category = params.get('category') || 'all';
    const agent = params.get('agent') || 'all';
    const sort = params.get('sort') || 'recommended';

    const filtered = items.filter((s) =>
      matches(s, { q: q.toLowerCase(), category, agent })
    );
    const sorted = sortSkills(filtered, sort, {});
    const list = sorted.map(toListItem);

    return sendJson(
      res,
      200,
      {
        ok: true,
        source,
        capturedAt: getCapturedAt(),
        liveAt,
        generatedAt: isoKst(),
        count: list.length,
        total: items.length,
        query: { q, category, agent, sort },
        skills: list,
        facets: getFacets(),
        stats: getStats(),
        repos: getRepos(),
        liveErrors,
        rate: getRateState(),
      },
      'public, s-maxage=60, stale-while-revalidate=600'
    );
  } catch (err) {
    return sendJson(res, 500, { ok: false, error: String(err.message || err) });
  }
}
