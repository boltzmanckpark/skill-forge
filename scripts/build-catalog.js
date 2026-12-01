/**
 * 카탈로그 스냅샷 생성기 — node scripts/build-catalog.js
 *
 * · 실제 GitHub 공개 저장소의 repo 메타(스타·포크·라이선스·최근 푸시)와
 *   raw.githubusercontent.com 의 SKILL.md 원문을 받아 data/catalog.js 로 굽는다.
 * · 런타임(서버리스)은 이 스냅샷을 폴백으로 쓰고, 가능하면 그때그때 다시 조회한다.
 * · 네트워크 응답은 .catalog-cache/ 에 저장해 재실행 시 GitHub API 한도를 아낀다.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSkillMarkdown } from '../lib/frontmatter.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, '.catalog-cache');
const UA = 'SkillForge-Catalog/1.0 (+https://github.com/boltzmanckpark)';

const STANDARD_AGENTS = ['Claude Code', 'Codex', 'Cursor', 'Gemini CLI', 'Windsurf'];

/* ------------------------------------------------------------------ */
/* 초기 카탈로그 — 모두 실제 공개 저장소·실제 경로                       */
/* ------------------------------------------------------------------ */

const ENTRIES = [
  // ── anthropics/skills (Anthropic 공식 스킬) ──
  { repo: 'anthropics/skills', path: 'skills/docx', ko: 'Word 문서 생성·편집', category: 'docs', featured: true,
    tags: ['word', 'docx', '문서', '오피스'],
    summary: 'Word(.docx) 만들기·읽기·고치기를 XML 구조와 docx-js 함정까지 짚어 준다.' },
  { repo: 'anthropics/skills', path: 'skills/pdf', ko: 'PDF 추출·병합·작성', category: 'docs', featured: true,
    tags: ['pdf', '문서', '추출', '양식'],
    summary: 'PDF 텍스트·표 추출, 병합·분할, 양식 채우기, 새 PDF 작성까지 다룬다.' },
  { repo: 'anthropics/skills', path: 'skills/xlsx', ko: '엑셀 데이터 분석', category: 'docs',
    tags: ['excel', 'xlsx', '스프레드시트', '데이터'],
    summary: '수식·서식·피벗을 살린 엑셀 파일을 읽고 쓰고 분석한다.' },
  { repo: 'anthropics/skills', path: 'skills/pptx', ko: '프레젠테이션 제작', category: 'docs',
    tags: ['powerpoint', 'pptx', '슬라이드'],
    summary: '템플릿 레이아웃을 지키며 발표자료를 만들고 고친다.' },
  { repo: 'anthropics/skills', path: 'skills/doc-coauthoring', ko: '문서 공동 집필', category: 'docs',
    tags: ['글쓰기', '초안', '편집'],
    summary: '초안부터 퇴고까지 단계별로 함께 쓰는 문서 작성 워크플로.' },
  { repo: 'anthropics/skills', path: 'skills/frontend-design', ko: '프론트엔드 디자인', category: 'design', featured: true,
    tags: ['ui', '디자인', '타이포그래피', '랜딩'],
    summary: '템플릿처럼 보이지 않는 화면을 위한 타이포그래피·팔레트·레이아웃 원칙.' },
  { repo: 'anthropics/skills', path: 'skills/canvas-design', ko: '포스터·도형 디자인', category: 'design',
    tags: ['포스터', 'ai 이미지', '비주얼'],
    summary: '설명을 시각 철학으로 옮겨 포스터·도표 같은 정적 이미지를 설계한다.' },
  { repo: 'anthropics/skills', path: 'skills/algorithmic-art', ko: '제너러티브 아트', category: 'design',
    tags: ['p5.js', '아트', '창작'],
    summary: 'p5.js 로 시드가 있는 제너러티브 아트를 만들고 탐색한다.' },
  { repo: 'anthropics/skills', path: 'skills/theme-factory', ko: '테마·팔레트 공장', category: 'design',
    tags: ['테마', '색상', '슬라이드'],
    summary: '문서·슬라이드에 일관된 색·서체 테마를 입힌다.' },
  { repo: 'anthropics/skills', path: 'skills/brand-guidelines', ko: '브랜드 가이드 적용', category: 'design',
    tags: ['브랜드', '가이드', '일관성'],
    summary: '브랜드 규칙을 문서·자료에 일관되게 적용한다.' },
  { repo: 'anthropics/skills', path: 'skills/mcp-builder', ko: 'MCP 서버 만들기', category: 'dev', featured: true,
    tags: ['mcp', '서버', '도구 설계'],
    summary: 'LLM이 쓰는 MCP 서버를 도구 설계·평가까지 포함해 제작한다.' },
  { repo: 'anthropics/skills', path: 'skills/webapp-testing', ko: '웹앱 자동 테스트', category: 'browser', featured: true,
    tags: ['playwright', '테스트', '자동화'],
    summary: 'Playwright 로 웹앱을 띄우고 클릭·스크린샷·콘솔 오류까지 검증한다.' },
  { repo: 'anthropics/skills', path: 'skills/skill-creator', ko: '스킬 제작 가이드', category: 'workflow', featured: true,
    tags: ['메타', '스킬 작성', '표준'],
    summary: '새 SKILL.md 를 설계·작성·평가하는 메타 스킬. 허브 등록 전 필독.' },
  { repo: 'anthropics/skills', path: 'skills/internal-comms', ko: '사내 커뮤니케이션', category: 'marketing',
    tags: ['공지', '보고', '커뮤니케이션'],
    summary: '사내 공지·상태 보고·리더십 업데이트 문안을 정리한다.' },
  { repo: 'anthropics/skills', path: 'skills/slack-gif-creator', ko: '슬랙 GIF 만들기', category: 'marketing',
    tags: ['slack', 'gif', '콘텐츠'],
    summary: '슬랙 규격에 맞는 움직이는 GIF 를 코드로 만든다.' },
  { repo: 'anthropics/skills', path: 'skills/web-artifacts-builder', ko: '웹 아티팩트 제작', category: 'dev',
    tags: ['html', '아티팩트', '프로토타입'],
    summary: '단일 HTML 아티팩트를 빠르게 만들어 공유한다.' },

  // ── vercel-labs ──
  { repo: 'vercel-labs/agent-skills', path: 'skills/web-design-guidelines', ko: '웹 인터페이스 가이드라인 리뷰', category: 'design', featured: true,
    tags: ['접근성', 'ux', '리뷰', '가이드라인'],
    summary: 'Web Interface Guidelines 기준으로 UI 코드를 file:line 으로 지적한다.' },
  { repo: 'vercel-labs/agent-skills', path: 'skills/react-best-practices', ko: 'React 모범 사례', category: 'dev',
    tags: ['react', 'next.js', '성능'],
    summary: 'React·Next.js 코드의 성능·구조 규칙을 점검하고 고친다.' },
  { repo: 'vercel-labs/agent-skills', path: 'skills/deploy-to-vercel', ko: 'Vercel 배포 자동화', category: 'dev',
    tags: ['vercel', '배포', 'ci'],
    summary: '프로젝트를 Vercel 에 배포하고 도메인·환경변수를 정리한다.' },
  { repo: 'vercel-labs/agent-skills', path: 'skills/writing-guidelines', ko: '기술 글쓰기 가이드', category: 'marketing',
    tags: ['글쓰기', '문서', '톤'],
    summary: '간결하고 과장 없는 기술 문안을 쓰는 규칙 모음.' },

  // ── vercel-labs/agent-browser ──
  { repo: 'vercel-labs/agent-browser', path: 'skills/agent-browser', ko: '에이전트 브라우저', category: 'browser', featured: true,
    tags: ['브라우저', '자동화', 'cli'],
    summary: '에이전트가 브라우저를 직접 몰고 페이지를 읽고 조작하는 CLI 스킬.' },

  // ── obra/superpowers ──
  { repo: 'obra/superpowers', path: 'skills/brainstorming', ko: '브레인스토밍', category: 'workflow', featured: true,
    tags: ['기획', '질문', '설계'],
    summary: '무엇을 만들지 정하기 전에 원하는 것을 캐묻는 대화 절차.' },
  { repo: 'obra/superpowers', path: 'skills/writing-plans', ko: '계획 문서 쓰기', category: 'workflow',
    tags: ['계획', '문서', '작업분해'],
    summary: '큰 일을 검증 가능한 작업 단위 계획서로 쪼갠다.' },
  { repo: 'obra/superpowers', path: 'skills/test-driven-development', ko: '테스트 주도 개발', category: 'dev',
    tags: ['tdd', '테스트', '리팩터링'],
    summary: '실패하는 테스트 → 최소 구현 → 리팩터링 순서를 강제한다.' },
  { repo: 'obra/superpowers', path: 'skills/systematic-debugging', ko: '체계적 디버깅', category: 'dev',
    tags: ['디버깅', '원인분석', '재현'],
    summary: '증상 재현부터 근본 원인 확인까지 추측 없이 좁혀 간다.' },
  { repo: 'obra/superpowers', path: 'skills/verification-before-completion', ko: '완료 전 검증', category: 'workflow',
    tags: ['검증', 'qa', '체크리스트'],
    summary: '"됐다"고 말하기 전에 실제로 돌려 확인하는 절차.' },

  // ── mattpocock/skills ──
  { repo: 'mattpocock/skills', path: 'skills/productivity/grill-me', ko: 'Grill Me (집요한 인터뷰)', category: 'workflow', featured: true,
    tags: ['인터뷰', '기획', '압박질문'],
    summary: '계획·설계를 집요하게 캐묻는 인터뷰로 허점을 드러낸다.' },
  { repo: 'mattpocock/skills', path: 'skills/productivity/grilling', ko: 'Grilling (질문 엔진)', category: 'workflow',
    tags: ['인터뷰', '질문', '설계'],
    summary: 'grill-me 가 실제로 부르는 질문 절차 본체.' },
  { repo: 'mattpocock/skills', path: 'skills/engineering/code-review', ko: '코드 리뷰', category: 'dev',
    tags: ['리뷰', 'pr', '품질'],
    summary: '변경분을 읽고 위험·누락·단순화 지점을 리뷰한다.' },
  { repo: 'mattpocock/skills', path: 'skills/engineering/tdd', ko: 'TDD (mattpocock 판)', category: 'dev',
    tags: ['tdd', '테스트', '설계'],
    summary: '테스트를 설계 도구로 쓰는 실전 TDD 절차.' },

  // ── ComposioHQ/awesome-claude-skills ──
  { repo: 'ComposioHQ/awesome-claude-skills', path: 'artifacts-builder', ko: '아티팩트 빌더', category: 'dev',
    tags: ['html', '컴포넌트', '프로토타입'],
    summary: '여러 파일 아티팩트를 하나의 공유 가능한 HTML 로 묶는다.' },
  { repo: 'ComposioHQ/awesome-claude-skills', path: 'changelog-generator', ko: '체인지로그 생성', category: 'dev',
    tags: ['릴리즈', 'changelog', 'git'],
    summary: '커밋·PR 기록에서 사람이 읽는 릴리즈 노트를 만든다.' },
  { repo: 'ComposioHQ/awesome-claude-skills', path: 'competitive-ads-extractor', ko: '경쟁사 광고 수집', category: 'marketing',
    tags: ['광고', '리서치', '경쟁사'],
    summary: '경쟁사 광고 라이브러리에서 소재를 모아 패턴을 정리한다.' },
];

/** SKILL.md 가 없는 큐레이션 저장소는 별도 항목으로 넣는다(README 원문 기반). */
const COLLECTIONS = [
  {
    repo: 'VoltAgent/awesome-agent-skills',
    slug: 'voltagent-awesome-agent-skills',
    ko: 'VoltAgent 에이전트 스킬 모음',
    category: 'curation',
    tags: ['큐레이션', '목록', 'awesome'],
    summary: '에이전트 스킬을 주제별로 모아 둔 대형 큐레이션 목록. 새 스킬을 찾을 때 출발점.',
  },
  {
    repo: 'ComposioHQ/awesome-claude-skills',
    slug: 'composio-awesome-claude-skills',
    ko: 'Composio 스킬 모음',
    category: 'curation',
    tags: ['큐레이션', '목록', 'awesome'],
    summary: '800개가 넘는 SKILL.md 를 저장소 하나에 모아 둔 큐레이션. 검색으로 골라 쓰기 좋다.',
  },
];

/* ------------------------------------------------------------------ */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cachedJson(name, url) {
  fs.mkdirSync(CACHE, { recursive: true });
  const file = path.join(CACHE, `${name}.json`);
  if (fs.existsSync(file)) {
    const age = Date.now() - fs.statSync(file).mtimeMs;
    if (age < 6 * 60 * 60 * 1000) return JSON.parse(fs.readFileSync(file, 'utf8'));
  }
  const res = await fetch(url, {
    headers: { 'user-agent': UA, accept: 'application/vnd.github+json' },
  });
  if (!res.ok) {
    const body = await res.text();
    if (fs.existsSync(file)) {
      console.warn(`  · ${name}: HTTP ${res.status} → 기존 캐시 사용`);
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    }
    throw new Error(`${url} → HTTP ${res.status} ${body.slice(0, 120)}`);
  }
  const json = await res.json();
  fs.writeFileSync(file, JSON.stringify(json));
  return json;
}

async function rawText(url) {
  const res = await fetch(url, { headers: { 'user-agent': UA } });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.text();
}

const LICENSE_NAMES = {
  mit: 'MIT',
  'apache-2.0': 'Apache-2.0',
  'bsd-3-clause': 'BSD-3-Clause',
  cc0: 'CC0-1.0',
  other: '기타',
  'no-license': '라이선스 없음',
};

async function main() {
  const repos = [...new Set([...ENTRIES.map((e) => e.repo), ...COLLECTIONS.map((c) => c.repo)])];
  const repoMeta = {};
  const repoTree = {};

  console.log(`저장소 ${repos.length}곳 메타·파일 트리 조회`);
  for (const full of repos) {
    const name = full.replace('/', '__');
    try {
      const meta = await cachedJson(`repo-${name}`, `https://api.github.com/repos/${full}`);
      const branch = meta.default_branch || 'main';
      let tree = { tree: [] };
      try {
        tree = await cachedJson(`tree-${name}`, `https://api.github.com/repos/${full}/git/trees/${branch}?recursive=1`);
      } catch (treeErr) {
        console.warn(`  · ${full} 파일 트리 없음(메타만 사용): ${treeErr.message.slice(0, 80)}`);
      }
      repoMeta[full] = {
        full,
        owner: meta.owner.login,
        name: meta.name,
        branch,
        stars: meta.stargazers_count,
        forks: meta.forks_count,
        license: meta.license ? LICENSE_NAMES[meta.license.spdx_id?.toLowerCase()] || meta.license.spdx_id : '저장소 정책',
        licenseSpdx: meta.license?.spdx_id || null,
        description: meta.description || '',
        topics: meta.topics || [],
        homepage: meta.homepage || '',
        openIssues: meta.open_issues_count,
        pushedAt: meta.pushed_at,
        updatedAt: meta.updated_at,
        createdAt: meta.created_at,
        htmlUrl: meta.html_url,
        archived: !!meta.archived,
        files: (tree.tree || []).length,
      };
      repoTree[full] = tree;
      console.log(`  ✓ ${full} ★${meta.stargazers_count} · ${(tree.tree || []).length} files`);
    } catch (err) {
      console.warn(`  ✗ ${full}: ${err.message}`);
    }
    await sleep(250);
  }

  const skills = [];
  for (const [index, entry] of ENTRIES.entries()) {
    const repo = repoMeta[entry.repo];
    if (!repo) {
      console.warn(`  ! ${entry.repo}/${entry.path} 저장소 메타 없음 → 건너뜀`);
      continue;
    }
    const filePath = `${entry.path}/SKILL.md`;
    const rawUrl = `https://raw.githubusercontent.com/${entry.repo}/${repo.branch}/${filePath}`;
    let text = '';
    try {
      text = await rawText(rawUrl);
    } catch (err) {
      console.warn(`  ! ${rawUrl}: ${err.message}`);
      continue;
    }
    const parsed = parseSkillMarkdown(text);
    const slug = parsed.name || entry.path.split('/').pop();

    const tree = repoTree[entry.repo];
    const files = ((tree && tree.tree) || [])
      .filter((n) => n.type === 'blob' && (n.path === entry.path || n.path.startsWith(`${entry.path}/`)))
      .map((n) => ({
        path: n.path.slice(entry.path.length + 1) || n.path.split('/').pop(),
        size: n.size || 0,
      }))
      .sort((a, b) => (a.path === 'SKILL.md' ? -1 : b.path === 'SKILL.md' ? 1 : a.path.localeCompare(b.path)))
      .slice(0, 80);

    const body = parsed.body.length > 24000 ? `${parsed.body.slice(0, 24000)}\n\n<!-- 이하 생략: 원문은 GitHub에서 확인 -->` : parsed.body;

    skills.push({
      id: `${entry.repo}#${entry.path}`,
      slug,
      slugKey: `${entry.repo.replace('/', '-')}-${slug}`,
      name: slug,
      ko: entry.ko,
      description: parsed.description || repo.description || '',
      summary: entry.summary,
      repo: entry.repo,
      repoUrl: repo.htmlUrl,
      ref: repo.branch,
      path: entry.path,
      file: filePath,
      rawUrl,
      blobUrl: `${repo.htmlUrl}/blob/${repo.branch}/${filePath}`,
      issuesUrl: `${repo.htmlUrl}/issues`,
      category: entry.category,
      tags: entry.tags,
      agents: STANDARD_AGENTS,
      type: 'skill',
      featured: !!entry.featured,
      license: parsed.license || repo.license,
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
      body,
      bodyTruncated: parsed.body.length > 24000,
      files,
      repoMeta: {
        stars: repo.stars,
        forks: repo.forks,
        license: repo.license,
        pushedAt: repo.pushedAt,
        description: repo.description,
        archived: repo.archived,
        openIssues: repo.openIssues,
      },
      order: index,
    });
    console.log(`  · ${entry.repo}/${entry.path} → ${slug} (${parsed.size}B, 문제 ${parsed.problems.length})`);
    await sleep(120);
  }

  // 큐레이션 항목: README 원문 일부를 본문으로 넣는다.
  for (const col of COLLECTIONS) {
    const repo = repoMeta[col.repo];
    if (!repo) continue;
    let readme = '';
    try {
      readme = await rawText(`https://raw.githubusercontent.com/${col.repo}/${repo.branch}/README.md`);
    } catch (err) {
      console.warn(`  ! ${col.repo} README: ${err.message}`);
    }
    const body = readme.slice(0, 24000);
    skills.push({
      id: `${col.repo}#README`,
      slug: col.slug,
      slugKey: col.slug,
      name: col.repo.split('/')[1],
      ko: col.ko,
      description: repo.description || col.summary,
      summary: col.summary,
      repo: col.repo,
      repoUrl: repo.htmlUrl,
      ref: repo.branch,
      path: '',
      file: 'README.md',
      rawUrl: `https://raw.githubusercontent.com/${col.repo}/${repo.branch}/README.md`,
      blobUrl: `${repo.htmlUrl}/blob/${repo.branch}/README.md`,
      issuesUrl: `${repo.htmlUrl}/issues`,
      category: col.category,
      tags: col.tags,
      agents: STANDARD_AGENTS,
      type: 'collection',
      featured: false,
      license: repo.license,
      frontmatter: {},
      frontmatterRaw: '',
      compatibility: null,
      allowedTools: null,
      metadata: null,
      extraFields: [],
      problems: [],
      warnings: [],
      size: Buffer.byteLength(readme, 'utf8'),
      lines: readme.split('\n').length,
      body,
      bodyTruncated: readme.length > 24000,
      files: [{ path: 'README.md', size: Buffer.byteLength(readme, 'utf8') }],
      repoMeta: {
        stars: repo.stars,
        forks: repo.forks,
        license: repo.license,
        pushedAt: repo.pushedAt,
        description: repo.description,
        archived: repo.archived,
        openIssues: repo.openIssues,
      },
      order: 1000 + skills.length,
    });
  }

  const output = {
    capturedAt: new Date().toISOString(),
    generator: 'scripts/build-catalog.js',
    repos: repoMeta,
    skills,
    stats: {
      skills: skills.filter((s) => s.type === 'skill').length,
      collections: skills.filter((s) => s.type === 'collection').length,
      repos: Object.keys(repoMeta).length,
      stars: Object.values(repoMeta).reduce((sum, r) => sum + (r.stars || 0), 0),
      bytes: skills.reduce((sum, s) => sum + (s.size || 0), 0),
    },
  };

  const header = `/**
 * 자동 생성 파일 — 직접 고치지 말고 scripts/build-catalog.js 를 고쳐 다시 만든다.
 * 생성: ${output.capturedAt}
 * 내용: 실제 GitHub 공개 저장소 ${output.stats.repos}곳, 스킬 ${output.stats.skills}종 + 큐레이션 ${output.stats.collections}종
 */
`;
  const js = `${header}\nconst catalog = ${JSON.stringify(output, null, 0)};\n\nexport default catalog;\n`;
  fs.writeFileSync(path.join(ROOT, 'data', 'catalog.js'), js);
  fs.writeFileSync(path.join(ROOT, 'data', 'catalog.json'), JSON.stringify(output));

  console.log(
    `\n완료: 스킬 ${output.stats.skills}종 · 큐레이션 ${output.stats.collections}종 · 저장소 ${output.stats.repos}곳 · ` +
      `스타 합계 ${output.stats.stars.toLocaleString()} · 본문 ${(output.stats.bytes / 1024).toFixed(0)}KB · 파일 ${(js.length / 1024).toFixed(0)}KB`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
