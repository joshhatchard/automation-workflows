import { createEdge, createNode, createWorkflow } from '../factory'
import type { Workflow, WorkflowTemplate } from '../types'

/**
 * Reels pipeline: paste viral reels you like -> find similar -> you pick -> pull out hooks ->
 * write hooks for your niche -> write scripts -> voiceover (stub) -> save.
 */
export function buildReelsWorkflow(): Workflow {
  const wf = createWorkflow('Viral reels to scripts')
  wf.icon = '🎬'
  wf.description =
    'Paste viral reels you like, find more like them, pick the best, learn their hooks, and get scripts to film.'
  wf.tags = ['reels', 'content']
  const keys: string[] = []
  const take = <T extends { key: string }>(n: T): T => {
    keys.push(n.key)
    return n
  }

  const start = wf.nodes[0]!
  if (start.kind === 'trigger') {
    start.label = 'Start'
    start.config = {
      type: 'manual',
      inputs: [
        {
          key: 'references',
          label: 'Viral reels or reference videos you like',
          type: 'longtext',
          required: true,
          help: 'Paste links, one per line.',
          placeholder: 'https://www.instagram.com/reel/...'
        },
        {
          key: 'templates',
          label: 'Formats or templates you like (optional)',
          type: 'longtext',
          help: 'Describe or paste formats you want to copy, e.g. "POV skit with inner voice".'
        },
        {
          key: 'niche',
          label: 'Your niche',
          type: 'text',
          required: true,
          placeholder: 'e.g. design students, startup founders'
        },
        {
          key: 'account',
          label: 'Your account handle or bio',
          type: 'longtext',
          help: 'So hooks match what your account is about.'
        }
      ]
    }
  }
  keys.push(start.key)
  const X = 340

  const find = take(
    createNode('agent', {
      label: 'Find similar viral reels',
      takenKeys: keys,
      position: { x: X, y: 0 },
      config: {
        instructions:
          'You are a short-form video researcher. Start with the reference reels below: list each one, then find up to 8 more recent viral reels, TikToks or Shorts like them in the same niche. For each, give the link, the creator, rough views, and one line on why it took off.',
        inputTemplate:
          'Niche: {{trigger.niche}}\n\nReference reels:\n{{trigger.references}}\n\nFormats I like:\n{{trigger.templates}}',
        tools: ['web_search', 'web_fetch'],
        outputFormat: 'json',
        jsonSchema: {
          type: 'object',
          properties: {
            reels: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  url: { type: 'string' },
                  creator: { type: 'string' },
                  views: { type: 'string' },
                  why: { type: 'string' }
                },
                required: ['title', 'url']
              }
            }
          },
          required: ['reels']
        }
      }
    })
  )

  const pick = take(
    createNode('human', {
      label: 'Pick the best reels',
      takenKeys: keys,
      position: { x: X * 2, y: 0 },
      config: {
        instructions: 'Pick the reels worth learning from. Add any links of your own too.',
        fields: [
          {
            key: 'picked',
            label: 'Reels to study',
            type: 'multichoice',
            optionsFrom: '{{steps.find_similar_viral_reels.json.reels}}',
            required: true
          },
          { key: 'extra_links', label: 'Extra links (one per line)', type: 'longtext' }
        ]
      }
    })
  )

  const frames = take(
    createNode('tool', {
      label: 'Extract key frames',
      takenKeys: keys,
      position: { x: X * 3, y: -160 },
      config: {
        toolId: 'video_frames',
        params: { urls: '{{steps.pick_the_best_reels.json.picked}}', everySeconds: 1 }
      }
    })
  )

  frames.continueOnError = true // needs ffmpeg (and yt-dlp for page links); the hooks step works without frames

  const hooks = take(
    createNode('agent', {
      label: 'Break down the hooks',
      takenKeys: keys,
      position: { x: X * 3, y: 60 },
      config: {
        instructions:
          'You study viral short-form video. For each picked reel, write down the exact hook (first 1-3 seconds, words and visuals), the hook pattern it uses, and why it stops the scroll.',
        inputTemplate:
          'Picked reels:\n{{steps.pick_the_best_reels.json.picked}}\n\nExtra links:\n{{steps.pick_the_best_reels.json.extra_links}}\n\nFrames:\n{{steps.extract_key_frames.text}}',
        tools: ['web_fetch'],
        outputFormat: 'markdown',
        saveAs: 'hook-breakdown.md'
      }
    })
  )

  const myHooks = take(
    createNode('agent', {
      label: 'Write hooks for my account',
      takenKeys: keys,
      position: { x: X * 4, y: 0 },
      config: {
        instructions:
          'You write hooks for one creator. Using the hook patterns below, the formats they like, and what their account is about, write 10 hooks they could film this week. Keep each under 12 words.',
        inputTemplate:
          'Account: {{trigger.account}}\nNiche: {{trigger.niche}}\nFormats I like: {{trigger.templates}}\n\nHook patterns:\n{{steps.break_down_the_hooks.text}}',
        outputFormat: 'markdown',
        saveAs: 'hooks.md'
      }
    })
  )

  const choose = take(
    createNode('human', {
      label: 'Choose hooks to film',
      takenKeys: keys,
      position: { x: X * 5, y: 0 },
      config: {
        instructions: 'Paste or type the hooks you want scripts for.',
        fields: [{ key: 'hooks', label: 'Hooks', type: 'longtext', required: true }]
      }
    })
  )

  const scripts = take(
    createNode('agent', {
      label: 'Write scripts',
      takenKeys: keys,
      position: { x: X * 6, y: 0 },
      config: {
        instructions:
          'Write a 30-40 second script for each hook: shot list, on-screen text, and voiceover lines. Fast, funny, relatable.',
        inputTemplate: '{{steps.choose_hooks_to_film.json.hooks}}',
        outputFormat: 'markdown',
        saveAs: 'scripts.md'
      }
    })
  )

  const voice = take(
    createNode('tool', {
      label: 'Voiceover (preview)',
      takenKeys: keys,
      position: { x: X * 7, y: -120 },
      config: { toolId: 'text_to_speech', params: { text: '{{steps.write_scripts.text}}' } }
    })
  )

  voice.continueOnError = true // preview voice only; the content pack is saved either way

  const out = take(
    createNode('output', {
      label: 'Save content pack',
      takenKeys: keys,
      position: { x: X * 7, y: 80 },
      config: {
        fileName: 'content-pack.md',
        format: 'markdown',
        template:
          '# Hooks\n\n{{steps.write_hooks_for_my_account.text}}\n\n# Scripts\n\n{{steps.write_scripts.text}}'
      }
    })
  )

  const note = createNode('note', {
    label: 'Editing',
    position: { x: X * 7, y: 260 },
    config: {
      text: 'Next: an editing agent that cuts the footage you film. Add it here when ready.'
    }
  })

  wf.nodes.push(find, pick, frames, hooks, myHooks, choose, scripts, voice, out, note)
  wf.edges.push(
    createEdge(start.id, find.id),
    createEdge(find.id, pick.id),
    createEdge(pick.id, frames.id),
    createEdge(pick.id, hooks.id),
    createEdge(frames.id, hooks.id),
    createEdge(hooks.id, myHooks.id),
    createEdge(myHooks.id, choose.id),
    createEdge(choose.id, scripts.id),
    createEdge(scripts.id, voice.id),
    createEdge(scripts.id, out.id)
  )
  return wf
}

export const reelsTemplate: WorkflowTemplate = {
  id: 'reels-pipeline',
  name: 'Viral reels to scripts',
  description:
    'Paste viral reels you like, pick the best, learn their hooks, and get scripts to film.',
  icon: '🎬',
  build: buildReelsWorkflow
}
