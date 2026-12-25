import { cp, lstat, mkdir, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AiSkill } from '@shared/types'
import { skillSlug } from './shared'

/**
 * Lays a step's skills out as Claude Code skill folders:
 *   <root>/.claude/skills/<slug>/SKILL.md  (+ the skill's other files)
 * `root` is passed to the CLI with --add-dir, which loads skills from its
 * .claude/skills. It lives outside the step's work folder so the files aren't
 * picked up as the step's outputs. SKILL.md is always written from the skill's
 * own name, description and instructions, so it matches what the user sees.
 */
export async function stageSkills(
  skills: AiSkill[],
  root: string
): Promise<{ name: string; slug: string }[]> {
  const taken = new Set<string>()
  const out: { name: string; slug: string }[] = []
  for (const skill of skills) {
    const slug = skillSlug(skill.name || skill.id, taken)
    const dir = join(root, '.claude', 'skills', slug)
    await mkdir(dir, { recursive: true })
    if (skill.path && (await isDir(skill.path))) {
      await cp(skill.path, dir, {
        recursive: true,
        // Keep it to the skill's own files: no links out of its folder.
        filter: async (src) => !(await lstat(src).catch(() => null))?.isSymbolicLink()
      })
    }
    const description = (skill.description || skill.name).replace(/\s+/g, ' ').trim()
    await writeFile(
      join(dir, 'SKILL.md'),
      `---\nname: ${slug}\ndescription: ${JSON.stringify(description)}\n---\n\n${skill.instructions.trim()}\n`
    )
    out.push({ name: skill.name, slug })
  }
  return out
}

async function isDir(p: string): Promise<boolean> {
  return (await stat(p).catch(() => null))?.isDirectory() ?? false
}

/** Tells the agent which skills this step expects it to use. */
export function skillsInstruction(staged: { name: string; slug: string }[]): string {
  return `This step uses these skills. Load each one with the Skill tool before you start, and follow it: ${staged
    .map((s) => `${s.slug} (${s.name})`)
    .join(', ')}.`
}
