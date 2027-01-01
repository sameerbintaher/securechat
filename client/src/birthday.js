// A birthday is "YYYY-MM-DD", or "--MM-DD" when its owner hides the year.
export function parseBirthday(value) {
  const m = /^(\d{4}|-)-(\d{2})-(\d{2})$/.exec(value || '');
  return m && { year: m[1] === '-' ? null : Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

export function birthdayLabel(value, locale) {
  const b = parseBirthday(value);
  if (!b) return '';
  // 2000 is a leap year, so 29 February survives when there is no year to show.
  return new Date(b.year ?? 2000, b.month - 1, b.day).toLocaleDateString(locale, { day: 'numeric', month: 'long', ...(b.year && { year: 'numeric' }) });
}

// 0 means today. 29 February is celebrated on 1 March in other years.
export function daysUntilBirthday(value, now = new Date()) {
  const b = parseBirthday(value);
  if (!b) return null;
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  let next = Date.UTC(now.getFullYear(), b.month - 1, b.day);
  if (next < today) next = Date.UTC(now.getFullYear() + 1, b.month - 1, b.day);
  return Math.round((next - today) / 86_400_000);
}

export const daysInMonth = (year, month) => new Date(year, month, 0).getDate();
