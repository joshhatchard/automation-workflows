import { CheckCircle2, KeyRound, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { AiSettings, ProviderId, ProviderStatus } from '@shared/types'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { TriggerSettingsSection } from '@/triggers'
import { ReelEngineKey } from './ReelEngineKey'
import { Card, Chip, Field, Notice, Page, Section, TextInput, errorText } from './ui'

const BLURB: Record<ProviderId, string> = {
  'claude-code': 'Runs the Claude Code you already have installed and signed in to.',
  codex: 'Runs the Codex CLI you already have installed and signed in to.',
  anthropic: 'Uses your own Anthropic API key. You pay per use on your API account.',
  mock: 'Practice mode: made-up answers, no AI and no cost. Good for trying a workflow.'
}

export function ProvidersPage() {
  const [providers, setProviders] = useState<ProviderStatus[] | null>(null)
  const [settings, setSettings] = useState<AiSettings | null>(null)
  const [key, setKey] = useState('')
  const [message, setMessage] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null)
  const [testing, setTesting] = useState<ProviderId | null>(null)

  const refresh = useCallback(async () => {
    try {
      const [p, s] = await Promise.all([api.ai.providers(), api.ai.getSettings()])
      setProviders(p)
      setSettings(s)
    } catch (e) {
      setMessage({ tone: 'err', text: errorText(e) })
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const update = async (patch: Partial<Omit<AiSettings, 'anthropicKeySet'>>) => {
    try {
      setSettings(await api.ai.setSettings(patch))
    } catch (e) {
      setMessage({ tone: 'err', text: errorText(e) })
    }
  }

  const saveKey = async (value: string | null) => {
    try {
      setSettings(await api.ai.setAnthropicKey(value))
      setKey('')
      setMessage({ tone: 'ok', text: value ? 'API key saved.' : 'API key removed.' })
      void refresh()
    } catch (e) {
      setMessage({ tone: 'err', text: errorText(e) })
    }
  }

  const test = async (id: ProviderId) => {
    setTesting(id)
    try {
      const r = await api.ai.testProvider(id)
      setMessage({ tone: r.ok ? 'ok' : 'err', text: r.message })
    } catch (e) {
      setMessage({ tone: 'err', text: errorText(e) })
    } finally {
      setTesting(null)
    }
  }

  return (
    <Page
      title="Settings"
      subtitle="Choose which AI runs your workflows."
      actions={
        <Button variant="ghost" onClick={() => void refresh()} title="Check again">
          <RefreshCw size={13} /> Check again
        </Button>
      }
    >
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <Section title="AI">
        {!providers && <p className="text-fg-3">Checking…</p>}
        <div className="space-y-2">
          {providers?.map((p) => {
            const isDefault = settings?.defaultProvider === p.id
            return (
              <Card key={p.id} className={cn(isDefault && 'border-accent')}>
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{p.label}</span>
                      {p.available ? (
                        <Chip tone="ok">Ready</Chip>
                      ) : (
                        <Chip tone="warn" title={p.reason}>
                          Not set up
                        </Chip>
                      )}
                      {isDefault && <Chip tone="accent">Default</Chip>}
                    </div>
                    <p className="mt-0.5 text-fg-3">{BLURB[p.id]}</p>
                    <p className="mt-1 text-[11px] text-fg-2">
                      {p.available ? p.detail : p.reason}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={testing === p.id}
                      onClick={() => void test(p.id)}
                    >
                      {testing === p.id ? 'Testing…' : 'Test'}
                    </Button>
                    {!isDefault && (
                      <Button size="sm" onClick={() => void update({ defaultProvider: p.id })}>
                        Use by default
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            )
          })}
        </div>
      </Section>

      <Section title="Anthropic API key">
        <Card>
          {settings?.anthropicKeySet ? (
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 text-fg-2">
                <CheckCircle2 size={14} className="text-ok" /> A key is saved in your system
                keychain.
              </span>
              <Button size="sm" variant="ghost" onClick={() => void saveKey(null)}>
                Remove key
              </Button>
            </div>
          ) : (
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (key.trim()) void saveKey(key.trim())
              }}
            >
              <div className="flex-1">
                <Field
                  label="API key"
                  hint="Only needed for the Anthropic API option. Stored encrypted on this computer."
                >
                  <TextInput
                    type="password"
                    autoComplete="off"
                    placeholder="sk-ant-…"
                    value={key}
                    onChange={(e) => setKey(e.target.value)}
                  />
                </Field>
              </div>
              <Button type="submit" variant="primary" disabled={!key.trim()}>
                <KeyRound size={13} /> Save key
              </Button>
            </form>
          )}
          {settings && (
            <label
              className={cn(
                'mt-3 flex items-start gap-2 border-t border-border pt-3 text-fg',
                !settings.anthropicKeySet && 'opacity-50'
              )}
            >
              <input
                type="checkbox"
                className="mt-0.5 accent-[var(--accent)]"
                checked={!!settings.fallbackToApiKey}
                disabled={!settings.anthropicKeySet && !settings.fallbackToApiKey}
                onChange={(e) => void update({ fallbackToApiKey: e.target.checked || undefined })}
              />
              <span>
                <span className="block">
                  When my Claude Code or Codex plan runs out, use my API key
                </span>
                <span className="block text-[11px] text-fg-3">
                  {settings.anthropicKeySet
                    ? 'The step runs again on your API key and costs money. You’ll see a note in the step when it happens.'
                    : 'Save an API key above to turn this on. It costs money when it’s used.'}
                </span>
              </span>
            </label>
          )}
        </Card>
      </Section>

      {settings && (
        <Section title="Advanced">
          <Card className="grid gap-3 sm:grid-cols-2">
            <Field label="Default model" hint="Leave empty to use each AI’s own default.">
              <TextInput
                defaultValue={settings.defaultModel ?? ''}
                placeholder="e.g. sonnet"
                onBlur={(e) => void update({ defaultModel: e.target.value.trim() || undefined })}
              />
            </Field>
            <div />
            <Field label="Claude Code location" hint="Only if it isn’t found automatically.">
              <TextInput
                defaultValue={settings.claudeCodePath ?? ''}
                placeholder="/opt/homebrew/bin/claude"
                onBlur={(e) => void update({ claudeCodePath: e.target.value.trim() || undefined })}
              />
            </Field>
            <Field label="Codex location" hint="Only if it isn’t found automatically.">
              <TextInput
                defaultValue={settings.codexPath ?? ''}
                placeholder="/opt/homebrew/bin/codex"
                onBlur={(e) => void update({ codexPath: e.target.value.trim() || undefined })}
              />
            </Field>
          </Card>
        </Section>
      )}
      <ReelEngineKey />
      <TriggerSettingsSection />
    </Page>
  )
}
