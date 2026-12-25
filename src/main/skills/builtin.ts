/**
 * Skills that ship with the app. They are written into the skills folder the
 * first time it is used, so they have a path on disk (agents can load them as
 * Claude Code skills) and the user can edit or delete them like any other.
 */
export interface BuiltinSkill {
  id: string
  title: string
  description: string
  suggestedTools?: string[]
  body: string
}

export const BUILTIN_SKILLS: BuiltinSkill[] = [
  {
    id: 'hook-writing',
    title: 'Hook writing',
    description:
      'Write scroll-stopping opening lines for short-form videos (TikTok, Reels, Shorts). Use when asked for hooks, openers, first lines or titles for a short video.',
    body: `# Hook writing

The hook is the first 1–3 seconds: the spoken line, the on-screen text and the first image together. Its only job is to stop the scroll and promise something worth staying for.

## What makes a hook work
- **Specific beats general.** "I tested 14 study apps" beats "Study apps reviewed".
- **Open a loop.** Raise a question the viewer needs closed: a surprising result, a mistake, a before and after.
- **Name the viewer.** "If you're a first-year design student…" makes the right people stop.
- **Say it in under 2 seconds.** Aim for 6–12 spoken words. Cut every word that doesn't add tension.
- **Match the picture.** The first frame should show the thing the line is about (a face reacting, the result, the problem).
- **No warm-up.** Never open with "Hey guys", "So…", or the creator's name.

## Formulas to draw from
1. **Result first:** "This one change doubled my replies."
2. **Mistake:** "You're doing [common thing] wrong."
3. **Contrarian:** "Stop [popular advice]. Here's why."
4. **Curiosity gap:** "Nobody talks about the worst part of [X]."
5. **Relatable pain:** "POV: you open the group chat and nobody's done their part."
6. **Challenge or test:** "I tried [X] for 7 days so you don't have to."
7. **List promise:** "3 things I wish I knew before [X]."
8. **Direct question:** "Why does every [X] look the same?"

## How to answer
- Give 10 hooks unless asked otherwise, each a different formula.
- For each: the spoken line, suggested on-screen text (max 6 words) and what the first frame shows.
- Mark your top 3 and say in one line why each would stop a scroll for this audience.
- Keep the creator's voice: if reference videos swear or use slang, the hooks can too.
- Never promise something the video doesn't deliver.`
  },
  {
    id: 'short-form-scripting',
    title: 'Short-form scripting',
    description:
      'Write scripts for 15–60 second vertical videos with beats, timing, on-screen text and shot notes. Use when asked to script a reel, TikTok, Short or short promo.',
    body: `# Short-form scripting

Write scripts people watch to the end. Short-form is judged on retention, so every beat must earn the next one.

## Structure (30–40 seconds is the default)
| Beat | Time | Job |
| --- | --- | --- |
| Hook | 0–3 s | Stop the scroll (see the hook-writing skill). |
| Setup | 3–8 s | Why this matters to the viewer, in one line. |
| Body | 8–30 s | 2–4 quick points, each with a visual change. No point longer than 6 seconds. |
| Payoff | 30–36 s | Close the loop the hook opened. The best line goes here. |
| Close | last 2–4 s | One clear ask (follow, comment a word, try it) or a loop back to the start. |

## Rules
- About 2.5 spoken words per second: a 35 s script is roughly 85 words.
- Change something on screen every 1.5–3 seconds (cut, zoom, new text, new angle).
- Write how people talk: short sentences, contractions, no corporate words.
- On-screen text repeats the key words, not the whole line; most people watch muted.
- One idea per video. If it needs a second idea, it's a second video.
- If it's funny, the inner reaction lines and the twist carry it; keep setups tight.

## Output format
Return a table with one row per shot:
- **#**, **time** (start–end), **voiceover / dialogue**, **on-screen text**, **visual** (what we see, camera and action), **sound** (music cue or effect, optional).

Then give: a title (under 60 characters), a caption (1–2 lines plus 3–5 hashtags), the total word count and estimated length.

If you're asked for JSON, use: \`{ "title", "lengthSeconds", "shots": [{ "start", "end", "voiceover", "onScreenText", "visual", "sound" }], "caption", "hashtags": [] }\`.`
  },
  {
    id: 'reel-breakdown',
    title: 'Reel breakdown',
    description:
      'Break down reference short-form videos from their frames and captions: hook, pacing, text, structure and why they work. Use when analysing reels, TikToks or Shorts someone wants to learn from.',
    suggestedTools: ['video_frames', 'file_read', 'web_fetch'],
    body: `# Reel breakdown

Turn reference videos into patterns someone can reuse. Work from what you can actually see: frames, captions, transcripts and page text. Say when you're guessing.

## Getting the material
- If you have links but no frames, use the Extract frames tool (every 1 second for videos under a minute; scene mode for fast-cut edits).
- Open the frames in order. The first 3 frames matter most.
- Use the page text or caption for the spoken words when there's no transcript.

## For each video, note
1. **Hook:** the first line or text, which hook formula it uses, and what the first frame shows.
2. **Format:** talking head, skit, POV, voiceover over b-roll, screen recording, tutorial, list.
3. **Pacing:** rough cuts per 10 seconds, length, where it speeds up or slows down.
4. **On-screen text:** style (captions, labels, big statement), how much, where it sits.
5. **Structure:** the beats from hook to payoff and how it ends (loop, ask, punchline).
6. **Characters and voice:** who is on screen, tone, swearing or slang, inner monologue.
7. **Why it works:** one or two sentences, specific to this video.
8. **Steal this:** one concrete thing to copy.

## Then sum up across all videos
- The 3–5 patterns that repeat (with which videos show each).
- What to avoid (anything that looks dated or only works for that creator).
- 3 video ideas that use the patterns for the user's own topic.

Keep each video's breakdown to about 120 words. If you're asked for JSON, return \`{ "videos": [{ "source", "hook", "format", "cutsPer10s", "lengthSeconds", "onScreenText", "structure", "voice", "whyItWorks", "stealThis" }], "patterns": [], "avoid": [], "ideas": [] }\`.`
  }
]
