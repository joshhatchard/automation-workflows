import { join } from 'node:path'
import type { ToolHandler, ToolResult } from '@shared/types'
import { BUILTIN_TOOL_DEFS } from '../builtin/definitions'
import { slug } from '../builtin/deps'
import { asObject, str } from '../input'
import { readJsonFile, writeJsonFile } from '../json'
import type { HonixDeps } from './deps'
import type { OutlierVideo } from './outliers'

/** Newest hooks handed to the topic step. */
const HOOKS_SHOWN = 60

export interface HonixScript {
  id: string
  topic: string
  hook: string
  script: string
  status: 'approved' | 'building' | 'built' | 'failed' | 'rejected'
  note?: string
  createdAt: string
  updatedAt: string
  folder?: string
  reason?: string
}

/** How Honix comes into the story. Each finished reel moves on to the next, so reels in a row differ. */
const STORY_SHAPES = [
  'Brushed off. Around the middle someone suggests checking Honix. You brush it off with a bad reason, and that causes the disaster.',
  'Too late. The disaster has already happened when someone asks, near the end, whether you checked Honix first. You have no answer.',
  'They did it. Someone with a rival idea, doing better than you, mentions in passing that they checked Honix before they built anything. You act like you did too.',
  'The lie. Early on someone asks if you checked Honix. You say yes. You did not, and keeping up the lie is what goes wrong.'
]

export interface Hook {
  url: string
  account: string
  opening: string
  openingSource: 'subtitles' | 'title'
  multiple: number
  pattern: string
  addedAt: string
}

export interface UsedTopic {
  topic: string
  hook: string
  date: string
  folder: string
}

async function load<T>(file: string): Promise<T[]> {
  // A broken file must stop the run, not be overwritten with an empty one.
  const data = await readJsonFile<{ items: T[] }>(file, (e) => {
    throw new Error(`Couldn’t read ${file}: ${e.message}`)
  })
  return data?.items ?? []
}

const hookFile = (dataDir: string): string => join(dataDir, 'hook-bank.json')
const mapFile = (dataDir: string): string => join(dataDir, 'content-map.json')
const choicesFile = (dataDir: string): string => join(dataDir, 'honix-scripts.json')
let scriptWrites = Promise.resolve()
async function locked<T>(work: () => Promise<T>): Promise<T> {
  const previous = scriptWrites
  let release!: () => void
  scriptWrites = new Promise<void>((resolve) => { release = resolve })
  await previous
  try { return await work() } finally { release() }
}
export async function loadHonixScripts(dataDir: string): Promise<HonixScript[]> {
  return load<HonixScript>(choicesFile(dataDir))
}
export async function saveHonixChoices(dataDir: string, choices: unknown[]): Promise<HonixScript[]> {
  return locked(async () => {
    const current = await loadHonixScripts(dataDir)
    const byId = new Map(current.map((entry) => [entry.id, entry]))
    const now = new Date().toISOString()
    for (const raw of choices) {
      const choice = asObject(raw)
      const id = str(choice, 'id') ?? ''
      const status = str(choice, 'status')
      if (!id || (status !== 'approved' && status !== 'rejected')) continue
      const prior = byId.get(id)
      const topic = str(choice, 'topic') ?? prior?.topic ?? ''
      const script = str(choice, 'script') ?? prior?.script ?? ''
      const hook = str(choice, 'hook') ?? prior?.hook ?? ''
      if (!topic || !script) continue
      byId.set(id, { id, topic, hook, script, status, note: str(choice, 'note') ?? '', createdAt: prior?.createdAt ?? now, updatedAt: now })
    }
    const next = [...byId.values()]
    await writeJsonFile(choicesFile(dataDir), { items: next })
    return next
  })
}

export async function isTopicUsed(dataDir: string, topic: string): Promise<boolean> {
  const used = await load<UsedTopic>(mapFile(dataDir))
  return used.some((u) => slug(u.topic, 200) === slug(topic, 200))
}

export async function markTopicUsed(dataDir: string, entry: UsedTopic): Promise<void> {
  const used = await load<UsedTopic>(mapFile(dataDir))
  const others = used.filter((u) => slug(u.topic, 200) !== slug(entry.topic, 200))
  await writeJsonFile(mapFile(dataDir), { items: [...others, entry] })
}

export function hookBankTool(deps: HonixDeps): ToolHandler {
  return {
    definition: {
      ...BUILTIN_TOOL_DEFS.hook_bank,
      available: true,
      outputDescription: 'The saved hooks, the topics already made and the story shape to use next.'
    },
    async execute(input, ctx): Promise<ToolResult> {
      const o = asObject(input)
      const bank = await load<Hook>(hookFile(deps.dataDir))
      const videos = (Array.isArray(o.videos) ? o.videos : []) as OutlierVideo[]
      let added = 0
      // The words come from the video data; the agent only contributes the pattern.
      for (const raw of Array.isArray(o.hooks) ? o.hooks : []) {
        const { url, pattern } = asObject(raw)
        const v = videos.find((x) => x.url === url)
        if (!v?.opening || bank.some((h) => h.url === v.url)) continue
        bank.push({
          url: v.url,
          account: v.account,
          opening: v.opening,
          openingSource: v.openingSource ?? 'title',
          multiple: v.multiple,
          pattern: String(pattern ?? ''),
          addedAt: new Date().toISOString()
        })
        added++
      }
      if (added && !ctx.dryRun) await writeJsonFile(hookFile(deps.dataDir), { items: bank })
      const hooks = bank.slice(-HOOKS_SHOWN)
      const usedTopics = (await load<UsedTopic>(mapFile(deps.dataDir))).map((u) => u.topic)
      const text = [
        `Hooks (${added} new):`,
        ...hooks.map(
          (h) => `- "${h.opening}" (${h.multiple}x, from ${h.openingSource}). Pattern: ${h.pattern}`
        ),
        '',
        'Topics already made:',
        ...(usedTopics.length ? usedTopics.map((t) => `- ${t}`) : ['- none yet']),
        '',
        `Story shape for this reel: ${STORY_SHAPES[usedTopics.length % STORY_SHAPES.length]}`
      ].join('\n')
      return { ok: true, text, json: { added, hooks, usedTopics } }
    }
  }
}

export function saveHonixChoicesTool(deps: HonixDeps): ToolHandler {
  return { definition: { ...BUILTIN_TOOL_DEFS.honix_save_choices, available: true, outputDescription: 'Saved script choices.' }, async execute(input): Promise<ToolResult> {
    const inputObject = asObject(input)
    const choices = inputObject.choices
    const source = Array.isArray(inputObject.scripts) ? inputObject.scripts.map(asObject) : []
    const joined = (Array.isArray(choices) ? choices : []).map((raw) => {
      const choice = asObject(raw)
      const original = source.find((script) => str(script, 'id') === str(choice, 'id'))
      return { ...(original ?? {}), ...choice }
    })
    const scripts = await saveHonixChoices(deps.dataDir, joined)
    return { ok: true, text: scripts.length ? `Saved ${scripts.length} script choices.` : 'Nothing was added.', json: { scripts } }
  } }
}

export function nextHonixScriptTool(deps: HonixDeps): ToolHandler {
  return { definition: { ...BUILTIN_TOOL_DEFS.honix_next_script, available: true, outputDescription: 'The oldest approved script, claimed for building.' }, async execute(): Promise<ToolResult> {
    const found = await locked(async () => {
      const scripts = await loadHonixScripts(deps.dataDir)
      const next = scripts.filter((entry) => entry.status === 'approved').sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0]
      if (!next) return undefined
      next.status = 'building'; next.updatedAt = new Date().toISOString()
      await writeJsonFile(choicesFile(deps.dataDir), { items: scripts })
      return next
    })
    return found ? { ok: true, text: found.script, json: found } : { ok: true, text: 'No approved scripts. Run Honix scripts first.', json: { empty: true } }
  } }
}
