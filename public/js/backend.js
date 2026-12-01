/* GitHub 백엔드 탭 — 폴더 규격, 인덱싱 워크플로, 저장소 점검 */

import { $, esc, toast, copyText, ownerRepo } from './util.js';
import { fetchRepoMeta, fetchIndex } from './api.js';

function workflowYaml(repo) {
  const target = repo || '<owner>/<repo>';
  return `name: Build skills index

on:
  push:
    paths:
      - "skills/**"
  workflow_dispatch:

permissions:
  contents: write

jobs:
  index:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Generate skills-index.json
        run: |
          node - <<'NODE'
          const fs = require('fs');
          const path = require('path');
          const ROOT = 'skills';
          const read = (p) => fs.readFileSync(p, 'utf8');
          const parseFrontmatter = (text) => {
            const m = text.match(/^---\\n([\\s\\S]*?)\\n---/);
            const out = {};
            if (!m) return out;
            for (const line of m[1].split('\\n')) {
              const kv = line.match(/^([A-Za-z0-9_-]+):\\s*(.*)$/);
              if (!kv) continue;
              let v = kv[2].trim();
              if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
              if (v.startsWith('[') && v.endsWith(']')) {
                v = v.slice(1, -1).split(',').map((s) => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
              }
              out[kv[1]] = v;
            }
            return out;
          };
          const skills = [];
          if (fs.existsSync(ROOT)) {
            for (const dir of fs.readdirSync(ROOT).sort()) {
              const file = path.join(ROOT, dir, 'SKILL.md');
              if (!fs.existsSync(file)) continue;
              const text = read(file);
              const fm = parseFrontmatter(text);
              skills.push({
                slug: dir,
                name: fm.name || dir,
                description: fm.description || '',
                category: fm.category || 'uncategorized',
                tags: Array.isArray(fm.tags) ? fm.tags : [],
                path: \`\${ROOT}/\${dir}\`,
                updatedAt: fs.statSync(file).mtime.toISOString(),
              });
            }
          }
          const index = {
            generatedAt: new Date().toISOString(),
            repository: process.env.GITHUB_REPOSITORY || '${target}',
            count: skills.length,
            skills,
          };
          fs.writeFileSync('skills-index.json', JSON.stringify(index, null, 2) + '\\n');
          console.log(\`indexed \${skills.length} skills\`);
          NODE

      - name: Commit skills-index.json
        run: |
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          git add skills-index.json
          git diff --staged --quiet || git commit -m "chore: update skills-index.json"
          git push
`;
}

const INDEX_SAMPLE = `{
  "generatedAt": "2026-12-01T02:30:00.000Z",
  "repository": "my-id/my-skills",
  "count": 2,
  "skills": [
    {
      "slug": "pdf-table",
      "name": "pdf-table",
      "description": "Extract tables from PDF files into CSV.",
      "category": "docs",
      "tags": ["pdf", "table", "csv"],
      "path": "skills/pdf-table",
      "updatedAt": "2026-11-30T12:00:00.000Z"
    }
  ]
}`;

export function initBackend() {
  const host = $('#view-backend');
  if (!host || host.dataset.bound) return;
  host.dataset.bound = '1';

  const repoInput = $('#backendRepo');
  const yaml = $('#workflowYaml');
  const sample = $('#indexSample');
  const curl = $('#backendCurl');

  const update = () => {
    const repo = ownerRepo(repoInput?.value || '');
    if (yaml) yaml.textContent = workflowYaml(repo);
    if (curl) {
      curl.textContent = `curl -s https://api.github.com/repos/${repo || '<owner>/<repo>'}/contents/skills-index.json \\\n  -H "Accept: application/vnd.github.raw" | head -40`;
    }
  };
  update();
  repoInput?.addEventListener('input', update);
  if (sample) sample.textContent = INDEX_SAMPLE;

  $('#copyWorkflow')?.addEventListener('click', async () => {
    const ok = await copyText($('#workflowYaml').textContent);
    toast(ok ? '워크플로 YAML을 복사했습니다.' : '복사 실패', ok ? 'ok' : 'bad');
  });
  $('#backendCopy')?.addEventListener('click', async () => {
    const ok = await copyText($('#workflowYaml').textContent);
    toast(ok ? '워크플로 YAML을 복사했습니다.' : '복사 실패', ok ? 'ok' : 'bad');
  });

  $('#backendCheck')?.addEventListener('click', async () => {
    const box = $('#backendStatus');
    const repo = ownerRepo(repoInput?.value || '');
    if (!repo) {
      if (box) {
        box.dataset.state = 'bad';
        box.textContent = 'owner/repo 형식으로 입력해 주세요.';
      }
      return;
    }
    const [owner, name] = repo.split('/');
    if (box) {
      box.dataset.state = '';
      box.textContent = 'GitHub에서 저장소를 확인하는 중…';
    }
    try {
      const meta = await fetchRepoMeta({ owner, repo: name });
      const lines = [];
      lines.push(`✓ 저장소 ${meta.repo.full} · 기본 브랜치 ${meta.repo.branch}`);
      lines.push(`  ★ ${meta.repo.stars} · 최근 푸시 ${(meta.repo.pushedAt || '').slice(0, 10)} · ${meta.repo.license}`);
      const index = await fetchIndex({ owner, repo: name });
      if (index.ok) {
        lines.push(`✓ skills-index.json 확인 · 스킬 ${index.index?.count ?? index.index?.skills?.length ?? '?'}개 · 생성 ${(index.index?.generatedAt || '').slice(0, 19)}`);
        if (Array.isArray(index.index?.skills) && index.index.skills.length) {
          lines.push(`  예: ${index.index.skills.map((s) => s.slug).slice(0, 6).join(', ')}`);
        }
      } else {
        lines.push('△ skills-index.json 없음 — 위 워크플로를 .github/workflows/skills-index.yml 로 추가하고 한 번 실행하세요.');
      }
      if (box) {
        box.dataset.state = index.ok ? 'ok' : '';
        box.textContent = lines.join('\n');
      }
    } catch (err) {
      if (box) {
        box.dataset.state = 'bad';
        box.textContent = `점검 실패: ${err.message}`;
      }
    }
  });
}

export { workflowYaml };
