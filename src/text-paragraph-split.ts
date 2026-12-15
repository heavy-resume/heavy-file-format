import type { VisualBlock } from './editor/types';
import type { VisualDocument } from './types';
import { resolveBaseComponentFromMeta } from './component-defs';
import { createEmptyBlock } from './document-factory';
import { findSectionByKey } from './section-ops';
import { getRichEditorSerializableHtml, normalizeEditorMarkdownWhitespace, normalizeMarkdownLists, turndown } from './markdown';
import { getParagraphSplitMarginTop } from './document-typography';
import { updateStyleSpacingCss } from './text-line-styles';

export function splitTextParagraphsOnCommit(
  document: VisualDocument,
  sectionKey: string,
  blockId: string,
  editable: HTMLElement,
  rootBlocks?: VisualBlock[] | null
): VisualBlock[] | null {
  const blocks = rootBlocks ?? findSectionByKey(document.sections, sectionKey)?.blocks;
  if (!blocks) return null;
  const location = findSplittableBlockLocation(blocks, blockId);
  const block = location?.block;
  if (!location || !block || resolveBaseComponentFromMeta(block.schema.component, document.meta) !== 'text') {
    return null;
  }

  const topLevel = Array.from(editable.childNodes).filter(
    (node) => node.nodeType !== Node.TEXT_NODE || (node.textContent ?? '').trim().length > 0
  );
  if (topLevel.length < 2) return null;
  // Answer controls carry component-local indexes and implicit radio groups.
  // Preserve their existing commit behavior until splitting can remap that state.
  if (editable.querySelector('.hvy-inline-checkbox, [data-hvy-radio-group]')) return null;

  // Turndown currently flattens tables; a structural commit must not do so.
  if (editable.querySelector('table')) return null;

  const nodeGroups: Array<{ nodes: Node[]; gapBefore: number }> = [];
  let pendingEmptyParagraphs = 0;
  for (const node of topLevel) {
    if (node instanceof HTMLParagraphElement && isEmptyParagraph(node)) {
      if (nodeGroups.length > 0) pendingEmptyParagraphs += 1;
      continue;
    }
    if (nodeGroups.length === 0 || pendingEmptyParagraphs > 0) {
      nodeGroups.push({
        nodes: [node],
        gapBefore: nodeGroups.length === 0 ? 0 : pendingEmptyParagraphs + 1,
      });
    } else {
      nodeGroups.at(-1)!.nodes.push(node);
    }
    pendingEmptyParagraphs = 0;
  }
  if (nodeGroups.length < 2) return null;
  // Serialize each intact run together so nested Markdown structures and inline
  // relationships survive. Only empty top-level paragraphs are split boundaries.
  const paragraphGroups = nodeGroups.map(group => ({
    markdown: serializeParagraphRun(editable.ownerDocument, group.nodes),
    gapBefore: group.gapBefore,
  }));
  if (paragraphGroups.some(group => group.markdown.trim().length === 0)) return null;

  const splitBlocks = paragraphGroups.map((group, index) => {
    if (index === 0) {
      block.text = group.markdown;
      return block;
    }
    const next = createEmptyBlock(block.schema.component, false, document.meta);
    copySplitPresentation(block, next);
    next.text = group.markdown;
    next.schema.css = updateStyleSpacingCss(
      next.schema.css,
      'margin-top',
      getParagraphSplitMarginTop(block.schema.css, document.meta, group.gapBefore)
    );
    return next;
  });

  if (location.kind === 'list') {
    location.container.splice(location.index, 1, ...splitBlocks);
  } else {
    const wrapper = createEmptyBlock('container', true, document.meta);
    wrapper.schema.css = 'margin: 0;';
    wrapper.schema.align = block.schema.align;
    wrapper.schema.containerBlocks = splitBlocks;
    location.replaceWith(wrapper);
  }
  return splitBlocks;
}

function serializeParagraphRun(ownerDocument: Document, nodes: Node[]): string {
  const shell = ownerDocument.createElement('div');
  nodes.forEach(node => shell.appendChild(node.cloneNode(true)));
  return normalizeMarkdownLists(normalizeEditorMarkdownWhitespace(
    turndown.turndown(getRichEditorSerializableHtml(shell))
  ));
}

function isEmptyParagraph(paragraph: HTMLParagraphElement): boolean {
  const clone = paragraph.cloneNode(true) as HTMLParagraphElement;
  clone.querySelectorAll('br').forEach((lineBreak) => lineBreak.remove());
  return (clone.textContent ?? '').replace(/[\u200b\u00a0]/g, '').trim().length === 0
    && clone.children.length === 0;
}

function copySplitPresentation(source: VisualBlock, target: VisualBlock): void {
  target.schema.editorOnly = source.schema.editorOnly;
  target.schema.lock = source.schema.lock;
  target.schema.align = source.schema.align;
  target.schema.slot = source.schema.slot;
  target.schema.css = source.schema.css;
  target.schema.showCopy = source.schema.showCopy;
}

type SplittableBlockLocation =
  | {
    kind: 'list';
    container: VisualBlock[];
    index: number;
    block: VisualBlock;
  }
  | {
    kind: 'single-slot';
    block: VisualBlock;
    replaceWith: (replacement: VisualBlock) => void;
  };

function findSplittableBlockLocation(
  blocks: VisualBlock[],
  blockId: string,
  seen = new Set<VisualBlock>()
): SplittableBlockLocation | null {
  const index = blocks.findIndex((block) => block.id === blockId);
  if (index >= 0) return { kind: 'list', container: blocks, index, block: blocks[index]! };
  for (const block of blocks) {
    const nested = findSplittableBlockLocationInBlock(block, blockId, seen);
    if (nested) return nested;
  }
  return null;
}

function findSplittableBlockLocationInBlock(
  block: VisualBlock,
  blockId: string,
  seen: Set<VisualBlock>
): SplittableBlockLocation | null {
  if (seen.has(block)) return null;
  seen.add(block);
  for (const children of [
    block.schema.containerBlocks ?? [],
    block.schema.componentListBlocks ?? [],
    block.schema.expandableStubBlocks?.children ?? [],
    block.schema.expandableContentBlocks?.children ?? [],
  ]) {
    const nested = findSplittableBlockLocation(children, blockId, seen);
    if (nested) return nested;
  }
  for (const item of block.schema.gridItems ?? []) {
    if (item.block.id === blockId) {
      return {
        kind: 'single-slot',
        block: item.block,
        replaceWith: (replacement) => {
          item.block = replacement;
        },
      };
    }
    const nested = findSplittableBlockLocationInBlock(item.block, blockId, seen);
    if (nested) return nested;
  }
  if (block.schema.encryptedBlock) {
    if (block.schema.encryptedBlock.id === blockId) {
      return {
        kind: 'single-slot',
        block: block.schema.encryptedBlock,
        replaceWith: (replacement) => {
          block.schema.encryptedBlock = replacement;
        },
      };
    }
    const nested = findSplittableBlockLocationInBlock(block.schema.encryptedBlock, blockId, seen);
    if (nested) return nested;
  }
  return null;
}
