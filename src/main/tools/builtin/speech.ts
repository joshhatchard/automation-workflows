import { rm, stat, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import type { ToolHandler, ToolResult } from '@shared/types'
import { tail } from '../exec'
import { readRoot } from '../files'
import { asObject, num, str } from '../input'
import { BUILTIN_TOOL_DEFS } from './definitions'
import { toolDir, type BuiltinDeps } from './deps'

const MAX_CHARS = 20_000

export function speechEngine(deps: BuiltinDeps): 'say' | 'espeak' | null {
  if (deps.bins.say) return 'say'
  if (deps.bins.espeak) return 'espeak'
  return null
}

export function textToSpeechTool(deps: BuiltinDeps): ToolHandler {
  const engine = speechEngine(deps)
  return {
    definition: {
      ...BUILTIN_TOOL_DEFS.text_to_speech,
      description:
        engine === 'say'
          ? 'Turn text into a voiceover using the Mac’s built-in voices (free). Optional voice, e.g. "Samantha" or "Daniel".'
          : engine === 'espeak'
            ? 'Turn text into a voiceover with eSpeak (free, robotic).'
            : 'Turn text into a voiceover. No free voice is installed here, so this saves the script as text for now.',
      available: true,
      stub: engine === null,
      reason:
        engine === null
          ? 'No free system voice found, so this saves the script as text.'
          : undefined,
      inputSchema: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          voice: { type: 'string', description: 'Voice name (Mac: run "say -v ?" to list them).' },
          rate: { type: 'number', description: 'Words per minute (optional).' },
          name: { type: 'string', description: 'File name without extension (optional).' }
        },
        required: ['text']
      },
      outputDescription: 'An audio file (also in the Library).'
    },
    async execute(input, ctx): Promise<ToolResult> {
      const o = asObject(input)
      const text = str(o, 'text')
      if (!text) return { ok: false, text: '', error: 'Give the text to read out.' }
      if (text.length > MAX_CHARS)
        return {
          ok: false,
          text: '',
          error: 'That’s too much text for one voiceover (over 20,000 characters).'
        }
      const voice = str(o, 'voice')
      if (voice && !/^[\p{L}\p{N} ._()'-]{1,60}$/u.test(voice))
        return { ok: false, text: '', error: `That voice name looks wrong: ${voice}` }
      const rate = num(o, 'rate')
      const base =
        (str(o, 'name') ?? 'voiceover').replace(/[^\w.-]+/g, '_').slice(0, 60) || 'voiceover'
      const dir = await toolDir(ctx, 'voice')
      const stamp = Date.now().toString(36)
      const scriptPath = join(dir, `${base}-${stamp}.txt`)
      await writeFile(scriptPath, text, 'utf8')

      if (engine === null) {
        const ref = await ctx.saveArtifact({
          name: `${base}-script.txt`,
          kind: 'text',
          mimeType: 'text/plain',
          content: text
        })
        return {
          ok: true,
          text: 'No free voice is installed on this computer, so I saved the script as text instead.',
          json: { stub: true },
          artifacts: [ref]
        }
      }

      let audio: string
      let mimeType: string
      if (engine === 'say') {
        const aiff = join(dir, `${base}-${stamp}.aiff`)
        const args = ['-o', aiff, '-f', scriptPath]
        if (voice) args.unshift('-v', voice)
        if (rate) args.unshift('-r', String(Math.round(rate)))
        const res = await deps.run(deps.bins.say!, args, {
          signal: ctx.signal,
          timeoutMs: 5 * 60_000
        })
        if (res.code !== 0)
          return {
            ok: false,
            text: '',
            error: `The Mac voice failed: ${tail(res.stderr, 3) || `exit ${res.code}`}`
          }
        audio = aiff
        mimeType = 'audio/aiff'
        const m4a = join(dir, `${base}-${stamp}.m4a`)
        const conv = deps.bins.afconvert
          ? await deps.run(deps.bins.afconvert, ['-f', 'm4af', '-d', 'aac', aiff, m4a], {
              signal: ctx.signal,
              timeoutMs: 120_000
            })
          : deps.bins.ffmpeg
            ? await deps.run(
                deps.bins.ffmpeg,
                ['-hide_banner', '-loglevel', 'error', '-y', '-i', aiff, '-c:a', 'aac', m4a],
                { signal: ctx.signal, timeoutMs: 120_000 }
              )
            : null
        if (conv && conv.code === 0 && (await stat(m4a).catch(() => null))) {
          await rm(aiff, { force: true })
          audio = m4a
          mimeType = 'audio/mp4'
        }
      } else {
        const wav = join(dir, `${base}-${stamp}.wav`)
        const args = ['-w', wav, '-f', scriptPath]
        if (voice) args.unshift('-v', voice)
        if (rate) args.unshift('-s', String(Math.round(rate)))
        const res = await deps.run(deps.bins.espeak!, args, {
          signal: ctx.signal,
          timeoutMs: 5 * 60_000
        })
        if (res.code !== 0)
          return {
            ok: false,
            text: '',
            error: `eSpeak failed: ${tail(res.stderr, 3) || `exit ${res.code}`}`
          }
        audio = wav
        mimeType = 'audio/wav'
      }
      const name = audio.split(/[\\/]/).at(-1)!
      const ref = await ctx.saveArtifact({ name, kind: 'audio', mimeType, sourcePath: audio })
      return {
        ok: true,
        text: `Saved the voiceover as ${relative(readRoot(ctx), audio)}.`,
        json: { path: relative(readRoot(ctx), audio), voice: voice ?? null, engine },
        artifacts: [ref]
      }
    }
  }
}
