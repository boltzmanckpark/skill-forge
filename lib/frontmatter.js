/**
 * SKILL.md YAML frontmatter 파서 (외부 라이브러리 없이 동작하는 서브셋).
 *
 * 지원:
 *   key: value
 *   key: "따옴표 문자열" / '작은따옴표'
 *   key:
 *     nested: value        (2칸 들여쓰기 중첩 맵)
 *   key:
 *     - item               (블록 시퀀스)
 *   key: [a, b, c]         (인라인 시퀀스)
 *   key: |                 (리터럴 블록)
 *   key: >                 (폴디드 블록)
 *   # 주석, 빈 줄
 *
 * 지원하지 않는 YAML(앵커, 태그, 멀티 도큐먼트)은 만나면 원문 문자열로 남기고
 * warnings 에 기록한다. 파싱 실패가 곧 스킬 무효는 아니므로 호출부가 판단한다.
 */

const BOOL_TRUE = new Set(['true', 'yes', 'on']);
const BOOL_FALSE = new Set(['false', 'no', 'off']);

function unquote(value) {
  const v = value.trim();
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
    const inner = v.slice(1, -1);
    try {
      return JSON.parse(`"${inner.replace(/\n/g, '\\n')}"`);
    } catch (err) {
      return inner.replace(/\\"/g, '"').replace(/\\n/g, '\n').replace(/\\\\/g, '\\');
    }
  }
  if (v.length >= 2 && v.startsWith("'") && v.endsWith("'")) {
    return v.slice(1, -1).replace(/''/g, "'");
  }
  return v;
}

function coerce(value) {
  const v = value.trim();
  if (v === '') return '';
  const lower = v.toLowerCase();
  if (BOOL_TRUE.has(lower)) return true;
  if (BOOL_FALSE.has(lower)) return false;
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  if (v.startsWith('[') && v.endsWith(']')) {
    const inner = v.slice(1, -1).trim();
    if (!inner) return [];
    const parts = [];
    let buf = '';
    let quote = null;
    for (const ch of inner) {
      if (quote) {
        buf += ch;
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        buf += ch;
        continue;
      }
      if (ch === ',') {
        parts.push(buf);
        buf = '';
        continue;
      }
      buf += ch;
    }
    if (buf.trim()) parts.push(buf);
    return parts.map((p) => unquote(p));
  }
  return unquote(v);
}

/** '---' 로 감싼 머리말을 { data, body } 로 나눈다. */
export function splitFrontmatter(text) {
  const source = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const warnings = [];
  if (!/^---[ \t]*\n/.test(source)) {
    return { data: {}, body: source, raw: '', warnings: ['frontmatter 없음'], hasFrontmatter: false };
  }
  const lines = source.split('\n');
  let end = -1;
  for (let i = 1; i < lines.length; i += 1) {
    if (/^---[ \t]*$/.test(lines[i])) {
      end = i;
      break;
    }
  }
  if (end === -1) {
    return { data: {}, body: source, raw: '', warnings: ['frontmatter 종료 --- 없음'], hasFrontmatter: false };
  }
  const raw = lines.slice(1, end).join('\n');
  const body = lines.slice(end + 1).join('\n').replace(/^\n+/, '');
  return { data: parseYamlSubset(raw, warnings), body, raw, warnings, hasFrontmatter: true };
}

/** 들여쓰기 기반 YAML 서브셋 파서 */
export function parseYamlSubset(raw, warnings = []) {
  const root = {};
  const lines = String(raw || '').split('\n');
  // 스택: { indent, node }
  const stack = [{ indent: -1, node: root }];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || /^\s*#/.test(line)) {
      i += 1;
      continue;
    }
    const indent = line.match(/^ */)[0].length;
    const trimmed = line.slice(indent);
    const isListItem = /^-(\s|$)/.test(trimmed);

    // 현재 들여쓰기보다 깊은 항목을 담을 부모를 찾는다.
    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) stack.pop();
    const parent = stack[stack.length - 1].node;

    if (isListItem) {
      if (!Array.isArray(parent)) {
        // 부모가 배열이 아니면 (key 없이 시작한 리스트) 버린다.
        warnings.push(`리스트 위치 오류: ${trimmed.slice(0, 40)}`);
        i += 1;
        continue;
      }
      const itemText = trimmed.replace(/^-\s?/, '');
      const nested = itemText.match(/^([\w.-]+):\s*(.*)$/);
      if (nested) {
        const obj = {};
        obj[nested[1]] = nested[2] === '' ? null : coerce(nested[2]);
        parent.push(obj);
        stack.push({ indent, node: obj });
        i += 1;
        continue;
      }
      parent.push(coerce(itemText));
      i += 1;
      continue;
    }

    const kv = trimmed.match(/^([^:#][^:]*?):(?:\s+(.*))?$/);
    if (!kv) {
      warnings.push(`해석하지 못한 줄: ${trimmed.slice(0, 60)}`);
      i += 1;
      continue;
    }
    const key = kv[1].trim();
    const rest = kv[2] === undefined ? '' : kv[2];

    if (Array.isArray(parent)) {
      // 배열 안의 key: value → 마지막 객체 항목에 붙인다.
      const last = parent[parent.length - 1];
      if (last && typeof last === 'object') last[key] = coerce(rest);
      i += 1;
      continue;
    }

    if (rest !== '' && /^[|>][-+]?$/.test(rest.trim())) {
      const folded = rest.trim()[0] === '>';
      const collected = [];
      i += 1;
      let blockIndent = null;
      while (i < lines.length) {
        const l = lines[i];
        if (l.trim() === '') {
          collected.push('');
          i += 1;
          continue;
        }
        const ind = l.match(/^ */)[0].length;
        if (ind <= indent) break;
        if (blockIndent === null) blockIndent = ind;
        collected.push(l.slice(Math.min(ind, blockIndent)));
        i += 1;
      }
      while (collected.length && collected[collected.length - 1] === '') collected.pop();
      parent[key] = folded ? collected.join(' ').replace(/\s+/g, ' ').trim() : collected.join('\n');
      continue;
    }

    if (rest === '') {
      // 다음 줄을 보고 중첩 맵/리스트/빈 값 결정
      let kind = 'empty';
      let j = i + 1;
      while (j < lines.length && !lines[j].trim()) j += 1;
      if (j < lines.length) {
        const nextIndent = lines[j].match(/^ */)[0].length;
        const nextTrim = lines[j].slice(nextIndent);
        if (nextIndent > indent) kind = /^-(\s|$)/.test(nextTrim) ? 'list' : 'map';
      }
      if (kind === 'list') {
        const arr = [];
        parent[key] = arr;
        stack.push({ indent, node: arr });
      } else if (kind === 'map') {
        const obj = {};
        parent[key] = obj;
        stack.push({ indent, node: obj });
      } else {
        parent[key] = '';
      }
      i += 1;
      continue;
    }

    parent[key] = coerce(rest);
    i += 1;
  }
  return root;
}

/** SKILL.md 표준 필드를 뽑아 정규화한다. */
export function parseSkillMarkdown(text, meta = {}) {
  const parsed = splitFrontmatter(text);
  const data = parsed.data || {};
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  const description = typeof data.description === 'string' ? data.description.trim() : '';
  const compatibility = data.compatibility ?? data.compatible ?? data.agents ?? null;
  const license = typeof data.license === 'string' ? data.license.trim() : '';
  const allowedTools = data['allowed-tools'] ?? data.allowedTools ?? null;
  const metadata = data.metadata && typeof data.metadata === 'object' ? data.metadata : null;

  const known = new Set([
    'name',
    'description',
    'license',
    'compatibility',
    'compatible',
    'agents',
    'allowed-tools',
    'allowedTools',
    'metadata',
    'version',
    'author',
  ]);
  const extra = Object.entries(data).filter(([k]) => !known.has(k));

  const problems = [];
  if (!parsed.hasFrontmatter) problems.push('YAML frontmatter(---)가 없습니다.');
  if (!name) problems.push('name 필드가 비어 있습니다.');
  else if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(name)) {
    problems.push('name 은 소문자·숫자·하이픈(64자 이내)이어야 합니다.');
  }
  if (!description) problems.push('description 이 비어 있습니다.');
  else if (description.length < 20) problems.push('description 이 너무 짧습니다(20자 이상 권장).');
  else if (description.length > 1024) problems.push('description 이 1024자를 넘습니다.');
  if (!parsed.body.trim()) problems.push('본문(지침)이 비어 있습니다.');

  return {
    frontmatter: data,
    body: parsed.body,
    rawFrontmatter: parsed.raw,
    compatibility,
    license,
    allowedTools,
    metadata,
    extraFields: extra,
    name,
    description,
    problems,
    valid: problems.length === 0,
    warnings: parsed.warnings,
    hasFrontmatter: parsed.hasFrontmatter,
    size: Buffer.byteLength(String(text || ''), 'utf8'),
    lines: String(text || '').split('\n').length,
    meta,
  };
}
