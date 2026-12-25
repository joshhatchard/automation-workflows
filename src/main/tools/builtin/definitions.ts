import type { BuiltinToolId } from '@shared/builtin-ids'
import type { ToolDefinition } from '@shared/types'

/** Catalogue of built-in tools. Handlers live next to this file (tools workstream). */
export const BUILTIN_TOOL_DEFS: Record<BuiltinToolId, Omit<ToolDefinition, 'available'>> = {
  web_search: {
    id: 'web_search',
    name: 'Web search',
    description: 'Search the web and return the top results with titles, links and snippets.',
    category: 'web',
    source: 'builtin',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string' }, limit: { type: 'number' } },
      required: ['query']
    }
  },
  web_fetch: {
    id: 'web_fetch',
    name: 'Fetch web page',
    description: 'Download a web page and return its readable text.',
    category: 'web',
    source: 'builtin',
    inputSchema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] }
  },
  file_read: {
    id: 'file_read',
    name: 'Read file',
    description: 'Read a text file from this run or the library.',
    category: 'files',
    source: 'builtin',
    inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] }
  },
  file_write: {
    id: 'file_write',
    name: 'Save file',
    description: 'Save text as a file in this run’s outputs.',
    category: 'files',
    source: 'builtin',
    inputSchema: {
      type: 'object',
      properties: { name: { type: 'string' }, content: { type: 'string' } },
      required: ['name', 'content']
    }
  },
  video_download: {
    id: 'video_download',
    name: 'Download video',
    description: 'Download a video from a link (needs yt-dlp installed).',
    category: 'media',
    source: 'builtin',
    inputSchema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] }
  },
  video_frames: {
    id: 'video_frames',
    name: 'Extract frames',
    description:
      'Pull still frames from videos every N seconds or at scene changes (needs ffmpeg).',
    category: 'media',
    source: 'builtin',
    inputSchema: {
      type: 'object',
      properties: {
        urls: { type: 'array', items: { type: 'string' } },
        everySeconds: { type: 'number' },
        maxFrames: { type: 'number' }
      },
      required: ['urls']
    }
  },
  text_to_speech: {
    id: 'text_to_speech',
    name: 'Voiceover',
    description: 'Turn text into a voiceover audio file (preview voice in v1).',
    category: 'voice',
    source: 'builtin',
    stub: true,
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string' }, voice: { type: 'string' } },
      required: ['text']
    }
  }
}
