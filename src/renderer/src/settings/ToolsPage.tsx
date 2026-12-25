import { Plus, Power, RefreshCw, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type {
  CustomToolSpec,
  McpServerConfig,
  McpServerStatus,
  ToolDefinition
} from '@shared/types'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { parseEnvLines, parsePastedMcpJson, splitCommandLine } from './mcp-json'
import {
  Card,
  Chip,
  Field,
  Notice,
  Page,
  Section,
  Segmented,
  Select,
  TextArea,
  TextInput,
  errorText
} from './ui'

type McpEntry = { config: McpServerConfig; status: McpServerStatus }

export function ToolsPage() {
  const [tools, setTools] = useState<ToolDefinition[] | null>(null)
  const [servers, setServers] = useState<McpEntry[]>([])
  const [adding, setAdding] = useState<'tool' | 'server' | null>(null)
  const [message, setMessage] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null)

  const refresh = useCallback(async () => {
    try {
      const [t, s] = await Promise.all([api.tools.list(), api.tools.mcpServers()])
      setTools(t)
      setServers(s)
    } catch (e) {
      setMessage({ tone: 'err', text: errorText(e) })
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn()
      if (ok) setMessage({ tone: 'ok', text: ok })
      await refresh()
      return true
    } catch (e) {
      setMessage({ tone: 'err', text: errorText(e) })
      return false
    }
  }

  const builtin = useMemo(() => tools?.filter((t) => t.source === 'builtin') ?? [], [tools])
  const custom = useMemo(() => tools?.filter((t) => t.source === 'custom') ?? [], [tools])
  const mcpTools = useMemo(() => tools?.filter((t) => t.source === 'mcp') ?? [], [tools])

  return (
    <Page
      title="Tools"
      subtitle="What your agents and tool steps can use. Add your own commands, web addresses or MCP servers."
      actions={
        <Button variant="ghost" onClick={() => void refresh()}>
          <RefreshCw size={13} /> Refresh
        </Button>
      }
    >
      {message && <Notice tone={message.tone}>{message.text}</Notice>}

      <Section title="Built in">
        {!tools && <p className="text-fg-3">Loading…</p>}
        <div className="space-y-1.5">
          {builtin.map((t) => (
            <ToolRow key={t.id} tool={t} />
          ))}
        </div>
      </Section>

      <Section
        title="Your tools"
        actions={
          <Button size="sm" onClick={() => setAdding(adding === 'tool' ? null : 'tool')}>
            <Plus size={12} /> Add tool
          </Button>
        }
      >
        {adding === 'tool' && (
          <CustomToolForm
            onCancel={() => setAdding(null)}
            onSave={async (spec) => {
              if (await run(() => api.tools.saveCustom(spec), `Added ${spec.name}.`))
                setAdding(null)
            }}
          />
        )}
        {custom.length === 0 && adding !== 'tool' && (
          <p className="text-fg-3">
            Wrap a command (like a Python script) or a web address as a tool.
          </p>
        )}
        <div className="space-y-1.5">
          {custom.map((t) => (
            <ToolRow
              key={t.id}
              tool={t}
              onDelete={() => void run(() => api.tools.deleteCustom(t.id), `Removed ${t.name}.`)}
            />
          ))}
        </div>
      </Section>

      <Section
        title="MCP servers"
        actions={
          <Button size="sm" onClick={() => setAdding(adding === 'server' ? null : 'server')}>
            <Plus size={12} /> Add server
          </Button>
        }
      >
        {adding === 'server' && (
          <McpServerForm
            onCancel={() => setAdding(null)}
            onSave={async (configs, note) => {
              const ok = await run(
                async () => {
                  for (const c of configs) await api.tools.saveMcpServer(c)
                },
                note ?? `Added ${configs.map((c) => c.name).join(', ')}.`
              )
              if (ok) setAdding(null)
            }}
          />
        )}
        {servers.length === 0 && adding !== 'server' && (
          <p className="text-fg-3">
            MCP servers bring in tools from other apps (Notion, ElevenLabs, Apify…). Paste the same
            settings you’d use in Claude Code.
          </p>
        )}
        <div className="space-y-2">
          {servers.map(({ config, status }) => (
            <Card key={config.id}>
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{config.name}</span>
                    {!config.enabled ? (
                      <Chip>Off</Chip>
                    ) : status.connected ? (
                      <Chip tone="ok">
                        Connected · {status.toolCount} tool{status.toolCount === 1 ? '' : 's'}
                      </Chip>
                    ) : (
                      <Chip tone="err">Not connected</Chip>
                    )}
                  </div>
                  <p className="mt-0.5 truncate font-mono text-[11px] text-fg-3">
                    {config.transport === 'http'
                      ? config.url
                      : [config.command, ...(config.args ?? [])].join(' ')}
                  </p>
                  {config.enabled && status.error && (
                    <p className="mt-1 text-[11px] text-err">{status.error}</p>
                  )}
                  {status.connected && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {mcpTools
                        .filter((t) => t.mcpServerId === config.id)
                        .map((t) => (
                          <Chip key={t.id} title={t.description}>
                            {t.name}
                          </Chip>
                        ))}
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button
                    size="icon"
                    variant="ghost"
                    title={config.enabled ? 'Turn off' : 'Turn on'}
                    aria-label={
                      config.enabled ? `Turn off ${config.name}` : `Turn on ${config.name}`
                    }
                    onClick={() =>
                      void run(() =>
                        api.tools.saveMcpServer({ ...config, enabled: !config.enabled })
                      )
                    }
                  >
                    <Power size={13} />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    title="Remove"
                    aria-label={`Remove ${config.name}`}
                    onClick={() =>
                      void run(
                        () => api.tools.deleteMcpServer(config.id),
                        `Removed ${config.name}.`
                      )
                    }
                  >
                    <Trash2 size={13} />
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      </Section>
    </Page>
  )
}

function ToolRow({ tool, onDelete }: { tool: ToolDefinition; onDelete?: () => void }) {
  return (
    <Card className="py-2">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="font-medium">{tool.name}</span>
            {!tool.available ? (
              <Chip tone="warn">Needs setup</Chip>
            ) : tool.stub ? (
              <Chip tone="muted">Preview</Chip>
            ) : (
              <Chip tone="ok">Ready</Chip>
            )}
            <span className="font-mono text-[10px] text-fg-3">{tool.id}</span>
          </div>
          <p className="mt-0.5 text-fg-3">{tool.description}</p>
          {(!tool.available || tool.stub) && tool.reason && (
            <p className="mt-1 text-[11px] text-warn">{tool.reason}</p>
          )}
        </div>
        {onDelete && (
          <Button
            size="icon"
            variant="ghost"
            title="Remove"
            aria-label={`Remove ${tool.name}`}
            onClick={onDelete}
          >
            <Trash2 size={13} />
          </Button>
        )}
      </div>
    </Card>
  )
}

interface InputRow {
  name: string
  required: boolean
}

function schemaFrom(rows: InputRow[]): Record<string, unknown> {
  const clean = rows.map((r) => ({ ...r, name: r.name.trim() })).filter((r) => r.name)
  return {
    type: 'object',
    properties: Object.fromEntries(clean.map((r) => [r.name, { type: 'string' }])),
    required: clean.filter((r) => r.required).map((r) => r.name)
  }
}

function parseHeaders(text: string): Record<string, string> | undefined {
  const out: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const i = line.indexOf(':')
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim()
  }
  return Object.keys(out).length ? out : undefined
}

export function CustomToolForm({
  onSave,
  onCancel
}: {
  onSave(spec: CustomToolSpec): void
  onCancel(): void
}) {
  const [kind, setKind] = useState<'command' | 'http'>('command')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [commandLine, setCommandLine] = useState('')
  const [method, setMethod] = useState<'GET' | 'POST'>('GET')
  const [url, setUrl] = useState('')
  const [headers, setHeaders] = useState('')
  const [body, setBody] = useState('')
  const [inputs, setInputs] = useState<InputRow[]>([{ name: 'input', required: true }])

  const submit = () => {
    const inputSchema = schemaFrom(inputs)
    if (kind === 'command') {
      const [command = '', ...args] = splitCommandLine(commandLine)
      onSave({
        kind,
        id: '',
        name: name.trim(),
        description: description.trim(),
        command,
        args,
        inputSchema
      })
    } else {
      onSave({
        kind,
        id: '',
        name: name.trim(),
        description: description.trim(),
        method,
        url: url.trim(),
        headers: parseHeaders(headers),
        bodyTemplate: method === 'POST' && body.trim() ? body : undefined,
        inputSchema
      })
    }
  }

  return (
    <Card className="mb-3 space-y-3">
      <Segmented<'command' | 'http'>
        value={kind}
        onChange={setKind}
        options={[
          { id: 'command', label: 'Command' },
          { id: 'http', label: 'Web address' }
        ]}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name">
          <TextInput
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Transcribe audio"
          />
        </Field>
        <Field label="What it does" hint="Agents read this to decide when to use it.">
          <TextInput
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Turns an audio file into text"
          />
        </Field>
      </div>
      {kind === 'command' ? (
        <Field
          label="Command"
          hint={<>Runs without a shell. Use {'{{input.name}}'} where an input goes.</>}
        >
          <TextInput
            className="font-mono"
            value={commandLine}
            onChange={(e) => setCommandLine(e.target.value)}
            placeholder='whisper "{{input.file}}" --model base'
          />
        </Field>
      ) : (
        <>
          <div className="flex gap-2">
            <div className="w-24">
              <Field label="Method">
                <Select
                  value={method}
                  onChange={(e) => setMethod(e.target.value as 'GET' | 'POST')}
                >
                  <option>GET</option>
                  <option>POST</option>
                </Select>
              </Field>
            </div>
            <div className="flex-1">
              <Field label="Address" hint={<>Use {'{{input.name}}'} where an input goes.</>}>
                <TextInput
                  className="font-mono"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://api.example.com/search?q={{input.query}}"
                />
              </Field>
            </div>
          </div>
          <Field label="Headers" hint="One per line, like Authorization: Bearer …">
            <TextArea rows={2} value={headers} onChange={(e) => setHeaders(e.target.value)} />
          </Field>
          {method === 'POST' && (
            <Field label="Body" hint="Leave empty to send the inputs as JSON.">
              <TextArea
                rows={3}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder='{"text": "{{input.text}}"}'
              />
            </Field>
          )}
        </>
      )}
      <div>
        <span className="mb-1 block text-[11px] font-medium text-fg-2">Inputs</span>
        <div className="space-y-1.5">
          {inputs.map((row, i) => (
            <div key={i} className="flex items-center gap-2">
              <TextInput
                aria-label={`Input ${i + 1} name`}
                className="flex-1 font-mono"
                value={row.name}
                onChange={(e) =>
                  setInputs(inputs.map((r, j) => (j === i ? { ...r, name: e.target.value } : r)))
                }
              />
              <label className="flex items-center gap-1 text-[11px] text-fg-2">
                <input
                  type="checkbox"
                  checked={row.required}
                  onChange={(e) =>
                    setInputs(
                      inputs.map((r, j) => (j === i ? { ...r, required: e.target.checked } : r))
                    )
                  }
                />
                Required
              </label>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Remove input"
                onClick={() => setInputs(inputs.filter((_, j) => j !== i))}
              >
                <Trash2 size={12} />
              </Button>
            </div>
          ))}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setInputs([...inputs, { name: '', required: false }])}
          >
            <Plus size={12} /> Add input
          </Button>
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          variant="primary"
          disabled={!name.trim() || (kind === 'command' ? !commandLine.trim() : !url.trim())}
          onClick={submit}
        >
          Save tool
        </Button>
      </div>
    </Card>
  )
}

export function McpServerForm({
  onSave,
  onCancel
}: {
  onSave(configs: McpServerConfig[], note?: string): void
  onCancel(): void
}) {
  const [mode, setMode] = useState<'stdio' | 'http' | 'paste'>('stdio')
  const [name, setName] = useState('')
  const [commandLine, setCommandLine] = useState('')
  const [env, setEnv] = useState('')
  const [url, setUrl] = useState('')
  const [pasted, setPasted] = useState('')
  const [error, setError] = useState<string | null>(null)

  const submit = () => {
    setError(null)
    if (mode === 'paste') {
      try {
        const { servers, skippedHeaders } = parsePastedMcpJson(pasted)
        onSave(
          servers,
          skippedHeaders.length
            ? `Added ${servers.length} server(s). Headers for ${skippedHeaders.join(', ')} aren’t supported here yet, so those may not connect.`
            : undefined
        )
      } catch (e) {
        setError(errorText(e))
      }
      return
    }
    const id = name.trim().replace(/[^\w.-]+/g, '-')
    if (mode === 'stdio') {
      const [command = '', ...args] = splitCommandLine(commandLine)
      onSave([
        {
          id,
          name: name.trim(),
          transport: 'stdio',
          command,
          args,
          env: parseEnvLines(env),
          enabled: true
        }
      ])
    } else onSave([{ id, name: name.trim(), transport: 'http', url: url.trim(), enabled: true }])
  }

  const ready =
    mode === 'paste'
      ? !!pasted.trim()
      : !!name.trim() && (mode === 'stdio' ? !!commandLine.trim() : !!url.trim())

  return (
    <Card className="mb-3 space-y-3">
      <Segmented<'stdio' | 'http' | 'paste'>
        value={mode}
        onChange={setMode}
        options={[
          { id: 'stdio', label: 'Command' },
          { id: 'http', label: 'Web address' },
          { id: 'paste', label: 'Paste .mcp.json' }
        ]}
      />
      {error && <Notice tone="err">{error}</Notice>}
      {mode === 'paste' ? (
        <Field label="Settings" hint="The same JSON Claude Code uses in .mcp.json.">
          <TextArea
            rows={7}
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            placeholder={
              '{\n  "mcpServers": {\n    "notion": { "type": "http", "url": "https://mcp.notion.com/mcp" }\n  }\n}'
            }
          />
        </Field>
      ) : (
        <>
          <Field label="Name">
            <TextInput
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="elevenlabs"
            />
          </Field>
          {mode === 'stdio' ? (
            <>
              <Field label="Command" hint="What starts the server.">
                <TextInput
                  className="font-mono"
                  value={commandLine}
                  onChange={(e) => setCommandLine(e.target.value)}
                  placeholder="npx -y @modelcontextprotocol/server-filesystem ~/Movies"
                />
              </Field>
              <Field label="Environment" hint="One per line, like API_KEY=… (optional).">
                <TextArea rows={2} value={env} onChange={(e) => setEnv(e.target.value)} />
              </Field>
            </>
          ) : (
            <Field label="Address">
              <TextInput
                className="font-mono"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://mcp.example.com/mcp"
              />
            </Field>
          )}
        </>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="primary" disabled={!ready} onClick={submit}>
          Add server
        </Button>
      </div>
    </Card>
  )
}
