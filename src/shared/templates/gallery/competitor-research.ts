import type { WorkflowTemplate } from '../../types'
import { templateBuilder } from './builder'

export function buildCompetitorResearch() {
  const { wf, start, step, link, ref } = templateBuilder({
    name: 'Competitor research report',
    icon: '🔎',
    description:
      'Find your competitors, pick the ones that matter, and get a side-by-side report with gaps you can use.',
    tags: ['research', 'startup'],
    inputs: [
      {
        key: 'product',
        label: 'What you make',
        type: 'longtext',
        required: true,
        placeholder: 'e.g. a canvas where students map real problems from communities'
      },
      {
        key: 'competitors',
        label: 'Competitors you already know (optional)',
        type: 'longtext',
        help: 'Names or links, one per line. Leave empty and the agent will find them.'
      },
      {
        key: 'market',
        label: 'Market or region',
        type: 'text',
        placeholder: 'e.g. Australia, global'
      }
    ]
  })

  const find = step('agent', 'Find competitors', 1, 0, {
    instructions:
      'You are a market researcher. Start from any competitors the user listed, then search for up to 10 more products solving the same problem for the same people. Skip anything that is clearly not a real alternative.',
    inputTemplate:
      'What I make:\n{{trigger.product}}\n\nCompetitors I know:\n{{trigger.competitors}}\n\nMarket: {{trigger.market}}',
    tools: ['web_search', 'web_fetch'],
    outputFormat: 'json',
    jsonSchema: {
      type: 'object',
      properties: {
        competitors: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              url: { type: 'string' },
              why: { type: 'string' }
            },
            required: ['name', 'url']
          }
        }
      },
      required: ['competitors']
    }
  })

  const pick = step('human', 'Pick competitors to study', 2, 0, {
    instructions: 'Pick the competitors worth a closer look.',
    fields: [
      {
        key: 'picked',
        label: 'Competitors',
        type: 'multichoice',
        optionsFrom: ref(find, 'json.competitors'),
        required: true
      },
      { key: 'focus', label: 'Anything to look at closely? (optional)', type: 'longtext' }
    ]
  })

  const research = step('agent', 'Research each competitor', 3, 0, {
    instructions:
      'For each picked competitor, visit their site and search for reviews and news. Write down: who it is for, main features, pricing, how they describe themselves, what users praise and complain about, and anything new in the last 6 months. Link your sources.',
    inputTemplate: `Competitors:\n${ref(pick, 'json.picked')}\n\nLook closely at:\n${ref(pick, 'json.focus')}`,
    tools: ['web_search', 'web_fetch'],
    outputFormat: 'markdown',
    saveAs: 'competitor-notes.md'
  })

  const compare = step('agent', 'Compare and find gaps', 4, 0, {
    instructions:
      'Compare the competitors with the user’s product. Start with a table (who it is for, price, standout feature, weakness). Then list the 5 biggest gaps or openings the user could take, each with the evidence behind it.',
    inputTemplate: `My product:\n{{trigger.product}}\n\nResearch:\n${ref(research)}`,
    outputFormat: 'markdown',
    saveAs: 'comparison.md'
  })

  const out = step('output', 'Save report', 5, 0, {
    fileName: 'competitor-report.md',
    format: 'markdown',
    template: `# Competitor report\n\n${ref(compare)}\n\n---\n\n## Notes on each competitor\n\n${ref(research)}`
  })

  link(start, find)
  link(find, pick)
  link(pick, research)
  link(research, compare)
  link(compare, out)
  return wf
}

export const competitorResearchTemplate: WorkflowTemplate = {
  id: 'competitor-research',
  name: 'Competitor research report',
  description:
    'Find your competitors, pick the ones that matter, and get a side-by-side report with gaps.',
  icon: '🔎',
  category: 'Research',
  build: buildCompetitorResearch
}
