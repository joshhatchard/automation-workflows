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

/** A guide to the kind of story, never to be copied. */
const GRIPES = [
  'The group project where one person has "an idea for an app" and nobody has talked to a user.',
  'Six months of building, launch day, and the only sign-up is your mum.',
  'The friend who needs a technical co-founder and offers 5 percent.',
  'Asking your friends if they would use it, and they all say yes.',
  'The hackathon team rebuilding a to-do list.',
  'The founder adding dark mode while there are zero users.',
  'The client meeting where a feature is promised that does not exist.',
  'The pitch deck with a market size slide and no customer.',
  'The dissertation survey that only your flatmates answered.',
  'Changing the logo for the fourth time instead of emailing anyone.',
  'The waitlist that is three people, two of them you.',
  'The mentor who asks who it is for and you say everyone.'
]
  .map((g) => `- ${g}`)
  .join('\n')

const TOPIC_RULES = `You pick the story for a short comedy reel about university, startup and SaaS life. Start from a real gripe: something a student or founder would say out loud. The fault is in the situation or in a founder habit. Never mock a real company or person. Never invent a silly app.

The kind of thing. This is a guide only: do not copy any of these, find your own.
${GRIPES}

Use the whole of uni, startup and SaaS life: coursework, hackathons, co-founders, clients, sales, launches, pitches, users. An app for a household chore is rarely the best story. The joke must be one a tired student or founder recognises from their own week. One problem runs all the way through: the last beat answers the first.

Fields:
- topic: a short name.
- gripe: one sentence a student or founder would say out loud.
- story: 3 to 5 beats in order, each one caused by the one before. It must make sense to someone who knows nothing about it, and end on something that answers the first beat.
- places: 2 or 3 specific places, each different.
- people: 2 to 4 from the cast, by name, each with who they are to you (flatmate, co-founder, client) and their part in the story. The narrator is "you" and is one of them. At least two others speak.
- honixMoment: why someone in this story would naturally bring up checking the idea first. Honix finds what people really say about a problem.
- hook: the winning hook you are building on, copied from the list.

Use a hook pattern that already worked for others. Do not repeat or closely resemble a topic already made. The video can only show people standing or sitting in rooms with phones, laptops and paper, so the story must work through what people say and do.`

const SCRIPT_RULES = `You write narrated comedy reels about university, startup and SaaS life. Deadpan. Second person, present tense, dry, flat, tired. The story is a real gripe, told in order.

Rules:
- 8 to 12 lines, at most 100 words, speaker names included. One line per beat.
- A stranger with no context must know by line 2 who you are, where you are and what is going wrong.
- Line 1 is the hook: one plain sentence that states the situation or the gripe. Borrow only the shape of the winning hook, never its subject or its words. No swearing in it.
- Every line follows from the one before. Nothing happens without a reason the viewer has heard.
- Say plainly what any app in the story does, in everyday words, the first time it comes up.
- Name each place when the story moves there, like "At the cafe" or "In the lecture". Stay in each place for at least two lines.
- Before a person first speaks, a narrator line says who they are to you, like: Your flatmate Priya reads it.
- At least two other people speak. Each thing said is its own line, written as Name: "words", using a name from the cast. Every other line is the narrator. Never put quotation marks in a narrator line, and use a colon only after a speaker's name.
- Honix is mentioned once, in one short line, best said by one of the people or as a dry aside. It has to sound like talk between people, not a product description, and still make clear that Honix is where you check what people say about a problem, for example: Priya: "Did you ask Honix if anyone else hates this?" Do not copy that example word for word. Never say what a Honix check found. No feature list, no price, no website, no pitch.
- The last line is short and pays off the first situation.
- Light swearing from the narrator is fine after line 1.
- No em dashes, no emoji, no lists of three things.

Reply with the script and nothing else: no title, no stage directions.`

const STORY_CHECK_RULES = `You are scrolling Instagram and know nothing about this reel. You get only its words. A line written as Name: "words" is that person speaking, every other line is the narrator. Read it once.

whatHappens: retell the story in two sentences, in your own words.
problems: everything that is confusing, illogical, not about university, startup or SaaS life, or that sounds like an ad. Quote the line and say what is wrong. It is a problem if you have to guess who someone is, where they are, what an app does or why one line follows another, or if the last line does not pay off the start. A product called Honix is meant to get one short mention: flag it only if it reads like a pitch, or you cannot tell what it does or why someone brings it up. Return an empty list when the story is clear. Do not invent problems.`

/** What Reel Engine can draw: rig.json and places.py in the reel-studio repo. */
const ENGINE_CAN_SHOW = `- People: only the narrator and the people who speak or are named in the script, by their cast names. One person is the subject of each shot.
- Built places: dorm room (bed, desk), hallway (lockers, standing only), library, study room, classroom (use it for lectures), campus outside.
- Other places can be made, at most 3 per reel, from these parts: shelf, fridge, counter, till, stove, sink, washing machine, cupboard, sofa, bed, wall screen, desk with a computer, small table with stools, bar stool, coffee machine counter, vending machine, bench, rows of seats, lockers, weights, treadmill, boxes, crates, speakers, lectern, plant, lamp, curtain, window, door, lift doors, picture, notice board, menu board, tree, bush, fence, street lamp, car, bus shelter, building, shop front, parasol table, tent, bin, kitchen bench with dirty dishes, whiteboard, row of office desks, side of a bus.
- Actions: standing, looking at a phone, holding up a phone, waving, pointing, shrugging, sitting at a desk or table, typing on a laptop, leaning in to a screen, sitting on a bed (dorm room only), hands on head, slumped, laughing, holding up or reading a marked paper, drinking an energy can, eating a sandwich, playing with a game controller. Nobody can walk, cross their arms, lie down or touch another person.
- Faces: deadpan, shocked, tired, annoyed, smile, laugh, worried, sad.
- Things: laptop, phone, alarm clock, energy can, marked paper, books, game controller, sandwich, headphones, backpack. Nothing else.
- Screens: a phone can show a group chat message of under 8 words, or a limit popup. An alarm clock shows a time. A laptop screen shows no readable words.`

const PLAN_RULES = `You plan the pictures for a narrated reel. The picture shows what the words say.

The video can show this and nothing else:
${ENGINE_CAN_SHOW}

Rules:
- Every line of the script gets a place, who is on screen, what they do, and what a phone or laptop screen shows if one is seen.
- At least 2 different places and 3 different people across the reel.
- When another person talks or acts, they are on screen. The narrator is not in most shots while others talk or act.
- A place holds for at least two lines in a row, and changes when the script names a new one.
- If a line is about something that cannot be shown, pick the closest thing that can.

Reply with plain text only, under 1800 characters in total, one row for each script line, numbered, like:
1. Library. Sam points at a laptop, annoyed.
2. Library. Main looks at phone, tired. Phone shows "where is the deck".`

const model = (name: 'haiku' | 'sonnet'): AgentConfig['model'] => ({
  provider: 'claude-code',
  model: name
})

const strings = (...keys: string[]) => ({
  type: 'object',
  properties: Object.fromEntries(keys.map((k) => [k, { type: 'string' }])),
  required: keys
})

const textList = { type: 'array', items: { type: 'string' } }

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
        key: 'sayAs',
        label: 'How to say words, one "word = sound" per line',
        type: 'longtext',
        defaultValue: 'Honix = Hone-ix'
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

  const cast = step('tool', 'Get the cast', 1, 0, {
    toolId: 'reel_engine_cast',
    params: { address: '{{trigger.address}}' }
  })

  const find = step('tool', 'Find outliers', 2, 0, {
    toolId: 'tiktok_outliers',
    params: { accounts: '{{trigger.accounts}}' }
  })

  const hooks = step('agent', 'Save hooks', 3, 0, {
    instructions:
      'For each video, name the pattern of its opening words in one short sentence, so it can be reused on another subject. Keep each url exactly as given. Do not invent or rewrite any opening.',
    inputTemplate: ref(find, 'json.top'),
    model: model('haiku'),
    outputFormat: 'json',
    jsonSchema: list('hooks', strings('url', 'pattern')),
    maxTurns: 3
  })

  const bank = step('tool', 'Hook bank', 0, 1, {
    toolId: 'hook_bank',
    params: { hooks: ref(hooks, 'json.hooks'), videos: ref(find, 'json.top') }
  })

  const topic = step('agent', 'Pick a topic', 1, 1, {
    instructions: TOPIC_RULES,
    inputTemplate: `Audience: {{trigger.audience}}\n\nCast:\n${ref(cast)}\n\n${ref(bank)}`,
    model: model('sonnet'),
    outputFormat: 'json',
    jsonSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string' },
        gripe: { type: 'string' },
        story: textList,
        places: textList,
        people: {
          type: 'array',
          items: strings('name', 'role')
        },
        honixMoment: { type: 'string' },
        hook: { type: 'string' }
      },
      required: ['topic', 'gripe', 'story', 'places', 'people', 'honixMoment', 'hook']
    },
    maxTurns: 3
  })

  const write = step('agent', 'Write the script', 2, 1, {
    instructions: SCRIPT_RULES,
    inputTemplate: `Audience: {{trigger.audience}}\n\nCast:\n${ref(cast)}\n\nStory plan:\n${ref(topic)}\n\nHonix facts:\n{{trigger.facts}}`,
    model: model('sonnet'),
    outputFormat: 'text',
    maxTurns: 2
  })

  const story = step('agent', 'Check the story', 3, 1, {
    instructions: STORY_CHECK_RULES,
    inputTemplate: ref(write),
    model: model('sonnet'),
    outputFormat: 'json',
    jsonSchema: {
      type: 'object',
      properties: { whatHappens: { type: 'string' }, problems: textList },
      required: ['whatHappens', 'problems']
    },
    maxTurns: 3
  })

  const check = step('agent', 'Check the facts', 0, 2, {
    instructions:
      'List every claim in the script about Honix or about the real world that the Honix facts do not back up, or that the facts forbid. The made-up story and what its people say about themselves is fiction and is not a claim. Return an empty list when there is nothing to flag.',
    inputTemplate: `Script:\n${ref(write)}\n\nHonix facts:\n{{trigger.facts}}`,
    model: model('haiku'),
    outputFormat: 'json',
    jsonSchema: list('claims', strings('claim', 'why')),
    maxTurns: 3
  })

  const fix = step('agent', 'Fix the script', 1, 2, {
    instructions: `${SCRIPT_RULES}\n\nYou are given a finished script, the problems a first time reader had, and the claims a fact checker flagged. If both lists are empty, reply with the script exactly as it is. Otherwise change as little as needed to solve the problems and remove the flagged claims. The result must still follow every rule above.`,
    inputTemplate: `Reader's problems:\n${ref(story, 'json.problems')}\n\nFlagged claims:\n${ref(check, 'json.claims')}\n\nCast:\n${ref(cast)}\n\nScript:\n${ref(write)}\n\nHonix facts:\n{{trigger.facts}}`,
    model: model('sonnet'),
    outputFormat: 'text',
    maxTurns: 2
  })

  const plan = step('agent', 'Plan the scenes', 2, 2, {
    instructions: PLAN_RULES,
    inputTemplate: `Cast:\n${ref(cast)}\n\nScript:\n${ref(fix)}`,
    model: model('sonnet'),
    outputFormat: 'text',
    maxTurns: 2
  })

  const make = step('tool', 'Make the video', 3, 2, {
    toolId: 'reel_engine_make',
    params: {
      address: '{{trigger.address}}',
      script: ref(fix),
      topic: ref(topic, 'json.topic'),
      direction: ref(plan),
      sayAs: '{{trigger.sayAs}}'
    }
  })

  const frames = step('agent', 'Check the frames', 0, 3, {
    instructions:
      'Open every frame file listed with the Read tool and look at it. Flag a shot when the picture is broken (a character cut off or inside an object, a face or body badly deformed, the camera inside a wall, nothing visible, text that cannot be read), or when it does not match its words and the scene plan: the wrong person, the wrong place, or the object the line is about is missing. Each frame says who and where was drawn. Ignore small differences such as another gesture or face. For a mismatch, give in "show" only what has to change so the picture is right, using the values listed for character, set, props and expression, a few words for pose, the words on the screen for screen_text, and what the shot is about for subject. Leave "show" out when the picture is only broken. Then pick the best cover among the frames marked as a cover choice: a clear face, readable, not flagged. Report how many frames you actually opened.',
    inputTemplate: `Cast:\n${ref(cast)}\n\nScript:\n${ref(fix)}\n\nScene plan:\n${ref(plan)}\n\n${ref(make)}`,
    model: model('sonnet'),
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
            properties: {
              shot: { type: 'integer' },
              problem: { type: 'string' },
              show: {
                type: 'object',
                properties: {
                  character: { type: 'string' },
                  set: { type: 'string' },
                  props: textList,
                  pose: { type: 'string' },
                  expression: { type: 'string' },
                  screen_text: { type: 'string' },
                  subject: { type: 'string' }
                }
              }
            },
            required: ['shot', 'problem']
          }
        },
        cover: { type: 'string', description: 'A cover choice id, such as hook or f3.' }
      },
      required: ['framesSeen', 'bad', 'cover']
    },
    // One turn per frame at worst.
    maxTurns: 40
  })

  const redo = step('tool', 'Redo bad shots', 1, 3, {
    toolId: 'reel_engine_fix',
    params: {
      address: '{{trigger.address}}',
      reel: ref(make, 'json'),
      check: ref(frames, 'json')
    }
  })

  const caption = step('agent', 'Write the caption', 2, 3, {
    instructions:
      'Write the post caption for this reel: one hook line, one or two short lines, then 4 to 6 hashtags. Mention honix.app once. Claim nothing about Honix beyond the facts. No em dashes and no emoji. Reply with the caption and nothing else.',
    inputTemplate: `Script:\n${ref(fix)}\n\nHonix facts:\n{{trigger.facts}}`,
    model: model('sonnet'),
    outputFormat: 'text',
    maxTurns: 2
  })

  const save = step('tool', 'Save the reel', 3, 3, {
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
    cast,
    find,
    hooks,
    bank,
    topic,
    write,
    story,
    check,
    fix,
    plan,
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
