import { useState } from 'react'
import { Copy, KeyRound } from 'lucide-react'
import { slugifyKey } from '@shared/keys'
import type { TriggerSettings, TriggerStatus } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Field, Notice, Pre, TextInput } from '@/inspector/ui'

/** "/new-reel" style path from whatever the user typed. */
export function cleanPath(input: string): string {
  const parts = input
    .split('/')
    .map((p) => slugifyKey(p).replace(/_/g, '-'))
    .filter((p) => p && p !== 'step')
  return parts.join('/')
}

/** The address to call: the live one from main, or what it will be once saved. */
export function webhookUrl(
  path: string,
  workflowId: string | undefined,
  status: TriggerStatus | null,
  settings: TriggerSettings | null
): string {
  const live = status?.webhooks.find((w) => w.workflowId === workflowId)?.url
  if (live) return live
  const host =
    settings?.webhookHost === '0.0.0.0' ? '127.0.0.1' : (settings?.webhookHost ?? '127.0.0.1')
  return `http://${host}:${settings?.webhookPort ?? 47474}/hooks/${cleanPath(path)}`
}

export function newSecret(): string {
  return globalThis.crypto.randomUUID().replace(/-/g, '')
}

export function WebhookFields({
  path,
  secret,
  workflowId,
  status,
  settings,
  onChange
}: {
  path: string
  secret?: string
  workflowId?: string
  status: TriggerStatus | null
  settings: TriggerSettings | null
  onChange(next: { path: string; secret?: string }): void
}) {
  const [copied, setCopied] = useState(false)
  const url = webhookUrl(path, workflowId, status, settings)
  const live = !!status?.webhooks.find((w) => w.workflowId === workflowId)?.url
  const curl = [
    `curl -X POST ${url}`,
    `  -H "content-type: application/json"`,
    ...(secret ? [`  -H "x-flowboard-secret: ${secret}"`] : []),
    `  -d '{"topic": "hello"}'`
  ].join(' \\\n')
  const copy = async (text: string): Promise<void> => {
    await navigator.clipboard?.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <div className="space-y-2">
      <Field label="Path" htmlFor="webhook-path" hint="Letters, numbers and dashes.">
        <TextInput
          id="webhook-path"
          value={path}
          spellCheck={false}
          onChange={(e) => onChange({ path: e.target.value, secret })}
          onBlur={(e) => onChange({ path: cleanPath(e.target.value) || 'start', secret })}
        />
      </Field>
      <Field
        label="Secret (optional)"
        htmlFor="webhook-secret"
        hint="Callers must send it in an x-flowboard-secret header."
        action={
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onChange({ path, secret: newSecret() })}
            title="Make a new secret"
          >
            <KeyRound className="size-3" /> New
          </Button>
        }
      >
        <TextInput
          id="webhook-secret"
          className="font-mono"
          value={secret ?? ''}
          spellCheck={false}
          onChange={(e) => onChange({ path, secret: e.target.value || undefined })}
        />
      </Field>
      <Field
        label="Address to call"
        action={
          <Button variant="ghost" size="sm" onClick={() => void copy(url)}>
            <Copy className="size-3" /> {copied ? 'Copied' : 'Copy'}
          </Button>
        }
        hint="Send a POST. A JSON body becomes {{trigger.<field>}} in later steps."
      >
        <Pre>{url}</Pre>
      </Field>
      {!live && (
        <Notice tone="info">This address starts working once the workflow is saved.</Notice>
      )}
      <details className="text-[11px] text-fg-2">
        <summary className="cursor-pointer text-fg-3">Try it from a terminal</summary>
        <Pre className="mt-1">{curl}</Pre>
      </details>
    </div>
  )
}
