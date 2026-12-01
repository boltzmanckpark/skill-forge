/**
 * 스킬 번들(SKILL.md + README.md + install.sh) 조립.
 * 스냅샷 값과 실시간 GitHub 원문 중 실제로 확보한 것을 섞어 만든다.
 */

export function skillMarkdownText(skill) {
  const fm = (skill.frontmatterRaw || '').trim();
  const body = (skill.body || '').trim();
  if (fm) return `---\n${fm}\n---\n\n${body}\n`;
  // frontmatter 원문이 없으면 표준 필드로 재구성한다.
  const lines = ['---', `name: ${skill.name}`, `description: ${JSON.stringify(skill.description || '')}`];
  if (skill.license) lines.push(`license: ${skill.license}`);
  lines.push('---', '');
  return `${lines.join('\n')}\n${body}\n`;
}

export function readmeText(skill, { source = 'snapshot', capturedAt = '' } = {}) {
  const rows = [
    ['이름', skill.name],
    ['설명', skill.description],
    ['저장소', skill.repo],
    ['경로', skill.file],
    ['분류', skill.category],
    ['라이선스', skill.license || '저장소 라이선스를 따릅니다'],
  ];
  return `# ${skill.ko || skill.name}

${skill.summary || skill.description || ''}

| 항목 | 값 |
| --- | --- |
${rows.map(([k, v]) => `| ${k} | ${String(v ?? '').replace(/\|/g, '\\|')} |`).join('\n')}

## 설치

\`\`\`bash
# 에이전트 스킬 디렉터리로 복사
mkdir -p ~/.claude/skills/${skill.slug}
cp SKILL.md ~/.claude/skills/${skill.slug}/SKILL.md

# 또는 원본 저장소에서 바로
npx skills add ${skill.repo}${skill.path ? ` --skill ${skill.name}` : ''}
\`\`\`

## 원본

- GitHub: ${skill.repoUrl || `https://github.com/${skill.repo}`}
- 파일: https://github.com/${skill.repo}/blob/${skill.ref}/${skill.file}

---
SkillForge 번들로 내려받았습니다. 원본 라이선스(${skill.license || '저장소 정책'})를 따르세요.
출처: ${source === 'live' ? 'GitHub 실시간 원문' : `SkillForge 스냅샷${capturedAt ? ` (${capturedAt})` : ''}`}
`;
}

export function installScript(skill) {
  const slug = skill.slug;
  return `#!/usr/bin/env bash
# ${skill.ko || skill.name} — SkillForge 번들 설치 스크립트
# 사용: ./install.sh            (설치 경로만 안내)
#       ./install.sh --install  (기본 경로에 복사)
set -euo pipefail

SLUG="${slug}"
HERE="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
TARGET="\${CLAUDE_SKILLS_DIR:-$HOME/.claude/skills}/$SLUG"

echo "스킬: $SLUG"
echo "원본: ${skill.repo}/${skill.file}"
echo "설치 위치(기본): $TARGET"

if [[ "\${1:-}" == "--install" ]]; then
  mkdir -p "$TARGET"
  cp "$HERE/SKILL.md" "$TARGET/SKILL.md"
  echo "복사 완료: $TARGET/SKILL.md"
  echo "에이전트를 다시 시작하면 스킬 목록에 나타납니다."
else
  echo "실제로 복사하려면: ./install.sh --install"
fi
`;
}

export function bundleFiles(skill, options = {}) {
  return [
    { path: `${skill.slug}/SKILL.md`, content: options.skillText ?? skillMarkdownText(skill) },
    { path: `${skill.slug}/README.md`, content: readmeText(skill, options) },
    { path: `${skill.slug}/install.sh`, content: installScript(skill) },
  ];
}

export function safeFileName(name, fallback = 'skill') {
  const base = String(name || '')
    .normalize('NFKC')
    .split(/[\\/]/)
    .pop()
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^[.\-\s]+|[.\-\s]+$/g, '')
    .slice(0, 60);
  return base || fallback;
}
