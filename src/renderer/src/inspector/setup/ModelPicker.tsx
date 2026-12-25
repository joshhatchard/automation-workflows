import { useEffect, useState } from 'react'
import type { ModelRef, ProviderId } from '@shared/types'
import { Button } from '@/components/ui/button'
import { useCatalogStore } from '../catalog-store'
import { Field, Select, TextInput } from '../ui'

/** Typed-name suggestions for providers that don't list their models. */
export const MODEL_SUGGESTIONS: Partial<Record<ProviderId, string[]>> = {
  'claude-code': ['sonnet', 'opus', 'haiku'],
  anthropic: ['claude-sonnet-5-6', 'claude-opus-5-6', 'claude-haiku-5-5']
}

const OTHER = '__other__'

/**
 * Model for an agent step: a dropdown of the provider's own model list, with
 * "Other model…" to type any name. Falls back to a text box with suggestions
 * when the provider doesn't list models.
 */
export function ModelPicker({
  model,
  onChange,
  id = 'insp-model',
  label = 'Model'
}: {
  model: ModelRef
  onChange(model: string | undefined): void
  id?: string
  label?: string
}) {
  const options = useCatalogStore((s) => s.models[model.provider])
  const loadModels = useCatalogStore((s) => s.loadModels)
  const [typing, setTyping] = useState(false)
  const current = model.model ?? ''

  useEffect(() => {
    void loadModels(model.provider)
  }, [model.provider, loadModels])

  const listed = (options ?? []).filter((o) => o.id !== '')
  const inList = current === '' || listed.some((o) => o.id === current)
  const selected = listed.find((o) => o.id === current)

  if (!options || listed.length === 0 || typing) {
    return (
      <Field
        label={label}
        htmlFor={id}
        action={
          typing && listed.length > 0 ? (
            <Button variant="ghost" size="sm" onClick={() => setTyping(false)}>
              Pick from list
            </Button>
          ) : undefined
        }
      >
        <TextInput
          id={id}
          list={`${id}-suggestions`}
          placeholder="Default"
          spellCheck={false}
          value={current}
          onChange={(e) => onChange(e.target.value || undefined)}
        />
        <datalist id={`${id}-suggestions`}>
          {(MODEL_SUGGESTIONS[model.provider] ?? []).map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
      </Field>
    )
  }

  return (
    <Field label={label} htmlFor={id} hint={selected?.description}>
      <Select
        id={id}
        value={current}
        onChange={(e) => {
          if (e.target.value === OTHER) setTyping(true)
          else onChange(e.target.value || undefined)
        }}
      >
        <option value="">{options.find((o) => o.id === '')?.label ?? 'Default'}</option>
        {listed.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
        {!inList && <option value={current}>{current} (typed)</option>}
        <option value={OTHER}>Other model…</option>
      </Select>
    </Field>
  )
}
