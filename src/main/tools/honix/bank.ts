import { join } from 'node:path'
import type { ToolHandler, ToolResult } from '@shared/types'
import { BUILTIN_TOOL_DEFS } from '../builtin/definitions'
import { slug } from '../builtin/deps'
import { asObject } from '../input'
import { readJsonFile, writeJsonFile } from '../json'
import type { HonixDeps } from './deps'
import type { OutlierVideo } from './outliers'

/** Newest hooks handed to the topic step. */
const HOOKS_SHOWN = 60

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
