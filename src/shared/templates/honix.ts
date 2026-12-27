import type { AgentConfig, WorkflowTemplate } from '../types'
import { templateBuilder } from './gallery/builder'

/** Each checked with yt-dlp: at least 15 videos, one in the last 60 days. */
const ACCOUNTS = [
  'starterstory',
  'gregisenberg',
  'rileybrown.ai',
  'sabrina_ramonov',
  'simonhoiberg',
  'adamlyttleapps',
  'techroastshow',
  'thevibefounder',
  'codewithchris',
  'eddybuilds'
].join('\n')

const FACTS =
  'Honix tells you whether an app idea is worth building. You type your idea, answer a few questions, and it finds what real people say about the problem in public posts and app reviews. Every score opens the quotes behind it, with a link to each source. The first quick check is free. Full checks use credits, starting at 9 US dollars for 6 credits. A full check uses 3 credits. Website: honix.app. Never claim user numbers, testimonials, success rates or that an idea is proven or validated.'

const SCRIPT_RULES = `You write narrated comedy reels for people who want to build an app. Deadpan. Second person, present tense, dry, flat, tired. Someone builds an app nobody asked for.

Rules:
- 8 to 12 lines, at most 100 words.
- Line 1 is the hook: one plain sentence adapted from the winning hook you are given. Never copy it word for word. No swearing in it.
- One oblivious friend. Their spoken words are in double quotes. Anything outside quotes is the narrator. Never quote anything else, such as a sign, a label or a text message: quoted words are always read in the friend's voice.
- One real situation with real numbers, and one tiny absurd detail.
- Light swearing in the narrator's voice is fine after line 1.
- Honix appears once, near the end, as the thing that would have told them, with one true fact from the Honix facts. Claim nothing else about Honix.
- The last line is short and flat.
- No em dashes, no emoji, no lists of three things.
- One line per beat. Plain text only: no titles, stage directions or speaker names.

Reply with the script and nothing else.`

const model = (name: 'haiku' | 'sonnet'): AgentConfig['model'] => ({
  provider: 'claude-code',
  model: name
})

const strings = (...keys: string[]) => ({
  type: 'object',
  properties: Object.fromEntries(keys.map((k) => [k, { type: 'string' }])),
  required: keys
})

const list = (key: string, item: Record<string, unknown>) => ({
  type: 'object',
  properties: { [key]: { type: 'array', items: item } },
  required: [key]
})

export function buildHonixReels() {
  const { wf, start, step, link, ref } = templateBuilder({
    name: 'Honix reels',
    icon: '📣',
    description:
      'Press Start once and get a finished vertical reel about Honix, with its cover and caption, ready to upload.',
    tags: ['content', 'reels'],
    inputs: [
      {
        key: 'accounts',
        label: 'TikTok accounts to learn from, one per line',
        type: 'longtext',
        required: true,
        defaultValue: ACCOUNTS
      },
      {
        key: 'audience',
        label: 'Who it is for',
        type: 'text',
        required: true,
        defaultValue: 'People who want to build an app'
      },
      {
        key: 'facts',
        label: 'Honix facts (the only claims allowed)',
        type: 'longtext',
        required: true,
        defaultValue: FACTS
      },
      {
        key: 'address',
        label: 'Reel Engine address',
        type: 'url',
        required: true,
        defaultValue: 'https://mini.tail7f03a2.ts.net:8443'
      },
      {
        key: 'folder',
        label: 'Save finished reels in',
        type: 'text',
        required: true,
        defaultValue: '~/Honix reels'
      }
    ]
  })

  const find = step('tool', 'Find outliers', 1, 0, {
    toolId: 'tiktok_outliers',
    params: { accounts: '{{trigger.accounts}}' }
  })

  const hooks = step('agent', 'Save hooks', 2, 0, {
    instructions:
      'For each video, name the pattern of its opening words in one short sentence, so it can be reused on another subject. Keep each url exactly as given. Do not invent or rewrite any opening.',
    inputTemplate: ref(find, 'json.top'),
    model: model('haiku'),
    outputFormat: 'json',
    jsonSchema: list('hooks', strings('url', 'pattern')),
    maxTurns: 3
  })

  const bank = step('tool', 'Hook bank', 3, 0, {
    toolId: 'hook_bank',
    params: { hooks: ref(hooks, 'json.hooks'), videos: ref(find, 'json.top') }
  })

  const topic = step('agent', 'Pick a topic', 4, 0, {
    instructions:
      'You plan reels for an audience. Pick one topic: an app someone builds that nobody asked for. It should use a hook pattern that already worked for others, and it must not repeat or closely resemble any topic already made. The video can only show people in ordinary rooms with phones and laptops, so pick an app whose joke works through people and screens, not one that depends on seeing a special object, animal or gadget. Give a short topic name, the angle (the situation, with numbers), and the winning hook you are building on, copied from the list.',
    inputTemplate: `Audience: {{trigger.audience}}\n\n${ref(bank)}`,
    model: model('sonnet'),
    outputFormat: 'json',
    jsonSchema: strings('topic', 'angle', 'hook'),
    maxTurns: 3
  })

  const write = step('agent', 'Write the script', 0, 1, {
    instructions: SCRIPT_RULES,
    inputTemplate: `Audience: {{trigger.audience}}\nTopic: ${ref(topic, 'json.topic')}\nAngle: ${ref(topic, 'json.angle')}\nWinning hook to adapt: ${ref(topic, 'json.hook')}\n\nHonix facts:\n{{trigger.facts}}`,
    model: model('sonnet'),
    outputFormat: 'text',
    maxTurns: 2
  })

  const check = step('agent', 'Check the facts', 1, 1, {
    instructions:
      'List every claim in the script about Honix or about the real world that the Honix facts do not back up, or that the facts forbid. The made-up story about the person and their friend is fiction and is not a claim. Return an empty list when there is nothing to flag.',
    inputTemplate: `Script:\n${ref(write)}\n\nHonix facts:\n{{trigger.facts}}`,
    model: model('haiku'),
    outputFormat: 'json',
    jsonSchema: list('claims', strings('claim', 'why')),
    maxTurns: 3
  })

  const fix = step('agent', 'Fix the script', 2, 1, {
    instructions: `${SCRIPT_RULES}\n\nYou are given a finished script and a list of claims a checker could not back up. If the list is empty, reply with the script exactly as it is. Otherwise change only the lines needed to remove those claims.`,
    inputTemplate: `Flagged claims:\n${ref(check, 'json.claims')}\n\nScript:\n${ref(write)}\n\nHonix facts:\n{{trigger.facts}}`,
    model: model('sonnet'),
    outputFormat: 'text',
    maxTurns: 2
  })

  const make = step('tool', 'Make the video', 3, 1, {
    toolId: 'reel_engine_make',
    params: {
      address: '{{trigger.address}}',
      script: ref(fix),
      topic: ref(topic, 'json.topic')
    }
  })

  const frames = step('agent', 'Check the frames', 0, 2, {
    instructions:
      'Open every frame file listed with the Read tool and look at it. Flag a shot only when the picture is clearly broken: a character cut off or inside an object, a face or body badly deformed, the camera inside a wall, nothing visible, or text that cannot be read. Then pick the best cover among the frames marked as a cover choice: a clear face, readable, not flagged. Report how many frames you actually opened.',
    inputTemplate: ref(make),
    model: model('haiku'),
    tools: ['file_read'],
    outputFormat: 'json',
    jsonSchema: {
      type: 'object',
      properties: {
        framesSeen: { type: 'integer' },
        bad: {
          type: 'array',
          items: {
            type: 'object',
            properties: { shot: { type: 'integer' }, problem: { type: 'string' } },
            required: ['shot', 'problem']
          }
        },
        cover: { type: 'string', description: 'A cover choice id, such as hook or f3.' }
      },
      required: ['framesSeen', 'bad', 'cover']
    },
    // One turn per frame at worst.
    maxTurns: 30
  })

  const redo = step('tool', 'Redo bad shots', 1, 2, {
    toolId: 'reel_engine_fix',
    params: {
      address: '{{trigger.address}}',
      reel: ref(make, 'json'),
      check: ref(frames, 'json')
    }
  })

  const caption = step('agent', 'Write the caption', 2, 2, {
    instructions:
      'Write the post caption for this reel: one hook line, one or two short lines, then 4 to 6 hashtags. Mention honix.app once. Claim nothing about Honix beyond the facts. No em dashes and no emoji. Reply with the caption and nothing else.',
    inputTemplate: `Script:\n${ref(fix)}\n\nHonix facts:\n{{trigger.facts}}`,
    model: model('sonnet'),
    outputFormat: 'text',
    maxTurns: 2
  })

  const save = step('tool', 'Save the reel', 3, 2, {
    toolId: 'save_reel',
    params: {
      video: ref(redo, 'json.video'),
      cover: ref(redo, 'json.cover'),
      caption: ref(caption),
      topic: ref(topic, 'json.topic'),
      hook: ref(topic, 'json.hook'),
      outputDir: '{{trigger.folder}}'
    }
  })

  const chain = [
    start,
    find,
    hooks,
    bank,
    topic,
    write,
    check,
    fix,
    make,
    frames,
    redo,
    caption,
    save
  ]
  for (let i = 1; i < chain.length; i++) link(chain[i - 1]!, chain[i]!)
  return wf
}

export const honixReelsTemplate: WorkflowTemplate = {
  id: 'honix-reels',
  name: 'Honix reels',
  description: 'Press Start once and get a finished reel about Honix, with cover and caption.',
  icon: '📣',
  category: 'Content',
  build: buildHonixReels
}
