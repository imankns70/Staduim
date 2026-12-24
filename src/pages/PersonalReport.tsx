import { useState } from 'react';
import type { ChampionshipData, ProfileData } from '../api/contracts';
import { tehranDate } from '../telegram';

const fa = (n: number) => n.toLocaleString('fa-IR');

async function shareCard(lines: string[]) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 900;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error();
  const fill = ctx.createLinearGradient(0, 0, 1080, 900);
  fill.addColorStop(0, '#176174');
  fill.addColorStop(1, '#071729');
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, 1080, 900);
  ctx.strokeStyle = '#c4ff6944';
  ctx.lineWidth = 4;
  ctx.strokeRect(36, 36, 1008, 828);
  ctx.textAlign = 'center';
  ctx.direction = 'rtl';
  ctx.textBaseline = 'middle';
  const font = getComputedStyle(document.body).fontFamily;
  lines.forEach((line, i) => {
    ctx.font = 'bold ' + (i === 1 ? 84 : 54) + 'px ' + font;
    ctx.fillStyle = i === 1 ? '#c4ff69' : '#fff';
    ctx.fillText(line, 540, 140 + i * (620 / (lines.length - 1)), 920);
  });
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error();
  const file = new File([blob], 'stadium.png', { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file] });
    return;
  }
  const link = document.createElement('a');
  link.download = file.name;
  link.href = URL.createObjectURL(blob);
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

export function PersonalReport({ result, monthly, alias }: {
  result: NonNullable<ProfileData['yesterday']>; monthly: ChampionshipData; alias: string | null;
}) {
  const [error, setError] = useState(false);
  const date = tehranDate.format(result.day);
  const facts = [
    result.best === 100 && 'هر پنج‌تا رو درست زدم!',
    result.exact > 0 && fa(result.exact) + ' پیش‌بینی دقیق',
  ].filter((line): line is string => !!line);
  const rank = monthly.myRank;
  return <div className="personal-report">
    <h3>کارنامهٔ من · {date}</h3>
    {result.best !== null && <p>بهترین دور چالش ‌ · ‌ {fa(result.best)} امتیاز</p>}
    {result.games > 0 && <p>از {fa(result.games)} بازی با نتیجهٔ قطعی، {fa(result.exact)} پیش‌بینی دقیق ‌ · ‌ {fa(result.points)} امتیاز</p>}
    {!result.games && result.best === null && <p>برای این روز هنوز نتیجه‌ای ثبت نشده.</p>}
    <strong>این ماه ‌ · ‌ {fa(monthly.myTotal)} امتیاز {rank && ' · رتبهٔ ' + fa(rank)}</strong>
    {monthly.gap !== null && <p>{fa(monthly.gap)} امتیاز تا رسیدن به رتبهٔ بعدی</p>}
    {!!facts.length && <button type="button" onClick={() => {
      setError(false);
      void shareCard(['استادیوم  ·  ' + date, alias || 'کارنامهٔ من', ...facts]).catch(reason => {
        if (reason?.name !== 'AbortError') setError(true);
      });
    }}>اشتراک‌گذاری کارت افتخار</button>}
    {error && <p role="alert">ساخت یا اشتراک‌گذاری کارت انجام نشد.</p>}
  </div>;
}
