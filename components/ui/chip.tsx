import * as React from 'react'
import type { VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'
import { chipVariants } from '@/components/ui/chip-variants'

/**
 * The single tag/label primitive for the app. Every small pill — genre, rating,
 * certification, language, "NEW", media-type, search facet — is a `Chip` (or is
 * styled with `chipVariants` when it must render as a Link/button). Fixed height
 * per size handles vertical centering, so call sites never hand-roll padding
 * (which is how the old badges drifted into nine different sizes).
 *
 * Keep colour in the `variant`, not at the call site. If a new semantic colour
 * is needed, add a variant here rather than passing `bg-*` overrides.
 */
export interface ChipProps
  extends
    React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof chipVariants> {}

const Chip = React.forwardRef<HTMLSpanElement, ChipProps>(function Chip(
  { className, size, variant, uppercase, interactive, ...props },
  ref
) {
  return (
    <span
      ref={ref}
      className={cn(
        chipVariants({ size, variant, uppercase, interactive }),
        className
      )}
      {...props}
    />
  )
})

export { Chip, chipVariants }
