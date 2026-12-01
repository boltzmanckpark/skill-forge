/**
 * GET  /api/zip?slug=docx            → 표준 .zip 번들 ({slug}/SKILL.md + README.md + install.sh)
 * GET  /api/zip?slug=docx&format=md  → SKILL.md 단건 다운로드(원문)
 * POST /api/zip  { slug?, name, description, skillMarkdown, files? } → 웹 에디터 초안 번들
 *
 * · SKILL.md 는 GitHub 원문을 우선 쓰고, 실패하면 스냅샷으로 대체한다(응답 헤더에 출처 표기).
 * · ZIP 은 lib/zip.js 의 순수 JS 생성기(store + CRC32)로 만든다.
 */

import { sendJson, sendBytes, readJsonBody, query, isoKst } from '../lib/http.js';
import { findByKey, getCapturedAt } from '../lib/catalog.js';
import { getRawFile } from '../lib/github.js';
import { createZip } from '../lib/zip.js';
import { bundleFiles, skillMarkdownText, safeFileName } from '../lib/bundle.js';
import { parseSkillMarkdown } from '../lib/frontmatter.js';

function zipResponse(res, entries, baseName, source) {
  const buffer = createZip(entries, { comment: `SkillForge bundle for ${baseName}` });
  const filename = `${baseName}.zip`;
  return sendBytes(res, 200, buffer, 'application/zip', 'no-store', {
    'Content-Disposition': `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    'X-SkillForge-Source': source,
  });
}

async function liveSkillText(skill) {
  try {
    const { text } = await getRawFile(skill.repo, skill.ref, skill.file);
    if (text && text.trim().length > 20) return { text, source: 'live' };
  } catch (err) {
    /* 스냅샷으로 폴백 */
  }
  return { text: skillMarkdownText(skill), source: 'snapshot' };
}

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const params = query(req);
      const slug = params.get('slug');
      if (!slug) return sendJson(res, 400, { ok: false, error: 'slug 파라미터가 필요합니다.' });
      const skill = findByKey(slug);
      if (!skill) return sendJson(res, 404, { ok: false, error: '해당 스킬을 찾지 못했습니다.' });

      const format = params.get('format') || 'zip';
      const live = await liveSkillText(skill);

      if (format === 'md' || format === 'skill') {
        const body = Buffer.from(live.text, 'utf8');
        const filename = `${safeFileName(skill.slug)}-SKILL.md`;
        return sendBytes(res, 200, body, 'text/markdown; charset=utf-8', 'no-store', {
          'Content-Disposition': `attachment; filename="${filename}"`,
          'X-SkillForge-Source': live.source,
          'X-SkillForge-Repo': skill.repo,
        });
      }

      const files = bundleFiles(skill, { skillText: live.text, source: live.source, capturedAt: getCapturedAt() });
      return zipResponse(res, files, safeFileName(skill.slug), live.source);
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req, 512 * 1024);
      const slug = safeFileName(body.slug || body.name, 'skill');
      let entries;
      let source = 'editor';

      const extraFiles = Array.isArray(body.files)
        ? body.files
            .filter((f) => f && f.path)
            .map((f) => ({ path: `${slug}/${String(f.path).replace(/^\/+/, '')}`, content: String(f.content ?? '') }))
        : [];

      if (!body.skillMarkdown && !body.raw && extraFiles.length) {
        entries = extraFiles;
      } else {
        const text = String(body.skillMarkdown || body.raw || '');
        const parsed = parseSkillMarkdown(text);
        if (!parsed.hasFrontmatter && !text.trim()) {
          return sendJson(res, 400, { ok: false, error: 'SKILL.md 내용이 비어 있습니다.' });
        }
        entries = bundleFiles(
          {
            slug,
            name: parsed.name || slug,
            ko: body.ko || parsed.name || slug,
            description: parsed.description || String(body.description || ''),
            summary: String(body.summary || parsed.description || ''),
            repo: String(body.repo || 'local/draft'),
            repoUrl: body.repo ? `https://github.com/${body.repo}` : '',
            ref: 'main',
            file: 'SKILL.md',
            category: String(body.category || 'dev'),
            license: parsed.license || String(body.license || ''),
          },
          { skillText: text, source, capturedAt: isoKst() }
        );
        entries.push(...extraFiles);
      }
      return zipResponse(res, entries, slug, source);
    }

    res.setHeader('Allow', 'GET, POST');
    return sendJson(res, 405, { ok: false, error: 'GET/POST 만 지원합니다.' });
  } catch (err) {
    return sendJson(res, 500, { ok: false, error: String(err.message || err) });
  }
}
