"use client"

import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { CheckIcon, Loader2Icon, SearchIcon, XIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import { api } from "@/lib/api"
import { fullName, toQuery } from "@/lib/format"
import { queryKeys } from "@/lib/queries"
import type { OrgUser, Page } from "@/types/api"

interface CustomerPickerProps {
  value: OrgUser | null
  onChange: (customer: OrgUser | null) => void
  invalid?: boolean
}

/**
 * Search-as-you-type customer picker. Asks the API for matches instead of
 * loading every customer, so it works for organizations of any size.
 */
export function CustomerPicker({ value, onChange, invalid }: CustomerPickerProps) {
  const [search, setSearch] = useState("")
  const term = useDebouncedValue(search.trim())
  const filters = { role: "CUSTOMER" as const, isActive: "true" as const, search: term || undefined }

  const { data, isFetching } = useQuery({
    queryKey: queryKeys.userList(filters),
    queryFn: () => api<Page<OrgUser>>(`/users${toQuery({ ...filters, limit: 6 })}`),
    enabled: !value,
  })

  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2">
        <div className="min-w-0 text-sm">
          <p className="truncate font-medium">{fullName(value)}</p>
          <p className="text-muted-foreground truncate text-xs">{value.email}</p>
        </div>
        <Button variant="ghost" size="icon-sm" onClick={() => onChange(null)} aria-label="Change customer">
          <XIcon />
        </Button>
      </div>
    )
  }

  const customers = data?.data ?? []
  return (
    <div className="flex flex-col gap-1.5">
      <div className="relative">
        <SearchIcon className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
        <Input
          id="customer"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search customers by name or email"
          className="pl-8"
          aria-invalid={invalid}
          autoComplete="off"
        />
        {isFetching && (
          <Loader2Icon className="text-muted-foreground absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin" />
        )}
      </div>
      <ul className="overflow-hidden rounded-lg border" role="listbox" aria-label="Customers">
        {customers.length === 0 && !isFetching ? (
          <li className="text-muted-foreground px-3 py-2 text-sm">
            No customers found. Add them on the Users page.
          </li>
        ) : (
          customers.map((customer) => (
            <li key={customer.id} role="option" aria-selected={false}>
              <button
                type="button"
                onClick={() => onChange(customer)}
                className="hover:bg-muted focus-visible:bg-muted flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm outline-none"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{fullName(customer)}</span>
                  <span className="text-muted-foreground block truncate text-xs">{customer.email}</span>
                </span>
                <CheckIcon className="size-4 opacity-0" aria-hidden />
              </button>
            </li>
          ))
        )}
      </ul>
    </div>
  )
}
