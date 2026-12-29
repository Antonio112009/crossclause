// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useRef, type ReactNode } from "react"
import { Popover } from "@base-ui/react/popover"
import { Button } from "@/components/ui/button"

/** Keep the panel inside its page so it inherits the language and hides with the cached cards. */
export function HomePopover({ trigger, title, label, variant = "outline", className, children }: {
  trigger: ReactNode
  title: string
  label?: string
  variant?: "outline" | "ghost"
  className: string
  children: ReactNode
}) {
  const portal = useRef<HTMLDivElement>(null)
  return <div ref={portal} className={className}>
    <Popover.Root>
      <Popover.Trigger aria-label={label} render={<Button variant={variant} type="button" />}>{trigger}</Popover.Trigger>
      <Popover.Portal container={portal}>
        <Popover.Positioner align="end" sideOffset={6} collisionPadding={14} className="z-50">
          <Popover.Popup className="home-popover">
            <Popover.Title className="home-popover-title">{title}</Popover.Title>
            {children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  </div>
}
