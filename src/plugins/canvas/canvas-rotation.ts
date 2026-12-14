import type { CanvasImageItem, CanvasItem, CanvasPoint, CanvasShapeItem, CanvasTextItem } from './canvas-drawing-format';

// Rotation geometry. Text, images, rectangles, and ellipses store a `rotation` in
// degrees, clockwise, around their center; brush strokes and lines are point
// lists, so rotating them moves their points instead. Coordinates are logical
// canvas units.

// Items that keep a stored rotation.
export type CanvasRotatableItem = CanvasTextItem | CanvasImageItem | (CanvasShapeItem & { shape: 'rect' | 'ellipse' });

export function isRotatableItem(item: CanvasItem): item is CanvasRotatableItem {
  return item.kind === 'text' || item.kind === 'image' || (item.kind === 'shape' && item.shape !== 'line');
}

// Wraps degrees into (-180, 180], rounded to hundredths so stored values stay tidy.
export function normalizeCanvasRotation(degrees: number): number {
  if (!Number.isFinite(degrees)) return 0;
  const wrapped = ((degrees % 360) + 360) % 360;
  const signed = wrapped > 180 ? wrapped - 360 : wrapped;
  return Math.round(signed * 100) / 100 || 0;
}

export function itemRotation(item: CanvasItem): number {
  return isRotatableItem(item) ? item.rotation ?? 0 : 0;
}

// The item with its rotation set; a zero rotation is omitted.
export function withItemRotation<T extends CanvasRotatableItem>(item: T, degrees: number): T {
  const { rotation: _previous, ...rest } = item;
  const rotation = normalizeCanvasRotation(degrees);
  return (rotation === 0 ? rest : { ...rest, rotation }) as T;
}

export function rotatePoint(point: CanvasPoint, pivot: CanvasPoint, degrees: number): CanvasPoint {
  if (degrees === 0) return point;
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const dx = point.x - pivot.x;
  const dy = point.y - pivot.y;
  return { x: pivot.x + dx * cos - dy * sin, y: pivot.y + dx * sin + dy * cos };
}

// The point a rotatable item turns around: text's `at`, or the box center.
export function rotationCenter(item: CanvasRotatableItem): CanvasPoint {
  if (item.kind === 'text') return item.at;
  return { x: (item.from.x + item.to.x) / 2, y: (item.from.y + item.to.y) / 2 };
}

// A world point in the item's unrotated frame, where its box is axis-aligned.
export function toItemFrame(item: CanvasItem, point: CanvasPoint): CanvasPoint {
  const rotation = itemRotation(item);
  return rotation === 0 ? point : rotatePoint(point, rotationCenter(item as CanvasRotatableItem), -rotation);
}

// Points from the item's unrotated frame back into the world.
export function fromItemFrame(item: CanvasItem, points: CanvasPoint[]): CanvasPoint[] {
  const rotation = itemRotation(item);
  if (rotation === 0) return points;
  const center = rotationCenter(item as CanvasRotatableItem);
  return points.map((point) => rotatePoint(point, center, rotation));
}

// Turns an item around `pivot`. Rotatable items move their center and add to
// their rotation; brush strokes and lines rotate their points.
export function rotateItem<T extends CanvasItem>(item: T, pivot: CanvasPoint, degrees: number): T {
  const turn = (point: CanvasPoint) => rotatePoint(point, pivot, degrees);
  if (item.kind === 'brush') return { ...item, points: item.points.map(turn) };
  if (item.kind === 'shape' && item.shape === 'line') {
    return { ...item, from: turn(item.from), to: turn(item.to), ...(item.control ? { control: turn(item.control) } : {}) };
  }
  if (!isRotatableItem(item)) return item;
  const center = rotationCenter(item);
  const moved = turn(center);
  const dx = moved.x - center.x;
  const dy = moved.y - center.y;
  const shifted: CanvasRotatableItem = item.kind === 'text'
    ? { ...item, at: moved }
    : { ...item, from: { x: item.from.x + dx, y: item.from.y + dy }, to: { x: item.to.x + dx, y: item.to.y + dy } };
  return withItemRotation(shifted, itemRotation(item) + degrees) as T;
}
