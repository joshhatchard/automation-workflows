import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import type { Skill, SkillId } from '@shared/types'
import type { SkillStore } from '../services'
import { BUILTIN_SKILLS } from './builtin'
import { parseSkillFile, stringifySkillFile, type FrontValue } from './frontmatter'

/** Our extra details for a skill, kept beside SKILL.md so the file stays pure Claude Code format. */
interface SkillMeta {
  source: Skill['source']
  title?: string
  suggestedTools?: string[]
  importedFrom?: string
  updatedAt?: string
}

const META_FILE = '.flowboard.json'
const SEEDED_FILE = '.flowboard-seeded.json'
const SKILL_ID = /^[a-z0-9][a-z0-9-]{0,63}$/

/** Claude Code tool names that match our built-in tools. */
const CLAUDE_TOOL_MAP: Record<string, string> = {
  WebSearch: 'web_search',
  WebFetch: 'web_fetch',
  Read: 'file_read',
  Write: 'file_write'
}

/** Claude Code skill names: lowercase letters, numbers and hyphens, max 64. */
export function skillIdFrom(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64)
      .replace(/-+$/, '') || 'skill'
  )
}

export interface FolderSkillStoreOptions {
  /** Where Claude Code keeps personal skills (default ~/.claude/skills). */
  claudeSkillsDir?: string
  /** More folders to import from, e.g. a project's .claude/skills. */
  extraImportDirs?: string[]
  /** Write the shipped skills into the folder on first use (default true). */
  seedBuiltins?: boolean
}

/**
 * Skills stored as `<dir>/<id>/SKILL.md` (Claude Code format: YAML front matter
 * with name and description, markdown body), plus optional resource files.
 */
export class FolderSkillStore implements SkillStore {
  private seeding: Promise<void> | null = null
  private readonly opts: FolderSkillStoreOptions

  constructor(
    readonly dir: string,
    opts: FolderSkillStoreOptions = {}
  ) {
    this.opts = opts
  }

  private ready(): Promise<void> {
    this.seeding ??= this.seed()
    return this.seeding
  }

  /** Write shipped skills once each; a deleted one isn't brought back. */
  private async seed(): Promise<void> {
    await mkdir(this.dir, { recursive: true })
    if (this.opts.seedBuiltins === false) return
    const seededPath = join(this.dir, SEEDED_FILE)
    let seeded: string[] = []
    try {
      seeded = JSON.parse(await readFile(seededPath, 'utf8')) as string[]
    } catch {
      /* first run */
    }
    const fresh = BUILTIN_SKILLS.filter((b) => !seeded.includes(b.id))
    if (!fresh.length) return
    for (const b of fresh) {
      const folder = join(this.dir, b.id)
      if (await exists(join(folder, 'SKILL.md'))) continue
      await mkdir(folder, { recursive: true })
      await writeFile(
        join(folder, 'SKILL.md'),
        stringifySkillFile({ name: b.id, description: b.description }, b.body)
      )
      await writeMeta(folder, {
        source: 'builtin',
        title: b.title,
        suggestedTools: b.suggestedTools,
        updatedAt: new Date().toISOString()
      })
    }
    await writeFile(seededPath, JSON.stringify([...seeded, ...fresh.map((b) => b.id)], null, 2))
  }

  async list(): Promise<Skill[]> {
    await this.ready()
    const entries = await readdir(this.dir, { withFileTypes: true })
    const skills: Skill[] = []
    for (const e of entries) {
      if (!e.isDirectory() || e.name.startsWith('.')) continue
      const s = await this.read(e.name)
      if (s) skills.push(s)
    }
    return skills.sort((a, b) => a.name.localeCompare(b.name))
  }

  async get(id: SkillId): Promise<Skill | null> {
    await this.ready()
    if (!SKILL_ID.test(id)) return null
    return this.read(id)
  }

  private async read(id: string): Promise<Skill | null> {
    const folder = join(this.dir, id)
    const file = join(folder, 'SKILL.md')
    let text: string
    let mtime: Date
    try {
      text = await readFile(file, 'utf8')
      mtime = (await stat(file)).mtime
    } catch {
      return null
    }
    const { data, body } = parseSkillFile(text)
    const meta = await readMeta(folder)
    const fmName = typeof data.name === 'string' ? data.name : id
    return {
      id,
      name: meta?.title || fmName,
      description: typeof data.description === 'string' ? data.description : '',
      instructions: body,
      source: meta?.source ?? 'user',
      path: folder,
      suggestedTools: meta?.suggestedTools ?? mapAllowedTools(data['allowed-tools']),
      updatedAt: meta?.updatedAt ?? mtime.toISOString()
    }
  }

  async save(skill: Skill): Promise<Skill> {
    await this.ready()
    const name = skill.name?.trim()
    if (!name) throw new Error('Give the skill a name.')
    const id = skill.id?.trim() || skillIdFrom(name)
    if (!SKILL_ID.test(id))
      throw new Error('Skill ids use lowercase letters, numbers and dashes (up to 64).')
    const folder = join(this.dir, id)
    await mkdir(folder, { recursive: true })
    const file = join(folder, 'SKILL.md')
    // Keep front matter keys we don't edit (allowed-tools, license, metadata…).
    let extra: Record<string, FrontValue> = {}
    try {
      const {
        name: _n,
        description: _d,
        ...rest
      } = parseSkillFile(await readFile(file, 'utf8')).data
      extra = rest
    } catch {
      /* new skill */
    }
    const description = skill.description?.trim() ?? ''
    const tmp = `${file}.${process.pid}.tmp`
    await writeFile(
      tmp,
      stringifySkillFile({ name: id, description, ...extra }, skill.instructions ?? '')
    )
    await rename(tmp, file)
    const prev = await readMeta(folder)
    await writeMeta(folder, {
      source: 'user',
      title: name !== id ? name : undefined,
      suggestedTools: skill.suggestedTools ?? prev?.suggestedTools,
      importedFrom: prev?.importedFrom,
      updatedAt: new Date().toISOString()
    })
    return (await this.read(id))!
  }

  async delete(id: SkillId): Promise<void> {
    await this.ready()
    if (!SKILL_ID.test(id)) return
    await rm(join(this.dir, id), { recursive: true, force: true })
  }

  /**
   * Copy skill folders from ~/.claude/skills (and any extra folders) into our
   * folder. Re-importing updates skills that came from Claude Code before;
   * skills the user made here with the same name are left alone.
   */
  async importClaudeSkills(): Promise<Skill[]> {
    await this.ready()
    const sources = [
      this.opts.claudeSkillsDir ?? join(homedir(), '.claude', 'skills'),
      ...(this.opts.extraImportDirs ?? [])
    ]
    const imported: Skill[] = []
    for (const src of sources) {
      let entries
      try {
        entries = await readdir(src, { withFileTypes: true })
      } catch {
        continue
      }
      for (const e of entries) {
        if (e.name.startsWith('.')) continue
        const from = join(src, e.name)
        if (!(await exists(join(from, 'SKILL.md')))) continue
        if (resolve(from).startsWith(resolve(this.dir))) continue
        const id = skillIdFrom(e.name)
        const target = join(this.dir, id)
        if (await exists(target)) {
          const meta = await readMeta(target)
          if (meta?.source !== 'claude-code') continue
          await rm(target, { recursive: true, force: true })
        }
        await cp(from, target, {
          recursive: true,
          dereference: true,
          filter: (p) => !['node_modules', '.git', META_FILE].includes(basename(p))
        })
        await writeMeta(target, {
          source: 'claude-code',
          importedFrom: from,
          updatedAt: new Date().toISOString()
        })
        const skill = await this.read(id)
        if (skill) imported.push(skill)
      }
    }
    return imported
  }
}

async function exists(p: string): Promise<boolean> {
  try {
    await stat(p)
    return true
  } catch {
    return false
  }
}

async function readMeta(folder: string): Promise<SkillMeta | null> {
  try {
    return JSON.parse(await readFile(join(folder, META_FILE), 'utf8')) as SkillMeta
  } catch {
    return null
  }
}

async function writeMeta(folder: string, meta: SkillMeta): Promise<void> {
  await writeFile(join(folder, META_FILE), JSON.stringify(meta, null, 2))
}

function mapAllowedTools(v: FrontValue | undefined): string[] | undefined {
  const names = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,\s]+/) : []
  const mapped = names
    .map((n) => CLAUDE_TOOL_MAP[n.replace(/\(.*\)$/, '')])
    .filter((x): x is string => !!x)
  return mapped.length ? [...new Set(mapped)] : undefined
}
