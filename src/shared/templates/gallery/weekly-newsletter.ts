import type { WorkflowTemplate } from '../../types'
import { templateBuilder } from './builder'

export function buildWeeklyNewsletter() {
  const { wf, start, step, link, ref } = templateBuilder({
    name: 'Weekly newsletter from saved links',
    icon: '📬',
    description:
      'Paste the links you saved this week, pick the best stories, and get a newsletter draft with subject lines.',
    tags: ['content', 'writing', 'newsletter'],
    inputs: [
      {
        key: 'links',
        label: 'Links you saved this week',
        type: 'longtext',
        required: true,
        help: 'One per line. Add a note after a link if you like.'
      },
      { key: 'newsletter', label: 'Newsletter name', type: 'text' },
      { key: 'audience', label: 'Who reads it?', type: 'text' },
      {
        key: 'voice',
        label: 'A past issue or paragraph (optional)',
        type: 'longtext',
        help: 'So the draft sounds like you.'
      }
    ]
  })

  const read = step('agent', 'Read and summarise each link', 1, 0, {
    instructions:
      'Open every link. For each, give its title, a 2-sentence summary, and the one takeaway readers would care about. Note any link you could not open instead of guessing.',
    inputTemplate: 'Links:\n{{trigger.links}}',
    tools: ['web_fetch'],
    outputFormat: 'json',
    jsonSchema: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              url: { type: 'string' },
              summary: { type: 'string' },
              takeaway: { type: 'string' }
            },
            required: ['title', 'url']
          }
        }
      },
      required: ['items']
    }
  })

  const pick = step('human', 'Pick this week’s stories', 2, 0, {
    instructions: 'Pick the stories for this issue, and add a line on what’s on your mind.',
    fields: [
      {
        key: 'stories',
        label: 'Stories',
        type: 'multichoice',
        optionsFrom: ref(read, 'json.items'),
        required: true
      },
      { key: 'intro', label: 'Your intro thoughts (optional)', type: 'longtext' }
    ]
  })

  const draft = step('agent', 'Write the newsletter', 3, 0, {
    instructions:
      'Write this week’s issue: a short personal intro, then each picked story with a bold one-line headline, 2-3 sentences on why it matters, and the link. End with a one-line sign-off. Match the voice sample if there is one.',
    inputTemplate: `Newsletter: {{trigger.newsletter}}\nAudience: {{trigger.audience}}\n\nIntro thoughts:\n${ref(pick, 'json.intro')}\n\nStories:\n${ref(pick, 'json.stories')}\n\nSummaries:\n${ref(read)}\n\nVoice sample:\n{{trigger.voice}}`,
    outputFormat: 'markdown',
    saveAs: 'newsletter.md'
  })

  const subjects = step('agent', 'Write subject lines', 4, -1, {
    instructions:
      'Write 8 subject lines for this issue, each under 50 characters, plus a preview line for the best three.',
    inputTemplate: ref(draft),
    outputFormat: 'markdown',
    saveAs: 'subject-lines.md'
  })

  const out = step('output', 'Save issue', 4, 1, {
    fileName: 'newsletter-issue.md',
    format: 'markdown',
    template: `# Subject lines\n\n${ref(subjects)}\n\n---\n\n${ref(draft)}`
  })

  link(start, read)
  link(read, pick)
  link(pick, draft)
  link(draft, subjects, out)
  link(subjects, out)
  return wf
}

export const weeklyNewsletterTemplate: WorkflowTemplate = {
  id: 'weekly-newsletter',
  name: 'Weekly newsletter from saved links',
  description:
    'Paste this week’s links, pick the best, and get a newsletter draft with subject lines.',
  icon: '📬',
  category: 'Content',
  build: buildWeeklyNewsletter
}
