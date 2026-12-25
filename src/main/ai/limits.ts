import type { AiErrorCode } from '@shared/types'

/**
 * Plan-limit and rate-limit detection for the CLIs, from the messages they print.
 *
 * Claude Code (https://code.claude.com/docs/en/errors, Dec 2026):
 *   "You've hit your session limit · resets 3:45pm", "… weekly limit · resets Mon 12:00am",
 *   "… Opus limit …", "Usage limit reached", "Out of usage credits", "Credit balance is too low",
 *   rate limits: "Server is temporarily limiting requests", "Request rejected (429)",
 *   overload: "Repeated 529 Overloaded errors", "… is experiencing high load".
 * Codex: "You've hit your usage limit … try again in 2 hours 5 minutes", `usage_limit_reached`,
 *   429 / "rate limit" for short-term limits.
 */

const USAGE =
  /hit your (?:\w+ )?(?:usage |session |weekly )?limit|usage limit|usage_limit_reached|usage credits ran out|out of usage credits|credit balance is too low|limit reached/i
const RATE =
  /temporarily limiting requests|request rejected \(429\)|\b429\b|rate[ _-]?limit|too many requests|overloaded|\b529\b|high load/i

export function classifyLimit(text: string): AiErrorCode | null {
  if (USAGE.test(text)) return 'usage_limit'
  if (RATE.test(text)) return 'rate_limit'
  return null
}

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

/**
 * When a limit lifts, as an ISO time, from texts like "resets 3:45pm",
 * "resets Mon 12:00am", "…|1767225600" (epoch seconds) or "try again in
 * 2 hours 5 minutes". Clock times are the user's local time (the CLI runs on
 * the same machine), taken as the next time that clock time comes round.
 */
export function parseResetTime(text: string, now: Date = new Date()): string | undefined {
  const epoch = /\|(\d{10})\b/.exec(text)
  if (epoch) return new Date(Number(epoch[1]) * 1000).toISOString()

  const clock =
    /resets?\s+(?:at\s+)?(?:(sun|mon|tue|wed|thu|fri|sat)[a-z]*\.?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i.exec(
      text
    )
  if (clock) {
    let hour = Number(clock[2]) % 12
    if (clock[4]!.toLowerCase() === 'pm') hour += 12
    const minute = Number(clock[3] ?? 0)
    const at = new Date(now)
    at.setSeconds(0, 0)
    at.setHours(hour, minute)
    if (clock[1]) {
      const want = DAYS.indexOf(clock[1].toLowerCase())
      let add = (want - at.getDay() + 7) % 7
      if (add === 0 && at <= now) add = 7
      at.setDate(at.getDate() + add)
    } else if (at <= now) {
      at.setDate(at.getDate() + 1)
    }
    return at.toISOString()
  }

  const rel =
    /try again in\s+(?:(\d+)\s*days?)?[\s,and]*(?:(\d+)\s*h(?:ours?|rs?)?)?[\s,and]*(?:(\d+)\s*m(?:in(?:ute)?s?)?)?/i.exec(
      text
    )
  if (rel && (rel[1] || rel[2] || rel[3])) {
    const ms =
      (Number(rel[1] ?? 0) * 24 * 60 + Number(rel[2] ?? 0) * 60 + Number(rel[3] ?? 0)) * 60_000
    return new Date(now.getTime() + ms).toISOString()
  }
  return undefined
}

/** "3:45 pm" (or "Mon 3:45 pm" when it's not today), in the user's own clock. */
export function friendlyTime(iso: string, now: Date = new Date()): string {
  const d = new Date(iso)
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  if (d.toDateString() === now.toDateString()) return time
  return `${d.toLocaleDateString([], { weekday: 'short' })} ${time}`
}
