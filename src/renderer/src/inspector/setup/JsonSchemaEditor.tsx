import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Field, TextArea } from '../ui'

const EXAMPLE = {
  type: 'object',
  properties: { items: { type: 'array', items: { type: 'string' } } },
  required: ['items']
}

/** Edit a JSON Schema as text. Only valid JSON objects are saved. */
export function JsonSchemaEditor({
  value,
  onChange
}: {
  value: Record<string, unknown> | undefined
  onChange(schema: Record<string, unknown> | undefined): void
}) {
  const asText = (v: unknown) => (v ? JSON.stringify(v, null, 2) : '')
  const [draft, setDraft] = useState(asText(value))
  const [prev, setPrev] = useState(value)
  const [error, setError] = useState<string | null>(null)
  const emitted = useRef(value)
  if (prev !== value) {
    setPrev(value)
    // take changes made elsewhere (undo, AI edit), not the echo of our own typing
    if (value !== emitted.current) {
      setDraft(asText(value))
      setError(null)
    }
  }
  const emit = (v: Record<string, unknown> | undefined) => {
    emitted.current = v
    onChange(v)
  }

  const edit = (text: string) => {
    setDraft(text)
    if (!text.trim()) {
      setError(null)
      emit(undefined)
      return
    }
    try {
      const parsed: unknown = JSON.parse(text)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setError('The shape must be a JSON object, like { "type": "object", ... }.')
        return
      }
      setError(null)
      emit(parsed as Record<string, unknown>)
    } catch (e) {
      setError(`Not valid JSON yet: ${(e as Error).message}`)
    }
  }

  return (
    <Field
      label="Shape of the data (JSON Schema)"
      htmlFor="insp-schema"
      error={error}
      hint="Optional. The AI must answer in this shape. Later steps can use each field."
      action={
        !draft.trim() ? (
          <Button variant="ghost" size="sm" onClick={() => edit(JSON.stringify(EXAMPLE, null, 2))}>
            Start from an example
          </Button>
        ) : undefined
      }
    >
      <TextArea
        id="insp-schema"
        rows={6}
        spellCheck={false}
        className="font-mono text-[11px]"
        invalid={!!error}
        value={draft}
        placeholder='{ "type": "object", "properties": { ... } }'
        onChange={(e) => edit(e.target.value)}
      />
    </Field>
  )
}
