const USE_12H_LANGS = new Set(['en', 'hi', 'bn', 'ur', 'ar', 'ko', 'fil']);

const AM_LABELS: Record<string, string> = { ar: 'ص', ko: '오전' };
const PM_LABELS: Record<string, string> = { ar: 'م', ko: '오후' };

function baseLang(lang: string): string {
  return lang.split('-')[0].toLowerCase();
}

export function uses12h(lang: string): boolean {
  return USE_12H_LANGS.has(baseLang(lang));
}

export function getAmLabel(lang: string): string {
  return AM_LABELS[baseLang(lang)] ?? 'AM';
}

export function getPmLabel(lang: string): string {
  return PM_LABELS[baseLang(lang)] ?? 'PM';
}

export function formatTime(hour: number, minute: number, lang: string): string {
  const mins = String(minute).padStart(2, '0');
  if (uses12h(lang)) {
    const isPM = hour >= 12;
    const h12 = hour === 0 ? 12 : hour > 12 ? hour - 12 : hour;
    return `${h12}:${mins} ${isPM ? getPmLabel(lang) : getAmLabel(lang)}`;
  }
  return `${String(hour).padStart(2, '0')}:${mins}`;
}
