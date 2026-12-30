// SPDX-License-Identifier: AGPL-3.0-only
import { useLayoutEffect, useRef, type ReactNode } from "react"

type Point = { x: number; y: number }

/** The diagram is decorative. The buttons and their named routes carry all the information. */
export function LinkFlow({ left, right, indirect, children }: {
  left: number
  right: number
  /** Index of the preceding card in the impact column for each indirect result. */
  indirect: number[]
  children: ReactNode
}) {
  const svg = useRef<SVGSVGElement>(null)

  useLayoutEffect(() => {
    const canvas = svg.current!
    const columns = canvas.parentElement!
    const centre = columns.querySelector<HTMLElement>(".link-selected article")!
    const sources = [...columns.querySelectorAll<HTMLElement>(".link-relies .link-card")]
    const impacts = [...columns.querySelectorAll<HTMLElement>(".link-dependent .link-card")]
    const edges = [...canvas.querySelectorAll("g")].map(group => ({
      group, line: group.querySelector(".link-edge")!, tip: group.querySelector(".link-tip")!,
    }))
    const cards = [...sources, ...impacts]
    const listeners = new AbortController()
    let active: Element | undefined
    function highlight(next?: Element) {
      active?.removeAttribute("data-active")
      next?.setAttribute("data-active", "")
      active = next
    }
    // Highlight a path without rendering the entire project list on every pointer movement.
    cards.forEach((card, i) => {
      const options = { signal: listeners.signal }
      const enter = () => highlight(edges[i].group)
      const leave = () => { if (active === edges[i].group) highlight() }
      card.addEventListener("mouseenter", enter, options)
      card.addEventListener("focus", enter, options)
      card.addEventListener("mouseleave", leave, options)
      card.addEventListener("blur", leave, options)
      if (card.matches(":hover, :focus-visible")) enter()
    })

    // Measure in the same scroll container as the cards. Scrolling needs no recalculation.
    function draw() {
      const bounds = canvas.getBoundingClientRect()
      if (!bounds.width) return
      const box = centre.getBoundingClientRect()
      const sourceBoxes = sources.map(card => card.getBoundingClientRect())
      const impactBoxes = impacts.map(card => card.getBoundingClientRect())
      const port = (side: "left" | "right", index: number, total: number) => ({
        x: box[side] - bounds.left,
        y: box.top - bounds.top + 14 + (box.height - 28) * (index + 1) / (total + 1),
      })
      const middle = (card: DOMRect, side: "left" | "right") => ({
        x: card[side] - bounds.left, y: card.top - bounds.top + card.height / 2,
      })

      function connect(index: number, start: Point, end: Point, branch = false) {
        const edge = edges[index]
        const { x, y } = start
        const dx = end.x - x
        const dy = end.y - y
        // The last few pixels are horizontal even for a very steep branch.
        const bend = branch ? 20 : dx * .55
        const tip = branch ? -1 : 1
        edge.group.setAttribute("transform", `translate(${x} ${y})`)
        edge.line.setAttribute("d",
          `M0 0 C${bend} 0 ${dx - bend * tip} ${dy} ${dx - 7 * tip} ${dy} H${dx - tip}`)
        edge.tip.setAttribute("transform", `translate(${dx - 2 * tip} ${dy}) scale(${tip} 1)`)
      }
      sourceBoxes.forEach((card, i) => connect(i, middle(card, "right"), port("left", i, left)))
      impactBoxes.forEach((card, i) => {
        if (i < right) connect(left + i, port("right", i, right), middle(card, "left"))
        else connect(left + i, middle(impactBoxes[indirect[i - right]], "right"), middle(card, "right"), true)
      })
    }
    const observer = new ResizeObserver(draw)
    for (const element of [columns, centre, ...cards, ...columns.querySelectorAll("header, h4")]) observer.observe(element)
    draw()
    return () => {
      listeners.abort()
      observer.disconnect()
      highlight()
    }
  }, [left, right, indirect, children])

  return <div className="link-columns" data-branches={indirect.length > 0 || undefined}>
    <svg className="link-flow" aria-hidden="true" ref={svg}>
      {Array.from({ length: left + right + indirect.length }, (_, index) =>
        <g key={index} data-indirect={index >= left + right || undefined}>
          <path className="link-edge" />
          <circle r="3.5" />
          <path className="link-tip" d="M-5 -4 L0 0 L-5 4" />
        </g>)}
    </svg>
    {children}
  </div>
}
