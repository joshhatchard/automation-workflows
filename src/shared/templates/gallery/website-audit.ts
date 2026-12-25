import type { WorkflowTemplate } from '../../types'
import { templateBuilder } from './builder'

export function buildWebsiteAudit() {
  const { wf, start, step, link, ref } = templateBuilder({
    name: 'Website audit',
    icon: '🩺',
    description:
      'Check a site’s message, copy and SEO basics, get a ranked list of fixes, and draft new copy for the ones you pick.',
    tags: ['marketing', 'website'],
    inputs: [
      { key: 'url', label: 'Website', type: 'url', required: true, placeholder: 'https://…' },
      {
        key: 'goal',
        label: 'What should the site get people to do?',
        type: 'text',
        required: true,
        placeholder: 'e.g. join the waitlist'
      },
      { key: 'audience', label: 'Who is it for?', type: 'text' }
    ]
  })

  const fetch = step('tool', 'Fetch the home page', 1, 0, {
    toolId: 'web_fetch',
    params: { url: '{{trigger.url}}' }
  })

  const pages = step('agent', 'Read the key pages', 2, -1, {
    instructions:
      'Starting from the home page, open the most important other pages (pricing, about, sign up, product). For each, note its purpose, headline, main call to action and anything confusing.',
    inputTemplate: `Site: {{trigger.url}}\n\nHome page:\n${ref(fetch)}`,
    tools: ['web_fetch'],
    outputFormat: 'markdown'
  })

  const copy = step('agent', 'Audit message and copy', 3, -1, {
    instructions:
      'Judge the site as a first-time visitor from the audience below. Can you tell in 5 seconds what it is, who it is for and what to do next? Point to exact lines that are vague, wordy or missing.',
    inputTemplate: `Goal: {{trigger.goal}}\nAudience: {{trigger.audience}}\n\nPages:\n${ref(pages)}`,
    outputFormat: 'markdown',
    saveAs: 'copy-audit.md'
  })

  const seo = step('agent', 'Check SEO basics', 3, 1, {
    instructions:
      'Check the basics a search engine sees: page title, meta description, headings, image alt text, links, page speed hints and whether key pages can be found. Say what is fine and what to fix, briefly.',
    inputTemplate: `Site: {{trigger.url}}\n\nHome page:\n${ref(fetch)}`,
    tools: ['web_fetch', 'web_search'],
    outputFormat: 'markdown',
    saveAs: 'seo-check.md'
  })

  const fixes = step('agent', 'Rank the fixes', 4, 0, {
    instructions:
      'Turn both audits into one list of fixes, ranked by impact on the goal and effort. Give each a short title.',
    inputTemplate: `Goal: {{trigger.goal}}\n\nCopy audit:\n${ref(copy)}\n\nSEO check:\n${ref(seo)}`,
    outputFormat: 'json',
    jsonSchema: {
      type: 'object',
      properties: {
        fixes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              impact: { type: 'string' },
              effort: { type: 'string' },
              detail: { type: 'string' }
            },
            required: ['title']
          }
        }
      },
      required: ['fixes']
    }
  })

  const choose = step('human', 'Pick fixes to draft', 5, 0, {
    instructions: 'Pick the fixes you want new copy for.',
    fields: [
      {
        key: 'picked',
        label: 'Fixes',
        type: 'multichoice',
        optionsFrom: ref(fixes, 'json.fixes'),
        required: true
      }
    ]
  })

  const draft = step('agent', 'Draft new copy', 6, 0, {
    instructions:
      'Write replacement copy for each picked fix: before, after, and one line on why. Keep the brand’s voice from the pages.',
    inputTemplate: `Fixes:\n${ref(choose, 'json.picked')}\n\nPages:\n${ref(pages)}`,
    outputFormat: 'markdown',
    saveAs: 'new-copy.md'
  })

  const out = step('output', 'Save audit', 7, 0, {
    fileName: 'website-audit.md',
    format: 'markdown',
    template: `# Website audit: {{trigger.url}}\n\n## Fixes, most important first\n\n${ref(fixes)}\n\n## Message and copy\n\n${ref(copy)}\n\n## SEO basics\n\n${ref(seo)}\n\n## New copy\n\n${ref(draft)}`
  })

  link(start, fetch)
  link(fetch, pages, seo)
  link(pages, copy)
  link(copy, fixes)
  link(seo, fixes)
  link(fixes, choose)
  link(choose, draft)
  link(draft, out)
  return wf
}

export const websiteAuditTemplate: WorkflowTemplate = {
  id: 'website-audit',
  name: 'Website audit',
  description:
    'Check a site’s message, copy and SEO basics, then draft fixes for the ones you pick.',
  icon: '🩺',
  category: 'Marketing',
  build: buildWebsiteAudit
}
