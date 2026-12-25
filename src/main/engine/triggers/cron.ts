/**
 * A small cron reader for schedule triggers: five fields
 * (minute hour day-of-month month day-of-week) with *, lists, ranges, steps
 * and names (jan, mon), plus @hourly, @daily, @weekly, @monthly, @yearly.
 * Times are read in the given IANA time zone (default: the computer's).
 */

export interface CronSpec {
  minutes: Set<number>
  hours: Set<number>
  days: Set<number>
  months: Set<number>
  weekdays: Set<number>
  /** Day-of-month and day-of-week were both restricted: either may match (classic cron). */
  dayOr: boolean
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

const ALIASES: Record<string, string> = {
  '@hourly': '0 * * * *',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@weekly': '0 0 * * 0',
  '@monthly': '0 0 1 * *',
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *'
}

function field(
  src: string,
  min: number,
  max: number,
  names: string[] | null,
  label: string
): Set<number> {
  const out = new Set<number>()
  const value = (s: string): number => {
    const named = names?.indexOf(s.toLowerCase()) ?? -1
    if (named !== -1) return named + (names === MONTHS ? 1 : 0)
    if (!/^\d+$/.test(s)) throw new Error(`"${s}" isn't a valid ${label}.`)
    return Number(s)
  }
  for (const part of src.split(',')) {
    const [range, stepText] = part.split('/')
    const step = stepText === undefined ? 1 : Number(stepText)
    if (!Number.isInteger(step) || step < 1) throw new Error(`"${part}" has a bad step.`)
    let lo: number
    let hi: number
    if (range === '*' || range === undefined || range === '') {
      lo = min
      hi = max
    } else if (range.includes('-')) {
      const [a, b] = range.split('-')
      lo = value(a ?? '')
      hi = value(b ?? '')
    } else {
      lo = value(range)
      hi = stepText === undefined ? lo : max
    }
    if (lo < min || hi > max || lo > hi)
      throw new Error(`"${part}" is out of range for the ${label}.`)
    // Day of the week: 7 is Sunday, same as 0.
    for (let v = lo; v <= hi; v += step) out.add(label === 'day of the week' && v === 7 ? 0 : v)
  }
  return out
}

export function parseCron(expr: string): CronSpec {
  const text = ALIASES[expr.trim().toLowerCase()] ?? expr.trim()
  const parts = text.split(/\s+/)
  if (parts.length !== 5)
    throw new Error('A schedule needs five parts: minute, hour, day, month and day of the week.')
  const [mi, ho, dom, mo, dow] = parts as [string, string, string, string, string]
  return {
    minutes: field(mi, 0, 59, null, 'minute'),
    hours: field(ho, 0, 23, null, 'hour'),
    days: field(dom, 1, 31, null, 'day of the month'),
    months: field(mo, 1, 12, MONTHS, 'month'),
    weekdays: field(dow, 0, 7, DAYS, 'day of the week'),
    dayOr: dom !== '*' && dow !== '*'
  }
}

/** Plain-words problem with a cron expression, or null when it's fine. */
export function checkCron(expr: string): string | null {
  try {
    parseCron(expr)
    return null
  } catch (e) {
    return (e as Error).message
  }
}

interface Wall {
  minute: number
  hour: number
  day: number
  month: number
  weekday: number
}

const formatters = new Map<string, Intl.DateTimeFormat>()

function wallTime(d: Date, timeZone?: string): Wall {
  const key = timeZone ?? ''
  let f = formatters.get(key)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      minute: 'numeric',
      hour: 'numeric',
      day: 'numeric',
      month: 'numeric',
      weekday: 'short'
    })
    formatters.set(key, f)
  }
  const parts = Object.fromEntries(f.formatToParts(d).map((p) => [p.type, p.value]))
  return {
    minute: Number(parts.minute),
    hour: Number(parts.hour) % 24,
    day: Number(parts.day),
    month: Number(parts.month),
    weekday: DAYS.indexOf(String(parts.weekday).slice(0, 3).toLowerCase())
  }
}

function dayMatches(spec: CronSpec, w: Wall): boolean {
  const dom = spec.days.has(w.day)
  const dow = spec.weekdays.has(w.weekday)
  return spec.dayOr ? dom || dow : dom && dow
}

/**
 * The next time strictly after `after` that the schedule fires, or null if
 * none within about four years (e.g. "0 0 31 2 *").
 */
export function nextRun(spec: CronSpec, after: Date, timeZone?: string): Date | null {
  let t = Math.floor(after.getTime() / 60_000) * 60_000 + 60_000
  const limit = t + 4 * 366 * 24 * 60 * 60_000
  while (t < limit) {
    const w = wallTime(new Date(t), timeZone)
    if (!spec.months.has(w.month) || !dayMatches(spec, w)) {
      // Jump to the next local midnight (DST drift is fixed by the hour check).
      t += ((23 - w.hour) * 60 + (60 - w.minute)) * 60_000
      continue
    }
    if (!spec.hours.has(w.hour)) {
      t += (60 - w.minute) * 60_000
      continue
    }
    if (!spec.minutes.has(w.minute)) {
      t += 60_000
      continue
    }
    return new Date(t)
  }
  return null
}
