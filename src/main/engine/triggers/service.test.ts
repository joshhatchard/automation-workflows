import { request } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { createWorkflow } from '@shared/factory'
import type { Run, TriggerConfig, Workflow, WorkflowSummary } from '@shared/types'
import type { KeyValueStore, WorkflowStore } from '../../services'
import {
  DEFAULT_TRIGGER_SETTINGS,
  notifyOnChange,
  TriggerService,
  type TriggerSettings
} from './service'
import { WebhookServer } from './webhook-server'

function call(
  url: string,
  opts: { method?: string; body?: string; headers?: Record<string, string> } = {}
): Promise<{ status: number; body: { ok: boolean; message: string; runId?: string } }> {
  return new Promise((resolve, reject) => {
    const req = request(url, { method: opts.method ?? 'POST', headers: opts.headers }, (res) => {
      let data = ''
      res.on('data', (c) => (data += c))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: JSON.parse(data) }))
    })
    req.on('error', reject)
    if (opts.body) req.write(opts.body)
    req.end()
  })
}

class MemoryWorkflows implements WorkflowStore {
  readonly map = new Map<string, Workflow>()
  async list(): Promise<WorkflowSummary[]> {
    return [...this.map.values()].map((w) => ({
      id: w.id,
      name: w.name,
      nodeCount: w.nodes.length,
      updatedAt: w.updatedAt
    }))
  }
  async get(id: string): Promise<Workflow | null> {
    return this.map.get(id) ?? null
  }
  async save(wf: Workflow): Promise<Workflow> {
    this.map.set(wf.id, wf)
    return wf
  }
  async delete(id: string): Promise<void> {
    this.map.delete(id)
  }
}

class MemorySettings implements KeyValueStore<TriggerSettings> {
  constructor(private v: TriggerSettings) {}
  async get(): Promise<TriggerSettings> {
    return this.v
  }
  async set(p: Partial<TriggerSettings>): Promise<TriggerSettings> {
    this.v = { ...this.v, ...p }
    return this.v
  }
}

function wfWith(config: TriggerConfig, name: string): Workflow {
  const wf = createWorkflow(name)
  const start = wf.nodes[0]!
  if (start.kind === 'trigger') start.config = config
  return wf
}

const fakeEngine = () => {
  const started: { name: string; inputs: unknown; trigger: unknown }[] = []
  return {
    started,
    async start(
      wf: Workflow,
      opts: { triggerInputs?: Record<string, unknown>; trigger?: Run['trigger'] }
    ) {
      started.push({ name: wf.name, inputs: opts.triggerInputs, trigger: opts.trigger })
      return `run-${started.length}`
    },
    async get(): Promise<Run | null> {
      return null
    }
  }
}

let service: TriggerService | null = null
let server: WebhookServer | null = null
afterEach(async () => {
  await service?.stop()
  await server?.stop()
  service = null
  server = null
})

describe('WebhookServer', () => {
  it('serves hooks on localhost and refuses browsers, other hosts and big bodies', async () => {
    const seen: unknown[] = []
    server = new WebhookServer({
      host: '127.0.0.1',
      port: 0,
      handle: async (req) => {
        seen.push(req)
        return { status: 202, body: { ok: true, runId: 'r1', message: 'Run started.' } }
      }
    })
    await server.start()
    const base = server.url!
    expect(base).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)

    expect((await call(`${base}/health`, { method: 'GET' })).status).toBe(200)
    const ok = await call(`${base}/hooks/new-reel?secret=x`, {
      body: '{"url":"https://a"}',
      headers: { 'content-type': 'application/json', 'x-flowboard-secret': 'abc' }
    })
    expect(ok.status).toBe(202)
    expect(seen[0]).toMatchObject({
      path: '/new-reel',
      query: { secret: 'x' },
      body: { url: 'https://a' },
      headers: { 'x-flowboard-secret': 'abc' }
    })

    expect((await call(`${base}/hooks/x`, { method: 'GET' })).status).toBe(405)
    expect((await call(`${base}/elsewhere`)).status).toBe(404)
    expect(
      (
        await call(`${base}/hooks/x`, {
          body: '{nope',
          headers: { 'content-type': 'application/json' }
        })
      ).status
    ).toBe(400)
    expect(
      (await call(`${base}/hooks/x`, { headers: { origin: 'https://evil.example' } })).status
    ).toBe(403)
    expect((await call(`${base}/hooks/x`, { headers: { host: 'evil.example' } })).status).toBe(403)
    expect((await call(`${base}/hooks/x`, { body: 'x'.repeat(1024 * 1024 + 10) })).status).toBe(413)
    expect(seen).toHaveLength(1)
  })
})

describe('TriggerService', () => {
  it('runs the server only while a workflow listens for webhooks, and refreshes on save', async () => {
    const workflows = new MemoryWorkflows()
    const engine = fakeEngine()
    service = new TriggerService({
      workflows,
      engine,
      settings: new MemorySettings({ ...DEFAULT_TRIGGER_SETTINGS, webhookPort: 0 })
    })
    const store = notifyOnChange(workflows, () => void service!.refresh())
    await service.start()
    expect(service.hasActiveTriggers()).toBe(false)
    expect(service.status().server.listening).toBe(false)

    const changes: number[] = []
    service.onChange(() => changes.push(1))
    await store.save(wfWith({ type: 'webhook', path: 'go' }, 'Hooked'))
    await store.save(wfWith({ type: 'schedule', cron: '0 9 * * *', timezone: 'UTC' }, 'Daily'))
    await service.refresh()
    expect(changes.length).toBeGreaterThan(0)

    const status = service.status()
    expect(service.hasActiveTriggers()).toBe(true)
    expect(status.schedules.map((s) => s.name)).toEqual(['Daily'])
    expect(status.webhooks[0]!.name).toBe('Hooked')
    expect(status.webhooks[0]!.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/hooks\/go$/)

    const res = await call(status.webhooks[0]!.url!, {
      body: '{"topic":"cats"}',
      headers: { 'content-type': 'application/json' }
    })
    expect(res.status).toBe(202)
    expect(engine.started).toEqual([
      { name: 'Hooked', inputs: { topic: 'cats' }, trigger: 'webhook' }
    ])

    // Removing the webhook workflow stops the server.
    const hooked = (await workflows.list()).find((w) => w.name === 'Hooked')!
    await store.delete(hooked.id)
    await service.refresh()
    expect(service.status().server.listening).toBe(false)
    expect(service.status().webhooks).toEqual([])
  })

  it('reports a busy port and can be turned off', async () => {
    server = new WebhookServer({
      host: '127.0.0.1',
      port: 0,
      handle: async () => ({ status: 200, body: { ok: true, message: '' } })
    })
    await server.start()
    const busy = Number(new URL(server.url!).port)
    const workflows = new MemoryWorkflows()
    await workflows.save(wfWith({ type: 'webhook', path: 'go' }, 'Hooked'))
    service = new TriggerService({
      workflows,
      engine: fakeEngine(),
      settings: new MemorySettings({ ...DEFAULT_TRIGGER_SETTINGS, webhookPort: busy })
    })
    await service.start()
    expect(service.status().server.error).toBe(
      `Port ${busy} is already in use, so webhooks can't be received.`
    )
    await service.updateSettings({ enabled: false })
    expect(service.hasActiveTriggers()).toBe(false)
    expect(service.status().enabled).toBe(false)
  })
})
