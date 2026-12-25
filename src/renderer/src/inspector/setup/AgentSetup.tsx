import { useMemo } from 'react'
import type { AgentConfig, AgentNode, ProviderId, ToolDefinition } from '@shared/types'
import { useCatalogStore } from '../catalog-store'
import { TemplateEditor } from '../TemplateEditor'
import { useNodeEdit } from '../use-node-edit'
import { Checkbox, Chip, Field, Notice, Section, Select, TextInput } from '../ui'
import { JsonSchemaEditor } from './JsonSchemaEditor'

const PROVIDER_FALLBACK: { id: ProviderId; label: string }[] = [
  { id: 'claude-code', label: 'Claude Code' },
  { id: 'codex', label: 'Codex' },
  { id: 'anthropic', label: 'Anthropic API' },
  { id: 'mock', label: 'Dry run (no AI)' }
]

/** Suggestions only: any model name the provider accepts can be typed. */
export const MODEL_SUGGESTIONS: Partial<Record<ProviderId, string[]>> = {
  'claude-code': ['sonnet', 'opus', 'haiku'],
  anthropic: ['claude-sonnet-5-6', 'claude-opus-5-6', 'claude-haiku-5-5']
}

export function AgentSetup({ node }: { node: AgentNode }) {
  const { setConfig } = useNodeEdit(node.id)
  const set = (p: Partial<AgentConfig>) => setConfig(p)
  const c = node.config
  const { providers, skills, tools } = useCatalogStore()

  const providerOptions = useMemo(() => {
    const list = providers.length
      ? providers.map((p) => ({
          id: p.id,
          label: p.available ? p.label : `${p.label} (${p.reason ?? 'not available'})`
        }))
      : PROVIDER_FALLBACK
    if (!list.some((p) => p.id === c.model.provider))
      list.push({ id: c.model.provider, label: c.model.provider })
    return list
  }, [providers, c.model.provider])
  const current = providers.find((p) => p.id === c.model.provider)

  return (
    <>
      <Section title="Instructions">
        <TemplateEditor
          nodeId={node.id}
          label="Role and instructions"
          rows={8}
          placeholder="You are a… Your job is to…"
          value={c.instructions}
          onChange={(v) => set({ instructions: v })}
        />
        <TemplateEditor
          nodeId={node.id}
          label="What it receives"
          rows={3}
          placeholder="{{input}}"
          value={c.inputTemplate ?? ''}
          onChange={(v) => set({ inputTemplate: v || undefined })}
        />
        <p className="text-[11px] text-fg-3">
          Leave “What it receives” empty to pass along everything from the steps before.
        </p>
      </Section>

      <Section title="Model">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Runs on" htmlFor="insp-provider">
            <Select
              id="insp-provider"
              value={c.model.provider}
              onChange={(e) =>
                set({ model: { provider: e.target.value as ProviderId, model: undefined } })
              }
            >
              {providerOptions.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Model" htmlFor="insp-model">
            <TextInput
              id="insp-model"
              list="insp-model-suggestions"
              placeholder="Default"
              value={c.model.model ?? ''}
              onChange={(e) => set({ model: { ...c.model, model: e.target.value || undefined } })}
            />
            <datalist id="insp-model-suggestions">
              {(MODEL_SUGGESTIONS[c.model.provider] ?? []).map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </Field>
        </div>
        {current && !current.available && (
          <Notice tone="warning">{current.reason ?? `${current.label} isn’t available.`}</Notice>
        )}
        <Field
          label="Most turns"
          htmlFor="insp-turns"
          hint="How many back-and-forths it may take with its tools. Empty = default."
        >
          <TextInput
            id="insp-turns"
            type="number"
            min={1}
            placeholder="Default"
            value={c.maxTurns ?? ''}
            onChange={(e) => {
              const n = parseInt(e.target.value, 10)
              set({ maxTurns: Number.isFinite(n) && n > 0 ? n : undefined })
            }}
          />
        </Field>
      </Section>

      <Section title="Skills" action={<Chip>{c.skills.length} on</Chip>}>
        {skills.length === 0 && c.skills.length === 0 && (
          <p className="text-[11px] text-fg-3">No skills yet. Add some on the Skills page.</p>
        )}
        <div className="space-y-1.5">
          {skills.map((s) => (
            <Checkbox
              key={s.id}
              label={s.name}
              description={s.description}
              checked={c.skills.includes(s.id)}
              onChange={(on) =>
                set({ skills: on ? [...c.skills, s.id] : c.skills.filter((x) => x !== s.id) })
              }
            />
          ))}
          {c.skills
            .filter((id) => !skills.some((s) => s.id === id))
            .map((id) => (
              <Checkbox
                key={id}
                label={<span className="text-warn">Missing skill “{id}”</span>}
                description="Untick to remove it."
                checked
                onChange={() => set({ skills: c.skills.filter((x) => x !== id) })}
              />
            ))}
        </div>
      </Section>

      <Section title="Tools" action={<Chip>{c.tools.length} on</Chip>}>
        <ToolChecklist tools={tools} selected={c.tools} onChange={(ids) => set({ tools: ids })} />
      </Section>

      <Section title="Result">
        <Field label="Answer as" htmlFor="insp-format">
          <Select
            id="insp-format"
            value={c.outputFormat}
            onChange={(e) => set({ outputFormat: e.target.value as AgentConfig['outputFormat'] })}
          >
            <option value="markdown">Formatted text</option>
            <option value="text">Plain text</option>
            <option value="json">Data (JSON)</option>
          </Select>
        </Field>
        {c.outputFormat === 'json' && (
          <JsonSchemaEditor value={c.jsonSchema} onChange={(s) => set({ jsonSchema: s })} />
        )}
        <Field
          label="Save as a file"
          htmlFor="insp-saveas"
          hint="Optional, e.g. hooks.md. It shows up in the Library."
        >
          <TextInput
            id="insp-saveas"
            placeholder="Don’t save"
            value={c.saveAs ?? ''}
            onChange={(e) => set({ saveAs: e.target.value || undefined })}
          />
        </Field>
      </Section>
    </>
  )
}

/** Tools grouped by category; unavailable ones greyed out with the reason. */
export function ToolChecklist({
  tools,
  selected,
  onChange
}: {
  tools: ToolDefinition[]
  selected: string[]
  onChange(ids: string[]): void
}) {
  const categories = [...new Set(tools.map((t) => t.category))]
  const missing = selected.filter((id) => !tools.some((t) => t.id === id))
  const toggle = (id: string, on: boolean) =>
    onChange(on ? [...selected, id] : selected.filter((x) => x !== id))
  if (tools.length === 0 && missing.length === 0)
    return <p className="text-[11px] text-fg-3">No tools found. Check the Tools page.</p>
  return (
    <div className="space-y-2">
      {categories.map((cat) => (
        <div key={cat} className="space-y-1.5">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-fg-3">{cat}</div>
          {tools
            .filter((t) => t.category === cat)
            .map((t) => {
              const on = selected.includes(t.id)
              return (
                <Checkbox
                  key={t.id}
                  label={
                    <span className="inline-flex items-center gap-1">
                      {t.name}
                      {t.stub && <Chip>Preview</Chip>}
                    </span>
                  }
                  description={t.available ? t.description : (t.reason ?? 'Not available.')}
                  checked={on}
                  // let people untick an unavailable tool, but not add one
                  disabled={!t.available && !on}
                  onChange={(v) => toggle(t.id, v)}
                />
              )
            })}
        </div>
      ))}
      {missing.map((id) => (
        <Checkbox
          key={id}
          label={<span className="text-warn">Missing tool “{id}”</span>}
          description="Untick to remove it."
          checked
          onChange={() => toggle(id, false)}
        />
      ))}
    </div>
  )
}
