"use client"

import { Search, X } from "lucide-react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useEffect, useRef, useState, useTransition } from "react"

import { selectClass } from "@/components/shared/form-field"
import { Input } from "@/components/ui/input"
import { ACCOUNT_FILTERS, VERIFICATION_FILTERS } from "@/lib/admin-user-filters"
import { programsForDepartment } from "@/lib/programs"
import { cn } from "cn"

type Option = { id: string; name: string }
type ProgramOption = Option & { department_id: string }

/**
 * Search and filters for Admin › Users, kept in the URL so results are shareable and
 * survive refreshes. Selects apply at once; search applies after a short pause or Enter.
 * Any change returns to the first page. Program lists only the chosen department's.
 */
export function UserFilters({
  departments,
  programs,
  searchPlaceholder,
  showVerification,
}: {
  departments: Option[]
  programs: ProgramOption[]
  searchPlaceholder: string
  showVerification: boolean
}) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [pending, startTransition] = useTransition()
  const [query, setQuery] = useState(params.get("q") ?? "")
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const department = params.get("department") ?? ""
  const departmentPrograms = programsForDepartment(programs, department)
  const active = ["q", "department", "program", "account", "verification"].some((k) => params.get(k))

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])

  function apply(changes: Record<string, string>) {
    const next = new URLSearchParams(params.toString())
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    next.delete("page")
    startTransition(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }))
  }

  function onSearch(value: string) {
    setQuery(value)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => apply({ q: value.trim() }), 350)
  }

  function clear() {
    setQuery("")
    const next = new URLSearchParams()
    const tab = params.get("tab")
    if (tab) next.set("tab", tab)
    startTransition(() => router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false }))
  }

  const select = cn(selectClass, "h-9 bg-background")

  return (
    <div role="search" aria-label="Filter users" aria-busy={pending} className={cn("flex flex-col gap-3 transition-opacity", pending && "opacity-70")}>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
        <form
          className="relative min-w-0 flex-1"
          onSubmit={(event) => {
            event.preventDefault()
            if (timer.current) clearTimeout(timer.current)
            apply({ q: query.trim() })
          }}
        >
          <label htmlFor="user-search" className="sr-only">
            Search users
          </label>
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input id="user-search" type="search" value={query} onChange={(e) => onSearch(e.target.value)} placeholder={searchPlaceholder} className="h-9 bg-background pl-8" />
        </form>
        <div className={cn("grid grid-cols-2 gap-3", showVerification ? "sm:grid-cols-4" : "sm:grid-cols-3")}>
          <FilterSelect label="Department" value={department} onChange={(v) => apply({ department: v, program: "" })} className={select}>
            <option value="">All departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect
            label="Program"
            value={params.get("program") ?? ""}
            onChange={(v) => apply({ program: v })}
            className={select}
            disabled={!department || departmentPrograms.length === 0}
          >
            <option value="">{department ? "All programs" : "Choose a department"}</option>
            {departmentPrograms.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect label="Account status" value={params.get("account") ?? ""} onChange={(v) => apply({ account: v })} className={select}>
            <option value="">All accounts</option>
            {ACCOUNT_FILTERS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </FilterSelect>
          {showVerification && (
            <FilterSelect label="Verification" value={params.get("verification") ?? ""} onChange={(v) => apply({ verification: v })} className={select}>
              <option value="">All statuses</option>
              {VERIFICATION_FILTERS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </FilterSelect>
          )}
        </div>
      </div>
      {active && (
        <div>
          <button
            type="button"
            onClick={clear}
            className="inline-flex cursor-pointer items-center gap-1 rounded-sm text-sm font-medium text-primary outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <X className="size-3.5" aria-hidden="true" />
            Clear filters
          </button>
        </div>
      )}
    </div>
  )
}

function FilterSelect({
  label,
  value,
  onChange,
  className,
  disabled,
  children,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  className: string
  disabled?: boolean
  children: React.ReactNode
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1 lg:w-44">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} className={className}>
        {children}
      </select>
    </label>
  )
}
