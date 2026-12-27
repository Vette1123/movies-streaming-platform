import React from 'react'

import { RAIL_WIDE_POSTER_COUNT } from '@/lib/rail-scroll'

import { Skeleton } from '../ui/skeleton'

// The real row's own boxes (components/main-page/static-rail.tsx), so a rail that
// resolves moves nothing under it: a heading one text-2xl line tall, and bare 2:3
// posters. Padding round each poster made every rail 24px too tall on a phone,
// and six of them threw a reader at the foot of the homepage 144px up.
export const SliderHorizontalListLoader = () => {
  return (
    <div className="w-full px-5 py-6 sm:p-8 lg:px-12 lg:py-10 xl:px-16 2xl:px-20">
      <div className="mb-4 flex h-8 items-center gap-2.5">
        <div className="h-5 w-[3px] rounded-full bg-muted" />
        <div className="h-6 w-44 rounded-lg bg-muted" />
      </div>
      {/* As many cells as the widest screen shows; the row clips the rest. */}
      <div className="flex gap-6 overflow-hidden">
        {Array.from({ length: RAIL_WIDE_POSTER_COUNT }).map((_, i) => (
          <Skeleton
            key={i}
            className="aspect-2/3 w-40 shrink-0 rounded-lg sm:w-[190px] lg:w-[230px] 2xl:w-[250px]"
          />
        ))}
      </div>
    </div>
  )
}
