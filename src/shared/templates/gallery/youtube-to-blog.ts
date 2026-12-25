import type { WorkflowTemplate } from '../../types'
import { templateBuilder } from './builder'

export function buildYoutubeToBlog() {
  const { wf, start, step, link, ref } = templateBuilder({
    name: 'YouTube video to blog post',
    icon: '📝',
    description:
      'Turn a YouTube video into a blog post you approve section by section, plus social posts and stills for images.',
    tags: ['content', 'writing', 'youtube'],
    inputs: [
      {
        key: 'video_url',
        label: 'YouTube link',
        type: 'url',
        required: true,
        placeholder: 'https://www.youtube.com/watch?v=…'
      },
      {
        key: 'transcript',
        label: 'Transcript (optional)',
        type: 'longtext',
        help: 'Paste it if you have it. Otherwise the agent looks for one on the page.'
      },
      { key: 'audience', label: 'Who reads your blog?', type: 'text' },
      {
        key: 'voice',
        label: 'A paragraph you’ve written (optional)',
        type: 'longtext',
        help: 'So the post sounds like you.'
      }
    ]
  })

  const transcript = step('agent', 'Get the transcript', 1, 0, {
    instructions:
      'Get what the video says. If a transcript was pasted, clean it up and use it. Otherwise open the video page and use its transcript, captions, chapters and description. Say plainly at the top if you could only find a description.',
    inputTemplate: 'Video: {{trigger.video_url}}\n\nPasted transcript:\n{{trigger.transcript}}',
    tools: ['web_fetch', 'web_search'],
    outputFormat: 'markdown'
  })

  const frames = step('tool', 'Grab stills for images', 1, 1, {
    toolId: 'video_frames',
    params: { urls: ['{{trigger.video_url}}'], everySeconds: 30, maxFrames: 8 }
  })

  const outline = step('agent', 'Outline the post', 2, 0, {
    instructions:
      'Plan a blog post from this video for the audience below. Suggest 3 titles and an outline of 4 to 7 sections, each with one line on what it covers. Keep the video’s best examples.',
    inputTemplate: `Audience: {{trigger.audience}}\n\nTranscript:\n${ref(transcript)}`,
    outputFormat: 'json',
    jsonSchema: {
      type: 'object',
      properties: {
        titles: { type: 'array', items: { type: 'string' } },
        sections: {
          type: 'array',
          items: {
            type: 'object',
            properties: { title: { type: 'string' }, covers: { type: 'string' } },
            required: ['title']
          }
        }
      },
      required: ['titles', 'sections']
    }
  })

  const approve = step('human', 'Approve the outline', 3, 0, {
    instructions: 'Pick a title and the sections to keep. Add anything you want changed.',
    fields: [
      {
        key: 'title',
        label: 'Title',
        type: 'choice',
        optionsFrom: ref(outline, 'json.titles'),
        required: true
      },
      {
        key: 'sections',
        label: 'Sections to keep',
        type: 'multichoice',
        optionsFrom: ref(outline, 'json.sections'),
        required: true
      },
      { key: 'notes', label: 'Changes (optional)', type: 'longtext' }
    ]
  })

  const post = step('agent', 'Write the post', 4, 0, {
    instructions:
      'Write the blog post with the chosen title and sections, in the writer’s voice if a sample is given. Short paragraphs, clear subheadings, concrete examples from the video, and a link back to it at the end.',
    inputTemplate: `Title: ${ref(approve, 'json.title')}\nSections: ${ref(approve, 'json.sections')}\nChanges: ${ref(approve, 'json.notes')}\n\nVoice sample:\n{{trigger.voice}}\n\nVideo: {{trigger.video_url}}\n\nTranscript:\n${ref(transcript)}`,
    outputFormat: 'markdown',
    saveAs: 'blog-post.md'
  })

  const social = step('agent', 'Write social posts', 5, -1, {
    instructions:
      'From the blog post, write one LinkedIn post and one short thread (5 posts) that make people want to read it. No hashtags walls, no emojis unless the voice sample uses them.',
    inputTemplate: ref(post),
    outputFormat: 'markdown',
    saveAs: 'social-posts.md'
  })

  const out = step('output', 'Save post pack', 5, 1, {
    fileName: 'blog-post-pack.md',
    format: 'markdown',
    template: `${ref(post)}\n\n---\n\n# Social posts\n\n${ref(social)}\n\n---\n\nStills from the video: ${ref(frames)}`
  })

  link(start, transcript, frames)
  link(transcript, outline)
  link(outline, approve)
  link(approve, post)
  link(post, social, out)
  link(social, out)
  link(frames, out)
  return wf
}

export const youtubeToBlogTemplate: WorkflowTemplate = {
  id: 'youtube-to-blog',
  name: 'YouTube video to blog post',
  description:
    'Turn a video into a blog post you approve, plus social posts and stills for images.',
  icon: '📝',
  category: 'Content',
  build: buildYoutubeToBlog
}
