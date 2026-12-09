export interface LocalRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

/**
 * Returns the effective CSS `zoom` factor affecting `element` (product of ancestor zooms).
 * Falls back to `1` when `currentCSSZoom` is unavailable (e.g. non-browser unit test DOMs).
 */
export function getElementCssZoom(element: Element | null | undefined): number {
  const zoom = element?.currentCSSZoom;
  return typeof zoom === 'number' && Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
}

/**
 * Converts a viewport-pixel distance or coordinate (from `getBoundingClientRect()`,
 * `clientX`/`clientY`, or `window.innerWidth`/`innerHeight`) into the target element's
 * local unzoomed CSS pixel space.
 */
export function toLocalCssPx(viewportPx: number, elementOrZoom: Element | number | null | undefined): number {
  const zoom = typeof elementOrZoom === 'number'
    ? (Number.isFinite(elementOrZoom) && elementOrZoom > 0 ? elementOrZoom : 1)
    : getElementCssZoom(elementOrZoom);
  return zoom === 1 ? viewportPx : viewportPx / zoom;
}

/**
 * Scales a `DOMRect` from viewport pixels into a target local CSS pixel space.
 */
export function scaleRectToLocal(rect: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom' | 'width' | 'height'>, zoom: number): LocalRect {
  const factor = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  if (factor === 1) {
    return {
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    };
  }
  return {
    left: rect.left / factor,
    right: rect.right / factor,
    top: rect.top / factor,
    bottom: rect.bottom / factor,
    width: rect.width / factor,
    height: rect.height / factor,
  };
}

/**
 * Returns `element.getBoundingClientRect()` expressed in local unzoomed CSS pixels.
 * Pass `referenceZoom` when measuring an ancestor or sibling into another element's
 * local CSS coordinate space.
 */
export function getLocalBoundingClientRect(element: Element, referenceZoom?: number): LocalRect {
  return scaleRectToLocal(element.getBoundingClientRect(), referenceZoom ?? getElementCssZoom(element));
}

/**
 * Returns `window.innerWidth` and `window.innerHeight` expressed in the target element's
 * local unzoomed CSS pixel space.
 */
export function getLocalViewportBounds(elementOrZoom: Element | number | null | undefined): { width: number; height: number } {
  const zoom = typeof elementOrZoom === 'number'
    ? (Number.isFinite(elementOrZoom) && elementOrZoom > 0 ? elementOrZoom : 1)
    : getElementCssZoom(elementOrZoom);
  return {
    width: zoom === 1 ? window.innerWidth : window.innerWidth / zoom,
    height: zoom === 1 ? window.innerHeight : window.innerHeight / zoom,
  };
}
