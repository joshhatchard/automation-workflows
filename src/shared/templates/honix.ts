import type { AgentConfig, WorkflowTemplate } from '../types'
import { COL, templateBuilder } from './gallery/builder'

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

export const WRITING_RULES = `You write narrated comedy reels for students and people trying to build an app. Second person, present tense, a dry deadpan Australian student voice. The narrator says what "you" do and think, and you are the one who is wrong. The viewer hears each line once, at speed, half paying attention, with no context.

CLEAR FIRST, THEN FUNNY
- Start from a premise: one sentence of the form "You did X because you believed Y, but Z." A stranger must get it and smile before any joke is added. If it needs a second sentence, pick another premise.
- Z is the twist. Some line says Z out loud in plain words. Never leave it to be worked out from an action, a gesture or a hint. Example of the failure: a client "points at a box in her booking software. Tick. Done!" never says the software already did what you spent seven weeks building, so nobody gets it. The fix is a person saying: "Oh, my booking software already does that."
- One thread. Everything in the script is there because the premise needs it. No side purchase, prop or running gag that the premise would survive without.
- What tends to work best, though not every time: open on "You" in a small annoying situation the viewer has been in themselves (nine subscriptions, leftovers gone from the fridge), then build a silly app to fix it. Honix comes up in the middle, and the twist after it is that nobody wanted the app. The narrator gloats about the idea ("your genius brain decides", "you're a visionary"). A friend thinks it is stupid and says so, fed up and swearing, and tells you to just look on Honix. You brush it off ("Nah. She just doesn't get it."). You launch, nobody uses it, and the friend says the obvious reason why. Then the problem from line 1 gets you again. Reword the gloat, the insult and the brush off every time, and mix in other openings and shapes.
- By the end of line 2 the viewer knows who you are, what you are doing and why you think it is a good idea.
- Every line follows from the last by "so" or "but". If "and then" is the only link, cut the line.
- Use the words people say out loud. No compressed or clever phrasing that has to be decoded, such as "a complaint is about to pay you".
- Everyday situation the viewer has lived or watched a friend live. No specialist trade knowledge.

FUNNY
- The laugh is recognition: your reasoning is stupid in a way the viewer has reasoned too. Say the reasoning.
- It gets worse in steps, and each step is your own doing.
- The other person says the obvious thing, either calm and reasonable or blunt and fed up with you.
- The best endings bring back something from the first few lines in a way that makes it worse. A mild remark is not an ending.
- The last line is the hardest hit and is about the premise itself: you doubling down, or a petty thought about what you just lost. If it is about an object, that object is what the story was about from the start. No lesson, no summary.
- Swear in your inner voice two or three times, never in line 1.

ACROSS A BATCH
- Every story is something that could really happen to a student or a first time founder this week. No surreal or absurd premises, no invented people, no bots with a life of their own, no treating a thing as if it were a marriage or a court case. The owner rejected those outright.
- Vary the situation, not the realism: launching, asking friends, group projects, hackathons, clients, pitching, co-founders, polishing, pricing. Not every story has to be about skipping research.
- Among the building stories, premises differ in kind, and only one may be "it already exists". Others: building for yourself, friends being polite, hiding the idea, polishing instead of launching, selling before asking, a group project, a hackathon, a client.
- Vary who mentions Honix and when, the first line's shape and the kind of ending. Do not start every script with "You're building", and do not explain with "because" in every line.

SHAPE
- 9 to 12 lines, at most 110 words including speaker names. One idea per line.
- One or two other people, only from: Maya, Priya, Sam. The narrator says who each one is to you before they speak. What they say goes on its own line as Name: "words". No quotation marks anywhere else.
- One or two places. Say where you are when it changes. People can only stand, sit, talk, point, eat, or use a phone or laptop.
- Every script names Honix (a tool that finds what people already say online about a problem) exactly once. Another person says it, in one short line of normal talk that also says what it is for, at the moment it would have saved you. You wave it away for a petty reason. Never say what Honix found, no features, no pitch. Pick premises where that line fits naturally: you guessed what people want, think or do when you could have looked.
- At most two numbers. No em dashes, no emoji, no lists of three.`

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

export const APPROVED_EXAMPLES = [
  APPROVED_EXAMPLE,
  `You've lost your keys again, and you're already late.
So your genius brain decides to build an app that remembers where you put things.
Every time you put something down, you just type in where.
Your flatmate Maya thinks it's the dumbest thing she's ever heard.
Maya: "Bro, just look on Honix and see if anyone would actually do that. It takes two seconds."
Nah. She just doesn't get it.
Two months later, you launch, and nobody uses it.
Maya: "If I remembered to type it in, I'd remember where I fucking put it."
Fuck.
Doesn't matter. At least you'll never lose your keys again.
You just need to check the app.
Where's your fucking phone?`,
  `You have an app idea, and you can't tell anyone, or they'll steal it.
Your flatmate Sam asks what you're working on.
You make him sign a contract first. He signs it Batman.
It's an app that reminds you to text people back.
Sam: "Search it on Honix. See if anyone actually wants that."
And tip them off? Is he fucking stupid?
So you build it in secret for a year.
Launch day. You finally tell everyone, and nobody downloads it.
Sam: "Mate, nobody forgets to text back. We just don't want to."
You leave your laptop open in the library, with all the code on the screen.
An hour later, it's still there.
Nobody will even fucking steal it.`,
  `You showed ten friends your app, and all ten said they love it.
So you quit your job at the supermarket.
It's a budgeting app. Five dollars a month.
Launch day, you send all ten of them the link. Nobody pays.
You ask your best mate Maya what happened.
Maya: "I said I loved it. I didn't say I'd use it."
What's the fucking difference?
Maya: "Five dollars."
Maya: "Next time look on Honix. Strangers don't have to be nice to you."
Now you're back at the supermarket, and Maya comes through your checkout.
She says she loves your uniform.
You don't fucking believe her.`,
  `Your group has to invent an app, and you pick the idea in four minutes so everyone can go home.
It finds you a gym buddy. Nobody in this group goes to the gym.
Priya: "Should we look on Honix first? See if people actually want this?"
You all look at Priya like she asked for extra homework.
Twelve weeks later, you're presenting it to the class.
Your tutor asks who you made it for.
You didn't make it for anyone. You made it to go home.
So you point at Sam.
Sam: "I've never been to a gym."
You get 52.
Priya doesn't say I told you so.
She just doesn't say it really fucking loudly.`,
  `Your app is nearly ready to launch. It's been nearly ready since March.
You just need to fix the logo.
You've made forty logos, and you're back on the first one.
Your flatmate Sam asks how many people use it.
None. But they're going to love the logo.
Sam: "So nobody's told you if they even need it?"
You tell him the app isn't ready for feedback.
You mean you're not.
So you add dark mode.
Sam: "For who?"
Fuck off, Sam.
In November, you finally launch. One person signs up. It's Sam.
Sam: "Where's the logo?"
You forgot to put the fucking logo on.`
]

const WRITING_CONTEXT = `${WRITING_RULES}

Approved examples follow. Copy voice and clarity, never subjects, objects or lines.
${APPROVED_EXAMPLES.map((example) => `<example>\n${example}\n</example>`).join('\n')}`
const PUNCH_RULES = `You are the comedy editor for a list of finished scripts. For each script, rewrite the two flattest lines, try one better last line, and keep the original unless the new one is clearly funnier. Keep every other line word for word. Never touch or blur twistLine.`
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
- On the line that names Honix, the person saying it holds up a phone. Phone shows "honix.app".

Reply with plain text only, under 1800 characters in total, one row for each script line, numbered, like:
1. Share house kitchen. Sam points at a laptop, annoyed.
2. Share house kitchen. Main looks at phone, tired. Phone shows "where is the deck".`
const model = (name: 'haiku' | 'sonnet'): AgentConfig['model'] => ({
  provider: 'claude-code',
  model: name
})
const list = (key: string, items: Record<string, unknown>) => ({
  type: 'object',
  properties: { [key]: { type: 'array', items } },
  required: [key]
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
    jsonSchema: list('hooks', {
      type: 'object',
      properties: { url: { type: 'string' }, pattern: { type: 'string' } },
      required: ['url', 'pattern']
    }),
    maxTurns: 12
  })
  const bank = step('tool', 'Hook bank', 0, 1, {
    toolId: 'hook_bank',
    params: { hooks: ref(hooks, 'json.hooks'), videos: ref(find, 'json.top') }
  })
  const topics = step('agent', 'Pick topics', 1, 1, {
    instructions: `${WRITING_CONTEXT}\n\nReturn about half again as many distinct plans as requested, as { scripts: [...] }. Each has id, title, premise ("You did X because you believed Y, but Z."), topic and hook. The hook is a pattern to borrow the shape of. Nothing already made, waiting or rejected returns.`,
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
  const write = step('agent', 'Write the scripts', 2, 1, {
    instructions: `${WRITING_CONTEXT}\n\nReturn a JSON list keyed by the stable id from each plan. For every item return id, title, premise, topic, hook, script and twistLine. twistLine is copied exactly from one line in script. Never lose, merge or rename an id.`,
    inputTemplate: `Cast:\n${ref(cast)}\nPlans:\n${ref(topics, 'json.scripts')}\nFacts:\n{{trigger.facts}}`,
    model: model('sonnet'),
    outputFormat: 'json',
    jsonSchema: list('scripts', scriptItem),
    maxTurns: 30
  })
  const checkWrite = step('tool', 'Check written scripts', 2.5, 1, {
    toolId: 'honix_check_scripts',
    params: {
      scripts: ref(write, 'json.scripts'),
      previous: ref(topics, 'json.scripts'),
      cast: ref(cast, 'json'),
      address: '{{trigger.address}}'
    }
  })
  const punch = step('agent', 'Punch them up', 3, 1, {
    instructions: `${PUNCH_RULES}\n\n${WRITING_CONTEXT}\n\nWork by id. Return the same JSON list.`,
    inputTemplate: ref(checkWrite, 'json.scripts'),
    model: model('sonnet'),
    outputFormat: 'json',
    jsonSchema: list('scripts', scriptItem),
    maxTurns: 30
  })
  const checkPunch = step('tool', 'Check punched-up scripts', 3.5, 1, {
    toolId: 'honix_check_scripts',
    params: {
      scripts: ref(punch, 'json.scripts'),
      previous: ref(checkWrite, 'json.scripts'),
      cast: ref(cast, 'json'),
      address: '{{trigger.address}}'
    }
  })
  const readerInput = step('tool', 'Reader scripts', 0, 2, {
    toolId: 'honix_reader_scripts',
    params: { scripts: ref(checkPunch, 'json.scripts') }
  })
  const story = step('agent', 'Check the stories', 1, 2, {
    instructions:
      'You are a blind reader on haiku. You see only each script, never title or premise. Report only what the words say outright: what it was about, what went wrong and why, lines you did not follow, and things the story did not need. Return by id.',
    inputTemplate: ref(readerInput, 'json.scripts'),
    model: model('haiku'),
    outputFormat: 'json',
    jsonSchema: list('checks', {
      type: 'object',
      properties: {
        id: { type: 'string' },
        about: { type: 'string' },
        wentWrong: { type: 'string' },
        notFollowed: { type: 'array', items: { type: 'string' } },
        notNeeded: { type: 'array', items: { type: 'string' } }
      },
      required: ['id', 'about', 'wentWrong', 'notFollowed', 'notNeeded']
    }),
    maxTurns: 30
  })
  const facts = step('agent', 'Check the facts', 2, 2, {
    instructions:
      'Return fact concerns by stable script id. A script that never names Honix is a concern too: say so.',
    inputTemplate: `${ref(checkPunch, 'json.scripts')}\nFacts:\n{{trigger.facts}}`,
    model: model('haiku'),
    outputFormat: 'json',
    jsonSchema: list('checks', {
      type: 'object',
      properties: {
        id: { type: 'string' },
        claims: {
          type: 'array',
          items: {
            type: 'object',
            properties: { claim: { type: 'string' }, why: { type: 'string' } },
            required: ['claim', 'why']
          }
        }
      },
      required: ['id', 'claims']
    }),
    maxTurns: 24
  })
  const fix = step('agent', 'Fix the scripts', 3, 2, {
    instructions: `${WRITING_CONTEXT}\n\nUse each premise next to the blind retelling to repair gaps. The reader is a signal, not pass or fail. Return exactly the same ids. Keep twistLine as a line copied exactly from script.`,
    inputTemplate: `Scripts:\n${ref(checkPunch, 'json.scripts')}\nReader:\n${ref(story, 'json.checks')}\nFacts:\n${ref(facts, 'json.checks')}`,
    model: model('sonnet'),
    outputFormat: 'json',
    jsonSchema: list('scripts', scriptItem),
    maxTurns: 30
  })
  const checkFix = step('tool', 'Check fixed scripts', 3.5, 2, {
    toolId: 'honix_check_scripts',
    params: {
      scripts: ref(fix, 'json.scripts'),
      previous: ref(checkPunch, 'json.scripts'),
      cast: ref(cast, 'json'),
      address: '{{trigger.address}}'
    }
  })
  const best = step('agent', 'Pick the best', 0, 3, {
    instructions:
      'You are a harsh judge. Rank scripts by how funny and relatable they are on first hearing. A script a stranger would not follow goes below every script they would, however funny it is. Return exactly the number asked for. Do not retype scripts: return their ids and one plain sentence on why each could work.',
    inputTemplate: `Asked for: {{trigger.count}}\nScripts:\n${ref(checkFix, 'json.scripts')}`,
    model: model('sonnet'),
    outputFormat: 'json',
    jsonSchema: list('scripts', {
      type: 'object',
      properties: { id: { type: 'string' }, why: { type: 'string' } },
      required: ['id', 'why']
    }),
    maxTurns: 20
  })
  const review = step('tool', 'Prepare approval', 1, 3, {
    toolId: 'honix_prepare_review',
    params: {
      picks: ref(best, 'json.scripts'),
      scripts: ref(checkFix, 'json.scripts'),
      count: '{{trigger.count}}'
    }
  })
  const approve = step('human', 'Approve the scripts', 2, 3, {
    instructions: 'Approve or reject every script. You can edit the script and add a short note.',
    showUpstream: false,
    fields: [
      {
        key: 'choices',
        label: 'Scripts',
        type: 'review',
        required: true,
        maxWords: 130,
        maxLines: 14,
        optionsFrom: ref(review, 'json.scripts')
      }
    ]
  })
  const save = step('tool', 'Save my choices', 3, 3, {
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
    checkWrite,
    punch,
    checkPunch,
    readerInput,
    story,
    facts,
    fix,
    checkFix,
    best,
    review,
    approve,
    save
  ]
  for (let i = 1; i < chain.length; i++) link(chain[i - 1]!, chain[i]!)
  // Four to a row, in running order.
  chain.forEach((node, i) => {
    node.position = { x: (i % 4) * COL, y: Math.floor(i / 4) * 180 }
  })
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
    inputTemplate: `Cast:\n${ref(cast)}\n\nScript:\n${ref(next, 'json.script')}`,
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
      'Open every frame file listed with the Read tool and look at it. Flag a shot when the picture is broken (a character cut off or inside an object, a face or body badly deformed, the camera inside a wall, nothing visible, text that cannot be read), or when it does not match its words and the scene plan: the wrong person, the wrong place, or the object the line is about is missing. Each frame says who and where was drawn. Ignore small differences such as another gesture or face, and a tiny thing that is not in the props list, which cannot be drawn. For a mismatch, give in "show" only what has to change so the picture is right, using the values listed for character, set, props and expression, a few words for pose, the words on the screen for screen_text, and what the shot is about for subject. Leave "show" out when the picture is only broken. Then pick the best cover among the frames marked as a cover choice: a clear face, readable, not flagged. Report how many frames you actually opened.',
    inputTemplate: `Cast:\n${ref(cast)}\n\nScript:\n${ref(next, 'json.script')}\n\nScene plan:\n${ref(plan)}\n\n${ref(make)}`,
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
                  props: { type: 'array', items: { type: 'string' } },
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
  for (let i = 1; i < chain.length; i++) {
    link(chain[i - 1]!, chain[i]!)
    // An empty build list is a successful, informative no-op.  Leave the
    // remaining nodes off-branch instead of asking Reel Engine for a cast.
    if (chain[i - 1] === next) {
      const edge = wf.edges.at(-1)!
      edge.condition = 'not {{output.json.empty}}'
    }
  }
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
