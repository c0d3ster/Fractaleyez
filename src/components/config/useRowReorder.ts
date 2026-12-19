import React, { useCallback, useLayoutEffect, useRef } from 'react'

import { dropPosition, RowBox, rowShift } from './rowReorder'

type Drag = {
  pointerId: number
  startAt: number
  /** Where the pointer last was, for when the list moves under it. */
  pointerAt: number
  listStart: number
  from: number
  to: number
  elements: HTMLElement[]
  boxes: RowBox[]
  stopScrollWatch: () => void
}

export type RowHandleProps = Pick<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel' | 'onLostPointerCapture' | 'onKeyDown'
>

/** Which way the list runs: rows down the sidebar, or columns across the expanded view. */
export type ReorderAxis = 'vertical' | 'horizontal'

type AxisReader = {
  pointer: (event: React.PointerEvent) => number
  box: (element: HTMLElement) => RowBox
  translate: (px: number) => string
  back: string
  forward: string
}

const AXES: Readonly<Record<ReorderAxis, AxisReader>> = {
  vertical: {
    pointer: (event) => event.clientY,
    box: (element) => {
      const { top, height } = element.getBoundingClientRect()
      return { start: top, size: height }
    },
    translate: (px) => `translateY(${px}px)`,
    back: 'ArrowUp',
    forward: 'ArrowDown',
  },
  horizontal: {
    pointer: (event) => event.clientX,
    box: (element) => {
      const { left, width } = element.getBoundingClientRect()
      return { start: left, size: width }
    },
    translate: (px) => `translateX(${px}px)`,
    back: 'ArrowLeft',
    forward: 'ArrowRight',
  },
}

type RowReorder = {
  /** Goes on the element whose children are the rows (or columns), one per id. */
  listRef: React.RefObject<HTMLDivElement>
  handleProps: (position: number) => RowHandleProps
}

/**
 * Reorders the rows (or columns, with `axis`) of a list by a drag handle, or the arrow keys along it while the handle has focus. During a drag the rows only move by
 * transform, written straight to the elements so nothing re-renders; the new order is committed once, on drop. A change to `ids` while a
 * row is held (a preset loading, a layer leaving) ends the drag without moving anything.
 */
export const useRowReorder = (ids: readonly string[], onMove: (from: number, to: number) => void, axis: ReorderAxis = 'vertical'): RowReorder => {
  const along = AXES[axis]
  const listRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<Drag | null>(null)
  // The handle a key press moved, to focus again once React has moved its row: Chromium blurs a focused element whose node moves.
  const refocusRef = useRef<HTMLElement | null>(null)

  const endDrag = useCallback((): Drag | null => {
    const drag = dragRef.current
    dragRef.current = null
    drag?.stopScrollWatch()
    listRef.current?.removeAttribute('data-reordering')
    drag?.elements.forEach((element) => {
      element.style.transform = ''
      element.removeAttribute('data-dragged')
    })
    return drag
  }, [])

  /** Moves the held row under the pointer and the others out of its way, and works out where it would land. */
  const followPointer = useCallback((): void => {
    const drag = dragRef.current
    const list = listRef.current
    if (!drag || !list) return
    // Less what the list scrolled meanwhile, so the row stays under the pointer.
    const offset = drag.pointerAt - drag.startAt - (along.box(list).start - drag.listStart)
    drag.to = dropPosition(drag.boxes, drag.from, offset)
    drag.elements.forEach((element, index) => {
      const shift = index === drag.from ? offset : rowShift(drag.boxes, index, drag.from, drag.to)
      element.style.transform = shift === 0 ? '' : along.translate(shift)
    })
  }, [along])

  useLayoutEffect(() => () => { endDrag() }, [ids, endDrag])

  useLayoutEffect(() => {
    const handle = refocusRef.current
    refocusRef.current = null
    if (handle?.isConnected && handle.ownerDocument.activeElement !== handle) handle.focus()
  }, [ids])

  const handleProps = (position: number): RowHandleProps => ({
    onPointerDown: (event) => {
      // The handle sits in the layer header, whose own drag sets the opacity.
      event.stopPropagation()
      const list = listRef.current
      if (event.button !== 0 || dragRef.current || !list) return
      const elements = [...list.children].filter((child): child is HTMLElement => 'style' in child)
      const row = elements[position]
      if (!row) return
      const boxes = elements.map(along.box)
      // Scrolling under a still pointer sends no pointer move. Scroll events don't bubble, so this listens on the way down.
      const { ownerDocument } = list
      ownerDocument.addEventListener('scroll', followPointer, true)
      dragRef.current = {
        pointerId: event.pointerId,
        startAt: along.pointer(event),
        pointerAt: along.pointer(event),
        listStart: along.box(list).start,
        from: position,
        to: position,
        elements,
        boxes,
        stopScrollWatch: () => ownerDocument.removeEventListener('scroll', followPointer, true),
      }
      event.currentTarget.setPointerCapture(event.pointerId)
      list.setAttribute('data-reordering', '')
      row.setAttribute('data-dragged', '')
    },
    onPointerMove: (event) => {
      const drag = dragRef.current
      if (drag?.pointerId !== event.pointerId) return
      drag.pointerAt = along.pointer(event)
      followPointer()
    },
    onPointerUp: (event) => {
      event.stopPropagation()
      if (dragRef.current?.pointerId !== event.pointerId) return
      // A scroll just before the release may not have sent its event yet.
      dragRef.current.pointerAt = along.pointer(event)
      followPointer()
      const drag = endDrag()
      if (drag && drag.to !== drag.from) onMove(drag.from, drag.to)
    },
    onPointerCancel: endDrag,
    // Also fires after a normal release, when the drag is already over.
    onLostPointerCapture: endDrag,
    onKeyDown: (event) => {
      if (event.key !== along.back && event.key !== along.forward) return
      // The arrows also steer the visuals' speed, from a listener on the document.
      event.preventDefault()
      event.stopPropagation()
      const to = position + (event.key === along.back ? -1 : 1)
      if (to < 0 || to >= ids.length) return
      refocusRef.current = event.currentTarget
      onMove(position, to)
    },
  })

  return { listRef, handleProps }
}
