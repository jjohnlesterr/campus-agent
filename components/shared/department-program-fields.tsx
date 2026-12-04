"use client"

import { useState } from "react"

import { Field, fieldAria, selectClass } from "@/components/shared/form-field"
import { programsForDepartment } from "@/lib/programs"

export type DepartmentOption = { id: string; name: string }
export type ProgramOption = { id: string; code: string | null; name: string; department_id: string }

export const programLabel = (p: { code: string | null; name: string }) => (!p.code || p.code === p.name ? p.name : `${p.name} (${p.code})`)

/**
 * Department → Program select pair. Programs list only the chosen department's; changing
 * the department clears a program that no longer fits. A saved department or program that
 * is no longer offered is dropped (with a note) instead of being silently kept.
 */
export function DepartmentProgramFields({
  idPrefix = "",
  departments,
  programs,
  defaultDepartmentId,
  defaultProgramId,
  required = false,
  errors = {},
  disabled = false,
}: {
  idPrefix?: string
  departments: DepartmentOption[]
  programs: ProgramOption[]
  defaultDepartmentId: string
  defaultProgramId: string
  required?: boolean
  errors?: { department_id?: string; program_id?: string }
  disabled?: boolean
}) {
  const savedDepartmentOk = !defaultDepartmentId || departments.some((d) => d.id === defaultDepartmentId)
  const initialDepartment = savedDepartmentOk ? defaultDepartmentId : ""
  const savedProgramOk = !defaultProgramId || programsForDepartment(programs, initialDepartment).some((p) => p.id === defaultProgramId)
  const [departmentId, setDepartmentId] = useState(initialDepartment)
  const [programId, setProgramId] = useState(savedProgramOk ? defaultProgramId : "")
  const departmentPrograms = programsForDepartment(programs, departmentId)
  const unavailable = !savedDepartmentOk ? "department" : !savedProgramOk ? "program" : null

  const deptId = `${idPrefix}department_id`
  const progId = `${idPrefix}program_id`
  const programHint = departmentId && departmentPrograms.length === 0 ? "No programs are listed for this department yet." : undefined

  return (
    <div className="flex flex-col gap-2">
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id={deptId} label="Department" optional={!required} error={errors.department_id}>
          <select
            id={deptId}
            name="department_id"
            value={departmentId}
            required={required}
            disabled={disabled}
            onChange={(event) => {
              const next = event.target.value
              setDepartmentId(next)
              if (!programsForDepartment(programs, next).some((p) => p.id === programId)) setProgramId("")
            }}
            className={selectClass}
            {...fieldAria(deptId, errors.department_id)}
          >
            <option value="">{required ? "Choose a department…" : "Not set"}</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </Field>
        <Field id={progId} label="Program" optional={!required} error={errors.program_id} hint={programHint}>
          <select
            id={progId}
            name="program_id"
            value={programId}
            required={required}
            onChange={(event) => setProgramId(event.target.value)}
            disabled={disabled || departmentPrograms.length === 0}
            className={selectClass}
            {...fieldAria(progId, errors.program_id, Boolean(programHint))}
          >
            <option value="">{departmentId ? (required ? "Choose a program…" : "Not set") : "Choose a department first"}</option>
            {departmentPrograms.map((p) => (
              <option key={p.id} value={p.id}>
                {programLabel(p)}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {unavailable && (
        <p className="text-xs text-[var(--attention,#8a5a00)]">
          Your saved {unavailable} is no longer offered. Choose another and save.
        </p>
      )}
    </div>
  )
}
