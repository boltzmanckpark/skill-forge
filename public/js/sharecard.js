/* 1080×1350 공유 카드 PNG 생성 */

import { esc, downloadBlob, fmtNum, toast, categoryLabel } from './util.js';

function wrap(ctx, text, maxWidth) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function buildShareCanvas(skill) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, 1080, 1350);
  bg.addColorStop(0, '#171210');
  bg.addColorStop(0.55, '#1e1712');
  bg.addColorStop(1, '#120f0d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1080, 1350);

  const glow = ctx.createRadialGradient(880, 120, 20, 880, 120, 760);
  glow.addColorStop(0, 'rgba(255,122,61,0.30)');
  glow.addColorStop(0.55, 'rgba(255,122,61,0.06)');
  glow.addColorStop(1, 'rgba(255,122,61,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1080, 1350);

  // 테두리
  ctx.strokeStyle = 'rgba(255,170,120,0.20)';
  ctx.lineWidth = 2;
  ctx.strokeRect(44, 44, 1080 - 88, 1350 - 88);

  const sans = '"Pretendard", -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif';
  const mono = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

  // 상단 브랜드
  ctx.fillStyle = '#f0c274';
  ctx.font = `600 30px ${mono}`;
  ctx.fillText('⚒ SKILLFORGE', 88, 132);
  ctx.fillStyle = 'rgba(245,236,226,0.55)';
  ctx.font = `400 24px ${sans}`;
  ctx.fillText('SKILL.md는 GitHub에 · 발견은 여기서', 88, 176);

  // 카테고리 칩
  const chipText = categoryLabel(skill.category || 'dev');
  ctx.font = `600 26px ${sans}`;
  const chipW = ctx.measureText(chipText).width + 44;
  ctx.fillStyle = 'rgba(255,122,61,0.16)';
  ctx.strokeStyle = 'rgba(255,122,61,0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(88, 236, chipW, 54, 27);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ff9a66';
  ctx.fillText(chipText, 110, 273);

  // 제목
  ctx.fillStyle = '#f8efe6';
  ctx.font = `700 72px ${sans}`;
  const titleLines = wrap(ctx, skill.ko || skill.name, 900).slice(0, 3);
  let y = 400;
  for (const line of titleLines) {
    ctx.fillText(line, 88, y);
    y += 88;
  }

  // 레포
  ctx.fillStyle = 'rgba(240,194,116,0.92)';
  ctx.font = `500 30px ${mono}`;
  ctx.fillText(skill.repo || '', 88, y + 16);
  y += 84;

  // 구분선
  ctx.strokeStyle = 'rgba(245,236,226,0.16)';
  ctx.beginPath();
  ctx.moveTo(88, y);
  ctx.lineTo(1080 - 88, y);
  ctx.stroke();
  y += 62;

  // 설명
  ctx.fillStyle = 'rgba(245,236,226,0.86)';
  ctx.font = `400 36px ${sans}`;
  const descLines = wrap(ctx, skill.summary || skill.description || '', 880).slice(0, 7);
  for (const line of descLines) {
    ctx.fillText(line, 88, y);
    y += 54;
  }

  // 태그
  y += 26;
  ctx.font = `500 24px ${mono}`;
  let x = 88;
  for (const tag of (skill.tags || []).slice(0, 5)) {
    const label = `#${tag}`;
    const w = ctx.measureText(label).width + 32;
    if (x + w > 992) break;
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.roundRect(x, y - 22, w, 44, 22);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(245,236,226,0.72)';
    ctx.fillText(label, x + 16, y + 8);
    x += w + 12;
  }

  // 통계 박스
  const boxY = 1090;
  ctx.fillStyle = 'rgba(255,255,255,0.04)';
  ctx.strokeStyle = 'rgba(245,236,226,0.14)';
  ctx.beginPath();
  ctx.roundRect(88, boxY, 904, 120, 18);
  ctx.fill();
  ctx.stroke();

  const licenseShort = (() => {
    const generic = new Set(['', '라이선스 없음', '확인 불가(API 한도)', '기타']);
    const repoLicense = skill.repoLicense || '';
    const skillLicense = skill.license || '';
    if (repoLicense && !generic.has(repoLicense) && repoLicense.length <= 12) return repoLicense;
    if (skillLicense && !generic.has(skillLicense) && skillLicense.length <= 12) return skillLicense;
    return '저장소 정책';
  })();
  const stats = [
    ['★ GitHub', fmtNum(skill.stars)],
    ['⑂ Fork', fmtNum(skill.forks)],
    ['◷ 최근', (skill.pushedAt || '').slice(0, 10).replace(/-/g, '.') || '–'],
    ['⚖ License', licenseShort],
  ];
  const colW = 904 / stats.length;
  stats.forEach(([label, value], idx) => {
    const cx = 88 + colW * idx + 24;
    ctx.fillStyle = 'rgba(245,236,226,0.55)';
    ctx.font = `500 22px ${sans}`;
    ctx.fillText(label, cx, boxY + 44);
    ctx.fillStyle = '#f8efe6';
    ctx.font = `600 30px ${mono}`;
    let text = String(value);
    while (ctx.measureText(text).width > colW - 40 && text.length > 4) text = `${text.slice(0, -2)}…`;
    ctx.fillText(text, cx, boxY + 88);
  });

  // 하단
  ctx.fillStyle = 'rgba(245,236,226,0.45)';
  ctx.font = `400 24px ${mono}`;
  const url = `github.com/${skill.repo || ''}`;
  ctx.fillText(url.slice(0, 64), 88, 1280);
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255,122,61,0.85)';
  ctx.fillText('skillforge', 992, 1280);
  ctx.textAlign = 'left';

  return canvas;
}

export function shareCard(skill) {
  if (!skill) return;
  try {
    const canvas = buildShareCanvas(skill);
    canvas.toBlob((blob) => {
      if (!blob) {
        toast('공유 카드 생성에 실패했습니다.', 'bad');
        return;
      }
      downloadBlob(blob, `skillforge-${skill.slug || 'skill'}-card.png`);
      window.__forgeShareCard = { slug: skill.slug, bytes: blob.size };
      toast('1080×1350 공유 카드를 저장했습니다.', 'ok');
    }, 'image/png');
  } catch (err) {
    toast(`공유 카드 실패: ${err.message}`, 'bad');
  }
}

export { esc };
