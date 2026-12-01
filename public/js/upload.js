/* 등록 화면 — 경로 A(가져오기) / 경로 B(에디터 작성·GitHub 제출) */

import { state, emit } from './state.js';
import { store } from './store.js';
import { $, esc, slugify, toast, copyText, downloadBlob, debounce, ownerRepo } from './util.js';
import { importFromUrl, validateMarkdown, buildZip } from './api.js';
import { openDetail } from './detail.js';
import { refreshLocalUploads } from './explore.js';

let importedSkill = null;
let lastValidation = null;

/* ─────────────── 공통: SKILL.md 조립 ─────────────── */

function frontmatterBlock({ name, description, license, compatibility }) {
  const lines = ['---', `name: ${name || 'my-skill'}`, `description: ${JSON.stringify(description || '')}`];
  if (license) lines.push(`license: ${license}`);
  if (compatibility && compatibility.length) lines.push(`compatibility: [${compatibility.join(', ')}]`);
  lines.push('---', '');
  return lines.join('\n');
}

function composeState() {
  const name = slugify($('#newName')?.value || '');
  const ko = $('#newKo')?.value.trim() || '';
  const description = $('#newDesc')?.value.trim() || '';
  const category = $('#newCategory')?.value || 'dev';
  const tags = ($('#newTags')?.value || '')
    .split(/[,\s]+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 8);
  const agents = [...document.querySelectorAll('#newAgents input:checked')].map((i) => i.value);
  const body = $('#newBody')?.value || '';
  const scripts = parseScripts($('#newScripts')?.value || '');
  const full = `${frontmatterBlock({ name, description, compatibility: agents })}${body.trim()}\n`;
  return { name, ko, description, category, tags, agents, body, scripts, full, slug: name || slugify(ko || 'my-skill') };
}

function parseScripts(text) {
  const raw = String(text || '').trim();
  if (!raw) return [];
  const blocks = raw.split(/^---$/m).map((b) => b.trim()).filter(Boolean);
  const out = [];
  for (const block of blocks) {
    const lines = block.split('\n');
    const first = lines[0].trim();
    if (!first || !/[/\w.-]+/.test(first)) continue;
    out.push({ path: first.replace(/^\/+/, ''), content: `${lines.slice(1).join('\n')}\n` });
  }
  return out;
}

function buildLocalSkill(c) {
  const updatedAt = new Date().toISOString();
  const files = [
    { path: 'SKILL.md', size: new Blob([c.full]).size },
    ...c.scripts.map((s) => ({ path: s.path, size: new Blob([s.content]).size })),
  ];
  return {
    slugKey: `local-${c.slug}`,
    slug: c.slug,
    name: c.slug,
    ko: c.ko || c.slug,
    description: c.description,
    summary: c.description.slice(0, 140),
    repo: $('#targetRepo')?.value.trim() || 'local/draft',
    repoUrl: ownerRepo($('#targetRepo')?.value || '') ? `https://github.com/${ownerRepo($('#targetRepo').value)}` : '',
    path: `skills/${c.slug}`,
    file: 'SKILL.md',
    ref: 'main',
    category: c.category,
    tags: c.tags.length ? c.tags : [c.slug],
    agents: c.agents.length ? c.agents : ['Claude Code', 'Codex', 'Cursor', 'Gemini CLI', 'Windsurf'],
    type: 'skill',
    featured: false,
    license: '',
    frontmatter: { name: c.slug, description: c.description },
    frontmatterRaw: frontmatterBlock({ name: c.slug, description: c.description, compatibility: c.agents }).trim(),
    body: c.body.trim(),
    size: new Blob([c.full]).size,
    lines: c.full.split('\n').length,
    files,
    fileList: files,
    stars: null,
    forks: null,
    pushedAt: updatedAt,
    source: 'local',
    _local: true,
    text: c.full,
    scriptFiles: c.scripts,
    createdAt: updatedAt,
  };
}

/* ─────────────── 유효성 검사 ─────────────── */

function setValidity(stateKey, title, detail) {
  const box = $('#composeValidity');
  if (!box) return;
  box.dataset.state = stateKey;
  box.innerHTML = `<strong>${esc(title)}</strong><span>${esc(detail)}</span>`;
}

function localProblems(c) {
  const problems = [];
  if (!c.name) problems.push('name 이 필요합니다(소문자·숫자·하이픈).');
  else if (c.name !== ($('#newName').value || '').trim().toLowerCase()) problems.push('name 은 소문자·숫자·하이픈만 쓸 수 있습니다.');
  if (c.description.length < 20) problems.push('description 은 20자 이상이어야 합니다.');
  if (!c.body.trim()) problems.push('SKILL.md 지침 본문이 비어 있습니다.');
  if (!c.agents.length) problems.push('지원 에이전트를 하나 이상 고르세요.');
  return problems;
}

const runValidation = debounce(async () => {
  const c = composeState();
  const preview = $('#composePreview');
  if (preview) preview.textContent = c.full;
  updateSubmissionLinks(c);

  const problems = localProblems(c);
  if (problems.length) {
    setValidity('bad', `검사 필요 ${problems.length}건`, problems.join(' '));
    return;
  }

  setValidity('busy', '검증 중…', '서버 파서로 SKILL.md 를 확인하고 있습니다.');
  try {
    const result = await validateMarkdown(c.full);
    lastValidation = result;
    if (result.valid) {
      setValidity('ok', '등록 가능', `${result.size}B · ${result.lines}줄 · frontmatter ${result.fields.join(', ')}`);
    } else {
      setValidity('bad', `검증 실패 ${result.problems.length}건`, result.problems.join(' '));
    }
  } catch (err) {
    setValidity('bad', '검증 실패', err.message);
  }
}, 480);

/* ─────────────── 경로 A ─────────────── */

function renderImportPreview(result) {
  const host = $('#importPreview');
  const skill = result.skill;
  if (!host || !skill) return;
  const problems = result.problems || [];
  host.hidden = false;
  host.innerHTML = `
    <h3>${esc(skill.ko || skill.name)}</h3>
    <p class="preview-meta">${esc(skill.repo)}${skill.path ? ` · ${esc(skill.path)}` : ''} · ${esc(skill.license || '라이선스 미표기')} · ★ ${skill.stars ?? '–'}</p>
    <p style="font-size:13.4px;color:var(--text-dim)">${esc(skill.description || '')}</p>
    <div class="validity" data-state="${problems.length ? 'bad' : 'ok'}" style="margin-top:12px">
      <strong>${problems.length ? `검증 경고 ${problems.length}건` : '검증 통과'}</strong>
      <span>${esc(problems.length ? problems.join(' / ') : `frontmatter ${Object.keys(skill.frontmatter || {}).join(', ')} · ${skill.size}B`)}</span>
    </div>
    <div class="preview-actions">
      <button type="button" class="btn btn-primary btn-tiny" data-register-import>허브에 등록</button>
      <button type="button" class="btn btn-tiny" data-preview-detail>상세 미리보기</button>
      <button type="button" class="btn btn-tiny" data-clear-import>지우기</button>
    </div>
  `;
  importedSkill = skill;

  host.querySelector('[data-register-import]')?.addEventListener('click', () => {
    const stored = { ...skill, _local: true, source: 'github-import' };
    store.addUpload(stored);
    refreshLocalUploads();
    emit('library:changed');
    toast(`‘${stored.ko || stored.name}’을(를) 허브에 등록했습니다.`, 'ok');
    host.hidden = true;
    $('#importUrl').value = '';
    openDetail(stored.slugKey);
  });
  host.querySelector('[data-preview-detail]')?.addEventListener('click', () => {
    const stored = { ...skill, _local: true, source: 'github-import' };
    store.addUpload(stored);
    refreshLocalUploads();
    openDetail(stored.slugKey);
  });
  host.querySelector('[data-clear-import]')?.addEventListener('click', () => {
    host.hidden = true;
    host.innerHTML = '';
    importedSkill = null;
  });
}

function renderChoices(result) {
  const host = $('#importChoice');
  if (!host) return;
  host.hidden = false;
  host.innerHTML = `
    <p class="choice-title">${esc(result.message || 'SKILL.md 를 고르세요.')} (${result.candidates.length}개)</p>
    ${result.candidates.map((c) => `<button type="button" class="choice-btn" data-choice="${esc(c)}">${esc(c || '(저장소 루트)')}/SKILL.md</button>`).join('')}
  `;
  host.querySelectorAll('[data-choice]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      host.hidden = true;
      const base = result.repo;
      await runImport(`${base}/${btn.dataset.choice}`.replace(/\/+$/, ''));
    });
  });
}

async function runImport(value) {
  const hint = $('#importHint');
  const btn = $('#importBtn');
  const preview = $('#importPreview');
  const choice = $('#importChoice');
  if (!value) {
    toast('GitHub 주소나 owner/repo 를 입력해 주세요.', 'bad');
    return;
  }
  btn.disabled = true;
  if (hint) hint.textContent = 'GitHub에서 SKILL.md 를 읽는 중…';
  if (preview) preview.hidden = true;
  if (choice) choice.hidden = true;
  try {
    const result = await importFromUrl(value);
    if (result.needChoice) {
      renderChoices(result);
      if (hint) hint.textContent = `${result.candidates.length}개의 SKILL.md 를 찾았습니다.`;
      return;
    }
    if (!result.skill) throw new Error(result.error || 'SKILL.md 를 해석하지 못했습니다.');
    renderImportPreview(result);
    if (hint) hint.textContent = `${result.skill.repo}/${result.skill.file} 를 읽었습니다.`;
  } catch (err) {
    if (hint) hint.textContent = `가져오기 실패: ${err.message}`;
    toast(`가져오기 실패: ${err.message}`, 'bad');
  } finally {
    btn.disabled = false;
  }
}

/* ─────────────── GitHub 제출 ─────────────── */

function ghCommands(c) {
  const repo = ownerRepo($('#targetRepo')?.value || '') || '<owner>/<repo>';
  const dir = `skills/${c.slug}`;
  return `# 1) 저장소 클론 (이미 있으면 생략)
git clone https://github.com/${repo}.git
cd ${repo.split('/')[1] || '<repo>'}

# 2) 스킬 폴더와 파일 만들기
mkdir -p ${dir}
cat > ${dir}/SKILL.md <<'SKILL_EOF'
${c.full.trim()}
SKILL_EOF
${c.scripts.map((s) => `
mkdir -p "$(dirname "${dir}/${s.path}")"
cat > ${dir}/${s.path} <<'FILE_EOF'
${s.content.trim()}
FILE_EOF`).join('\n')}

# 3) 브랜치 → 커밋 → 푸시 → PR
git checkout -b feat/skill-${c.slug}
git add ${dir}
git commit -m "feat(skills): add ${c.slug}"
git push -u origin feat/skill-${c.slug}
gh pr create --title "feat(skills): ${c.slug}" --body "SkillForge에서 작성한 스킬입니다." --base main`;
}

function updateSubmissionLinks(c = composeState()) {
  const repo = ownerRepo($('#targetRepo')?.value || '');
  const issue = $('#openIssue');
  const newFile = $('#openNewFile');
  const cmds = $('#ghCommands');
  const disabled = !repo;

  if (issue) {
    issue.href = repo
      ? `https://github.com/${repo}/issues/new?title=${encodeURIComponent(`[skill] ${c.slug} 제안`)}&body=${encodeURIComponent(`## 스킬 제안\n\n- 이름: ${c.slug}\n- 설명: ${c.description}\n\n## SKILL.md\n\n\`\`\`markdown\n${c.full}\n\`\`\`\n`)}`
      : '#';
    issue.setAttribute('aria-disabled', String(disabled));
  }
  if (newFile) {
    newFile.href = repo
      ? `https://github.com/${repo}/new/main?filename=${encodeURIComponent(`skills/${c.slug}/SKILL.md`)}&value=${encodeURIComponent(c.full)}`
      : '#';
    newFile.setAttribute('aria-disabled', String(disabled));
  }
  if (cmds) cmds.textContent = ghCommands(c);
  store.setTargetRepo($('#targetRepo')?.value || '');
}

async function githubApi(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    method,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const hint =
      res.status === 401
        ? '토큰이 유효하지 않습니다.'
        : res.status === 403
          ? '권한이 부족합니다(Contents: Read and write 필요).'
          : res.status === 404
            ? '저장소를 찾을 수 없습니다(이름·권한 확인).'
            : data.message || `HTTP ${res.status}`;
    throw new Error(hint);
  }
  return data;
}

async function commitWithPat() {
  const hint = $('#patHint');
  const btn = $('#patCommit');
  const token = $('#patToken')?.value.trim();
  const repo = ownerRepo($('#targetRepo')?.value || '');
  const c = composeState();
  if (!token) {
    toast('PAT 를 입력해 주세요.', 'bad');
    return;
  }
  if (!repo) {
    toast('내 저장소(owner/repo)를 먼저 입력해 주세요.', 'bad');
    return;
  }
  if (localProblems(c).length) {
    toast('SKILL.md 검증을 먼저 통과시켜 주세요.', 'bad');
    return;
  }
  btn.disabled = true;
  if (hint) hint.textContent = '토큰 확인 중…';
  try {
    const me = await githubApi('/user', { token });
    const repoInfo = await githubApi(`/repos/${repo}`, { token });
    const base = repoInfo.default_branch || 'main';
    const path = `skills/${c.slug}/SKILL.md`;
    const content = btoa(unescape(encodeURIComponent(c.full)));
    const usePr = Boolean($('#patPr')?.checked);
    const branch = usePr ? `skillforge/${c.slug}-${Date.now().toString(36)}` : base;

    if (usePr) {
      const ref = await githubApi(`/repos/${repo}/git/ref/heads/${base}`, { token });
      await githubApi(`/repos/${repo}/git/refs`, {
        method: 'POST',
        token,
        body: { ref: `refs/heads/${branch}`, sha: ref.object.sha },
      });
    }

    let existingSha = null;
    try {
      const existing = await githubApi(`/repos/${repo}/contents/${encodeURI(path)}?ref=${branch}`, { token });
      existingSha = existing.sha;
    } catch (err) {
      existingSha = null;
    }

    const put = await githubApi(`/repos/${repo}/contents/${encodeURI(path)}`, {
      method: 'PUT',
      token,
      body: {
        message: `feat(skills): ${existingSha ? 'update' : 'add'} ${c.slug}`,
        content,
        branch,
        ...(existingSha ? { sha: existingSha } : {}),
      },
    });

    let prUrl = '';
    if (usePr) {
      const pr = await githubApi(`/repos/${repo}/pulls`, {
        method: 'POST',
        token,
        body: {
          title: `feat(skills): ${c.slug}`,
          head: branch,
          base,
          body: `SkillForge에서 작성한 스킬입니다.\n\n${c.description}`,
        },
      });
      prUrl = pr.html_url;
    }

    if (hint) {
      hint.textContent = usePr
        ? `PR 생성 완료: ${prUrl}`
        : `커밋 완료: ${put.commit?.html_url || '저장소에서 확인하세요'}`;
    }
    toast(usePr ? 'PR 을 열었습니다.' : '저장소에 커밋했습니다.', 'ok');
    if (usePr && prUrl) window.open(prUrl, '_blank', 'noopener');
    if (me?.login) hint.textContent += ` (${me.login} 계정으로 커밋)`;
  } catch (err) {
    if (hint) hint.textContent = `커밋 실패: ${err.message}`;
    toast(`커밋 실패: ${err.message}`, 'bad');
  } finally {
    btn.disabled = false;
    $('#patToken').value = '';
  }
}

/* ─────────────── 초기화 ─────────────── */

export function initUpload() {
  const host = $('#view-upload');
  if (!host || host.dataset.bound) return;
  host.dataset.bound = '1';

  // 카테고리 옵션
  const catSel = $('#newCategory');
  if (catSel && !catSel.options.length) {
    catSel.innerHTML = (state.facets?.categories || [])
      .filter((c) => c.key !== 'all')
      .map((c) => `<option value="${esc(c.key)}">${esc(c.label)}</option>`)
      .join('');
  }
  const agentHost = $('#newAgents');
  if (agentHost && !agentHost.children.length) {
    agentHost.innerHTML = (state.facets?.agents || ['Claude Code', 'Codex', 'Cursor', 'Gemini CLI', 'Windsurf'])
      .map(
        (a, i) =>
          `<label class="check-pill"><input type="checkbox" value="${esc(a)}"${i === 0 ? ' checked' : ''}> ${esc(a)}</label>`
      )
      .join('');
  }

  const repoInput = $('#targetRepo');
  if (repoInput && store.targetRepo()) repoInput.value = store.targetRepo();
  updateSubmissionLinks();

  // 경로 A
  $('#importForm')?.addEventListener('submit', (event) => {
    event.preventDefault();
    runImport($('#importUrl')?.value.trim());
  });
  host.querySelectorAll('[data-example]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('#importUrl').value = btn.dataset.example;
      runImport(btn.dataset.example);
    });
  });

  // 경로 B
  const form = $('#composeForm');
  form?.addEventListener('input', () => runValidation());
  form?.addEventListener('submit', (event) => {
    event.preventDefault();
    registerComposed();
  });
  $('#composeZip')?.addEventListener('click', () => downloadComposed('zip'));
  $('#composeSkillMd')?.addEventListener('click', () => downloadComposed('md'));

  repoInput?.addEventListener('input', debounce(() => updateSubmissionLinks(), 200));
  $('#copyGhCommands')?.addEventListener('click', async () => {
    const ok = await copyText(ghCommands(composeState()));
    toast(ok ? '터미널 명령을 복사했습니다.' : '복사 실패', ok ? 'ok' : 'bad');
  });
  $('#patCommit')?.addEventListener('click', commitWithPat);

  runValidation();
}

function registerComposed() {
  const c = composeState();
  const problems = localProblems(c);
  if (problems.length) {
    setValidity('bad', `검사 필요 ${problems.length}건`, problems.join(' '));
    toast('입력값을 확인해 주세요.', 'bad');
    return;
  }
  const skill = buildLocalSkill(c);
  store.addUpload(skill);
  refreshLocalUploads();
  emit('library:changed');
  toast(`‘${skill.ko}’을(를) 허브에 등록했습니다.`, 'ok');
  openDetail(skill.slugKey);
}

async function downloadComposed(kind) {
  const c = composeState();
  if (!c.name || localProblems(c).length) {
    toast('이름·설명·본문을 먼저 채워 주세요.', 'bad');
    return;
  }
  try {
    if (kind === 'md') {
      downloadBlob(new Blob([c.full], { type: 'text/markdown;charset=utf-8' }), `${c.slug}-SKILL.md`);
      toast('SKILL.md 를 내려받았습니다.', 'ok');
      return;
    }
    const blob = await buildZip({
      slug: c.slug,
      name: c.slug,
      ko: c.ko,
      description: c.description,
      summary: c.description,
      repo: ownerRepo($('#targetRepo')?.value || '') || 'local/draft',
      category: c.category,
      license: '',
      skillMarkdown: c.full,
      files: c.scripts,
    });
    downloadBlob(blob, `${c.slug}.zip`);
    toast('.zip 번들을 내려받았습니다.', 'ok');
  } catch (err) {
    toast(`내려받기 실패: ${err.message}`, 'bad');
  }
}

export { composeState };
