/**
 * GET /api/readme?mode=file&owner=&repo=&path=SKILL.md&ref=main  → 원문 텍스트(JSON)
 * GET /api/readme?mode=tree&owner=&repo=&path=skills/docx          → 폴더 파일 목록
 * GET /api/readme?mode=index&owner=&repo=                          → skills-index.json
 * GET /api/readme?mode=repo&owner=&repo=                           → 저장소 메타
 *
 * 모든 응답은 GitHub 에서 그때 읽은 값이며, 실패하면 ok:false 와 이유를 돌려준다.
 * (UI 는 이 실패를 스냅샷으로 대체하고 출처를 표시한다.)
 */

import { sendJson, query, isoKst } from '../lib/http.js';
import { getRawFile, getRepoMeta, getTree, getRepoFileJson, parseTarget, tryRepoMeta } from '../lib/github.js';

function targetFromParams(params) {
  const owner = (params.get('owner') || '').trim();
  const repo = (params.get('repo') || '').trim();
  if (owner && repo) return { owner, repo, full: `${owner}/${repo}` };
  const raw = params.get('target') || params.get('url');
  if (raw) return parseTarget(raw);
  return { error: 'owner·repo 또는 target 파라미터가 필요합니다.' };
}

export default async function handler(req, res) {
  const params = query(req);
  const mode = params.get('mode') || 'file';
  const target = targetFromParams(params);
  if (target.error) return sendJson(res, 400, { ok: false, error: target.error });

  try {
    if (mode === 'repo') {
      const meta = await getRepoMeta(target.full);
      return sendJson(res, 200, { ok: true, mode, generatedAt: isoKst(), repo: meta });
    }

    const refParam = (params.get('ref') || '').trim();
    const { meta } = await tryRepoMeta(target.full);
    const ref = refParam || meta.branch;

    if (mode === 'tree') {
      const path = (params.get('path') || '').replace(/^\/+|\/+$/g, '');
      const files = await getTree(target.full, ref);
      const scoped = files
        .filter((f) => (path ? f.path === path || f.path.startsWith(`${path}/`) : true))
        .map((f) => ({
          path: path ? f.path.slice(path.length + 1) : f.path,
          fullPath: f.path,
          size: f.size,
        }))
        .filter((f) => f.path)
        .slice(0, 120);
      return sendJson(res, 200, {
        ok: true,
        mode,
        ref,
        path,
        count: scoped.length,
        files: scoped,
        generatedAt: isoKst(),
      });
    }

    if (mode === 'index') {
      const result = await getRepoFileJson(target.full, 'skills-index.json', ref);
      if (!result.ok) {
        return sendJson(res, 200, {
          ok: false,
          mode,
          ref,
          error: 'skills-index.json 을 찾지 못했습니다(아직 인덱싱 워크플로를 돌리지 않았을 수 있습니다).',
          detail: result.error,
        });
      }
      return sendJson(res, 200, { ok: true, mode, ref, index: result.data, bytes: result.text.length, generatedAt: isoKst() });
    }

    const path = (params.get('path') || 'SKILL.md').replace(/^\/+/, '');
    const { text } = await getRawFile(target.full, ref, path);
    return sendJson(res, 200, {
      ok: true,
      mode: 'file',
      repo: target.full,
      ref,
      path,
      size: Buffer.byteLength(text, 'utf8'),
      lines: text.split('\n').length,
      content: text,
      generatedAt: isoKst(),
    });
  } catch (err) {
    const status = err.status === 404 ? 404 : err.status === 403 || err.status === 429 ? 429 : 502;
    return sendJson(res, status, {
      ok: false,
      mode,
      error:
        status === 404
          ? 'GitHub 에서 파일을 찾지 못했습니다(경로·브랜치 확인).'
          : status === 429
            ? 'GitHub API 한도에 걸렸습니다. 잠시 뒤 다시 시도해 주세요.'
            : String(err.message || err).slice(0, 240),
    });
  }
}
