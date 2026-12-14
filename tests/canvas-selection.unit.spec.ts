import { describe, expect, test } from 'vitest';
import type { CanvasDrawing, CanvasItem } from '../src/plugins/canvas/canvas-drawing-format';
import { collectGuideTargets, snapBoundsToGuides, snapPointToGuides } from '../src/plugins/canvas/canvas-guides';
import { rotateItem } from '../src/plugins/canvas/canvas-rotation';
import { CANVAS_PASTE_OFFSET, cloneItemsForPaste, findItemsInBox, findTopmostItem, frameCenter, resizeBounds, resizeTextWidthInFrame, selectionFrame, transformInFrame, transformItem } from '../src/plugins/canvas/canvas-selection';
import { applySizeToRuns, runsToLines, runsToTextFields, textItemRuns, wrapTextRunLine } from '../src/plugins/canvas/canvas-text-runs';

const box: CanvasItem = { kind: 'shape', id: 'shape-box', shape: 'rect', from: { x: 100, y: 100 }, to: { x: 200, y: 160 }, color: '#111111', width: 2 };
const arrow: CanvasItem = { kind: 'shape', id: 'shape-arrow', shape: 'line', from: { x: 200, y: 130 }, to: { x: 320, y: 130 }, color: '#111111', width: 2 };
const scribble: CanvasItem = { kind: 'brush', id: 'brush-scribble', color: '#111111', width: 4, points: [{ x: 120, y: 120 }, { x: 180, y: 140 }] };
const label: CanvasItem = { kind: 'text', id: 'text-label', text: 'Placeholder', at: { x: 400, y: 50 }, size: 20, color: '#111111', font: 'sans-serif' };

function twoLayers(below: CanvasItem[], above: CanvasItem[]): CanvasDrawing {
  return {
    version: 2,
    layers: [
      { id: 'below', name: 'Below', visible: true, locked: false, items: below },
      { id: 'above', name: 'Above', visible: true, locked: false, items: above },
    ],
  };
}

describe('canvas selection', () => {
  test('clicking picks the topmost item, searching only the selected layers', () => {
    const drawing = twoLayers([box], [scribble]);

    expect(findTopmostItem(drawing, new Set(['below', 'above']), { x: 150, y: 130 }, 3)?.item.id).toBe('brush-scribble');
    expect(findTopmostItem(drawing, new Set(['below']), { x: 150, y: 130 }, 3)?.item.id).toBe('shape-box');
    expect(findTopmostItem(drawing, new Set(['below', 'above']), { x: 600, y: 300 }, 3)).toBeNull();
  });

  test('left-aligned text reaches right from its anchor, so clicks left of the anchor miss it', () => {
    const leftLabel: CanvasItem = { ...label, align: 'left' } as CanvasItem;
    const drawing = twoLayers([leftLabel], []);

    expect(findTopmostItem(drawing, new Set(['below']), { x: 440, y: 50 }, 1)?.item.id).toBe('text-label');
    expect(findTopmostItem(drawing, new Set(['below']), { x: 360, y: 50 }, 1)).toBeNull();
  });

  test('a selection box picks only items entirely inside it, on selected layers', () => {
    const drawing = twoLayers([box, arrow], [scribble, label]);

    expect(findItemsInBox(drawing, new Set(['below', 'above']), { left: 90, top: 90, right: 210, bottom: 170 })).toEqual(['shape-box', 'brush-scribble']);
    expect(findItemsInBox(drawing, new Set(['above']), { left: 90, top: 90, right: 210, bottom: 170 })).toEqual(['brush-scribble']);
  });

  test('dragging a corner handle with Shift keeps proportions; edges stretch one axis', () => {
    const bounds = { left: 0, top: 0, right: 100, bottom: 50 };

    expect(resizeBounds(bounds, 'se', { x: 300, y: 60 }, true, 1)).toEqual({ left: 0, top: 0, right: 300, bottom: 150 });
    expect(resizeBounds(bounds, 'e', { x: 200, y: 999 }, false, 1)).toEqual({ left: 0, top: 0, right: 200, bottom: 50 });
    expect(resizeBounds(bounds, 'w', { x: 500, y: 0 }, false, 1)).toEqual({ left: 99, top: 0, right: 100, bottom: 50 });
  });

  test('scaling a brush stroke by its box moves its points and keeps its width', () => {
    const from = { left: 120, top: 120, right: 180, bottom: 140 };
    const to = { left: 120, top: 120, right: 240, bottom: 160 };

    expect(transformItem(scribble, from, to)).toEqual({ ...scribble, points: [{ x: 120, y: 120 }, { x: 240, y: 160 }] });
  });
});

describe('canvas rotation', () => {
  // 100 x 50 box around (50, 25), turned a quarter turn clockwise: it covers x 25..75 and y -25..75.
  const turnedBox: CanvasItem = { kind: 'shape', id: 'shape-turned', shape: 'rect', from: { x: 0, y: 0 }, to: { x: 100, y: 50 }, color: '#111111', width: 2, rotation: 90 };

  test('clicks and selection boxes use the turned box, not the stored one', () => {
    const drawing = twoLayers([turnedBox], []);

    expect(findTopmostItem(drawing, new Set(['below']), { x: 50, y: 70 }, 1)?.item.id).toBe('shape-turned');
    expect(findTopmostItem(drawing, new Set(['below']), { x: 95, y: 25 }, 1)).toBeNull();
    expect(findItemsInBox(drawing, new Set(['below']), { left: 20, top: -30, right: 80, bottom: 80 })).toEqual(['shape-turned']);
  });

  test('before, turn a box and a stroke a quarter turn around a shared center, after: the box gains rotation and the stroke turns its points', () => {
    const box: CanvasItem = { kind: 'shape', id: 'shape-box', shape: 'rect', from: { x: 0, y: 0 }, to: { x: 20, y: 20 }, color: '#111111', width: 2 };
    const stroke: CanvasItem = { kind: 'brush', id: 'brush-stroke', color: '#111111', width: 4, points: [{ x: 100, y: 0 }, { x: 100, y: 50 }] };
    const pivot = { x: 50, y: 50 };

    expect(rotateItem(box, pivot, 90)).toEqual({ ...box, from: { x: expect.closeTo(80), y: expect.closeTo(0) }, to: { x: expect.closeTo(100), y: expect.closeTo(20) }, rotation: 90 });
    expect(rotateItem(stroke, pivot, 90)).toEqual({ ...stroke, points: [{ x: expect.closeTo(100), y: expect.closeTo(100) }, { x: expect.closeTo(50), y: expect.closeTo(100) }] });
    expect(rotateItem(turnedBox, { x: 50, y: 25 }, 270)).toEqual({ ...turnedBox, rotation: undefined });
  });

  test('before, drag the east handle of a single turned box, after: it grows along its own width and keeps its rotation', () => {
    const frame = selectionFrame([turnedBox])!;

    const resized = transformInFrame(turnedBox, frame, { left: 0, top: 0, right: 140, bottom: 50 });

    // The east side moved 40 along the box's width, which now points down.
    expect(resized).toEqual({ ...turnedBox, from: { x: expect.closeTo(-20), y: expect.closeTo(20) }, to: { x: expect.closeTo(120), y: expect.closeTo(70) }, rotation: 90 });
  });

  test('a single turned left-aligned text keeps its handles on the text: the frame turns around its anchor', () => {
    const leftTurned: CanvasItem = { ...label, align: 'left', rotation: 90 } as CanvasItem;

    const frame = selectionFrame([leftTurned])!;

    expect(frame.origin).toEqual({ x: 400, y: 50 });
    // Its block reaches right from the anchor, so turned clockwise it reaches down.
    expect(frameCenter(frame).x).toBeCloseTo(400, 6);
    expect(frameCenter(frame).y).toBeGreaterThan(50);
  });

  test('before, stretch a group twice as wide, after: a turned box in it doubles its height, which now lies across', () => {
    const resized = transformItem(turnedBox, { left: 0, top: 0, right: 100, bottom: 100 }, { left: 0, top: 0, right: 200, bottom: 100 });

    expect(resized).toEqual({ ...turnedBox, from: { x: expect.closeTo(50), y: expect.closeTo(-25) }, to: { x: expect.closeTo(150), y: expect.closeTo(75) } });
  });
});

describe('canvas alignment guides', () => {
  test('a point snaps each axis independently to item key points within range, and holds until released', () => {
    const targets = collectGuideTargets(twoLayers([box], [arrow]), new Set());

    const firstSnap = snapPointToGuides({ x: 203, y: 127 }, targets, 6, { x: null, y: null });
    expect(firstSnap.point).toEqual({ x: 200, y: 130 });

    // 8 units from the held x is beyond the 6-unit range but within the 9-unit release reach.
    const held = snapPointToGuides({ x: 208, y: 40 }, targets, 6, firstSnap.hold);
    expect(held.point).toEqual({ x: 200, y: 40 });
    expect(held.lines).toEqual({ x: 200, y: null });

    expect(snapPointToGuides({ x: 215, y: 40 }, targets, 6, held.hold).point).toEqual({ x: 215, y: 40 });
  });

  test('a moving box snaps by whichever of its edges or center lands nearest', () => {
    const targets = collectGuideTargets(twoLayers([box], []), new Set());

    // The top edge is 3 units below the box's bottom edge; nothing lines up on x.
    const snapped = snapBoundsToGuides({ left: 300, top: 163, right: 340, bottom: 203 }, targets, 6, { x: null, y: null });

    expect(snapped.dx).toBe(0);
    expect(snapped.dy).toBe(-3);
    expect(snapped.lines).toEqual({ x: null, y: 160 });
  });

  test('the items being moved are not their own snap targets', () => {
    const targets = collectGuideTargets(twoLayers([box], [arrow]), new Set(['shape-box']));

    expect(targets.xs).toEqual([200, 320]);
  });
});

describe('canvas text with mixed font sizes', () => {
  test('before, size a word, after: the text keeps its base size and gains one size range', () => {
    const runs = textItemRuns({ text: 'Placeholder words', size: 24 });

    const sized = applySizeToRuns(runs, 12, 17, 48);

    expect(runsToTextFields(sized)).toEqual({ text: 'Placeholder words', size: 24, sizes: [{ start: 12, end: 17, size: 48 }] });
  });

  test('runs from stored ranges round-trip, and resizing everything removes the ranges', () => {
    const item = { text: 'One\nTwo three', size: 18, sizes: [{ start: 4, end: 7, size: 32 }] };
    const runs = textItemRuns(item);

    expect(runs).toEqual([{ text: 'One\n', size: 18 }, { text: 'Two', size: 32 }, { text: ' three', size: 18 }]);
    expect(runsToTextFields(runs)).toEqual(item);
    expect(runsToTextFields(applySizeToRuns(runs, 0, 13, 12))).toEqual({ text: 'One\nTwo three', size: 12 });
  });

  test('lines split at newlines and keep each piece size', () => {
    expect(runsToLines([{ text: 'One\nTw', size: 18 }, { text: 'o', size: 32 }])).toEqual([
      [{ text: 'One', size: 18 }],
      [{ text: 'Tw', size: 18 }, { text: 'o', size: 32 }],
    ]);
  });

  test('wrapTextRunLine wraps at word boundaries and resizeTextWidthInFrame narrows without scaling font size', () => {
    const wrapped = wrapTextRunLine([{ text: 'Alpha beta gamma', size: 20 }], 60, (text) => text.length * 10);
    expect(wrapped).toEqual([
      [{ text: 'Alpha', size: 20 }],
      [{ text: 'beta', size: 20 }],
      [{ text: 'gamma', size: 20 }],
    ]);

    const text = { kind: 'text' as const, id: 't1', text: 'Alpha beta gamma', at: { x: 100, y: 100 }, align: 'left' as const, size: 20, color: '#111111', font: 'sans-serif' };
    const frame = selectionFrame([text])!;
    const narrowed = resizeTextWidthInFrame(text, frame, { left: frame.box.left, top: frame.box.top, right: frame.box.left + 80, bottom: frame.box.bottom });
    expect(narrowed.size).toBe(20);
    expect(narrowed.width).toBe(80);
    expect(narrowed.at.x).toBe(100);
  });
});

describe('canvas copy and paste', () => {
  test('cloneItemsForPaste assigns fresh ids, offsets every item kind, and does not share mutable points', () => {
    let counter = 0;
    const pasted = cloneItemsForPaste([box, scribble, label], CANVAS_PASTE_OFFSET, (prefix) => `${prefix}-copy-${++counter}`);

    expect(pasted).toEqual([
      { ...box, id: 'shape-copy-1', from: { x: 116, y: 116 }, to: { x: 216, y: 176 } },
      { ...scribble, id: 'brush-copy-2', points: [{ x: 136, y: 136 }, { x: 196, y: 156 }] },
      { ...label, id: 'text-copy-3', at: { x: 416, y: 66 } },
    ]);
  });
});
