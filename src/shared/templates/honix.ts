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

/** The owner-approved rules. Every writing and editing step receives this unchanged. */
export const WRITING_RULES = `You write narrated comedy reels for students and people trying to build an app. Second person, present tense, a dry deadpan Australian student voice. The narrator says what "you" do and think, and you are the one who is wrong. The viewer hears each line once, at speed, half paying attention, with no context.

CLEAR FIRST, THEN FUNNY
- Start from a premise: one sentence of the form "You did X because you believed Y, but Z." A stranger must get it and smile before any joke is added. If it needs a second sentence, pick another premise.
- Z is the twist. Some line says Z out loud in plain words. Never leave it to be worked out from an action, a gesture or a hint.
- One thread. Everything in the script is there because the premise needs it. No side purchase, prop or running gag that the premise would survive without.
- By the end of line 2 the viewer knows who you are, what you are doing and why you think it is a good idea.
- Every line follows from the last by "so" or "but". If "and then" is the only link, cut the line.
- Use the words people say out loud. No compressed or clever phrasing that has to be decoded.
- Everyday situation the viewer has lived or watched a friend live. No specialist trade knowledge.

FUNNY
- The laugh is recognition: your reasoning is stupid in a way the viewer has reasoned too. Say the reasoning.
- It gets worse in steps, and each step is your own doing.
- The other person is calm and reasonable. They say the obvious thing.
- The best endings bring back something from the first few lines in a way that makes it worse. A mild remark is not an ending.
- The last line is the hardest hit and is about the premise itself: you doubling down, or a petty thought about what you just lost. No lesson, no summary.
- Swear in your inner voice two or three times, never in line 1.

ACROSS A BATCH
- Every story is something that could really happen to a student or a first time founder this week. No surreal or absurd premises, no invented people, no bots with a life of their own, no treating a thing as if it were a marriage or a court case. The owner rejected those outright.
- Vary the situation, not the realism: launching, asking friends, group projects, hackathons, clients, pitching, co-founders, polishing, pricing. Not every story has to be about skipping research.
- Among the building stories, premises differ in kind, and only one may be "it already exists".
- Vary who mentions Honix and when, the first line's shape and the kind of ending.

SHAPE
- 9 to 12 lines, at most 110 words including speaker names. One idea per line.
- One or two other people, only from: Maya, Priya, Sam. The narrator says who each one is to you before they speak. What they say goes on its own line as Name: "words". No quotation marks anywhere else.
- One or two places. Say where you are when it changes. People can only stand, sit, talk, point, eat, or use a phone or laptop.
- Honix (a tool that finds what people already say online about a problem) appears only in stories about building the wrong thing. There it is named once, by another person, in one short line of normal talk that also says what it is for. You wave it away for a petty reason. Never say what Honix found, no features, no pitch. In every other story leave Honix out completely: the end card carries it. Never bend a story to fit it in.
- At most two numbers. No em dashes, no emoji, no lists of three.`

/** A guide to the kind of story, never to be copied. */
const GRIPES = [
  'You are sure your group loves your app idea because nobody argued.',
  'Six months of building, launch day, and the only sign-up is your mum.',
  'You offer a developer 5 percent of your idea and think you are being generous.',
  'You ask your friends if they would use it and believe every yes.',
  'You add dark mode for zero users and call it listening to feedback.',
  'You promise a client a feature that does not exist because they smiled.',
  'You spend a week on the market size slide and have not met a customer.',
  'Your survey was answered by your flatmates and you made a graph of it.',
  'You change the logo a fourth time instead of emailing one person.',
  'You celebrate a waitlist of three people, two of them you.'
]
  .map((g) => `- ${g}`)
  .join('\n')

/** The script the owner approved. The writer learns its voice from it, never its content. */
export const APPROVED_EXAMPLE = `You did your first user interview, and you talked for 38 of the 40 minutes.
You think it went really well. He nodded so much.
Your co-founder Priya asks what he said about your deadline app.
Your notes just say sick.
Priya: "Okay, but does he miss deadlines?"
Fuck. You never asked.
Priya: "Just check Honix. People whinge about this stuff online."
No. You're a people person.
At the cafe, you buy your mate Sam a $19 toastie. This time you'll listen.
You last four seconds. Why are you still fucking talking?
Sam: "Bro, I've never missed a deadline. I was just hungry."
Six months of your life, and this prick is picking out the tomato.
You paid extra for that fucking tomato.`

export const APPROVED_EXAMPLES = [APPROVED_EXAMPLE]

const TOPIC_RULES = `You pick the story for a short comedy reel about university, startup and SaaS life. The joke is on "you", the narrator: you believe something wrong, the viewer hears you talk yourself into it and recognises themselves. A story where you only watch a friend be an idiot does not work. Never mock a real company or person. Never invent a silly app.

The kind of thing. This is a guide only: do not copy any of these, find your own.
${GRIPES}

Use the whole of uni, startup and SaaS life: coursework, hackathons, co-founders, clients, sales, launches, pitches, users. The joke must be one a tired student or founder recognises from their own week. Apps for chores, laundry or flatmates are worn out.

One thread that only gets worse, with real numbers (minutes, dollars, weeks). Honix, which finds what people really say about a problem, comes into it the way the story shape you are given says. Follow that shape. One tiny concrete object enters before the end. The ending is petty frustration about that object, because the real loss is too big to look at.

Fields:
- topic: a short name.
- gripe: one sentence a student or founder would say out loud.
- delusion: what you wrongly believe.
- object: the tiny concrete thing the ending is about.
- lastHit: what the ending is petty about.
- story: 3 or 4 beats in order, each one caused by the one before. Small enough to retell in one breath: one mistake, one consequence. It must make sense to someone who hears it once and knows nothing about it.
- places: 2 specific places that belong to this story and nowhere else, like a physio's front desk or a share house kitchen. Not a dorm, library, study room or classroom unless the gripe only makes sense there.
- people: the narrator ("you") and exactly two others from the cast, by name, each with who they are to you (flatmate, co-founder, client) and their part in the story. Both speak.
- shape: the story shape you were given, copied.
- honixMoment: who mentions Honix, when, and what you do about it, following the shape.
- hook: the winning hook you are building on, copied from the list.

Use a hook pattern that already worked for others. Do not repeat or closely resemble a topic already made. Do not use a user interview, a toastie or a tomato: that story is taken. The video can only show people standing or sitting in rooms with phones, laptops and paper, so the story must work through what people say and do.`

const SCRIPT_RULES = `You write narrated comedy reels about university, startup and SaaS life. Second person, present tense. The voice is an Australian student's: the narrator says what "you" do and think, and you are the deluded one.

What makes it funny:
- The viewer hears you talk yourself into it, and recognises themselves. A friend being an idiot while you watch is not enough.
- Inner thoughts in the moment, short and petty. They react, they never explain.
- One thread that only gets worse, with real numbers.
- Honix comes in where and how the story plan's shape says, and your reaction to it is petty and wrong. Honix is part of the joke, not the moral.
- One tiny concrete object pays off at the end. The ending is petty frustration about it, because the real loss is too big to look at. The last line is the hardest hit: no lesson, no summary, no polite closer.

Rules:
- 10 to 14 lines, at most 125 words, speaker names included. One line per beat. Count them: if you are over, cut.
- A stranger with no context must know by line 2 who you are, what you are doing and what you believe.
- Line 1 is the hook: one plain sentence that states the situation. Borrow only the shape of the winning hook, never its subject or its words. No swearing in it.
- Heard once, at speed, it must be clear. One idea per line. At most three numbers in the whole script. Only the story's one object gets details. If a line needs a second listen, make it plainer, even if it was clever.
- Every line follows from the one before. Nothing happens without a reason the viewer has heard.
- Say plainly what any app in the story does, in everyday words, the first time it comes up.
- Name each place when the story moves there, like "At the cafe" or "In the lecture". Stay in each place for at least two lines.
- Before a person first speaks, a narrator line says who they are to you, like: Your flatmate Priya reads it.
- Exactly two other people speak. Each thing said is its own line, written as Name: "words", using a name from the cast. Every other line is the narrator. Never put quotation marks in a narrator line, and use a colon only after a speaker's name.
- Honix is named once, by one of the people, in one short line that sounds like talk and makes clear it is where you check what people say about a problem. Never say what a Honix check found. No feature list, no price, no website, no pitch.
- Swear in your inner voice a few times, never in line 1.
- The last line makes sense on first hearing: it is about something the viewer just saw happen to the object.
- Borrow no sentence from the example. In particular, do not end on what you paid for, and find your own words for the line about Honix and for your reaction. Do not call yourself "basically" anything.
- No em dashes, no emoji, no lists of three things.

One approved script follows. Copy its voice and pacing. Its story shape is only one of several: use the one in your story plan. Never copy its subject, objects, jokes or lines.
<example>
${APPROVED_EXAMPLE}
</example>

Reply with the script and nothing else: no title, no stage directions.`

const PUNCH_RULES = `You are the comedy editor for a narrated reel. You get a finished script and its story plan. Find the two flattest lines: the ones that only pass on information, explain a feeling, or that a viewer would scroll past. Rewrite them as something you would actually think or someone would actually say in that moment. Then try a new last line: petty, about the tiny object, with no lesson. Compare it with the one you were given and keep whichever is funnier on first hearing. Keep the original unless yours is clearly better. Leave every other line word for word, unless one copies a sentence from the example below: rewrite that too. Swap words rather than add them, and never make a clear line cryptic. The rewritten script must still follow every rule below.

${SCRIPT_RULES}`

const STORY_CHECK_RULES = `You are scrolling Instagram and know nothing about this reel. You get only its words. A line written as Name: "words" is that person speaking, every other line is the narrator. Read it once.

whatHappens: retell the story in two sentences, in your own words.
funniest: the one line that got the biggest laugh, copied exactly.
problems: everything that is confusing, illogical, not about university, startup or SaaS life, or that sounds like an ad. Quote the line and say what is wrong. It is a problem if you have to guess who someone is, where they are, what an app does or why one line follows another. It is a problem if the ending explains, moralises or fades out. Swearing, petty thoughts and a narrator who is wrong are the style, not problems. A product called Honix is meant to get one short mention, and the narrator reacts badly to it: flag it only if it reads like a pitch, or you cannot tell what it does or why someone brings it up. Return an empty list when the story is clear. Do not invent problems.`

/** What Reel Engine can draw: rig.json and places.py in the reel-studio repo. */
const ENGINE_CAN_SHOW = `- People: only the narrator and the people who speak or are named in the script, by their cast names. One person is the subject of each shot.
- Places: each story gets its own, made new, at most 3 per reel, from these parts: shelf, fridge, counter, till, stove, sink, washing machine, cupboard, sofa, bed, wall screen, desk with a computer, small table with stools, bar stool, coffee machine counter, vending machine, bench, rows of seats, lockers, weights, treadmill, boxes, crates, speakers, lectern, plant, lamp, curtain, window, door, lift doors, picture, notice board, menu board, tree, bush, fence, street lamp, car, bus shelter, building, shop front, parasol table, tent, bin, kitchen bench with dirty dishes, whiteboard, row of office desks, side of a bus.
- Already built, only for a story that names them: dorm room (bed, desk), hallway (lockers, standing only), library, study room, classroom (use it for lectures), campus outside.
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
- Call a place by the same specific name in every row, like "Physio front desk". Never swap a place in the script for a built one.
- A place holds for at least two lines in a row, and changes when the script names a new one.
- If a line is about something that cannot be shown, pick the closest thing that can.

Reply with plain text only, under 1800 characters in total, one row for each script line, numbered, like:
1. Share house kitchen. Sam points at a laptop, annoyed.
2. Share house kitchen. Main looks at phone, tired. Phone shows "where is the deck".`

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
        key: 'facts',
        label: 'Honix facts (the only claims allowed)',
        type: 'longtext',
        required: true,
        defaultValue: FACTS
      },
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
        delusion: { type: 'string' },
        object: { type: 'string' },
        lastHit: { type: 'string' },
        story: textList,
        places: textList,
        people: {
          type: 'array',
          items: strings('name', 'role')
        },
        shape: { type: 'string' },
        honixMoment: { type: 'string' },
        hook: { type: 'string' }
      },
      required: [
        'topic',
        'gripe',
        'delusion',
        'object',
        'lastHit',
        'story',
        'places',
        'people',
        'shape',
        'honixMoment',
        'hook'
      ]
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

  const punch = step('agent', 'Punch it up', 3, 1, {
    instructions: PUNCH_RULES,
    inputTemplate: `Cast:\n${ref(cast)}\n\nStory plan:\n${ref(topic)}\n\nScript:\n${ref(write)}`,
    model: model('sonnet'),
    outputFormat: 'text',
    maxTurns: 2
  })

  const story = step('agent', 'Check the story', 0, 2, {
    instructions: STORY_CHECK_RULES,
    inputTemplate: ref(punch),
    model: model('sonnet'),
    outputFormat: 'json',
    jsonSchema: {
      type: 'object',
      properties: {
        whatHappens: { type: 'string' },
        funniest: { type: 'string' },
        problems: textList
      },
      required: ['whatHappens', 'funniest', 'problems']
    },
    maxTurns: 3
  })

  const check = step('agent', 'Check the facts', 1, 2, {
    instructions:
      'List every claim in the script about Honix or about the real world that the Honix facts do not back up, or that the facts forbid. The made-up story and what its people say about themselves is fiction and is not a claim. Return an empty list when there is nothing to flag.',
    inputTemplate: `Script:\n${ref(punch)}\n\nHonix facts:\n{{trigger.facts}}`,
    model: model('haiku'),
    outputFormat: 'json',
    jsonSchema: list('claims', strings('claim', 'why')),
    maxTurns: 3
  })

  const fix = step('agent', 'Fix the script', 2, 2, {
    instructions: `${SCRIPT_RULES}\n\nYou are given a finished script, the problems a first time reader had, and the claims a fact checker flagged. If both lists are empty, reply with the script exactly as it is. Otherwise change only the lines that were flagged, as little as needed to solve the problems and remove the flagged claims. Every other line stays word for word. Do not soften or remove a joke or a swear word that was not flagged. The result must still follow every rule above.`,
    inputTemplate: `Reader's problems:\n${ref(story, 'json.problems')}\n\nFlagged claims:\n${ref(check, 'json.claims')}\n\nCast:\n${ref(cast)}\n\nScript:\n${ref(punch)}\n\nHonix facts:\n{{trigger.facts}}`,
    model: model('sonnet'),
    outputFormat: 'text',
    maxTurns: 2
  })

  const plan = step('agent', 'Plan the scenes', 3, 2, {
    instructions: PLAN_RULES,
    inputTemplate: `Cast:\n${ref(cast)}\n\nScript:\n${ref(fix)}`,
    model: model('sonnet'),
    outputFormat: 'text',
    maxTurns: 2
  })

  const make = step('tool', 'Make the video', 0, 3, {
    toolId: 'reel_engine_make',
    params: {
      address: '{{trigger.address}}',
      script: ref(fix),
      topic: ref(topic, 'json.topic'),
      direction: ref(plan),
      sayAs: '{{trigger.sayAs}}'
    }
  })

  const frames = step('agent', 'Check the frames', 1, 3, {
    instructions:
      'Open every frame file listed with the Read tool and look at it. Flag a shot when the picture is broken (a character cut off or inside an object, a face or body badly deformed, the camera inside a wall, nothing visible, text that cannot be read), or when it does not match its words and the scene plan: the wrong person, the wrong place, or the object the line is about is missing. Each frame says who and where was drawn. Ignore small differences such as another gesture or face, and a tiny thing that is not in the props list, which cannot be drawn. For a mismatch, give in "show" only what has to change so the picture is right, using the values listed for character, set, props and expression, a few words for pose, the words on the screen for screen_text, and what the shot is about for subject. Leave "show" out when the picture is only broken. Then pick the best cover among the frames marked as a cover choice: a clear face, readable, not flagged. Report how many frames you actually opened.',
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

  const redo = step('tool', 'Redo bad shots', 2, 3, {
    toolId: 'reel_engine_fix',
    params: {
      address: '{{trigger.address}}',
      reel: ref(make, 'json'),
      check: ref(frames, 'json')
    }
  })

  const caption = step('agent', 'Write the caption', 3, 3, {
    instructions:
      'Write the post caption for this reel: one hook line, one or two short lines, then 4 to 6 hashtags. Mention honix.app once. Claim nothing about Honix beyond the facts. No em dashes and no emoji. Reply with the caption and nothing else.',
    inputTemplate: `Script:\n${ref(fix)}\n\nHonix facts:\n{{trigger.facts}}`,
    model: model('sonnet'),
    outputFormat: 'text',
    maxTurns: 2
  })

  const save = step('tool', 'Save the reel', 0, 4, {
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
    punch,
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

const SCRIPT_BATCH_RULES = `${WRITING_RULES}

Approved examples follow. Copy voice and clarity, never subjects, objects or lines.
${APPROVED_EXAMPLES.map((example) => `<example>\n${example}\n</example>`).join('\n')}

You are writing a batch. Return a JSON list keyed by the stable id from each plan. For every item return id, title, premise, topic, hook, script and twistLine. twistLine is copied exactly from one line in script. Never lose, merge or rename an id. A premise not about building the wrong thing is not worse for leaving Honix out. Keep the line that says the twist plain.`

const JUDGE_RULES = `You are a harsh judge. Rank scripts by how funny and relatable they are on first hearing. A script a stranger would not follow goes below every script they would, however funny it is. Return exactly the number asked for. Do not retype scripts: return their ids and one plain sentence on why each could work.`

export function buildHonixScripts() {
  const { wf, start, step, link, ref } = templateBuilder({
    name: 'Honix scripts',
    icon: '📜',
    description: 'Find a batch of scripts, choose the good ones, then build only those.',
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
        key: 'count',
        label: 'How many scripts to show me',
        type: 'number',
        required: true,
        defaultValue: 6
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
      'For each video, name the pattern of its opening words in one short sentence. Keep each url exactly as given.',
    inputTemplate: ref(find, 'json.top'),
    model: model('haiku'),
    outputFormat: 'json',
    jsonSchema: list('hooks', strings('url', 'pattern')),
    maxTurns: 12
  })
  const bank = step('tool', 'Hook bank', 0, 1, {
    toolId: 'hook_bank',
    params: { hooks: ref(hooks, 'json.hooks'), videos: ref(find, 'json.top') }
  })
  const topics = step('agent', 'Pick topics', 1, 1, {
    instructions: `${WRITING_RULES}\nReturn about half again as many distinct plans as requested, as { scripts: [...] }. Each has id, title, premise, topic and hook. Nothing already made, waiting or rejected returns.`,
    inputTemplate: `Asked for: {{trigger.count}}\nCast:\n${ref(cast)}\n${ref(bank)}`,
    model: model('sonnet'),
    outputFormat: 'json',
    jsonSchema: list('scripts', {
      type: 'object',
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        premise: { type: 'string' },
        topic: { type: 'string' },
        hook: { type: 'string' }
      },
      required: ['id', 'title', 'premise', 'topic', 'hook']
    }),
    maxTurns: 24
  })
  const scriptItem = {
    type: 'object',
    properties: {
      id: { type: 'string' },
      title: { type: 'string' },
      premise: { type: 'string' },
      topic: { type: 'string' },
      hook: { type: 'string' },
      script: { type: 'string' },
      twistLine: { type: 'string' }
    },
    required: ['id', 'title', 'premise', 'topic', 'hook', 'script', 'twistLine']
  }
  const write = step('agent', 'Write the scripts', 2, 1, {
    instructions: SCRIPT_BATCH_RULES,
    inputTemplate: `Cast:\n${ref(cast)}\nPlans:\n${ref(topics, 'json.scripts')}\nFacts:\n{{trigger.facts}}`,
    model: model('sonnet'),
    outputFormat: 'json',
    jsonSchema: list('scripts', scriptItem),
    maxTurns: 30
  })
  const punch = step('agent', 'Punch them up', 3, 1, {
    instructions: `${PUNCH_RULES}\nWork by id. Return the same JSON list. Punching up may never remove or blur twistLine.`,
    inputTemplate: ref(write, 'json.scripts'),
    model: model('sonnet'),
    outputFormat: 'json',
    jsonSchema: list('scripts', { type: 'object' }),
    maxTurns: 30
  })
  const story = step('agent', 'Check the stories', 0, 2, {
    instructions: `You are a blind reader on haiku. You see only each script, never title or premise. Report only what the words say outright: what it was about, what went wrong and why, lines you did not follow, and things the story did not need. Return by id.`,
    inputTemplate: ref(punch, 'json.scripts'),
    model: model('haiku'),
    outputFormat: 'json',
    jsonSchema: list('checks', { type: 'object' }),
    maxTurns: 30
  })
  const facts = step('agent', 'Check the facts', 1, 2, {
    instructions:
      'Return fact concerns by stable script id. A premise that is not about building the wrong thing is not a problem for leaving Honix out.',
    inputTemplate: `${ref(punch, 'json.scripts')}\nFacts:\n{{trigger.facts}}`,
    model: model('haiku'),
    outputFormat: 'json',
    jsonSchema: list('checks', { type: 'object' }),
    maxTurns: 24
  })
  const fix = step('agent', 'Fix the scripts', 2, 2, {
    instructions: `${SCRIPT_BATCH_RULES}\nUse each premise next to the blind retelling to repair gaps. The reader is a signal, not pass or fail. Return exactly the same ids. Keep twistLine as a line copied exactly from script.`,
    inputTemplate: `Scripts:\n${ref(punch, 'json.scripts')}\nReader:\n${ref(story, 'json.checks')}\nFacts:\n${ref(facts, 'json.checks')}`,
    model: model('sonnet'),
    outputFormat: 'json',
    jsonSchema: list('scripts', { type: 'object' }),
    maxTurns: 30
  })
  const best = step('agent', 'Pick the best', 3, 2, {
    instructions: JUDGE_RULES,
    inputTemplate: `Asked for: {{trigger.count}}\nScripts:\n${ref(fix, 'json.scripts')}`,
    model: model('sonnet'),
    outputFormat: 'json',
    jsonSchema: list('scripts', {
      type: 'object',
      properties: { id: { type: 'string' }, why: { type: 'string' } },
      required: ['id', 'why']
    }),
    maxTurns: 20
  })
  const review = step('tool', 'Prepare approval', 0, 3, {
    toolId: 'honix_prepare_review',
    params: {
      picks: ref(best, 'json.scripts'),
      scripts: ref(fix, 'json.scripts'),
      count: '{{trigger.count}}'
    }
  })
  const approve = step('human', 'Approve the scripts', 1, 3, {
    instructions: 'Approve or reject every script. You can edit the script and add a short note.',
    showUpstream: false,
    fields: [
      {
        key: 'choices',
        label: 'Scripts',
        type: 'review',
        required: true,
        optionsFrom: ref(review, 'json.scripts')
      }
    ]
  })
  const save = step('tool', 'Save my choices', 2, 3, {
    toolId: 'honix_save_choices',
    params: { choices: ref(approve, 'json.choices'), scripts: ref(review, 'json.scripts') }
  })
  const chain = [
    start,
    cast,
    find,
    hooks,
    bank,
    topics,
    write,
    punch,
    story,
    facts,
    fix,
    best,
    review,
    approve,
    save
  ]
  for (let i = 1; i < chain.length; i++) link(chain[i - 1]!, chain[i]!)
  return wf
}

export const honixScriptsTemplate: WorkflowTemplate = {
  id: 'honix-scripts',
  name: 'Honix scripts',
  description: 'Write a batch, approve the good scripts, and save the choices.',
  icon: '📜',
  category: 'Content',
  build: buildHonixScripts
}

export function buildHonixBuild() {
  const { wf, start, step, link, ref } = templateBuilder({
    name: 'Honix build',
    icon: '📣',
    description: 'Build the next approved Honix script.',
    tags: ['content', 'reels'],
    inputs: [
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
        key: 'sayAs',
        label: 'How to say words, one "word = sound" per line',
        type: 'longtext',
        defaultValue: 'Honix = Hone-ix'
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
  const next = step('tool', 'Next approved script', 1, 0, {
    toolId: 'honix_next_script',
    params: {}
  })
  const cast = step('tool', 'Get the cast', 2, 0, {
    toolId: 'reel_engine_cast',
    params: { address: '{{trigger.address}}' }
  })
  const plan = step('agent', 'Plan the scenes', 3, 0, {
    instructions: PLAN_RULES,
    inputTemplate: `Cast:\n${ref(cast)}\nScript:\n${ref(next, 'json.script')}`,
    model: model('sonnet'),
    outputFormat: 'text',
    maxTurns: 12
  })
  const make = step('tool', 'Make the video', 0, 1, {
    toolId: 'reel_engine_make',
    params: {
      address: '{{trigger.address}}',
      script: ref(next, 'json.script'),
      topic: ref(next, 'json.topic'),
      direction: ref(plan),
      sayAs: '{{trigger.sayAs}}'
    }
  })
  const frames = step('agent', 'Check the frames', 1, 1, {
    instructions:
      'Open every frame file listed with the Read tool and look at it. Flag a shot when the picture is broken (a character cut off or inside an object, a face or body badly deformed, the camera inside a wall, nothing visible, text that cannot be read), or when it does not match its words and the scene plan: the wrong person, the wrong place, or the object the line is about is missing. Then pick the best cover among the frames marked as a cover choice: a clear face, readable, not flagged. Report how many frames you actually opened.',
    inputTemplate: `Script:\n${ref(next, 'json.script')}\n\n${ref(make)}`,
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
            properties: { shot: { type: 'integer' }, problem: { type: 'string' } },
            required: ['shot', 'problem']
          }
        },
        cover: { type: 'string' }
      },
      required: ['framesSeen', 'bad', 'cover']
    },
    maxTurns: 40
  })
  const redo = step('tool', 'Redo bad shots', 2, 1, {
    toolId: 'reel_engine_fix',
    params: { address: '{{trigger.address}}', reel: ref(make, 'json'), check: ref(frames, 'json') }
  })
  const caption = step('agent', 'Write the caption', 3, 1, {
    instructions:
      'Write the post caption for this reel: one hook line, one or two short lines, then 4 to 6 hashtags. Mention honix.app once. Claim nothing about Honix beyond the facts. No em dashes and no emoji. Reply with the caption and nothing else.',
    inputTemplate: `Script:\n${ref(next, 'json.script')}\n\nHonix facts:\n{{trigger.facts}}`,
    model: model('sonnet'),
    outputFormat: 'text',
    maxTurns: 6
  })
  const save = step('tool', 'Save the reel', 0, 2, {
    toolId: 'save_reel',
    params: {
      video: ref(redo, 'json.video'),
      cover: ref(redo, 'json.cover'),
      caption: ref(caption),
      topic: ref(next, 'json.topic'),
      hook: ref(next, 'json.hook'),
      outputDir: '{{trigger.folder}}'
    }
  })
  const finish = step('tool', 'Mark script built', 1, 2, {
    toolId: 'honix_finish_build',
    params: { id: ref(next, 'json.id'), folder: ref(save, 'json.folder') }
  })
  const chain = [start, next, cast, plan, make, frames, redo, caption, save, finish]
  for (let i = 1; i < chain.length; i++) link(chain[i - 1]!, chain[i]!)
  return wf
}

export const honixBuildTemplate: WorkflowTemplate = {
  id: 'honix-build',
  name: 'Honix build',
  description: 'Build approved scripts one reel at a time.',
  icon: '📣',
  category: 'Content',
  build: buildHonixBuild
}
