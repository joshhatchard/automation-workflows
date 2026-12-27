import type { ToolHandler, ToolResult } from '@shared/types'
import { BUILTIN_TOOL_DEFS } from '../builtin/definitions'
import { asObject } from '../input'
import { reelEngine, type ReelEngine } from './client'
import type { HonixDeps } from './deps'

interface Character {
  scene_id: number
  name: string
  description?: string
  builtin: boolean
  locked: boolean
}

export interface Cast {
  sceneId: number
  narrator: Character
  /** Everyone else in the scene whose voice is locked, so they can speak. */
  others: Character[]
}

/** The other people a story needs to be able to speak. */
const MIN_OTHERS = 2
/** Old names the engine still accepts for the narrator. */
const NARRATOR_ALIASES = ['narrator', 'deadpan']
/** The engine reads `Name: words` as that character (voice.py). */
const LABEL = /^([A-Za-z][\w'’.-]*(?: [\w'’.-]+){0,2}):\s+(\S.*)$/

/** The scene with a locked narrator and the most other locked voices. */
export async function loadCast(engine: ReelEngine): Promise<Cast> {
  const all = (await engine.json<{ characters: Character[] }>('GET', '/api/characters')).characters
  const scenes = all
    .filter((c) => c.builtin && c.locked)
    .map((narrator) => ({
      sceneId: narrator.scene_id,
      narrator,
      others: all.filter((c) => c.scene_id === narrator.scene_id && !c.builtin && c.locked)
    }))
    .sort((a, b) => b.others.length - a.others.length)
  const cast = scenes[0]
  if (!cast || cast.others.length < MIN_OTHERS)
    throw new Error(
      `Lock voices in Reel Engine for the narrator and at least ${MIN_OTHERS} other characters.`
    )
  return cast
}

/** Plain-words problem with who speaks in a script, or an empty string. */
export function speakerProblem(script: string, cast: Cast): string {
  const names = [cast.narrator, ...cast.others].map((c) => c.name)
  const known = new Set([...NARRATOR_ALIASES, ...names.map((n) => n.toLowerCase())])
  for (const [i, raw] of script.split('\n').entries()) {
    const line = raw.trim()
    const [, label, words] = LABEL.exec(line) ?? []
    if (label && known.has(label.toLowerCase())) continue
    // "Launch day: one sign-up." is narration; a short capitalised name or a quote is a speaker.
    const speaker = label && (/^["“]/.test(words!) || /^[A-Z]\S*( [A-Z]\S*)?$/.test(label))
    if (speaker)
      return `“${label}” speaks in the script but isn’t in the cast (${names.join(', ')}).`
    if (/["“”]/.test(line)) return `Line ${i + 1} has quoted words with no speaker name.`
  }
  return ''
}

const describe = (c: Character): string => (c.description ? `${c.name}: ${c.description}` : c.name)

export function reelEngineCastTool(deps: HonixDeps): ToolHandler {
  return {
    definition: {
      ...BUILTIN_TOOL_DEFS.reel_engine_cast,
      available: true,
      outputDescription: 'The narrator and the other characters who can speak.'
    },
    async execute(input, ctx): Promise<ToolResult> {
      if (ctx.dryRun)
        return {
          ok: true,
          text: 'Dry run: a stand-in cast.',
          json: { narrator: 'Narrator', others: ['Friend', 'Flatmate'] }
        }
      const cast = await loadCast(await reelEngine(deps, ctx, asObject(input).address))
      const text = [
        `Narrator (the "you" of the story, their lines have no name): ${describe(cast.narrator)}`,
        'Others who can speak:',
        ...cast.others.map((c) => `- ${describe(c)}`)
      ].join('\n')
      return {
        ok: true,
        text,
        json: { narrator: cast.narrator.name, others: cast.others.map((c) => c.name) }
      }
    }
  }
}
