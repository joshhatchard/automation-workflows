import { createWorkflow } from '../factory'
import type { WorkflowTemplate } from '../types'
import { GALLERY_TEMPLATES } from './gallery'
import { reelsTemplate } from './reels'

export const blankTemplate: WorkflowTemplate = {
  id: 'blank',
  name: 'Blank workflow',
  description: 'Start with just a start step.',
  icon: '✨',
  category: 'Start',
  build: () => createWorkflow()
}

export const TEMPLATES: WorkflowTemplate[] = [
  blankTemplate,
  { ...reelsTemplate, category: 'Content' },
  ...GALLERY_TEMPLATES
]

export function getTemplate(id: string): WorkflowTemplate | undefined {
  return TEMPLATES.find((t) => t.id === id)
}
