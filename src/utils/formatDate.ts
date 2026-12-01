const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

export function formatDate(date: string | number | undefined, locale: string): string {
  if (!date) return '';
  const d = new Date(date);
  if (isNaN(d.getTime())) return String(date); // already a display string, pass through

  const opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' };

  // 1. Try Intl with the app locale
  try { return new Intl.DateTimeFormat(locale, opts).format(d); } catch {}

  // 2. Fall back to 'en'
  try { return new Intl.DateTimeFormat('en', opts).format(d); } catch {}

  // 3. Manual: "28 Nov 2026" — never returns a raw ISO string
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}
