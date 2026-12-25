import { Download, Plus, Search, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Skill } from '@shared/types'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Chip, Field, Notice, TextArea, TextInput, errorText } from './ui'

const SOURCE_LABEL: Record<Skill['source'], string> = {
  builtin: 'Comes with the app',
  user: 'Yours',
  'claude-code': 'From Claude Code'
}

const NEW_SKILL: Skill = {
  id: '',
  name: '',
  description: '',
  instructions: '# Skill name\n\nWhat the agent should know or do, step by step.\n',
  source: 'user',
  updatedAt: ''
}

export function SkillsPage() {
  const [skills, setSkills] = useState<Skill[] | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [draft, setDraft] = useState<Skill | null>(null)
  const [query, setQuery] = useState('')
  const [message, setMessage] = useState<{ tone: 'ok' | 'err' | 'muted'; text: string } | null>(
    null
  )
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async (select?: string) => {
    try {
      const list = await api.skills.list()
      setSkills(list)
      const pick = list.find((s) => s.id === select) ?? list[0] ?? null
      setSelectedId(pick?.id ?? null)
      setDraft(pick ? { ...pick } : null)
    } catch (e) {
      setMessage({ tone: 'err', text: errorText(e) })
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (skills ?? []).filter(
      (s) => !q || s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q)
    )
  }, [skills, query])

  const saved = skills?.find((s) => s.id === selectedId)
  const dirty =
    !!draft &&
    (!saved ||
      draft.name !== saved.name ||
      draft.description !== saved.description ||
      draft.instructions !== saved.instructions)

  const select = (s: Skill) => {
    if (dirty && !window.confirm('Discard your changes to this skill?')) return
    setSelectedId(s.id)
    setDraft({ ...s })
    setMessage(null)
  }

  const save = async () => {
    if (!draft) return
    setBusy(true)
    try {
      const s = await api.skills.save(draft)
      setMessage({ tone: 'ok', text: `Saved ${s.name}.` })
      await refresh(s.id)
    } catch (e) {
      setMessage({ tone: 'err', text: errorText(e) })
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (
      !saved ||
      !window.confirm(`Delete “${saved.name}”? Workflows that use it will run without it.`)
    )
      return
    try {
      await api.skills.delete(saved.id)
      setMessage({ tone: 'ok', text: `Deleted ${saved.name}.` })
      await refresh()
    } catch (e) {
      setMessage({ tone: 'err', text: errorText(e) })
    }
  }

  const importFromClaude = async () => {
    setBusy(true)
    try {
      const imported = await api.skills.importClaudeSkills()
      setMessage(
        imported.length
          ? {
              tone: 'ok',
              text: `Imported ${imported.length} skill${imported.length === 1 ? '' : 's'} from Claude Code.`
            }
          : {
              tone: 'muted',
              text: 'No new skills found in your Claude Code skills folder (~/.claude/skills).'
            }
      )
      await refresh(imported[0]?.id ?? selectedId ?? undefined)
    } catch (e) {
      setMessage({ tone: 'err', text: errorText(e) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex h-full">
      <div className="flex w-64 shrink-0 flex-col border-r border-border bg-panel">
        <div className="drag-region h-10 shrink-0" />
        <div className="space-y-2 px-3 pb-2">
          <div className="flex items-center justify-between">
            <h1 className="text-sm font-semibold">Skills</h1>
            <Button
              size="icon"
              variant="ghost"
              className="no-drag h-6 w-6"
              title="New skill"
              aria-label="New skill"
              onClick={() => {
                if (dirty && !window.confirm('Discard your changes to this skill?')) return
                setSelectedId(null)
                setDraft({ ...NEW_SKILL })
              }}
            >
              <Plus size={14} />
            </Button>
          </div>
          <div className="relative">
            <Search size={12} className="absolute left-2 top-2 text-fg-3" />
            <TextInput
              className="pl-6"
              placeholder="Search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto px-2">
          {skills?.length === 0 && <p className="px-2 py-1 text-fg-3">No skills yet.</p>}
          {filtered.map((s) => (
            <button
              key={s.id}
              onClick={() => select(s)}
              className={cn(
                'w-full rounded px-2 py-1.5 text-left hover:bg-panel-2',
                s.id === selectedId && 'bg-panel-2'
              )}
            >
              <div className="truncate font-medium">{s.name}</div>
              <div className="line-clamp-2 text-[11px] text-fg-3">{s.description}</div>
            </button>
          ))}
        </div>
        <div className="border-t border-border p-2">
          <Button
            className="w-full"
            variant="ghost"
            disabled={busy}
            onClick={() => void importFromClaude()}
          >
            <Download size={13} /> Import from Claude Code
          </Button>
        </div>
      </div>

      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="drag-region h-10 shrink-0" />
        <div className="mx-auto max-w-3xl space-y-3 px-6 pb-10">
          {message && <Notice tone={message.tone}>{message.text}</Notice>}
          {!draft ? (
            <p className="text-fg-3">
              Skills are reusable know-how you can give any agent, in the same format as Claude Code
              skills.
            </p>
          ) : (
            <>
              <div className="flex items-center gap-2">
                {saved ? <Chip>{SOURCE_LABEL[saved.source]}</Chip> : <Chip tone="accent">New</Chip>}
                {saved?.path && (
                  <span className="truncate font-mono text-[10px] text-fg-3">{saved.path}</span>
                )}
              </div>
              <Field label="Name">
                <TextInput
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder="Caption style"
                />
              </Field>
              <Field
                label="When to use it"
                hint="Agents read this to decide when the skill applies."
              >
                <TextInput
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                  placeholder="Write captions in our voice. Use when writing captions or hashtags."
                />
              </Field>
              <Field label="Instructions" hint="Markdown. This is what the agent reads.">
                <TextArea
                  rows={22}
                  value={draft.instructions}
                  onChange={(e) => setDraft({ ...draft, instructions: e.target.value })}
                  spellCheck={false}
                />
              </Field>
              <div className="flex justify-between">
                <div>
                  {saved && (
                    <Button variant="ghost" onClick={() => void remove()}>
                      <Trash2 size={13} /> Delete
                    </Button>
                  )}
                </div>
                <div className="flex gap-2">
                  {dirty && saved && (
                    <Button variant="ghost" onClick={() => setDraft({ ...saved })}>
                      Undo changes
                    </Button>
                  )}
                  <Button
                    variant="primary"
                    disabled={!dirty || !draft.name.trim() || busy}
                    onClick={() => void save()}
                  >
                    Save
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
