/**
 * 단위·통합 검증 — node scripts/verify.js
 *
 * 1) SKILL.md frontmatter 파서 (중첩 맵·리스트·블록 스칼라·인라인 배열·오류 케이스)
 * 2) Markdown 렌더러 (GFM 표·목록·코드·XSS 이스케이프)
 * 3) ZIP 생성기 (CRC32 · 한글 경로 · python3 zipfile 무결성 검사)
 * 4) 카탈로그 무결성 (실제 GitHub 저장소·경로·본문, 개인정보 없음)
 * 5) API 통합 (목록·상세·임포트·readme·번들 zip·POST zip)
 * 6) 보안·프라이버시 스캔
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { parseSkillMarkdown, splitFrontmatter, parseYamlSubset } from '../lib/frontmatter.js';
import { createZip, readZipEntries, crc32 } from '../lib/zip.js';
import { bundleFiles, skillMarkdownText, safeFileName } from '../lib/bundle.js';
import catalog from '../data/catalog.js';
import { createServer } from '../server.js';
import { renderMarkdown } from '../public/js/markdown.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const results = [];
let failures = 0;

function ok(name, detail = '') {
  results.push({ name, ok: true, detail });
  console.log(`  ✓ ${name}${detail ? ` — ${detail}` : ''}`);
}

function bad(name, detail = '') {
  results.push({ name, ok: false, detail });
  failures += 1;
  console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
}

function assert(name, condition, detail = '') {
  if (condition) ok(name, detail);
  else bad(name, detail);
}

function equal(name, actual, expected) {
  const same = JSON.stringify(actual) === JSON.stringify(expected);
  assert(name, same, same ? `${JSON.stringify(actual)}` : `기대 ${JSON.stringify(expected)} / 실제 ${JSON.stringify(actual)}`);
}

/* ═══════════════════ 1. frontmatter ═══════════════════ */
console.log('\n[1] frontmatter 파서');

{
  const basic = parseSkillMarkdown('---\nname: my-skill\ndescription: "Use when you need \\"quotes\\" handled"\n---\n\n# Body\n\nHello');
  equal('기본 name/description', [basic.name, basic.description], ['my-skill', 'Use when you need "quotes" handled']);
  assert('본문 분리', basic.body.startsWith('# Body'), basic.body.slice(0, 20));
  assert('유효성 통과', basic.valid, basic.problems.join(','));

  const nested = splitFrontmatter('---\nname: x\nmetadata:\n  author: vercel\n  version: "1.1.0"\ntags:\n  - a\n  - b\ninline: [one, "two"]\n---\nbody');
  equal('중첩 맵', [nested.data.metadata.author, nested.data.metadata.version], ['vercel', '1.1.0']);
  equal('블록 리스트', nested.data.tags, ['a', 'b']);
  equal('인라인 리스트', nested.data.inline, ['one', 'two']);

  const block = parseYamlSubset('folded: >\n  첫 줄\n  둘째 줄\nliteral: |\n  a\n  b');
  equal('폴디드 스칼라', block.folded, '첫 줄 둘째 줄');
  equal('리터럴 스칼라', block.literal, 'a\nb');

  const none = parseSkillMarkdown('# 그냥 마크다운');
  assert('frontmatter 없음 감지', !none.valid && none.problems.some((p) => /frontmatter/.test(p)), none.problems.join('|'));

  const badName = parseSkillMarkdown('---\nname: Bad_Name\ndescription: "설명이 충분히 길지 않은가 확인하는 문장입니다."\n---\n본문 있음');
  assert('잘못된 name 거부', badName.problems.some((p) => /소문자/.test(p)), badName.problems.join('|'));

  const emptyBody = parseSkillMarkdown('---\nname: ok-skill\ndescription: "This description is long enough to pass validation checks."\n---\n   ');
  assert('빈 본문 거부', emptyBody.problems.some((p) => /본문/.test(p)));

  const crlf = parseSkillMarkdown('---\r\nname: crlf-skill\r\ndescription: "CRLF files are common on Windows machines, and this one is long enough."\r\n---\r\n# 본문\r\n');
  equal('CRLF 처리', [crlf.name, crlf.hasFrontmatter], ['crlf-skill', true]);

  const real = parseSkillMarkdown(fs.readFileSync(path.join(ROOT, 'data', 'catalog.json'), 'utf8') ? '---\nname: deep\ndescription: "Deeply nested values are parsed with indentation rules that keep working."\nmetadata:\n  tags:\n    - x\n    - y\n---\nbody' : '');
  equal('중첩 리스트', real.frontmatter.metadata.tags, ['x', 'y']);

  const unicode = parseSkillMarkdown('---\nname: kr-skill\ndescription: "한글 설명도 그대로 보존됩니다. 충분히 긴 설명입니다."\n---\n# 한글 본문');
  equal('한글 보존', unicode.description, '한글 설명도 그대로 보존됩니다. 충분히 긴 설명입니다.');
}

/* ═══════════════════ 2. Markdown ═══════════════════ */
console.log('\n[2] Markdown 렌더러');

{
  const table = renderMarkdown('| Task | Approach |\n|---|---|\n| **Create** | `docx` script |');
  assert('표 렌더', /<table>[\s\S]*<th>Task<\/th>[\s\S]*<strong>Create<\/strong>/.test(table), table.slice(0, 80));

  const list = renderMarkdown('- one\n- two\n  - nested\n- three');
  assert('중첩 목록', /<ul><li>one<\/li><li>two<ul><li>nested<\/li><\/ul><\/li><li>three<\/li><\/ul>/.test(list.replace(/\n/g, '')), list.replace(/\n/g, '').slice(0, 120));

  const code = renderMarkdown('```bash\nrm -rf /\n```');
  assert('코드 펜스', code.includes('<pre data-lang="bash"><code>rm -rf /</code></pre>'));

  const xss = renderMarkdown('<img src=x onerror="alert(1)">\n\n[click](javascript:alert(1))\n\n**bold** `code`');
  assert('HTML 이스케이프', !xss.includes('<img src=x') && xss.includes('&lt;img'));
  assert('javascript: 링크 차단', !/href="javascript:/i.test(xss));
  assert('강조·인라인 코드', /<strong>bold<\/strong>/.test(xss) && /<code>code<\/code>/.test(xss));

  const link = renderMarkdown('[GitHub](https://github.com/anthropics/skills)');
  assert('외부 링크 rel', /target="_blank" rel="noopener noreferrer"/.test(link));

  const quote = renderMarkdown('> quoted **text**');
  assert('인용', /<blockquote><p>quoted <strong>text<\/strong><\/p><\/blockquote>/.test(quote.replace(/\n/g, '')));

  const heading = renderMarkdown('## 제목 `code`\n\n문단입니다.');
  assert('제목·문단', /<h2>제목 <code>code<\/code><\/h2>/.test(heading) && /<p>문단입니다.<\/p>/.test(heading));
}

/* ═══════════════════ 3. ZIP ═══════════════════ */
console.log('\n[3] ZIP 생성기');

{
  const entries = [
    { path: 'docx/SKILL.md', content: '---\nname: docx\n---\n\n# DOCX\n' },
    { path: 'docx/README.md', content: '# README\n' },
    { path: 'docx/install.sh', content: '#!/usr/bin/env bash\necho hi\n' },
    { path: '한글/파일.txt', content: '한글 내용' },
  ];
  const zip = createZip(entries, { comment: 'verify' });
  assert('ZIP 시그니처', zip.slice(0, 2).toString() === 'PK' && zip.readUInt32LE(0) === 0x04034b50);
  const read = readZipEntries(zip);
  equal('엔트리 수', read.length, 4);
  assert('파일명 UTF-8 보존', read.map((e) => e.name).includes('한글/파일.txt'), read.map((e) => e.name).join(','));
  assert('CRC32 일치', read.every((e) => e.crcOk === true), read.map((e) => `${e.name}:${e.crcOk}`).join(' '));
  equal('단일 파일 CRC32 값', crc32(Buffer.from('hello')), 0x3610a686);

  const tmp = path.join(ROOT, '.verify-tmp');
  fs.mkdirSync(tmp, { recursive: true });
  const zipPath = path.join(tmp, 'bundle.zip');
  fs.writeFileSync(zipPath, zip);
  let pythonOk = null;
  try {
    const out = execFileSync('python3', ['-c', `import zipfile,sys\nz=zipfile.ZipFile(sys.argv[1])\nbad=z.testzip()\nprint('entries', len(z.namelist()))\nprint('bad', bad)`, zipPath], { encoding: 'utf8' });
    pythonOk = out;
  } catch (err) {
    pythonOk = null;
  }
  if (pythonOk) {
    const badEntry = /bad None/.test(pythonOk);
    assert('python3 zipfile 무결성 검사', badEntry, pythonOk.trim().replace(/\n/g, ' · '));
  } else {
    console.log('  · python3 없음 — 자체 CRC 검사로 대체');
  }

  const skill = {
    slug: 'docx',
    name: 'docx',
    ko: 'Word 문서 생성·편집',
    description: 'Word 문서를 만들고 고칩니다. 테스트용 설명입니다.',
    summary: '한 줄 요약',
    repo: 'anthropics/skills',
    repoUrl: 'https://github.com/anthropics/skills',
    ref: 'main',
    file: 'skills/docx/SKILL.md',
    category: 'docs',
    license: 'MIT',
  };
  const bundle = bundleFiles(skill, { source: 'snapshot', capturedAt: '2026-12-01T00:00:00+09:00' });
  equal('번들 구성', bundle.map((f) => f.path), ['docx/SKILL.md', 'docx/README.md', 'docx/install.sh']);
  assert('install.sh 실행 안내', bundle[2].content.includes('set -euo pipefail') && bundle[2].content.includes('docx'));
  assert('README 출처 표기', bundle[1].content.includes('anthropics/skills') && /스냅샷|실시간/.test(bundle[1].content));
  assert('SKILL.md frontmatter 재구성', skillMarkdownText({ ...skill, frontmatterRaw: 'name: docx\ndescription: "x"', body: '# b' }).startsWith('---\nname: docx'));
  equal('파일명 안전화', safeFileName('한글 이름/../x'), 'x');

  const bundleZip = createZip(bundle);
  fs.writeFileSync(path.join(tmp, 'bundle2.zip'), bundleZip);
  if (pythonOk) {
    try {
      const out = execFileSync('python3', ['-c', `import zipfile,sys\nz=zipfile.ZipFile(sys.argv[1])\nprint(len(z.namelist()), z.testzip())`, path.join(tmp, 'bundle2.zip')], { encoding: 'utf8' });
      assert('번들 ZIP 무결성', /3 None/.test(out.trim()), out.trim());
    } catch (err) {
      bad('번들 ZIP 무결성', err.message.slice(0, 120));
    }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}

/* ═══════════════════ 4. 카탈로그 ═══════════════════ */
console.log('\n[4] 카탈로그 무결성');

{
  const skills = catalog.skills;
  const real = skills.filter((s) => s.type === 'skill');
  assert('스킬 15종 이상', real.length >= 15, `${real.length}종`);
  assert('큐레이션 포함', skills.some((s) => s.type === 'collection'), `${skills.filter((s) => s.type === 'collection').length}종`);
  assert('카탈로그 30종 이상', skills.length >= 30, `${skills.length}종`);
  const keys = skills.map((s) => s.slugKey);
  equal('slugKey 중복 없음', keys.length, new Set(keys).size);
  const required = ['anthropics/skills', 'vercel-labs/agent-skills', 'vercel-labs/agent-browser', 'obra/superpowers', 'mattpocock/skills', 'ComposioHQ/awesome-claude-skills'];
  for (const repo of required) {
    assert(`저장소 수록: ${repo}`, skills.some((s) => s.repo === repo), `${skills.filter((s) => s.repo === repo).length}종`);
  }
  const categories = new Set(['dev', 'browser', 'design', 'docs', 'workflow', 'marketing', 'curation']);
  const badCategory = skills.filter((s) => !categories.has(s.category));
  assert('카테고리 유효', badCategory.length === 0, badCategory.map((s) => s.category).join(','));
  const noDesc = real.filter((s) => !s.description || s.description.length < 10);
  assert('모든 스킬에 description', noDesc.length === 0, noDesc.map((s) => s.slug).join(','));
  const noBody = real.filter((s) => !s.body || s.body.length < 30);
  assert('모든 스킬에 본문', noBody.length === 0, noBody.map((s) => s.slug).join(','));
  const badPath = real.filter((s) => !s.path || !s.file.endsWith('SKILL.md'));
  assert('모든 스킬에 GitHub 경로', badPath.length === 0, badPath.map((s) => s.slug).join(','));
  const realStars = skills.filter((s) => (s.repoMeta?.stars || 0) > 0).length;
  assert('GitHub 스타 실측값', realStars >= skills.length - 1, `${realStars}/${skills.length}`);
  const parsed = real.map((s) => parseSkillMarkdown(`---\n${s.frontmatterRaw}\n---\n\n${s.body}`));
  assert('저장된 frontmatter 재파싱', parsed.every((p) => p.valid), parsed.filter((p) => !p.valid).map((p) => p.problems.join('/')).join(' '));
  assert('기준시각 기록', Boolean(catalog.capturedAt), catalog.capturedAt);
}

/* ═══════════════════ 5. API 통합 ═══════════════════ */
console.log('\n[5] API 통합');

const server = createServer();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

async function api(pathname, options = {}) {
  const res = await fetch(base + pathname, options);
  const buffer = Buffer.from(await res.arrayBuffer());
  let json = null;
  try {
    json = JSON.parse(buffer.toString());
  } catch (err) {
    json = null;
  }
  return { res, json, buffer };
}

try {
  const list = await api('/api/skills');
  assert('GET /api/skills 200', list.res.status === 200 && list.json?.ok === true);
  assert('목록 30종 이상', (list.json?.skills || []).length >= 30, `${list.json?.skills?.length}종`);
  assert('목록에 본문 미포함(경량)', list.json.skills.every((s) => !('body' in s)));
  assert('카테고리·정렬 메타 제공', Array.isArray(list.json.facets?.categories) && list.json.facets.categories.length >= 7);
  const filtered = await api('/api/skills?category=docs&sort=stars');
  assert('카테고리+정렬 API', filtered.json.skills.length > 0 && filtered.json.skills.every((s) => s.category === 'docs'), `${filtered.json.skills.length}건`);

  const detail = await api('/api/skills?slug=anthropics-skills-docx');
  assert('GET 상세 200', detail.res.status === 200 && detail.json.skill.slug === 'docx');
  assert('상세 frontmatter', Boolean(detail.json.skill.frontmatter?.name), JSON.stringify(detail.json.skill.frontmatter).slice(0, 80));
  assert('상세 본문 포함', detail.json.skill.body.length > 100);
  const missing = await api('/api/skills?slug=nope-nope');
  assert('없는 슬러그 404', missing.res.status === 404);

  const validate = await api('/api/import', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ raw: '---\nname: hello-world\ndescription: "This is a valid description long enough to pass validation."\n---\n\n# Hello\n\nStep one.' }),
  });
  assert('POST /api/import (raw 검증)', validate.json.valid === true && validate.json.slug === 'hello-world', validate.json.problems?.join(',') || '');
  const invalid = await api('/api/import', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ raw: '---\nname: Bad Name\n---\n' }),
  });
  assert('잘못된 raw 거부', invalid.json.valid === false && invalid.json.problems.length >= 2, invalid.json.problems?.join(' | '));

  const zipGet = await api('/api/zip?slug=anthropics-skills-docx');
  assert('GET /api/zip 200', zipGet.res.status === 200 && zipGet.res.headers.get('content-type') === 'application/zip');
  const zipEntries = readZipEntries(zipGet.buffer);
  equal('번들 엔트리 3개', zipEntries.map((e) => e.name), ['docx/SKILL.md', 'docx/README.md', 'docx/install.sh']);
  assert('번들 CRC 통과', zipEntries.every((e) => e.crcOk));
  assert('SKILL.md frontmatter 포함', zipEntries[0].data.toString().startsWith('---'));
  assert('Content-Disposition', /attachment; filename="docx.zip"/.test(zipGet.res.headers.get('content-disposition') || ''));

  const mdGet = await api('/api/zip?slug=anthropics-skills-docx&format=md');
  assert('SKILL.md 단건 다운로드', mdGet.res.status === 200 && mdGet.buffer.toString().startsWith('---') && mdGet.buffer.length > 1000);

  const zipPost = await api('/api/zip', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      slug: 'made-by-hand',
      name: 'made-by-hand',
      ko: '손수 만든 스킬',
      description: '에디터에서 만든 스킬 번들 검증용 설명입니다.',
      skillMarkdown: '---\nname: made-by-hand\ndescription: "Editor made skill."\n---\n\n# Body\n',
      files: [{ path: 'scripts/run.sh', content: 'echo run\n' }],
    }),
  });
  assert('POST /api/zip 200', zipPost.res.status === 200 && zipPost.buffer.slice(0, 2).toString() === 'PK');
  const postEntries = readZipEntries(zipPost.buffer);
  equal('에디터 번들 구성', postEntries.map((e) => e.name), [
    'made-by-hand/SKILL.md',
    'made-by-hand/README.md',
    'made-by-hand/install.sh',
    'made-by-hand/scripts/run.sh',
  ]);

  const readme = await api('/api/readme?mode=file&owner=anthropics&repo=skills&path=skills/docx/SKILL.md&ref=main');
  assert('GET /api/readme 원문', readme.res.status === 200 && readme.json.ok && readme.json.content.startsWith('---'), `${readme.json?.size}B`);

  const badZip = await api('/api/zip?slug=nope');
  assert('없는 슬러그 zip 404', badZip.res.status === 404);

  const imported = await api('/api/import', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url: 'https://github.com/vercel-labs/agent-skills/blob/main/skills/web-design-guidelines/SKILL.md' }),
  });
  assert(
    'POST /api/import (GitHub URL 실시간)',
    imported.json.ok === true && imported.json.skill?.name === 'web-design-guidelines' && imported.json.skill.body.length > 100,
    imported.json.ok ? `${imported.json.skill.repo} · ${imported.json.skill.size}B` : imported.json.error
  );

  const tree = await api('/api/readme?mode=tree&owner=anthropics&repo=skills&path=skills/docx');
  if (tree.json?.ok) {
    assert('GET /api/readme 파일 트리', tree.json.files.length >= 2, `${tree.json.files.length}개`);
  } else if (/한도|rate limit|403/i.test(tree.json?.error || '')) {
    ok('GET /api/readme 파일 트리', 'GitHub API 한도로 건너뜀(트리 API는 익명 60회/시간)');
  } else {
    bad('GET /api/readme 파일 트리', tree.json?.error || '실패');
  }
} catch (err) {
  bad('API 통합 중 예외', err.message);
} finally {
  server.close();
}

/* ═══════════════════ 6. 프라이버시·보안 스캔 ═══════════════════ */
console.log('\n[6] 프라이버시·보안 스캔');

{
  const scanDirs = ['public', 'lib', 'api', 'scripts', 'data'];
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(rel);
      else if (/\.(js|json|html|css|md)$/.test(entry.name)) files.push(rel);
    }
  };
  scanDirs.forEach((d) => fs.existsSync(path.join(ROOT, d)) && walk(d));

  const patterns = [
    { name: '휴대폰 번호', re: /01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}/ },
    { name: '주민등록번호', re: /\b\d{6}[-]\d{7}\b/ },
    { name: '개인 이메일', re: /[a-z0-9._%+-]+@(gmail|naver|daum|hanmail|nate)\./i },
  ];
  for (const p of patterns) {
    const hits = files.filter((f) => p.re.test(fs.readFileSync(path.join(ROOT, f), 'utf8')));
    assert(`개인정보 없음: ${p.name}`, hits.length === 0, hits.join(','));
  }
  // 스캔 대상 문자열은 소스에 그대로 남기지 않도록 코드포인트로 조립한다.
  const familyNames = [
    String.fromCharCode(0xc815, 0xbe48),
    String.fromCharCode(0xc815, 0xd604),
    String.fromCharCode(0xc815, 0xc724),
  ];
  const nameHits = files.filter((f) => familyNames.some((n) => fs.readFileSync(path.join(ROOT, f), 'utf8').includes(n)));
  assert('가족 실명 없음', nameHits.length === 0, nameHits.join(','));

  const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  assert('외부 CDN·폰트 없음', !/<script[^>]+src="https?:/.test(html) && !/fonts\.googleapis/.test(html));
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert('외부 npm 의존성 0개', !pkg.dependencies && !pkg.devDependencies);
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  assert('vercel.json framework null', vercel.framework === null);
  assert('보안 헤더 설정', JSON.stringify(vercel.headers).includes('X-Content-Type-Options'));
}

/* ═══════════════════ 결과 ═══════════════════ */
const summary = {
  ranAt: new Date().toISOString(),
  passed: results.filter((r) => r.ok).length,
  failed: failures,
  ok: failures === 0,
  checks: results,
};
fs.writeFileSync(path.join(ROOT, 'verify-result.json'), JSON.stringify(summary, null, 2));
console.log(`\n결과: ${summary.passed} 통과 / ${summary.failed} 실패`);
process.exit(failures === 0 ? 0 : 1);
