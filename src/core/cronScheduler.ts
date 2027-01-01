const MACRO_MAP: Record<string, string> = {
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly': '0 * * * *',
};

function matchesCronField(field: string, value: number, isDayOfWeek = false): boolean {
  const parts = field.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return false;

  for (const part of parts) {
    const [rangePart, stepStr] = part.split('/');
    const step = stepStr !== undefined ? Number(stepStr) : 1;
    if (!Number.isInteger(step) || step <= 0) continue;

    if (rangePart === '*') {
      if (value % step === 0) return true;
      continue;
    }

    if (rangePart?.includes('-')) {
      const [startStr, endStr] = rangePart.split('-');
      const start = Number(startStr);
      const end = Number(endStr);
      if (!Number.isInteger(start) || !Number.isInteger(end)) continue;

      const normalizedVal = isDayOfWeek && value === 0 && end === 7 ? 7 : value;
      if (normalizedVal >= start && normalizedVal <= end && (normalizedVal - start) % step === 0) {
        return true;
      }
      continue;
    }

    const exact = Number(rangePart);
    if (Number.isInteger(exact)) {
      if (isDayOfWeek && exact === 7 && value === 0) return true;
      if (exact === value) return true;
    }
  }

  return false;
}

export function shouldCronRunAt(expr: string, date: Date): boolean {
  const trimmed = expr.trim().toLowerCase();
  const expanded = MACRO_MAP[trimmed] ?? trimmed;
  const parts = expanded.split(/\s+/);
  if (parts.length !== 5) return false;

  const [minF, hourF, domF, monF, dowF] = parts as [string, string, string, string, string];
  const minute = date.getMinutes();
  const hour = date.getHours();
  const dom = date.getDate();
  const month = date.getMonth() + 1;
  const dow = date.getDay();

  return (
    matchesCronField(minF, minute) &&
    matchesCronField(hourF, hour) &&
    matchesCronField(domF, dom) &&
    matchesCronField(monF, month) &&
    matchesCronField(dowF, dow, true)
  );
}
