import { join } from 'node:path'
import type { ToolHandler, ToolResult } from '@shared/types'
import { honixScriptProblem } from '@shared/honix'
import { BUILTIN_TOOL_DEFS } from '../builtin/definitions'
import { slug } from '../builtin/deps'
import { asObject, str } from '../input'
import { readJsonFile, writeJsonFile } from '../json'
import type { HonixDeps } from './deps'
import type { OutlierVideo } from './outliers'
import { speakerProblem, type Cast } from './cast'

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
  /** The build run that owns this script while it is being made. */
  runId?: string
}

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
  scriptWrites = new Promise<void>((resolve) => {
    release = resolve
  })
  await previous
  try {
    return await work()
  } finally {
    release()
  }
}
export async function loadHonixScripts(dataDir: string): Promise<HonixScript[]> {
  return load<HonixScript>(choicesFile(dataDir))
}
export async function saveHonixChoices(
  dataDir: string,
  choices: unknown[]
): Promise<HonixScript[]> {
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
      // A retry of the approval step must not turn a claimed or completed reel
      // back into an approved one.
      if (prior && ['building', 'built', 'failed'].includes(prior.status)) continue
      const requestedTopic = str(choice, 'topic') ?? prior?.topic ?? ''
      const script = str(choice, 'script') ?? prior?.script ?? ''
      const hook = str(choice, 'hook') ?? prior?.hook ?? ''
      if (!requestedTopic || !script) continue
      // Reel Engine keys reels by topic.  Reviews can legitimately approve two
      // otherwise identical topics, so make the saved build names distinct.
      const taken = new Set(
        [...byId.values()].filter((entry) => entry.id !== id).map((entry) => slug(entry.topic, 200))
      )
      let topic = requestedTopic
      let suffix = 2
      while (taken.has(slug(topic, 200))) topic = `${requestedTopic} (${suffix++})`
      byId.set(id, {
        id,
        topic,
        hook,
        script,
        status,
        note: str(choice, 'note') ?? '',
        createdAt: prior?.createdAt ?? now,
        updatedAt: now
      })
    }
    const next = [...byId.values()]
    await writeJsonFile(choicesFile(dataDir), { items: next })
    return next
  })
}

export async function markHonixScript(
  dataDir: string,
  id: string,
  status: 'built' | 'failed',
  detail: { folder?: string; reason?: string } = {}
): Promise<HonixScript | undefined> {
  return locked(async () => {
    const scripts = await loadHonixScripts(dataDir)
    const entry = scripts.find((script) => script.id === id)
    if (!entry) return undefined
    entry.status = status
    entry.updatedAt = new Date().toISOString()
    if (detail.folder) entry.folder = detail.folder
    if (status === 'built') delete entry.reason
    else if (detail.reason) entry.reason = detail.reason
    await writeJsonFile(choicesFile(dataDir), { items: scripts })
    return entry
  })
}

export async function isTopicUsed(dataDir: string, topic: string): Promise<boolean> {
  const used = await load<UsedTopic>(mapFile(dataDir))
  return used.some((u) => slug(u.topic, 200) === slug(topic, 200))
}

export async function markTopicUsed(dataDir: string, entry: UsedTopic): Promise<void> {
  await locked(async () => {
    const used = await load<UsedTopic>(mapFile(dataDir))
    const others = used.filter((u) => slug(u.topic, 200) !== slug(entry.topic, 200))
    await writeJsonFile(mapFile(dataDir), { items: [...others, entry] })
  })
}

/** Mark the script owned by a failed run, without disturbing another run's claim. */
export async function failHonixScript(
  dataDir: string,
  runId: string,
  reason: string
): Promise<HonixScript | undefined> {
  return updateOwnedHonixScript(dataDir, runId, (entry) => {
    if (entry.status !== 'building') return false
    entry.status = 'failed'
    entry.reason = reason
    return true
  })
}

/** Return a failed/cancelled build to the approval queue. */
export async function releaseHonixScript(
  dataDir: string,
  runId: string
): Promise<HonixScript | undefined> {
  return updateOwnedHonixScript(dataDir, runId, (entry) => {
    if (entry.status !== 'building') return false
    entry.status = 'approved'
    delete entry.runId
    delete entry.reason
    return true
  })
}

/** Continue a failed build when the same run is run from its failed step. */
export async function resumeHonixScript(
  dataDir: string,
  runId: string
): Promise<HonixScript | undefined> {
  return updateOwnedHonixScript(dataDir, runId, (entry) => {
    if (entry.status !== 'failed') return false
    entry.status = 'building'
    return true
  })
}

export async function recoverHonixScripts(dataDir: string): Promise<HonixScript[]> {
  return locked(async () => {
    const scripts = await loadHonixScripts(dataDir)
    if (!scripts.some((entry) => entry.status === 'building')) return scripts
    const now = new Date().toISOString()
    for (const entry of scripts) {
      if (entry.status !== 'building') continue
      entry.status = 'failed'
      entry.reason =
        'Flowboard closed while this was being built. Open that run and press Run again from here.'
      entry.updatedAt = now
    }
    await writeJsonFile(choicesFile(dataDir), { items: scripts })
    return scripts
  })
}

async function updateOwnedHonixScript(
  dataDir: string,
  runId: string,
  update: (entry: HonixScript) => boolean
): Promise<HonixScript | undefined> {
  return locked(async () => {
    const scripts = await loadHonixScripts(dataDir)
    const entry = scripts.find((script) => script.runId === runId)
    if (!entry || !update(entry)) return undefined
    entry.updatedAt = new Date().toISOString()
    await writeJsonFile(choicesFile(dataDir), { items: scripts })
    return entry
  })
}

export function hookBankTool(deps: HonixDeps): ToolHandler {
  return {
    definition: {
      ...BUILTIN_TOOL_DEFS.hook_bank,
      available: true,
      outputDescription:
        'The saved hooks, topics already made, approved voice examples, and rejected notes.'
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
      if (added && !ctx.dryRun)
        await locked(async () => writeJsonFile(hookFile(deps.dataDir), { items: bank }))
      const hooks = bank.slice(-HOOKS_SHOWN)
      const usedTopics = (await load<UsedTopic>(mapFile(deps.dataDir))).map((u) => u.topic)
      const scripts = await loadHonixScripts(deps.dataDir)
      const voice = scripts
        .filter((script) => script.status === 'approved' || script.status === 'built')
        .slice(-6)
      const rejected = scripts.filter((script) => script.status === 'rejected').slice(-12)
      const text = [
        `Hooks (${added} new):`,
        ...hooks.map(
          (h) => `- "${h.opening}" (${h.multiple}x, from ${h.openingSource}). Pattern: ${h.pattern}`
        ),
        '',
        'Topics already made:',
        ...(usedTopics.length ? usedTopics.map((t) => `- ${t}`) : ['- none yet']),
        '',
        'Approved voice examples. Copy voice only, never subjects or lines:',
        ...(voice.length ? voice.map((script) => `- ${script.script}`) : ['- none yet']),
        '',
        'Rejected scripts and notes. Avoid what the note calls out:',
        ...(rejected.length
          ? rejected.map((script) => `- ${script.note || script.script}`)
          : ['- none yet'])
      ].join('\n')
      return { ok: true, text, json: { added, hooks, usedTopics, voice, rejected } }
    }
  }
}

export function saveHonixChoicesTool(deps: HonixDeps): ToolHandler {
  return {
    definition: {
      ...BUILTIN_TOOL_DEFS.honix_save_choices,
      available: true,
      outputDescription: 'Saved script choices.'
    },
    async execute(input): Promise<ToolResult> {
      const inputObject = asObject(input)
      const choices = inputObject.choices
      const source = Array.isArray(inputObject.scripts) ? inputObject.scripts.map(asObject) : []
      const joined = (Array.isArray(choices) ? choices : []).map((raw) => {
        const choice = asObject(raw)
        const original = source.find((script) => str(script, 'id') === str(choice, 'id'))
        return { ...(original ?? {}), ...choice }
      })
      const scripts = await saveHonixChoices(deps.dataDir, joined)
      const approved = joined.filter(
        (script) => str(asObject(script), 'status') === 'approved'
      ).length
      const rejected = joined.filter(
        (script) => str(asObject(script), 'status') === 'rejected'
      ).length
      return {
        ok: true,
        text:
          approved > 0
            ? `Added ${approved} to the build list.`
            : `Nothing was added. You rejected all ${rejected}.`,
        json: { scripts }
      }
    }
  }
}

function castFromInput(raw: unknown): Cast | undefined {
  const input = asObject(raw)
  const narrator = str(input, 'narrator')
  const others = Array.isArray(input.others) ? input.others : []
  if (!narrator || !others.every((name) => typeof name === 'string')) return undefined
  return {
    sceneId: 0,
    narrator: { scene_id: 0, name: narrator, builtin: true, locked: true },
    others: others.map((name) => ({ scene_id: 0, name, builtin: false, locked: true }))
  }
}

/** Keep agent rewrites attached to the original plan, never to agent-invented metadata. */
export function checkHonixScriptsTool(): ToolHandler {
  return {
    definition: { ...BUILTIN_TOOL_DEFS.honix_check_scripts, available: true },
    async execute(input, ctx): Promise<ToolResult> {
      const o = asObject(input)
      const previous = Array.isArray(o.previous) ? o.previous.map(asObject) : []
      const returned = Array.isArray(o.scripts) ? o.scripts.map(asObject) : []
      const cast = castFromInput(o.cast)
      const firstCheck = previous.some((script) => typeof script.script !== 'string')
      const byId = new Map<string, Record<string, unknown>>()
      for (const script of returned) {
        const id = str(script, 'id')
        if (id && !byId.has(id)) byId.set(id, script)
      }
      const scripts: Record<string, unknown>[] = []
      for (const prior of previous) {
        const oldId = str(prior, 'id')
        if (!oldId) continue
        const candidate = byId.get(oldId)
        const title = str(prior, 'title') ?? oldId
        const fail = (reason: string) => ctx.log(`${title}: ${reason}`, 'warn')
        if (!candidate) {
          if (firstCheck) fail('the agent returned no script')
          else {
            fail('the agent returned no script; keeping the previous checked script')
            scripts.push(prior)
          }
          continue
        }
        const text = str(candidate, 'script') ?? ''
        let reason = honixScriptProblem(text)
        if (!reason && cast) reason = speakerProblem(text, cast)
        const twist = str(candidate, 'twistLine') ?? ''
        const line = text
          .split('\n')
          .map((item) => item.trim())
          .find((item) => {
            if (item === twist.trim()) return true
            const spoken = /^[^:]+:\s*(.*)$/.exec(item)?.[1]?.trim()
            return spoken === twist.trim()
          })
        if (!reason && !line) reason = 'the twistLine is not a line in the script'
        if (reason) {
          if (firstCheck) fail(reason)
          else {
            fail(`${reason}; keeping the previous checked script`)
            scripts.push(prior)
          }
          continue
        }
        scripts.push({
          id: firstCheck ? `${ctx.runId.slice(0, 8)}-${oldId}` : oldId,
          title: str(prior, 'title') ?? '',
          premise: str(prior, 'premise') ?? '',
          topic: str(prior, 'topic') ?? '',
          hook: str(prior, 'hook') ?? '',
          script: text,
          twistLine: line
        })
      }
      if (!scripts.length) throw new Error('None of the scripts were usable. Run it again.')
      return {
        ok: true,
        text: `${scripts.length} scripts checked.`,
        json: {
          scripts,
          forReader: scripts.map((script) => ({ id: script.id, script: script.script }))
        }
      }
    }
  }
}

export function nextHonixScriptTool(deps: HonixDeps): ToolHandler {
  return {
    definition: {
      ...BUILTIN_TOOL_DEFS.honix_next_script,
      available: true,
      outputDescription: 'The oldest approved script, claimed for building.'
    },
    async execute(_input, ctx): Promise<ToolResult> {
      const scripts = await loadHonixScripts(deps.dataDir)
      if (ctx.dryRun) {
        const sample = scripts
          .filter((entry) => entry.status === 'approved')
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0] ??
          scripts[0] ?? {
            id: 'sample',
            topic: 'Sample topic',
            hook: '',
            script: 'Sample script',
            status: 'approved' as const,
            createdAt: '',
            updatedAt: ''
          }
        return { ok: true, text: sample.script, json: { ...sample, dryRun: true } }
      }
      const found = await locked(async () => {
        const scripts = await loadHonixScripts(deps.dataDir)
        const mine = scripts.find((entry) => entry.runId === ctx.runId && entry.status !== 'built')
        if (mine) {
          mine.status = 'building'
          mine.updatedAt = new Date().toISOString()
          await writeJsonFile(choicesFile(deps.dataDir), { items: scripts })
          return mine
        }
        if (scripts.some((entry) => entry.status === 'building')) return undefined
        const next = scripts
          .filter((entry) => entry.status === 'approved')
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0]
        if (!next) return undefined
        next.status = 'building'
        next.runId = ctx.runId
        next.updatedAt = new Date().toISOString()
        await writeJsonFile(choicesFile(deps.dataDir), { items: scripts })
        return next
      })
      if (found) return { ok: true, text: found.script, json: found }
      const building = (await loadHonixScripts(deps.dataDir)).some(
        (entry) => entry.status === 'building'
      )
      return building
        ? { ok: false, text: '', error: 'Another reel is being built. Wait for it to finish.' }
        : { ok: true, text: 'No approved scripts. Run Honix scripts first.', json: { empty: true } }
    }
  }
}

/** Join a judge's id-only ranking back to the canonical scripts. */
export function prepareHonixReviewTool(): ToolHandler {
  return {
    definition: {
      id: 'honix_prepare_review',
      name: 'Prepare script review',
      description: 'Join judged script ids to scripts for review.',
      category: 'data',
      source: 'builtin',
      available: true,
      inputSchema: {
        type: 'object',
        properties: {
          picks: { type: 'array', items: { type: 'object' } },
          scripts: { type: 'array', items: { type: 'object' } },
          count: { type: 'number' }
        },
        required: ['picks', 'scripts']
      }
    },
    async execute(input): Promise<ToolResult> {
      const o = asObject(input)
      const source = Array.isArray(o.scripts) ? o.scripts.map(asObject) : []
      const picks = Array.isArray(o.picks) ? o.picks.map(asObject) : []
      const supplied = typeof o.count === 'number' ? o.count : Number(str(o, 'count'))
      const count = Math.min(
        10,
        Math.max(1, Number.isFinite(supplied) ? Math.floor(supplied) : source.length)
      )
      const byId = new Map(source.map((script) => [str(script, 'id'), script]))
      const seen = new Set<string>()
      const options: Record<string, unknown>[] = []
      for (const pick of picks) {
        const id = str(pick, 'id')
        const script = id && !seen.has(id) ? byId.get(id) : undefined
        if (!id || !script) continue
        seen.add(id)
        options.push({ ...script, judge: str(pick, 'why') ?? str(pick, 'judge') ?? '' })
      }
      for (const script of source) {
        const id = str(script, 'id')
        if (id && !seen.has(id) && options.length < count) {
          seen.add(id)
          options.push(script)
        }
      }
      if (!options.length) throw new Error('No valid scripts were left to review.')
      return {
        ok: true,
        text: `${options.length} scripts ready to review.`,
        json: { scripts: options.slice(0, count) }
      }
    }
  }
}

/** Give blind readers only the stable id and the words they are judging. */
export function honixReaderScriptsTool(): ToolHandler {
  return {
    definition: {
      id: 'honix_reader_scripts',
      name: 'Prepare reader scripts',
      description: 'Keep only each Honix script id and script for blind reading.',
      category: 'data',
      source: 'builtin',
      available: true,
      inputSchema: {
        type: 'object',
        properties: { scripts: { type: 'array', items: { type: 'object' } } },
        required: ['scripts']
      }
    },
    async execute(input): Promise<ToolResult> {
      const source = asObject(input).scripts
      const scripts: unknown[] = Array.isArray(source) ? source : []
      return {
        ok: true,
        text: 'Scripts prepared for blind reading.',
        json: {
          scripts: scripts.map((raw) => {
            const script = asObject(raw)
            return { id: str(script, 'id') ?? '', script: str(script, 'script') ?? '' }
          })
        }
      }
    }
  }
}

export function finishHonixBuildTool(deps: HonixDeps): ToolHandler {
  return {
    definition: {
      ...BUILTIN_TOOL_DEFS.honix_finish_build,
      available: true,
      outputDescription: 'The completed script.'
    },
    async execute(input): Promise<ToolResult> {
      const o = asObject(input)
      const id = str(o, 'id')
      const folder = str(o, 'folder')
      if (!id || !folder) throw new Error('A script id and saved reel folder are needed.')
      const script = await markHonixScript(deps.dataDir, id, 'built', { folder })
      if (!script) throw new Error(`Could not find claimed script ${id}.`)
      return { ok: true, text: `Built ${script.topic}.`, json: script }
    }
  }
}
