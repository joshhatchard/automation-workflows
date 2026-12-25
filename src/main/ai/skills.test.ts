import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { inlineSkills } from './shared'
import { skillsInstruction, stageSkills } from './skills'

const dirs: string[] = []
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true })
})
async function temp(): Promise<string> {
  const d = await mkdtemp(join(tmpdir(), 'fb-skills-'))
  dirs.push(d)
  return d
}

describe('stageSkills', () => {
  it('writes Claude Code skill folders and copies a skill’s own files', async () => {
    const src = await temp()
    await writeFile(join(src, 'SKILL.md'), '---\nname: old\n---\nold body')
    await mkdir(join(src, 'references'))
    await writeFile(join(src, 'references', 'examples.md'), 'examples')
    await symlink('/etc/hosts', join(src, 'outside'))
    const root = await temp()
    const staged = await stageSkills(
      [
        {
          id: 'sk_1',
          name: 'Hook writing',
          description: 'Write hooks: short ones',
          instructions: 'Write 3 hooks.',
          path: src
        },
        { id: 'sk_2', name: 'Hook writing', description: '', instructions: 'Second.' }
      ],
      root
    )
    expect(staged).toEqual([
      { name: 'Hook writing', slug: 'hook-writing' },
      { name: 'Hook writing', slug: 'hook-writing-2' }
    ])
    const dir = join(root, '.claude', 'skills', 'hook-writing')
    expect(await readFile(join(dir, 'SKILL.md'), 'utf8')).toBe(
      '---\nname: hook-writing\ndescription: "Write hooks: short ones"\n---\n\nWrite 3 hooks.\n'
    )
    expect(await readFile(join(dir, 'references', 'examples.md'), 'utf8')).toBe('examples')
    expect(await readdir(dir)).not.toContain('outside')
    expect(
      await readFile(join(root, '.claude', 'skills', 'hook-writing-2', 'SKILL.md'), 'utf8')
    ).toContain('description: "Hook writing"')
  })

  it('tells the agent to load them', () => {
    expect(skillsInstruction([{ name: 'Hook writing', slug: 'hook-writing' }])).toMatch(
      /Skill tool.*hook-writing \(Hook writing\)/
    )
  })
})

describe('inlineSkills', () => {
  it('adds a skills block for providers without native skills', () => {
    expect(
      inlineSkills('Be brief.', [
        { id: 's', name: 'Hooks', description: '', instructions: ' Write hooks. ' }
      ])
    ).toBe('Be brief.\n\n# Skills\n\n## Hooks\n\nWrite hooks.')
    expect(inlineSkills('Be brief.', [])).toBe('Be brief.')
    expect(inlineSkills(undefined, undefined)).toBeUndefined()
  })
})
