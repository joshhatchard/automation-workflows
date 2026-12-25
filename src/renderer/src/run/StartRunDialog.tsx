import { FlaskConical, Play } from 'lucide-react'
import { useState } from 'react'
import type { HumanField } from '@shared/types'
import { Button } from '@/components/ui/button'
import { FieldList } from './fields'
import { initialValues, normalizeValues, validateValues, type FieldValues } from './human-values'
import { Modal } from './Modal'

/** The start form: what the trigger asks for before a run begins. */
export function StartRunDialog({
  workflowName,
  fields,
  dryRun,
  onStart,
  onClose
}: {
  workflowName: string
  fields: HumanField[]
  dryRun: boolean
  onStart(values: Record<string, unknown>): void
  onClose(): void
}) {
  const [values, setValues] = useState<FieldValues>(() => initialValues(fields))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const go = (): void => {
    const problems = validateValues(fields, values)
    setErrors(problems)
    if (!Object.keys(problems).length) onStart(normalizeValues(fields, values))
  }
  return (
    <Modal
      title={`Start ${workflowName}`}
      subtitle={
        dryRun ? (
          <span className="inline-flex items-center gap-1 text-ai">
            <FlaskConical size={11} /> Dry run: no AI calls, no cost
          </span>
        ) : (
          'Fill these in, then start.'
        )
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={go}>
            <Play size={12} /> Start
          </Button>
        </>
      }
    >
      <form
        className="p-4"
        onSubmit={(e) => {
          e.preventDefault()
          go()
        }}
      >
        <FieldList
          fields={fields}
          values={values}
          errors={errors}
          onChange={(k, v) => {
            setValues((s) => ({ ...s, [k]: v }))
            if (errors[k]) setErrors(({ [k]: _drop, ...rest }) => rest)
          }}
        />
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}
