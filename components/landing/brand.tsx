import { cn } from "cn"

import { BrandMark } from "@/components/shared/brand-mark"
import { PRODUCT_NAME } from "@/lib/product"

export const PUBLIC_NAME = PRODUCT_NAME

/**
 * The WUP Agent mark beside the wordmark. Decorative mark: the wordmark carries the name.
 * `preload` is accepted for existing callers; the mark is inline SVG and needs no request.
 */
export function WupAgentLogo({ className }: { className?: string; preload?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <BrandMark className="size-8" />
      <span className="text-lg font-semibold tracking-[-0.02em] whitespace-nowrap text-foreground">{PUBLIC_NAME}</span>
    </span>
  )
}
