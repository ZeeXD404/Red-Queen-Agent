const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export interface CronValidationResult {
  valid: boolean;
  humanReadable: string;
  error?: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function parseIntStrict(token: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(token)) return null;
  const val = parseInt(token, 10);
  return val >= min && val <= max ? val : null;
}

function formatDayOfWeek(dow: string): string | null {
  if (dow === '*') return null;
  if (dow === '1-5') return 'weekdays (Mon–Fri)';
  if (dow === '0,6' || dow === '6,0') return 'weekends';
  const parts = dow.split(',');
  const mapped: string[] = [];
  for (const p of parts) {
    const idx = parseIntStrict(p, 0, 7);
    if (idx === null) return `day-of-week ${dow}`;
    mapped.push(DAY_NAMES[idx % 7] ?? p);
  }
  return mapped.join(', ');
}

export function formatCronExpression(expr: string): CronValidationResult {
  const trimmed = expr.trim();
  if (!trimmed) {
    return { valid: false, humanReadable: 'Empty schedule', error: 'Cron expression is required' };
  }

  // Support shorthand macros
  const lower = trimmed.toLowerCase();
  if (lower === '@hourly') return { valid: true, humanReadable: 'Every hour at :00' };
  if (lower === '@daily' || lower === '@midnight') return { valid: true, humanReadable: 'Every day at 00:00' };
  if (lower === '@weekly') return { valid: true, humanReadable: 'Every Sunday at 00:00' };
  if (lower === '@monthly') return { valid: true, humanReadable: 'Monthly on day 1 at 00:00' };

  const fields = trimmed.split(/\s+/);
  if (fields.length !== 5) {
    return {
      valid: false,
      humanReadable: trimmed,
      error: `Expected 5 fields (min hour dom mon dow), got ${fields.length}`,
    };
  }

  const [min, hour, dom, mon, dow] = fields;

  // Validate basic field syntax
  const fieldRe = /^(\*|\*\/\d+|\d+(-\d+)?(,\d+(-\d+)?)*)$/;
  if (![min, hour, dom, mon, dow].every((f) => fieldRe.test(f))) {
    return {
      valid: false,
      humanReadable: trimmed,
      error: 'Invalid cron token syntax',
    };
  }

  // Step minutes: */N * * * *
  if (min.startsWith('*/') && hour === '*' && dom === '*' && mon === '*' && dow === '*') {
    const step = parseIntStrict(min.slice(2), 1, 59);
    if (step === null) {
      return { valid: false, humanReadable: trimmed, error: 'Minute step must be 1–59' };
    }
    return {
      valid: true,
      humanReadable: step === 1 ? 'Every minute' : `Every ${step} minutes`,
    };
  }

  // Hourly at fixed minute: M * * * * or M */H * * *
  const minVal = parseIntStrict(min, 0, 59);
  if (minVal !== null && hour === '*' && dom === '*' && mon === '*' && dow === '*') {
    return {
      valid: true,
      humanReadable: `Every hour at :${pad2(minVal)}`,
    };
  }

  if (minVal !== null && hour.startsWith('*/') && dom === '*' && mon === '*' && dow === '*') {
    const stepH = parseIntStrict(hour.slice(2), 1, 23);
    if (stepH === null) {
      return { valid: false, humanReadable: trimmed, error: 'Hour step must be 1–23' };
    }
    return {
      valid: true,
      humanReadable: `Every ${stepH} hours at :${pad2(minVal)}`,
    };
  }

  const hourVal = parseIntStrict(hour, 0, 23);
  if (minVal !== null && hourVal !== null) {
    const timeStr = `${pad2(hourVal)}:${pad2(minVal)}`;
    if (dom === '*' && mon === '*' && dow === '*') {
      return { valid: true, humanReadable: `Every day at ${timeStr}` };
    }
    if (dom === '*' && mon === '*' && dow !== '*') {
      const dowStr = formatDayOfWeek(dow);
      return { valid: true, humanReadable: `On ${dowStr} at ${timeStr}` };
    }
    const domVal = parseIntStrict(dom, 1, 31);
    if (domVal !== null && mon === '*' && dow === '*') {
      return { valid: true, humanReadable: `Monthly on day ${domVal} at ${timeStr}` };
    }
    const monVal = parseIntStrict(mon, 1, 12);
    if (domVal !== null && monVal !== null && dow === '*') {
      const monName = MONTH_NAMES[monVal - 1] ?? mon;
      return { valid: true, humanReadable: `Every ${monName} ${domVal} at ${timeStr}` };
    }
  }

  return {
    valid: true,
    humanReadable: `Schedule (${min} ${hour} ${dom} ${mon} ${dow})`,
  };
}

export const CRON_PRESETS: Array<{ label: string; expr: string }> = [
  { label: 'Every 15 min', expr: '*/15 * * * *' },
  { label: 'Hourly', expr: '0 * * * *' },
  { label: 'Daily 09:00', expr: '0 9 * * *' },
  { label: 'Weekdays 08:30', expr: '30 8 * * 1-5' },
  { label: 'Weekly Sun', expr: '0 0 * * 0' },
];
