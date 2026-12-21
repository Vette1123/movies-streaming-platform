import { supportPriceLine } from '@/config/support'
import { cn } from '@/lib/utils'
import { buttonVariants } from '@/components/ui/button'

/**
 * The way back up to the plans, and the line of prices beside it.
 *
 * The support page asks in several places, because the decision is made at
 * several depths. They all lead to the one ladder (plan-ladder.tsx), where each
 * plan opens its own checkout.
 */
export function SupportCta({
  className,
  note = 'default',
}: {
  className?: string
  /** `cancel` adds the reassurance the last ask on the page needs. */
  note?: 'default' | 'cancel' | 'none'
}) {
  return (
    <div
      className={cn('flex flex-wrap items-center gap-x-4 gap-y-3', className)}
    >
      <a href="#plans" className={buttonVariants({ size: 'lg' })}>
        Choose a plan
      </a>
      {note !== 'none' && (
        <span className="text-sm text-muted-foreground">
          {supportPriceLine()}
          {note === 'cancel' && ' Cancel any time.'}
        </span>
      )}
    </div>
  )
}
