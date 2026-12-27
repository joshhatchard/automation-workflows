import { describe, expect, it } from 'vitest'
import { builderSystemPrompt } from './prompt'

describe('builderSystemPrompt', () => {
  it('teaches the builder how to create review fields', () => {
    const prompt = builderSystemPrompt({ tools: [], skills: [] })
    expect(prompt).toContain('"review"')
    expect(prompt).toContain('approve or reject every script')
    expect(prompt).toContain('id, title, premise and script')
  })
})
