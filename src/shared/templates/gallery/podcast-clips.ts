import type { WorkflowTemplate } from '../../types'
import { templateBuilder } from './builder'

export function buildPodcastClips() {
  const { wf, start, step, link, ref } = templateBuilder({
    name: 'Podcast clip finder',
    icon: '🎙️',
    description:
      'Find the moments in an episode worth clipping, pick your favourites, and get hooks and captions for each.',
    tags: ['content', 'podcast', 'short-form'],
    inputs: [
      {
        key: 'episode_url',
        label: 'Episode link',
        type: 'url',
        required: true,
        help: 'YouTube, Spotify or the show’s page.'
      },
      {
        key: 'transcript',
        label: 'Transcript (optional)',
        type: 'longtext',
        help: 'With timestamps if you can. Otherwise the agent looks for one.'
      },
      { key: 'audience', label: 'Who are the clips for?', type: 'text' },
      {
        key: 'length',
        label: 'Clip length',
        type: 'choice',
        options: ['About 30 seconds', 'About 60 seconds', 'About 90 seconds'],
        defaultValue: 'About 60 seconds'
      }
    ]
  })

  const transcript = step('agent', 'Get the episode transcript', 1, 0, {
    instructions:
      'Get a transcript of the episode with timestamps. Use the pasted one if given; otherwise look on the episode page and the show’s site. If you only find show notes, say so at the top.',
    inputTemplate: 'Episode: {{trigger.episode_url}}\n\nPasted transcript:\n{{trigger.transcript}}',
    tools: ['web_fetch', 'web_search'],
    outputFormat: 'markdown'
  })

  const moments = step('agent', 'Find clip-worthy moments', 2, 0, {
    instructions:
      'Find up to 10 moments that work as standalone short clips for the audience: a strong opinion, a surprising fact, a story with a payoff, or a laugh. Each must make sense without context and fit the length. Give start and end times and the line that hooks.',
    inputTemplate: `Audience: {{trigger.audience}}\nLength: {{trigger.length}}\n\nTranscript:\n${ref(transcript)}`,
    outputFormat: 'json',
    jsonSchema: {
      type: 'object',
      properties: {
        clips: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              start: { type: 'string' },
              end: { type: 'string' },
              quote: { type: 'string' },
              why: { type: 'string' }
            },
            required: ['title', 'start', 'end']
          }
        }
      },
      required: ['clips']
    }
  })

  const pick = step('human', 'Pick clips', 3, 0, {
    instructions: 'Pick the clips you want to make.',
    fields: [
      {
        key: 'picked',
        label: 'Clips',
        type: 'multichoice',
        optionsFrom: ref(moments, 'json.clips'),
        required: true
      }
    ]
  })

  const download = step('tool', 'Download the episode', 4, -1, {
    toolId: 'video_download',
    params: { url: '{{trigger.episode_url}}' }
  })

  const captions = step('agent', 'Write hooks and captions', 4, 1, {
    instructions:
      'For each picked clip write: an on-screen hook (under 8 words), a caption for TikTok/Reels/Shorts, and 3 title options. Match how the audience talks.',
    inputTemplate: `Audience: {{trigger.audience}}\n\nClips:\n${ref(pick, 'json.picked')}`,
    outputFormat: 'markdown',
    saveAs: 'clip-captions.md'
  })

  const out = step('output', 'Save clip plan', 5, 0, {
    fileName: 'clip-plan.md',
    format: 'markdown',
    template: `# Clip plan\n\nEpisode: {{trigger.episode_url}}\n\n## Clips (with times)\n\n${ref(pick)}\n\n## Hooks and captions\n\n${ref(captions)}\n\n## Episode file\n\n${ref(download)}`
  })

  step('note', 'Cutting', 5, 2, {
    text: 'Next: add a step that cuts each clip from the downloaded episode at its start and end times.'
  })

  link(start, transcript)
  link(transcript, moments)
  link(moments, pick)
  link(pick, download, captions)
  link(download, out)
  link(captions, out)
  return wf
}

export const podcastClipsTemplate: WorkflowTemplate = {
  id: 'podcast-clips',
  name: 'Podcast clip finder',
  description:
    'Find the moments worth clipping in an episode, pick some, and get hooks and captions.',
  icon: '🎙️',
  category: 'Content',
  build: buildPodcastClips
}
