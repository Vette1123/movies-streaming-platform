'use client'

import type { CSSProperties } from 'react'
import { Toaster } from 'sonner'

// Sonner is white unless told otherwise, and this site is only ever dark.
const SITE_COLOURS = {
  '--normal-bg': 'hsl(var(--popover))',
  '--normal-text': 'hsl(var(--popover-foreground))',
  '--normal-border': 'hsl(var(--border))',
} as CSSProperties

export const ToastProvider = () => (
  <Toaster position="bottom-right" theme="dark" style={SITE_COLOURS} />
)
