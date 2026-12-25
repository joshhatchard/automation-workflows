import { useMemo } from 'react'
import { resolveModelRef } from '@shared/model-ref'
import type { ModelRef, ProviderId } from '@shared/types'
import { useCatalogStore } from '../catalog-store'
import { Field, Notice, Select } from '../ui'
import { ModelPicker } from './ModelPicker'

const PROVIDER_FALLBACK: { id: ProviderId; label: string }[] = [
  { id: 'claude-code', label: 'Claude Code' },
  { id: 'codex', label: 'Codex' },
  { id: 'anthropic', label: 'Anthropic API' },
  { id: 'mock', label: 'Dry run (no AI)' }
]

export const INHERIT = '__inherit__'

/** Provider options from detection, falling back to the known list. */
export function useProviderOptions(current?: ProviderId): { id: ProviderId; label: string }[] {
  const providers = useCatalogStore((s) => s.providers)
  return useMemo(() => {
    const list = providers.length
      ? providers.map((p) => ({
          id: p.id,
          label: p.available ? p.label : `${p.label} (${p.reason ?? 'not available'})`
        }))
      : [...PROVIDER_FALLBACK]
    if (current && !list.some((p) => p.id === current)) list.push({ id: current, label: current })
    return list
  }, [providers, current])
}

export function providerLabel(
  id: ProviderId,
  providers: { id: ProviderId; label: string }[]
): string {
  return (
    providers.find((p) => p.id === id)?.label ??
    PROVIDER_FALLBACK.find((p) => p.id === id)?.label ??
    id
  )
}

/**
 * "Runs on" and "Model" for one ModelRef. With `inheritLabel`, the first choice
 * hands the decision to a default (inherit: true) instead of naming a provider.
 */
export function ModelRefEditor({
  value,
  onChange,
  idPrefix,
  inheritLabel,
  providerLabelText = 'Runs on'
}: {
  value: ModelRef
  onChange(next: ModelRef): void
  idPrefix: string
  inheritLabel?: string
  providerLabelText?: string
}) {
  const options = useProviderOptions(value.inherit ? undefined : value.provider)
  const providers = useCatalogStore((s) => s.providers)
  const status = !value.inherit ? providers.find((p) => p.id === value.provider) : undefined
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <Field label={providerLabelText} htmlFor={`${idPrefix}-provider`}>
          <Select
            id={`${idPrefix}-provider`}
            value={value.inherit ? INHERIT : value.provider}
            onChange={(e) =>
              onChange(
                e.target.value === INHERIT
                  ? { provider: value.provider, inherit: true }
                  : { provider: e.target.value as ProviderId }
              )
            }
          >
            {inheritLabel && <option value={INHERIT}>{inheritLabel}</option>}
            {options.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </Select>
        </Field>
        {!value.inherit && (
          <ModelPicker
            id={`${idPrefix}-model`}
            model={value}
            onChange={(model) => onChange({ provider: value.provider, model })}
          />
        )}
      </div>
      {status && !status.available && (
        <Notice tone="warning">{status.reason ?? `${status.label} isn’t available.`}</Notice>
      )}
    </>
  )
}

/** Plain words for what a default resolves to, e.g. "Claude Code · sonnet". */
export function useResolvedModel(step: ModelRef, workflow: { defaultModel?: ModelRef } | null) {
  const settings = useCatalogStore((s) => s.settings)
  const options = useProviderOptions()
  const resolved = resolveModelRef(step, workflow ?? undefined, {
    defaultProvider: settings?.defaultProvider ?? 'claude-code',
    defaultModel: settings?.defaultModel
  })
  const fromWorkflow = !!workflow?.defaultModel && !workflow.defaultModel.inherit
  return {
    ...resolved,
    text: `${providerLabel(resolved.provider, options)} · ${resolved.model ?? 'its default model'}`,
    source: fromWorkflow ? ('workflow' as const) : ('settings' as const),
    known: fromWorkflow || !!settings
  }
}
