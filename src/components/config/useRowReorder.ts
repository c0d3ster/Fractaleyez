import React, { useCallback, useLayoutEffect, useRef } from 'react'

import { dropPosition, RowBox, rowShift } from './rowReorder'

type Drag = {
  pointerId: number
  startY: number
  listTop: number
  from: number
  to: number
  elements: HTMLElement[]
  boxes: RowBox[]
}

export type RowHandleProps = Pick<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel' | 'onLostPointerCapture' | 'onKeyDown'
>

type RowReorder = {
  /** Goes on the element whose children are the rows, one per id. */
  listRef: React.RefObject<HTMLDivElement>
  handleProps: (position: number) => RowHandleProps
}

/**
 * Reorders the rows of a list by a drag handle, or the up and down arrows while the handle has focus. During a drag the rows only move by
 * transform, written straight to the elements so nothing re-renders; the new order is committed once, on drop. A change to `ids` while a
 * row is held (a preset loading, a layer leaving) ends the drag without moving anything.
 */
export const useRowReorder = (ids: readonly string[], onMove: (from: number, to: number) => void): RowReorder => {
  const listRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<Drag | null>(null)
  // The handle a key press moved, to focus again once React has moved its row: Chromium blurs a focused element whose node moves.
  const refocusRef = useRef<HTMLElement | null>(null)

  const endDrag = useCallback((): Drag | null => {
    const drag = dragRef.current
    dragRef.current = null
    listRef.current?.removeAttribute('data-reordering')
    drag?.elements.forEach((element) => {
      element.style.transform = ''
      element.removeAttribute('data-dragged')
    })
    return drag
  }, [])

  useLayoutEffect(() => () => { endDrag() }, [ids, endDrag])

  useLayoutEffect(() => {
    const handle = refocusRef.current
    refocusRef.current = null
    if (handle?.isConnected && document.activeElement !== handle) handle.focus()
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
      const boxes = elements.map((element): RowBox => {
        const { top, height } = element.getBoundingClientRect()
        return { top, height }
      })
      dragRef.current = { pointerId: event.pointerId, startY: event.clientY, listTop: list.getBoundingClientRect().top, from: position, to: position, elements, boxes }
      event.currentTarget.setPointerCapture(event.pointerId)
      list.setAttribute('data-reordering', '')
      row.setAttribute('data-dragged', '')
    },
    onPointerMove: (event) => {
      const drag = dragRef.current
      const list = listRef.current
      if (!drag || !list || drag.pointerId !== event.pointerId) return
      // Less what the sidebar scrolled meanwhile, so the row stays under the pointer.
      const offset = event.clientY - drag.startY - (list.getBoundingClientRect().top - drag.listTop)
      drag.to = dropPosition(drag.boxes, drag.from, offset)
      drag.elements.forEach((element, index) => {
        const shift = index === drag.from ? offset : rowShift(drag.boxes, index, drag.from, drag.to)
        element.style.transform = shift === 0 ? '' : `translateY(${shift}px)`
      })
    },
    onPointerUp: (event) => {
      event.stopPropagation()
      if (dragRef.current?.pointerId !== event.pointerId) return
      const drag = endDrag()
      if (drag && drag.to !== drag.from) onMove(drag.from, drag.to)
    },
    onPointerCancel: endDrag,
    // Also fires after a normal release, when the drag is already over.
    onLostPointerCapture: endDrag,
    onKeyDown: (event) => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
      // The arrows also steer the visuals' speed, from a listener on the document.
      event.preventDefault()
      event.stopPropagation()
      const to = position + (event.key === 'ArrowUp' ? -1 : 1)
      if (to < 0 || to >= ids.length) return
      refocusRef.current = event.currentTarget
      onMove(position, to)
    },
  })

  return { listRef, handleProps }
}
