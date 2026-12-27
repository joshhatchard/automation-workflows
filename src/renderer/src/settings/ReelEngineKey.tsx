import { CheckCircle2, KeyRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { Card, Field, Notice, Section, TextInput, errorText } from './ui'

/** The automation key the reel steps use to talk to Reel Engine. */
export function ReelEngineKey() {
  const [saved, setSaved] = useState(false)
  const [key, setKey] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    api.reelEngine.hasKey().then(setSaved, (e) => setError(errorText(e)))
  }, [])

  const save = async (value: string | null) => {
    try {
      setSaved(await api.reelEngine.setKey(value))
      setKey('')
      setError('')
    } catch (e) {
      setError(errorText(e))
    }
  }

  return (
    <Section title="Reel Engine key">
      {error && <Notice tone="err">{error}</Notice>}
      <Card>
        {saved ? (
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-1.5 text-fg-2">
              <CheckCircle2 size={14} className="text-ok" /> A Reel Engine key is saved.
            </span>
            <Button size="sm" variant="ghost" onClick={() => void save(null)}>
              Remove Reel Engine key
            </Button>
          </div>
        ) : (
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (key.trim()) void save(key.trim())
            }}
          >
            <div className="flex-1">
              <Field
                label="Reel Engine key"
                hint="Lets the reel steps make videos. Stored encrypted on this computer."
              >
                <TextInput
                  type="password"
                  autoComplete="off"
                  placeholder="rek_…"
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                />
              </Field>
            </div>
            <Button type="submit" variant="primary" disabled={!key.trim()}>
              <KeyRound size={13} /> Save Reel Engine key
            </Button>
          </form>
        )}
      </Card>
    </Section>
  )
}
