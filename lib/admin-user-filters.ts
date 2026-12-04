// Admin › Users filter options. Framework-neutral (no "use client"), so the server page can
// read them to validate URL params and the client filter bar can render them.

export const ACCOUNT_FILTERS = [
  { value: "active", label: "Active" },
  { value: "invited", label: "Awaiting first login" },
  { value: "deactivated", label: "Deactivated" },
] as const

export const VERIFICATION_FILTERS = [
  { value: "none", label: "Not verified" },
  { value: "pending", label: "Pending" },
  { value: "verified", label: "Verified" },
  { value: "rejected", label: "Rejected" },
  { value: "revoked", label: "Revoked" },
] as const

export type AccountFilter = (typeof ACCOUNT_FILTERS)[number]["value"]
export type VerificationFilter = (typeof VERIFICATION_FILTERS)[number]["value"]
