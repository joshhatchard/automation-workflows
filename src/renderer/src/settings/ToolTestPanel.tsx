import { Play } from 'lucide-react'
import { useState } from 'react'
import type { ToolDefinition, ToolTestResult } from '@shared/types'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { Card, Chip, Field, TextArea, TextInput, errorText } from './ui'

interface Prop {
  name: string
  type: 'string' | 'number' | 'boolean' | 'array' | 'other'
  description?: string
  required: boolean
  enum?: string[]
  long: boolean
}

/** The fields of a tool's JSON Schema that a person can fill in. */
export function schemaFields(schema: Record<string, unknown>): Prop[] {
  const props = (schema.properties ?? {}) as Record<string, Record<string, unknown>>
  const required = new Set(Array.isArray(schema.required) ? (schema.required as string[]) : [])
  return Object.entries(props).map(([name, p]) => {
    const t = p.type
    const type: Prop['type'] =
      t === 'string' || t === 'number' || t === 'boolean' || t === 'array'
        ? t
        : t === 'integer'
          ? 'number'
          : 'other'
    return {
      name,
      type,
      description: typeof p.description === 'string' ? p.description : undefined,
      required: required.has(name),
      enum: Array.isArray(p.enum) ? p.enum.map(String) : undefined,
      long: type === 'string' && /text|content|body|prompt|script/i.test(name)
    }
  })
}

/** Turn what was typed into tool input: numbers, true/false, one list item per line, JSON for the rest. */
export function inputFromForm(
  fields: Prop[],
  values: Record<string, string>
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const f of fields) {
    const raw = values[f.name] ?? ''
    if (raw.trim() === '' && f.type !== 'boolean') continue
    if (f.type === 'number') out[f.name] = Number(raw)
    else if (f.type === 'boolean') out[f.name] = raw === 'true'
    else if (f.type === 'array')
      out[f.name] = raw
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
    else if (f.type === 'other') {
      try {
        out[f.name] = JSON.parse(raw)
      } catch {
        out[f.name] = raw
      }
    } else out[f.name] = raw
  }
  return out
}

export function ToolTestPanel({ tool, onClose }: { tool: ToolDefinition; onClose(): void }) {
  const fields = schemaFields(tool.inputSchema)
  const [values, setValues] = useState<Record<string, string>>({})
  const [running, setRunning] = useState(false)
  const [out, setOut] = useState<ToolTestResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const set = (name: string, v: string) => setValues((cur) => ({ ...cur, [name]: v }))
  const missing = fields.filter((f) => f.required && !(values[f.name] ?? '').trim())

  const run = async () => {
    setRunning(true)
    setError(null)
    setOut(null)
    try {
      setOut(await api.tools.test(tool.id, inputFromForm(fields, values)))
    } catch (e) {
      setError(errorText(e))
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="mt-3 space-y-3 border-t border-border pt-3">
      {fields.length === 0 && <p className="text-fg-3">This tool takes no input.</p>}
      {fields.map((f) => {
        const label = `${f.name}${f.required ? '' : ' (optional)'}`
        const hint =
          f.type === 'array'
            ? [f.description, 'One per line.'].filter(Boolean).join(' ')
            : f.description
        return (
          <Field key={f.name} label={label} hint={hint}>
            {f.type === 'boolean' ? (
              <input
                type="checkbox"
                aria-label={f.name}
                checked={values[f.name] === 'true'}
                onChange={(e) => set(f.name, String(e.target.checked))}
              />
            ) : f.enum ? (
              <select
                aria-label={f.name}
                className="w-full rounded-md border border-border bg-panel-2 px-2 py-1.5 text-xs"
                value={values[f.name] ?? ''}
                onChange={(e) => set(f.name, e.target.value)}
              >
                <option value="">Default</option>
                {f.enum.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            ) : f.long || f.type === 'array' || f.type === 'other' ? (
              <TextArea
                aria-label={f.name}
                rows={3}
                value={values[f.name] ?? ''}
                onChange={(e) => set(f.name, e.target.value)}
              />
            ) : (
              <TextInput
                aria-label={f.name}
                type={f.type === 'number' ? 'number' : 'text'}
                value={values[f.name] ?? ''}
                onChange={(e) => set(f.name, e.target.value)}
              />
            )}
          </Field>
        )
      })}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
        <Button
          variant="primary"
          disabled={running || missing.length > 0}
          onClick={() => void run()}
        >
          <Play size={12} /> {running ? 'Running…' : 'Run test'}
        </Button>
      </div>
      {error && <p className="text-[11px] text-err">{error}</p>}
      {out && (
        <Card className="space-y-2 bg-panel-2">
          <div className="flex items-center gap-2">
            {out.result.ok ? <Chip tone="ok">Worked</Chip> : <Chip tone="err">Didn’t work</Chip>}
            <span className="text-[11px] text-fg-3">{(out.durationMs / 1000).toFixed(1)} s</span>
            {!!out.result.artifacts?.length && (
              <span className="text-[11px] text-fg-3">
                {out.result.artifacts.length} file{out.result.artifacts.length === 1 ? '' : 's'}{' '}
                made
              </span>
            )}
          </div>
          {out.result.error && <p className="text-[11px] text-err">{out.result.error}</p>}
          {out.result.text && (
            <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded bg-panel p-2 font-mono text-[11px] text-fg-2 select-text">
              {out.result.text}
            </pre>
          )}
          {out.logs.length > 0 && (
            <details>
              <summary className="cursor-pointer text-[11px] text-fg-3">
                Log ({out.logs.length})
              </summary>
              <pre className="mt-1 whitespace-pre-wrap font-mono text-[11px] text-fg-3 select-text">
                {out.logs.join('\n')}
              </pre>
            </details>
          )}
          <p className="truncate font-mono text-[10px] text-fg-3" title={out.workDir}>
            Files from this test: {out.workDir}
          </p>
        </Card>
      )}
    </div>
  )
}
