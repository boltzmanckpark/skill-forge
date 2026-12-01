/**
 * Markdown 렌더러 — GitHub Flavored Markdown 의 흔한 부분집합.
 * 원문은 먼저 HTML 이스케이프하므로 원본 HTML/스크립트는 실행되지 않는다.
 */

import { esc } from './util.js';

function safeUrl(raw) {
  const url = String(raw || '').trim().replace(/^<|>$/g, '');
  if (/^(https?:|mailto:|#|\/|\.\/|\.\.\/)/i.test(url)) return url;
  if (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(url)) return `https://${url}`;
  return '';
}

function inline(text) {
  const codes = [];
  let out = esc(text);

  // 인라인 코드 먼저 떼어 낸다(내부 강조 무시)
  out = out.replace(/`([^`]+)`/g, (m, code) => {
    codes.push(code);
    return `\u0000C${codes.length - 1}\u0000`;
  });

  // 이미지 → 링크
  out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (m, alt, url) => {
    const href = safeUrl(url);
    if (!href) return esc(alt);
    return `<img src="${esc(href)}" alt="${esc(alt)}" loading="lazy">`;
  });

  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (m, label, url) => {
    const href = safeUrl(url);
    if (!href) return label;
    const external = /^https?:/i.test(href);
    return `<a href="${esc(href)}"${external ? ' target="_blank" rel="noopener noreferrer"' : ''}>${label}</a>`;
  });

  // 굵게 / 기울임 / 취소선
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  out = out.replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  out = out.replace(/(^|[\s(])_([^_\n]+)_(?=[\s.,)]|$)/g, '$1<em>$2</em>');
  out = out.replace(/~~([^~]+)~~/g, '<del>$1</del>');

  // 맨 URL 자동 링크
  out = out.replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:])/g, (m, pre, url) => {
    return `${pre}<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>`;
  });

  out = out.replace(/\u0000C(\d+)\u0000/g, (m, idx) => `<code>${codes[Number(idx)]}</code>`);
  return out;
}

function splitRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map((cell) => cell.trim());
}

function isTableSeparator(line) {
  return /^\s*\|?[\s:|-]*-{2,}[\s:|-]*\|?\s*$/.test(line) && line.includes('-') && line.includes('|');
}

function renderList(items) {
  const html = [];
  const stack = [];
  const closeItem = () => {
    const frame = stack[stack.length - 1];
    if (frame && frame.open) {
      html.push('</li>');
      frame.open = false;
    }
  };

  for (const item of items) {
    const tag = item.ordered ? 'ol' : 'ul';
    if (!stack.length) {
      html.push(`<${tag}>`);
      stack.push({ indent: item.indent, tag, open: false });
    } else if (item.indent > stack[stack.length - 1].indent) {
      html.push(`<${tag}>`);
      stack.push({ indent: item.indent, tag, open: false });
    } else {
      while (stack.length > 1 && item.indent < stack[stack.length - 1].indent) {
        closeItem();
        const frame = stack.pop();
        html.push(`</${frame.tag}>`);
      }
      closeItem();
    }
    const frame = stack[stack.length - 1];
    html.push(`<li>${inline(item.text)}`);
    frame.open = true;
  }

  while (stack.length) {
    closeItem();
    const frame = stack.pop();
    html.push(`</${frame.tag}>`);
  }
  return html.join('');
}

export function renderMarkdown(source) {
  const text = String(source || '').replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i += 1;
      continue;
    }

    // 코드 펜스
    const fence = line.match(/^\s*(`{3,}|~{3,})\s*([\w+-]*)\s*$/);
    if (fence) {
      const marker = fence[1][0];
      const lang = fence[2] || '';
      const buf = [];
      i += 1;
      while (i < lines.length && !new RegExp(`^\\s*${marker}{3,}\\s*$`).test(lines[i])) {
        buf.push(lines[i]);
        i += 1;
      }
      i += 1;
      out.push(
        `<pre${lang ? ` data-lang="${esc(lang)}"` : ''}><code>${esc(buf.join('\n'))}</code></pre>`
      );
      continue;
    }

    // 제목
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      out.push(`<h${level}>${inline(heading[2].replace(/\s+#+\s*$/, ''))}</h${level}>`);
      i += 1;
      continue;
    }

    // 수평선
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out.push('<hr>');
      i += 1;
      continue;
    }

    // 표
    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const head = splitRow(line);
      const aligns = splitRow(lines[i + 1]).map((c) => {
        const left = c.startsWith(':');
        const right = c.endsWith(':');
        if (left && right) return 'center';
        if (right) return 'right';
        return left ? 'left' : '';
      });
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        rows.push(splitRow(lines[i]));
        i += 1;
      }
      const th = head
        .map((cell, idx) => `<th${aligns[idx] ? ` style="text-align:${aligns[idx]}"` : ''}>${inline(cell)}</th>`)
        .join('');
      const body = rows
        .map(
          (row) =>
            `<tr>${row
              .map((cell, idx) => `<td${aligns[idx] ? ` style="text-align:${aligns[idx]}"` : ''}>${inline(cell)}</td>`)
              .join('')}</tr>`
        )
        .join('');
      out.push(`<table><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table>`);
      continue;
    }

    // 인용
    if (/^\s*>/.test(line)) {
      const buf = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        buf.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      out.push(`<blockquote>${renderMarkdown(buf.join('\n'))}</blockquote>`);
      continue;
    }

    // 목록
    if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) {
        const m = lines[i].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
        items.push({
          indent: m[1].replace(/\t/g, '  ').length,
          ordered: /\d/.test(m[2]),
          text: m[3],
        });
        i += 1;
        // 이어지는 들여쓰기 줄은 항목에 붙인다
        while (
          i < lines.length &&
          lines[i].trim() &&
          /^\s{2,}/.test(lines[i]) &&
          !/^\s*([-*+]|\d+[.)])\s+/.test(lines[i]) &&
          !/^\s*(`{3,}|~{3,})/.test(lines[i])
        ) {
          items[items.length - 1].text += ` ${lines[i].trim()}`;
          i += 1;
        }
      }
      out.push(renderList(items));
      continue;
    }

    // 문단
    const para = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\s*(#{1,6})\s+/.test(lines[i]) &&
      !/^\s*(`{3,}|~{3,})/.test(lines[i]) &&
      !/^\s*>/.test(lines[i]) &&
      !/^\s*([-*+]|\d+[.)])\s+/.test(lines[i]) &&
      !/^\s*([-*_])(\s*\1){2,}\s*$/.test(lines[i]) &&
      !(lines[i].includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      para.push(lines[i]);
      i += 1;
    }
    if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`);
  }

  return out.join('\n');
}
