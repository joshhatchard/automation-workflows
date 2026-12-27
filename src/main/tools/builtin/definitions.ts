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
      properties: {
        query: { type: 'string' },
        limit: { type: 'number', description: 'How many results (default 8, most 25).' }
      },
      required: ['query']
    }
  },
  web_fetch: {
    id: 'web_fetch',
    name: 'Fetch web page',
    description: 'Download a web page and return its readable text.',
    category: 'web',
    source: 'builtin',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string' },
        maxChars: {
          type: 'number',
          description: 'Most characters of text to return (default 40,000).'
        }
      },
      required: ['url']
    }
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
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'A video link (TikTok, Instagram, YouTube, …).' },
        urls: { type: 'array', items: { type: 'string' }, description: 'Several links at once.' }
      }
    }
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
        urls: {
          type: 'array',
          items: { type: 'string' },
          description: 'Video links or file paths (in this run’s folder, or full paths).'
        },
        mode: {
          type: 'string',
          enum: ['interval', 'scene'],
          description: 'interval = one frame every N seconds; scene = one frame per cut.'
        },
        everySeconds: { type: 'number', description: 'Seconds between frames (default 2).' },
        sceneThreshold: {
          type: 'number',
          description: '0.05–0.9, lower = more cuts (default 0.3).'
        },
        maxFrames: { type: 'number', description: 'Most frames per video (default 30).' },
        width: { type: 'number', description: 'Frame width in pixels (default 720).' }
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
  },
  tiktok_outliers: {
    id: 'tiktok_outliers',
    name: 'Find TikTok outliers',
    description:
      'Find videos with 10 times an account’s usual views, with the words the best ones start with.',
    category: 'social',
    source: 'builtin',
    inputSchema: {
      type: 'object',
      properties: { accounts: { type: 'string', description: 'TikTok accounts, one per line.' } },
      required: ['accounts']
    }
  },
  hook_bank: {
    id: 'hook_bank',
    name: 'Hook bank',
    description: 'Save hooks from outlier videos and list them with the topics already made.',
    category: 'data',
    source: 'builtin',
    inputSchema: {
      type: 'object',
      properties: {
        hooks: { type: 'array', items: { type: 'object' }, description: 'url and pattern each.' },
        videos: { type: 'array', items: { type: 'object' }, description: 'The outlier videos.' }
      }
    }
  },
  honix_save_choices: {
    id: 'honix_save_choices',
    name: 'Save script choices',
    description: 'Save approved and rejected Honix scripts.',
    category: 'data',
    source: 'builtin',
    inputSchema: {
      type: 'object',
      properties: { choices: { type: 'array', items: { type: 'object' } } },
      required: ['choices']
    }
  },
  honix_next_script: {
    id: 'honix_next_script',
    name: 'Next approved script',
    description: 'Claim the oldest approved Honix script for building.',
    category: 'data',
    source: 'builtin',
    inputSchema: { type: 'object', properties: {} }
  },
  honix_check_scripts: {
    id: 'honix_check_scripts',
    name: 'Check Honix scripts',
    description: 'Keep valid, canonical Honix scripts after an agent writes them.',
    category: 'data',
    source: 'builtin',
    inputSchema: {
      type: 'object',
      properties: {
        scripts: { type: 'array', items: { type: 'object' } },
        previous: { type: 'array', items: { type: 'object' } },
        cast: { type: 'object' },
        address: { type: 'string' }
      },
      required: ['scripts', 'previous', 'cast']
    }
  },
  honix_prepare_review: {
    id: 'honix_prepare_review',
    name: 'Prepare script review',
    description: 'Join a script ranking to the full scripts for approval.',
    category: 'data',
    source: 'builtin',
    inputSchema: {
      type: 'object',
      properties: {
        picks: { type: 'array', items: { type: 'object' } },
        scripts: { type: 'array', items: { type: 'object' } },
        count: { type: 'number' }
      },
      required: ['picks', 'scripts']
    }
  },
  honix_finish_build: {
    id: 'honix_finish_build',
    name: 'Finish script build',
    description: 'Mark a claimed Honix script as built.',
    category: 'data',
    source: 'builtin',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' }, folder: { type: 'string' } },
      required: ['id', 'folder']
    }
  },
  reel_engine_cast: {
    id: 'reel_engine_cast',
    name: 'Get the cast',
    description: 'List the Reel Engine characters who can speak in a reel. Changes nothing.',
    category: 'media',
    source: 'builtin',
    inputSchema: {
      type: 'object',
      properties: { address: { type: 'string' } },
      required: ['address']
    }
  },
  reel_engine_make: {
    id: 'reel_engine_make',
    name: 'Make the video',
    description: 'Turn a script into a finished vertical video with Reel Engine.',
    category: 'media',
    source: 'builtin',
    inputSchema: {
      type: 'object',
      properties: {
        address: { type: 'string' },
        script: { type: 'string' },
        topic: { type: 'string' },
        direction: { type: 'string', description: 'Where each line happens and who is shown.' },
        sayAs: { type: 'string', description: 'How to say words, one "word = sound" per line.' }
      },
      required: ['address', 'script', 'topic']
    }
  },
  reel_engine_fix: {
    id: 'reel_engine_fix',
    name: 'Redo bad shots',
    description: 'Change flagged shots, render once more, set the cover and download the result.',
    category: 'media',
    source: 'builtin',
    inputSchema: {
      type: 'object',
      properties: {
        address: { type: 'string' },
        reel: { type: 'object', description: 'The result of Make the video.' },
        check: { type: 'object', description: 'framesSeen, bad shots and the cover choice.' }
      },
      required: ['address', 'reel', 'check']
    }
  },
  save_reel: {
    id: 'save_reel',
    name: 'Save the reel',
    description: 'Save the video, cover and caption to a folder and mark the topic as made.',
    category: 'files',
    source: 'builtin',
    inputSchema: {
      type: 'object',
      properties: {
        video: { type: 'string' },
        cover: { type: 'string' },
        caption: { type: 'string' },
        topic: { type: 'string' },
        hook: { type: 'string' },
        outputDir: { type: 'string' }
      },
      required: ['video', 'cover', 'caption', 'topic', 'outputDir']
    }
  }
}
