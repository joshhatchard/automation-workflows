import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BUILTIN_SKILLS } from './builtin'
import { parseSkillFile, stringifySkillFile } from './frontmatter'
import { FolderSkillStore, skillIdFrom } from './store'

const tmp = () => mkdtemp(join(tmpdir(), 'flowboard-skills-'))

describe('SKILL.md front matter', () => {
  it('parses scalars, quotes, lists, block scalars and maps', () => {
    const text = `---
name: pdf-tools
description: "Work with PDFs: fill, merge"
allowed-tools: [Read, WebFetch]
tags:
  - docs
  - 'pdf'
long: >
  folded
  text
metadata:
  version: 1.2
---

# Body
Hello`
    const { data, body } = parseSkillFile(text)
    expect(data).toEqual({
      name: 'pdf-tools',
      description: 'Work with PDFs: fill, merge',
      'allowed-tools': ['Read', 'WebFetch'],
      tags: ['docs', 'pdf'],
      long: 'folded text',
      metadata: { version: '1.2' }
    })
    expect(body).toBe('# Body\nHello')
  })

  it('round-trips values that need quotes', () => {
    const out = stringifySkillFile(
      { name: 'x', description: 'Use when: asked # really', n: 3 },
      'Body'
    )
    expect(parseSkillFile(out).data).toEqual({
      name: 'x',
      description: 'Use when: asked # really',
      n: 3
    })
    expect(parseSkillFile('no front matter').body).toBe('no front matter')
  })
})

describe('FolderSkillStore', () => {
  it('seeds the built-in skills once, as real SKILL.md folders', async () => {
    const dir = await tmp()
    const store = new FolderSkillStore(dir)
    const skills = await store.list()
    expect(skills.map((s) => s.id).sort()).toEqual(BUILTIN_SKILLS.map((b) => b.id).sort())
    const hooks = skills.find((s) => s.id === 'hook-writing')!
    expect(hooks).toMatchObject({
      name: 'Hook writing',
      source: 'builtin',
      path: join(dir, 'hook-writing')
    })
    expect(hooks.instructions).toContain('# Hook writing')
    const file = parseSkillFile(await readFile(join(dir, 'hook-writing', 'SKILL.md'), 'utf8'))
    expect(file.data.name).toBe('hook-writing')

    await store.delete('hook-writing')
    expect((await new FolderSkillStore(dir).list()).some((s) => s.id === 'hook-writing')).toBe(
      false
    )
  })

  it('saves, edits and deletes a user skill, keeping extra front matter', async () => {
    const dir = await tmp()
    const store = new FolderSkillStore(dir, { seedBuiltins: false })
    const saved = await store.save({
      id: '',
      name: 'Caption style',
      description: 'How to write captions',
      instructions: 'Short. Lowercase.',
      source: 'user',
      updatedAt: ''
    })
    expect(saved).toMatchObject({ id: 'caption-style', name: 'Caption style', source: 'user' })
    const file = join(dir, 'caption-style', 'SKILL.md')
    await writeFile(
      file,
      (await readFile(file, 'utf8')).replace('---\n\n', 'license: MIT\n---\n\n')
    )
    await store.save({ ...saved, instructions: 'Updated.' })
    const text = await readFile(file, 'utf8')
    expect(text).toContain('license: MIT')
    expect((await store.get('caption-style'))?.instructions).toBe('Updated.')
    await expect(store.save({ ...saved, id: 'Bad Id' })).rejects.toThrow(/lowercase/)
    await store.delete('caption-style')
    expect(await store.get('caption-style')).toBeNull()
    expect(await store.get('../etc')).toBeNull()
  })

  it('imports Claude Code skills with their files, and re-imports without touching user skills', async () => {
    const dir = await tmp()
    const claude = await tmp()
    await mkdir(join(claude, 'Brand Voice', 'examples'), { recursive: true })
    await writeFile(
      join(claude, 'Brand Voice', 'SKILL.md'),
      '---\nname: brand-voice\ndescription: Our tone\nallowed-tools: Read, WebSearch, Bash\n---\nBe warm.'
    )
    await writeFile(join(claude, 'Brand Voice', 'examples', 'good.md'), 'example')
    await mkdir(join(claude, 'not-a-skill'))
    const store = new FolderSkillStore(dir, { claudeSkillsDir: claude, seedBuiltins: false })
    const imported = await store.importClaudeSkills()
    expect(imported).toHaveLength(1)
    expect(imported[0]).toMatchObject({
      id: 'brand-voice',
      name: 'brand-voice',
      description: 'Our tone',
      source: 'claude-code',
      instructions: 'Be warm.',
      suggestedTools: ['file_read', 'web_search']
    })
    expect(await readFile(join(dir, 'brand-voice', 'examples', 'good.md'), 'utf8')).toBe('example')

    await writeFile(
      join(claude, 'Brand Voice', 'SKILL.md'),
      '---\nname: brand-voice\ndescription: New tone\n---\nBe bold.'
    )
    expect((await store.importClaudeSkills())[0]?.instructions).toBe('Be bold.')

    // Once edited here it's the user's; importing again leaves it.
    await store.save({ ...(await store.get('brand-voice'))!, instructions: 'Mine now.' })
    expect(await store.importClaudeSkills()).toHaveLength(0)
    expect((await store.get('brand-voice'))?.instructions).toBe('Mine now.')
  })

  it('makes Claude Code style ids', () => {
    expect(skillIdFrom('Hook Writing (v2)!')).toBe('hook-writing-v2')
    expect(skillIdFrom('***')).toBe('skill')
  })
})

describe('built-in skills', () => {
  it('have valid, unique Claude Code ids and a description saying when to use them', () => {
    const ids = BUILTIN_SKILLS.map((b) => b.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const b of BUILTIN_SKILLS) {
      expect(b.id).toMatch(/^[a-z0-9][a-z0-9-]{0,63}$/)
      expect(b.description).toMatch(/Use when/)
      expect(b.body.startsWith('# ')).toBe(true)
    }
  })

  it('adds skills shipped in a later version without bringing back deleted ones', async () => {
    const dir = await tmp()
    await writeFile(
      join(dir, '.flowboard-seeded.json'),
      JSON.stringify(['hook-writing', 'short-form-scripting', 'reel-breakdown'])
    )
    const ids = (await new FolderSkillStore(dir).list()).map((s) => s.id)
    expect(ids).not.toContain('hook-writing')
    expect(ids).toEqual(
      expect.arrayContaining(['caption-writing', 'competitor-research', 'video-frame-analysis'])
    )
  })
})
