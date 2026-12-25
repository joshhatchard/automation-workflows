import type { Skill, SkillId } from '@shared/types'
import { NotImplementedError, type SkillStore } from '../services'

/**
 * TODO(tools & skills workstream): store skills as <dir>/<name>/SKILL.md
 * (Claude Code format, YAML front matter: name, description) and import from
 * ~/.claude/skills. In-memory for now.
 */
export class FolderSkillStore implements SkillStore {
  private readonly skills = new Map<SkillId, Skill>()
  constructor(readonly dir: string) {}
  async list(): Promise<Skill[]> {
    return [...this.skills.values()]
  }
  async get(id: SkillId): Promise<Skill | null> {
    return this.skills.get(id) ?? null
  }
  async save(skill: Skill): Promise<Skill> {
    this.skills.set(skill.id, skill)
    return skill
  }
  async delete(id: SkillId): Promise<void> {
    this.skills.delete(id)
  }
  async importClaudeSkills(): Promise<Skill[]> {
    throw new NotImplementedError('Importing Claude Code skills')
  }
}
