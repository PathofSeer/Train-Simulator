/**
 * Format a duration in seconds as `M:SS` (preserving leading minus for overdue/negative values).
 */
export function formatMMSS(sec: number): string {
  const neg = sec < 0;
  const s = Math.abs(Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${neg ? '-' : ''}${m}:${r < 10 ? '0' : ''}${r}`;
}
