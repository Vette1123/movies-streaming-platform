'use client'

import React from 'react'

import { usePaintedOpen } from '@/hooks/use-painted-open'
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { Icons } from '@/components/icons'

import {
  FilterOverlayProps,
  filterOverlayTitle,
  FilterTriggerButton,
  useFilterOverlay,
} from './filter-controls'
import { FilterSidebar } from './filter-sidebar'

export const FilterSheet = ({
  mediaType,
  filter,
  updateFilter,
  cycleGenre,
  clearFilters,
  hasActiveFilters,
  activeFilterCount,
}: FilterOverlayProps) => {
  const { isOpen, setIsOpen, handleTriggerClick } = useFilterOverlay()
  // Every section, chip and slider mounts one frame after the tap: building
  // them inside it held a phone for 640ms before the panel moved.
  const bodyReady = usePaintedOpen(isOpen)

  return (
    <Sheet open={isOpen} onOpenChange={setIsOpen}>
      <SheetTrigger asChild>
        <FilterTriggerButton
          activeFilterCount={activeFilterCount}
          onClick={handleTriggerClick}
        />
      </SheetTrigger>
      <SheetContent
        side="right"
        className="flex w-[350px] flex-col overflow-hidden sm:w-100"
      >
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <Icons.sliders className="size-5" />
            {filterOverlayTitle(mediaType)}
          </SheetTitle>
        </SheetHeader>
        <div className="mt-6 min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {bodyReady && (
            <FilterSidebar
              mediaType={mediaType}
              className="max-w-none"
              filter={filter}
              updateFilter={updateFilter}
              cycleGenre={cycleGenre}
              clearFilters={clearFilters}
              hasActiveFilters={hasActiveFilters}
            />
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
