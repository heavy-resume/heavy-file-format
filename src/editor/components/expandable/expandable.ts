import './expandable.css';
import type { ComponentEditorRenderer, ComponentReaderRenderer } from '../../component-helpers';
import type { VisualBlock } from '../../types';
import { sanitizeInlineCss } from '../../../css-sanitizer';
import { state } from '../../../state';
import { EXPANDABLE_CHEVRON_PLACEHOLDER } from '../../../expandable-chevron';
import { EXPANDABLE_CLOSE_PLACEHOLDER } from './expandable-modal';

const EXPANDABLE_CHEVRON_NAME = EXPANDABLE_CHEVRON_PLACEHOLDER.name;
const EXPANDABLE_CLOSE_NAME = EXPANDABLE_CLOSE_PLACEHOLDER.name;
const EXPANDABLE_STUB_PLACEHOLDERS = {
  textPlaceholders: [EXPANDABLE_CHEVRON_PLACEHOLDER],
  omitTextPlaceholderNames: [EXPANDABLE_CLOSE_NAME],
};
const EXPANDABLE_CONTENT_PLACEHOLDERS = {
  textPlaceholders: [EXPANDABLE_CLOSE_PLACEHOLDER],
  omitTextPlaceholderNames: [EXPANDABLE_CHEVRON_NAME],
};

export const renderExpandableEditor: ComponentEditorRenderer = (sectionKey, block, helpers) => {
  const mobileAdjustment = helpers.isMobileAdjustmentMode();
  const pdfDocument = helpers.isPdfDocument?.() === true;
  const definitionEditor = helpers.isReusableDefinitionEditor?.() === true;
  const blockLocked = block.schema.lock && !definitionEditor;
  const advanced = helpers.isAdvancedEditorMode();
  const stubAddKey = `expandable-stub:${sectionKey}:${block.id}`;
  const contentAddKey = `expandable-content:${sectionKey}:${block.id}`;
  const stub = block.schema.expandableStubBlocks;
  const content = block.schema.expandableContentBlocks;
  const stubBlocks = stub.children;
  const contentBlocks = content.children;
  const stubCount = stubBlocks.length;
  const contentCount = contentBlocks.length;
  const stubOpen = helpers.isExpandableEditorPanelOpen(sectionKey, block.id, 'stub', false);
  const expandedOpen = helpers.isExpandableEditorPanelOpen(sectionKey, block.id, 'expanded', false);
  const stubLocked = blockLocked || (stub.lock && !definitionEditor) || pdfDocument;
  const contentLocked = blockLocked || (content.lock && !definitionEditor) || pdfDocument;
  const stubPlacementTargets = stubOpen
    ? renderExpandablePlacementBlockList(sectionKey, block.id, 'expandable-stub', stubBlocks, helpers, stubLocked)
    : '';
  const contentPlacementTargets = expandedOpen
    ? renderExpandablePlacementBlockList(sectionKey, block.id, 'expandable-content', contentBlocks, helpers, contentLocked)
    : '';
  const stubPlacementMode = stubPlacementTargets.includes('component-placement-target');
  const contentPlacementMode = contentPlacementTargets.includes('component-placement-target');
  const copiedStubPane = isCopiedExpandablePane(sectionKey, block.id, 'stub');
  const copiedContentPane = isCopiedExpandablePane(sectionKey, block.id, 'content');
  const stubCopyAction = mobileAdjustment || stubLocked
    ? ''
    : copiedStubPane
      ? `<button type="button" class="secondary expandable-pane-copy-button" data-action="cancel-component-placement" data-section-key="${helpers.escapeAttr(sectionKey)}" data-block-id="${helpers.escapeAttr(block.id)}">Cancel place</button>`
      : `<button type="button" class="ghost expandable-pane-copy-button" data-action="copy-expandable-stub-pane" data-section-key="${helpers.escapeAttr(sectionKey)}" data-block-id="${helpers.escapeAttr(block.id)}">Copy</button>`;
  const contentCopyAction = mobileAdjustment || contentLocked
    ? ''
    : copiedContentPane
      ? `<button type="button" class="secondary expandable-pane-copy-button" data-action="cancel-component-placement" data-section-key="${helpers.escapeAttr(sectionKey)}" data-block-id="${helpers.escapeAttr(block.id)}">Cancel place</button>`
      : `<button type="button" class="ghost expandable-pane-copy-button" data-action="copy-expandable-content-pane" data-section-key="${helpers.escapeAttr(sectionKey)}" data-block-id="${helpers.escapeAttr(block.id)}">Copy</button>`;
  const stubPreview = stubOpen ? '' : stubBlocks
    .slice(0, 2)
    .map((innerBlock) => helpers.renderPassiveEditorBlock(sectionKey, innerBlock, EXPANDABLE_STUB_PLACEHOLDERS))
    .join('');
  const contentPreview = expandedOpen ? '' : contentBlocks
    .slice(0, 2)
    .map((innerBlock) => helpers.renderPassiveEditorBlock(sectionKey, innerBlock, EXPANDABLE_CONTENT_PLACEHOLDERS))
    .join('');
  const disabledAttr = mobileAdjustment ? ' disabled' : '';
  const stubMeta = advanced ? renderExpandablePaneMeta(
    'stub',
    sectionKey,
    block.id,
    helpers,
    `<label class="expandable-inline-toggle">
      <input type="checkbox" data-section-key="${helpers.escapeAttr(sectionKey)}" data-block-id="${helpers.escapeAttr(
        block.id
      )}" data-field="block-expandable-always" ${block.schema.expandableAlwaysShowStub ? 'checked' : ''}${disabledAttr} />
      <span>Always show</span>
    </label>
    <label class="expandable-pane-css-field">
      <span class="description-label-with-action">Description${
        block.schema.expandableStubDescription.trim()
          ? ''
          : ` <button type="button" class="ghost inline-generate-description" data-action="generate-expandable-pane-description" data-section-key="${helpers.escapeAttr(sectionKey)}" data-block-id="${helpers.escapeAttr(block.id)}" data-expandable-pane="stub">Generate</button>`
      }</span>
      <textarea
        rows="2"
        data-section-key="${helpers.escapeAttr(sectionKey)}"
        data-block-id="${helpers.escapeAttr(block.id)}"
        data-field="block-expandable-stub-description"
        ${disabledAttr}
      >${helpers.escapeHtml(block.schema.expandableStubDescription)}</textarea>
    </label>
    <label class="expandable-pane-css-field">
      <span>CSS</span>
      <textarea
        rows="2"
        data-section-key="${helpers.escapeAttr(sectionKey)}"
        data-block-id="${helpers.escapeAttr(block.id)}"
        data-field="block-expandable-stub-css"
        placeholder="padding: 0.35rem 0;"
        ${disabledAttr}
      >${helpers.escapeHtml(block.schema.expandableStubCss)}</textarea>
    </label>`
  ) : '';
  const presentationToggle = `<label class="expandable-inline-toggle expandable-presentation-toggle">
      <input type="checkbox" data-section-key="${helpers.escapeAttr(sectionKey)}" data-block-id="${helpers.escapeAttr(
        block.id
      )}" data-field="block-expandable-modal" ${block.schema.expandablePresentation === 'modal' ? 'checked' : ''}${disabledAttr || (contentLocked ? ' disabled' : '')} />
      <span>Open as modal</span>
    </label>`;
  const contentMeta = advanced ? renderExpandablePaneMeta(
    'expanded',
    sectionKey,
    block.id,
    helpers,
    `<label class="expandable-pane-css-field">
      <span>Modal title</span>
      <input
        type="text"
        data-section-key="${helpers.escapeAttr(sectionKey)}"
        data-block-id="${helpers.escapeAttr(block.id)}"
        data-field="block-expandable-content-title"
        placeholder="Shown in the modal header"
        value="${helpers.escapeAttr(block.schema.expandableContentTitle)}"
        ${disabledAttr}
      />
    </label>
    <label class="expandable-pane-css-field">
      <span class="description-label-with-action">Description${
        block.schema.expandableContentDescription.trim()
          ? ''
          : ` <button type="button" class="ghost inline-generate-description" data-action="generate-expandable-pane-description" data-section-key="${helpers.escapeAttr(sectionKey)}" data-block-id="${helpers.escapeAttr(block.id)}" data-expandable-pane="expanded">Generate</button>`
      }</span>
      <textarea
        rows="2"
        data-section-key="${helpers.escapeAttr(sectionKey)}"
        data-block-id="${helpers.escapeAttr(block.id)}"
        data-field="block-expandable-content-description"
        ${disabledAttr}
      >${helpers.escapeHtml(block.schema.expandableContentDescription)}</textarea>
    </label>
    <label class="expandable-pane-css-field">
      <span>CSS</span>
      <textarea
        rows="2"
        data-section-key="${helpers.escapeAttr(sectionKey)}"
        data-block-id="${helpers.escapeAttr(block.id)}"
        data-field="block-expandable-content-css"
        placeholder="padding-top: 0.35rem;"
        ${disabledAttr}
      >${helpers.escapeHtml(block.schema.expandableContentCss)}</textarea>
    </label>`
  ) : '';
  return `
    <div class="expand-chooser-grid${block.schema.expandableExpanded ? ' is-document-expanded' : ' is-document-collapsed'}">
      <section class="expandable-part expandable-part-stub${stubOpen ? ' is-open' : ' is-closed'}">
        <div class="expandable-header">
          <button type="button" class="expandable-summary expandable-summary-label" data-action="toggle-expandable-editor-panel" data-section-key="${helpers.escapeAttr(
            sectionKey
          )}" data-block-id="${helpers.escapeAttr(block.id)}" data-expandable-panel="stub" aria-expanded="${stubOpen ? 'true' : 'false'}">
            <span class="expandable-label">Stub</span>
          </button>
          ${stubMeta}
          ${stubCopyAction}
          <button type="button" class="expandable-summary expandable-summary-meta-button" data-action="toggle-expandable-editor-panel" data-section-key="${helpers.escapeAttr(
            sectionKey
          )}" data-block-id="${helpers.escapeAttr(block.id)}" data-expandable-panel="stub" aria-expanded="${stubOpen ? 'true' : 'false'}">
            <span class="expandable-summary-meta">${helpers.escapeHtml(String(stubCount))} component${stubCount === 1 ? '' : 's'}</span>
          </button>
        </div>
        ${
          stubOpen
            ? `<div class="expandable-part-body">
          <div class="container-inner-blocks">
            ${stubPlacementTargets}
          </div>
          ${mobileAdjustment || pdfDocument || stubPlacementMode ? '' : `<div class="ghost-section-card add-ghost compact-add-component-ghost">
                  ${helpers.renderAddComponentPicker({
                    id: stubAddKey,
                    action: 'add-expandable-stub-block',
                    sectionKey,
                    blockId: block.id,
                    label: 'Expandable stub component type',
                  })}
                </div>`}
        </div>`
            : `<div class="expandable-collapsed-preview expandable-collapsed-preview-button" data-action="toggle-expandable-editor-panel" data-section-key="${helpers.escapeAttr(
                sectionKey
              )}" data-block-id="${helpers.escapeAttr(block.id)}" data-expandable-panel="stub" role="button" tabindex="0" aria-expanded="false">
                 ${stubPreview || '<div class="expandable-collapsed-empty">No stub content yet.</div>'}
               </div>`
        }
      </section>
      <section class="expandable-part expandable-part-expanded${expandedOpen ? ' is-open' : ' is-closed'}">
        <div class="expandable-header">
          <button type="button" class="expandable-summary expandable-summary-label" data-action="toggle-expandable-editor-panel" data-section-key="${helpers.escapeAttr(
            sectionKey
          )}" data-block-id="${helpers.escapeAttr(block.id)}" data-expandable-panel="expanded" aria-expanded="${expandedOpen ? 'true' : 'false'}">
            <span class="expandable-label">Expanded</span>
          </button>
          ${contentMeta}
          ${contentCopyAction}
          <button type="button" class="expandable-summary expandable-summary-meta-button" data-action="toggle-expandable-editor-panel" data-section-key="${helpers.escapeAttr(
            sectionKey
          )}" data-block-id="${helpers.escapeAttr(block.id)}" data-expandable-panel="expanded" aria-expanded="${expandedOpen ? 'true' : 'false'}">
            <span class="expandable-summary-meta">${helpers.escapeHtml(String(contentCount))} component${contentCount === 1 ? '' : 's'}</span>
          </button>
        </div>
        ${
          expandedOpen
            ? `<div class="expandable-part-body">
          ${presentationToggle}
          <div class="container-inner-blocks">
            ${contentPlacementTargets}
          </div>
          ${mobileAdjustment || pdfDocument || contentPlacementMode ? '' : `<div class="ghost-section-card add-ghost compact-add-component-ghost">
                  ${helpers.renderAddComponentPicker({
                    id: contentAddKey,
                    action: 'add-expandable-content-block',
                    sectionKey,
                    blockId: block.id,
                    label: 'Expandable content component type',
                  })}
                </div>`}
        </div>`
            : `<div class="expandable-collapsed-preview expandable-collapsed-preview-button" data-action="toggle-expandable-editor-panel" data-section-key="${helpers.escapeAttr(
                sectionKey
              )}" data-block-id="${helpers.escapeAttr(block.id)}" data-expandable-panel="expanded" role="button" tabindex="0" aria-expanded="false">
                 ${contentPreview || '<div class="expandable-collapsed-empty">No expanded content yet.</div>'}
               </div>`
        }
      </section>
    </div>
  `;
};

function isCopiedExpandablePane(sectionKey: string, blockId: string, pane: 'stub' | 'content'): boolean {
  return state.componentPlacement?.mode === 'copy'
    && state.componentPlacement.source === 'clipboard'
    && state.componentPlacement.sectionKey === sectionKey
    && state.componentPlacement.blockId === blockId
    && state.componentPlacement.sourcePane === pane;
}

function renderExpandablePlacementBlockList(
  sectionKey: string,
  parentBlockId: string,
  container: 'expandable-stub' | 'expandable-content',
  blocks: VisualBlock[],
  helpers: Parameters<ComponentEditorRenderer>[2],
  locked: boolean
): string {
  return helpers.renderEditorNestedBlocks(sectionKey, blocks, {
    container,
    parentBlockId,
    locked,
    ...(container === 'expandable-stub' ? EXPANDABLE_STUB_PLACEHOLDERS : EXPANDABLE_CONTENT_PLACEHOLDERS),
  });
}

function renderExpandablePaneMeta(
  pane: 'stub' | 'expanded',
  sectionKey: string,
  blockId: string,
  helpers: Parameters<ComponentEditorRenderer>[2],
  body: string
): string {
  return `<details class="expandable-pane-meta">
    <summary class="expandable-pane-meta-button" aria-label="${pane === 'stub' ? 'Stub Meta' : 'Expanded Meta'}">${pane === 'stub' ? 'Stub Meta' : 'Expanded Meta'}</summary>
    <div class="expandable-pane-meta-body" data-section-key="${helpers.escapeAttr(sectionKey)}" data-block-id="${helpers.escapeAttr(blockId)}">
      <div class="expandable-pane-meta-title">${pane === 'stub' ? 'Stub Meta' : 'Expanded Meta'}</div>
      ${body}
    </div>
  </details>`;
}

export const renderExpandableReader: ComponentReaderRenderer = (section, block, helpers) => {
  const stubHtml = helpers.renderReaderBlocks(section, block.schema.expandableStubBlocks.children, EXPANDABLE_STUB_PLACEHOLDERS);
  const expanded = block.schema.expandableExpanded;
  const hasStubContent = stubHtml.trim().length > 0;
  // An empty rendered stub still needs the content preview, even when it has children.
  const contentHtml = expanded || !hasStubContent
    ? helpers.renderReaderBlocks(section, block.schema.expandableContentBlocks.children, EXPANDABLE_CONTENT_PLACEHOLDERS)
    : '';
  if (!hasStubContent && !contentHtml.trim()) {
    return '';
  }
  const alwaysShowStub = block.schema.expandableAlwaysShowStub;
  const stubPaneStyle = helpers.escapeAttr(sanitizeInlineCss(block.schema.expandableStubCss));
  const contentPaneStyle = helpers.escapeAttr(sanitizeInlineCss(block.schema.expandableContentCss));
  const toggleAttrs = `data-reader-action="toggle-expandable" data-section-key="${helpers.escapeAttr(section.key)}" data-block-id="${helpers.escapeAttr(
    block.id
  )}" aria-expanded="${expanded ? 'true' : 'false'}"${block.schema.expandablePresentation === 'modal' ? ' aria-haspopup="dialog"' : ''}`;
  const stubToggle = `<div class="expandable-reader-pane expandable-reader-pane-stub">
    <div class="expand-stub-toggle" ${toggleAttrs}>
      <div class="expand-stub" style="${stubPaneStyle}">${stubHtml}</div>
    </div>
  </div>`;
  const contentToggleAttrs = `data-reader-action="toggle-expandable" data-expandable-content="true" data-section-key="${helpers.escapeAttr(section.key)}" data-block-id="${helpers.escapeAttr(block.id)}" aria-expanded="true"`;
  const collapsedContentPreviewAttrs = `data-reader-action="toggle-expandable" data-expandable-content="true" data-section-key="${helpers.escapeAttr(section.key)}" data-block-id="${helpers.escapeAttr(block.id)}" aria-expanded="false"`;
  const contentPane = `<div class="expandable-reader-pane expandable-reader-pane-expanded"><div class="expand-content" style="${contentPaneStyle}" ${contentToggleAttrs}>${contentHtml}</div></div>`;
  const collapsedContentPreview = `<div class="expandable-reader-pane expandable-reader-pane-expanded expandable-reader-pane-content-preview"><div class="expand-content" style="${contentPaneStyle}" ${collapsedContentPreviewAttrs}>${contentHtml}</div></div>`;
  const body = expanded
    ? alwaysShowStub && hasStubContent
      ? `${stubToggle}${contentPane}`
      : contentPane
    : hasStubContent
      ? stubToggle
      : collapsedContentPreview;
  const className = [
    'expandable-reader',
    'is-interactive',
    expanded ? 'is-expanded' : 'is-collapsed',
    hasStubContent ? '' : 'has-empty-stub',
  ]
    .filter(Boolean)
    .join(' ');
  return `<div class="${helpers.escapeAttr(className)}" data-expandable-id="${helpers.escapeAttr(block.id)}">
    <div class="expandable-reader-body">${body}</div>
  </div>`;
};
