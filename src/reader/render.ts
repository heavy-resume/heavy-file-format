import './reader.css';
import './sidebar.css';
import { renderCodeReader } from '../editor/components/code/code';
import { renderButtonReader } from '../editor/components/button/button';
import { renderComponentListReader } from '../editor/components/component-list/component-list';
import { getComponentListAddLabel, hasComponentListItems } from '../editor/components/component-list/component-list-labels';
import { renderContainerReader } from '../editor/components/container/container';
import { getContainerShellCss, hasContainerBorderCss } from '../editor/components/container/container-css';
import { renderExpandableReader } from '../editor/components/expandable/expandable';
import { renderExpandableModal } from '../editor/components/expandable/expandable-modal';
import { buildGridReaderLayout } from '../editor/components/grid/grid';
import { renderImageReader } from '../editor/components/image/image';
import { renderCarouselReader } from '../editor/components/carousel/carousel';
import { renderPluginReader } from '../editor/components/plugin/plugin';
import { renderTableReader, resetReaderTableStripeSequence } from '../editor/components/table/table';
import { renderTextReader } from '../editor/components/text/text';
import { renderXrefCardReader } from '../editor/components/xref-card/xref-card';
import { renderLinkAttachmentPicker } from '../editor/components/link-attachment-picker/link-attachment-picker';
import { renderLinkDocumentPicker } from '../editor/components/link-document-picker/link-document-picker';
import { renderCssFieldWithVisualEditor } from '../editor/components/css-editor/css-editor';
import { mergeTextPlaceholders, type ComponentRenderHelpers, type ReaderBlockRenderOptions, type TextPlaceholderContextOptions, type TextPlaceholderDefinition } from '../editor/component-helpers';
import { renderAddComponentPicker } from '../editor/component-picker';
import type { BlockSchema, VisualBlock, VisualSection } from '../editor/types';
import { renderTagEditor } from '../editor/tag-editor';
import { colorValueToAlpha, colorValueToPickerHex, getResolvedThemeColor, getThemeColorLabel, getThemeResetColor, THEME_COLOR_NAMES } from '../theme';
import type { ThemeConfig } from '../theme';
import { getMatchedPaletteId, HVY_PALETTES } from '../palettes/palette-registry';
import type { ReaderExpandableModalEntry } from '../types';
import type { ComponentDefinition, DbTableQueryModalState, ReaderViewFilter, ReusableDefinitionEditModalState, ReusableSaveModalState, SectionTemplateFlavorModalState, DbTableRowComponentModalState, VisualDocument } from '../types';
import type { CaptionTextModalState } from '../caption';
import { createDefaultTextCaption, normalizeTextCaption, renderTextCaptionHtml } from '../caption';
import type { SearchState } from '../search/types';
import { createSearchFilterContext, isBlockSearchDeprioritized, isBlockSearchMatch, isBlockSearchVisible, isSectionSearchDeprioritized, isSectionSearchMatch, isSectionSearchVisible, orderSearchFilteredSections, type SearchFilterContext } from '../search/filter';
import { highlightSearchHtml } from '../search/highlight';
import { getDocumentSectionDefaultCss, mergeDocumentCss } from '../document-section-defaults';
import { getHeadingStyleSurfaceClass, renderHeadingStyleElement } from '../heading-styles';
import { sanitizeInlineCss } from '../css-sanitizer';
import { compileSurfaceResponsiveCss, getSurfaceResponsiveClass } from '../surface-responsive-css';
import { areTablesEnabled } from '../reference-config';
import { createEmptySectionWithMeta, defaultBlockSchema, getReusableTemplate, schemaFromUnknown } from '../document-factory';
import { visitBlocksInList } from '../section-ops';
import { getReaderSectionExpandedOverride } from '../navigation';
import { parseAttachedComponentBlocks } from '../plugins/db-table-fragment';
import { getAvailableOutputGenerators, getOutputGenerator, SCRIPTING_PLUGIN_ID } from '../plugins/registry';
import { isAdvancedComponentBlock, isAdvancedOnlySection, isHostHiddenPluginBlock } from '../component-availability';
import { getComponentDefsFromMeta, getSectionDefsFromMeta } from '../component-defs';
import { REUSABLE_SECTION_PREFIX } from '../state';
import { extractReusableTemplateVariablesFromDefinition, extractReusableTemplateVariablesFromFlavor, extractReusableTemplateVariablesFromSectionDefinition, extractReusableTemplateVariablesFromSectionFlavor } from '../reusable-template-values';
import { filterTemplateVisibleSections, isBlockHiddenByTemplateMarker, isSectionHiddenByTemplateMarker } from '../template-hide';
import { closeIcon, plusIcon } from '../icons';
import { ENABLE_PDF_TEMPLATE_IMPORT_STEPPER } from '../pdf-export/action';
import { isAiEditablePlaceholderTextBlock } from '../ai-placeholder';
import {
  createReaderViewContext,
  getBlockReaderViewTargetKey,
  getReaderViewModifiers,
  isReaderViewPrioritized,
  getSectionReaderViewTargetKey,
  hasReaderViewModifier,
  orderReaderViewTargets,
  type ReaderViewContext,
  type ReaderViewTargetKey,
} from './view-filter';
import {
  createChildRenderTreeWindowOptions,
  renderRenderTreeRangePlaceholderAttrs,
  createRenderTreeHeightLedger,
  type RenderTreeWindowEntry,
} from '../render-tree-window';
import {
  createReaderBlockRenderTreeNode,
  createReaderSectionRenderTreeNode,
  isExpandableExpandedInline,
  READER_BLOCK_TREE_LAYOUT,
  READER_SECTION_TREE_LAYOUT,
  type ReaderRenderTreeItem,
  type ReaderRenderTreeWindowOptions,
} from './reader-render-tree-window';

interface ReaderRenderState {
  documentMeta: VisualDocument['meta'];
  documentExtension?: VisualDocument['extension'];
  documentSections: VisualSection[];
  addComponentBySection: Record<string, string>;
  tempHighlights: Set<string>;
  aiEditTarget: { sectionKey: string | null; blockId: string | null };
  contextMenu?: { kind: 'filter' | 'ai' | 'editor'; sectionKey: string; blockId?: string } | null;
  activeEditorBlock?: { sectionKey: string; blockId: string } | null;
  aiEditorHostBlock?: { sectionKey: string; blockId: string } | null;
  aiEditorHostSectionKey?: string | null;
  modalSectionKey: string | null;
  captionTextModal: CaptionTextModalState | null;
  dbTableRowComponentModal: DbTableRowComponentModalState | null;
  dbTableQueryModal: DbTableQueryModalState | null;
  pdfTemplateImportModal: import('../types').PdfTemplateImportModalState | null;
  reusableSaveModal: ReusableSaveModalState | null;
  reusableTemplateModal: import('../types').ReusableTemplateModalState | null;
  readerNavigationTarget?: { sectionKey: string; blockId: string };
  reusableDefinitionEditModal?: ReusableDefinitionEditModalState | null;
  sectionTemplateFlavorModal: SectionTemplateFlavorModalState | null;
  componentMetaModal: { sectionKey: string; blockId: string } | null;
  encryptionModal?: { sectionKey: string; blockId: string } | null;
  themeModalOpen: boolean;
  themeModalMode: 'full' | 'advanced';
  paletteOverrideId: string | null;
  theme: ThemeConfig;
  currentView: 'editor' | 'viewer' | 'ai';
  showAdvancedEditor: boolean;
  responsivePreview: 'full' | 'phone' | 'tablet' | 'desktop';
  readerExpandableState: Record<string, boolean>;
  readerExpandableModals: ReaderExpandableModalEntry[];
  readerContainerState: Record<string, boolean>;
  searchRevealedAncestors: Record<string, boolean>;
  readerDeferredSectionBodies?: Record<string, boolean>;
  readerView: ReaderViewFilter;
  readerViewActivatedTargets: Set<string>;
  search: SearchState;
  componentListReaderViews: Record<string, string>;
  viewerSidebarHelpDismissed: boolean;
  crossDocumentLinksEnabled?: boolean;
}

interface ReaderRenderDeps {
  escapeAttr: (value: string) => string;
  escapeHtml: (value: string) => string;
  flattenSections: (sections: VisualSection[]) => VisualSection[];
  findDuplicateSectionIds: (sections: VisualSection[]) => string[];
  findSectionByKey: (sections: VisualSection[], key: string) => VisualSection | null;
  findBlockByIds: (sectionKey: string, blockId: string) => VisualBlock | null;
  getSectionId: (section: VisualSection) => string;
  formatSectionTitle: (title: string) => string;
  resolveBaseComponent: (componentName: string) => string;
  ensureExpandableBlocks: (block: VisualBlock) => void;
  ensureGridItems: (schema: BlockSchema) => void;
  getComponentRenderHelpers: () => ComponentRenderHelpers;
  renderEditorBlock: (sectionKey: string, block: VisualBlock, rootSections?: VisualSection[]) => string;
  renderBlockContentEditor: (sectionKey: string, block: VisualBlock) => string;
  renderComponentOptions: (selected: string) => string;
  renderReusableSectionOptions: (selected: string) => string;
  getSectionDefs: () => unknown[];
  renderBlockMetaFields: (sectionKey: string, block: VisualBlock) => string;
}

export interface ReaderRenderer {
  renderNavigation: (sections: VisualSection[]) => string;
  renderReaderSections: (sections: VisualSection[], windowOptions?: ReaderRenderTreeWindowOptions) => string;
  renderExpandableModals: () => string;
  renderSidebarSections: (sections: VisualSection[]) => string;
  renderSidebarHelpBalloon: (sections: VisualSection[]) => string;
  renderReaderSection: (section: VisualSection, windowOptions?: ReaderRenderTreeWindowOptions) => string;
  renderReaderBlock: (section: VisualSection, block: VisualBlock, options?: ReaderBlockRenderOptions) => string;
  renderReaderGridBlocks: ComponentRenderHelpers['renderReaderGridBlocks'];
  renderReaderBlocks: (section: VisualSection, blocks: VisualBlock[], options?: TextPlaceholderContextOptions) => string;
  renderReaderListBlocks: (section: VisualSection, blocks: VisualBlock[]) => string;
  orderReaderBlocks: (blocks: VisualBlock[]) => VisualBlock[];
  orderReaderListBlocks: (blocks: VisualBlock[]) => VisualBlock[];
  isReaderViewPrioritizedBlock: (block: VisualBlock) => boolean;
  renderThemeEditor: (options?: { advanced?: boolean; includePalettePicker?: boolean; includeModalActions?: boolean }) => string;
  renderModal: () => string;
  renderLinkInlineModal: () => string;
  renderWarnings: () => string;
  recordReaderSectionHeight: (sectionKey: string, height: number) => void;
  recordReaderBlockHeight: (sectionKey: string, blockId: string, height: number) => void;
}

export function createReaderRenderer(state: ReaderRenderState, deps: ReaderRenderDeps): ReaderRenderer {
  let activeReaderViewContext: ReaderViewContext | null = null;
  let activeSearchFilterContext: SearchFilterContext | null = null;
  let activeTextPlaceholders: TextPlaceholderDefinition[] = [];
  let editingAffordancesSuppressed = false;

  function withTextPlaceholders<T>(options: TextPlaceholderContextOptions, render: () => T): T {
    const previous = activeTextPlaceholders;
    activeTextPlaceholders = mergeTextPlaceholders(previous, options);
    try {
      return render();
    } finally {
      activeTextPlaceholders = previous;
    }
  }
  const readerRenderTreeHeightLedger = createRenderTreeHeightLedger();
  let activeReaderRenderTreeWindowOptions: ReaderRenderTreeWindowOptions | null = null;

  function withReaderViewContext(render: () => string): string {
    const previous = activeReaderViewContext;
    const previousSearch = activeSearchFilterContext;
    const sections = getViewerContextSections();
    activeReaderViewContext = createReaderViewContext(
      { meta: state.documentMeta, extension: '.hvy', sections, attachments: [] },
      state.readerView
    );
    activeSearchFilterContext = createSearchFilterContext(sections, state.search);
    try {
      return render();
    } finally {
      activeReaderViewContext = previous;
      activeSearchFilterContext = previousSearch;
    }
  }

  function getActiveReaderViewContext(): ReaderViewContext {
    if (!activeReaderViewContext) {
      return createReaderViewContext(
        { meta: state.documentMeta, extension: state.documentExtension ?? '.hvy', sections: getViewerContextSections(), attachments: [] },
        state.readerView
      );
    }
    return activeReaderViewContext;
  }

  function isPdfReaderDocument(): boolean {
    return state.documentExtension === '.phvy';
  }

  function getActiveSearchFilterContext(): SearchFilterContext {
    return activeSearchFilterContext ?? createSearchFilterContext(getViewerContextSections(), state.search);
  }

  function getViewerContextSections(): VisualSection[] {
    if (state.currentView !== 'viewer') {
      return state.documentSections;
    }
    return filterTemplateVisibleSections(state.documentSections);
  }

  function renderNavigation(sections: VisualSection[]): string {
    return withReaderViewContext(() => {
      const viewContext = getActiveReaderViewContext();
      const items = deps.flattenSections(sections).filter((section) => {
        if (section.isGhost || section.location === 'sidebar' || isViewerHiddenSection(section)) {
          return false;
        }
        return !hasReaderViewModifier(viewContext, getSectionReaderViewTargetKey(section), 'hidden');
      });
      if (items.length === 0) {
        return '<div class="muted">Navigation will appear when sections exist.</div>';
      }

      return `
        <div class="hvy-nav-title">Navigation</div>
        <div class="hvy-nav-list">
          ${items
          .map(
            (section) =>
              `<button type="button" class="hvy-nav-item" data-nav-id="${deps.escapeAttr(deps.getSectionId(section))}">${deps.escapeHtml(
                deps.formatSectionTitle(section.title)
              )}</button>`
          )
          .join('')}
        </div>
      `;
    });
  }

  function renderReaderSections(sections: VisualSection[], windowOptions?: ReaderRenderTreeWindowOptions): string {
    return withReaderViewContext(() => {
      resetReaderTableStripeSequence();
      const realSections = orderReaderSections(
        sections.filter((section) => !section.isGhost && section.location !== 'sidebar' && !isViewerHiddenSection(section) && isSectionSearchVisible(getActiveSearchFilterContext(), section))
      );
      const topLevelAddGhost = renderAiTopLevelSectionAddGhost('main');
      if (realSections.length === 0) {
        return getActiveSearchFilterContext().filtering
          ? '<div class="reader-search-empty"><div>No matches in this filtered view.</div></div>'
          : topLevelAddGhost
            ? `<div${renderResponsiveSurfaceAttrs('')}>${renderSurfaceHeadingStyles()}<div class="reader-document-body">${topLevelAddGhost}</div></div>`
            : '<div class="reader-empty-state" role="status">No content to display yet.</div>';
      }
      const maxWidth = typeof state.documentMeta.reader_max_width === 'string' ? state.documentMeta.reader_max_width.trim() : '';
      const bodyStyle = maxWidth.length > 0 ? ` style="max-width: ${deps.escapeAttr(maxWidth)};"` : '';
      const surfaceAttrs = renderResponsiveSurfaceAttrs(maxWidth);
      const canWindow = state.currentView === 'viewer'
        && state.documentExtension !== '.phvy'
        && realSections.every(hasReaderSectionContentCandidate);
      const effectiveWindowOptions = canWindow ? windowOptions : undefined;
      const sectionPlan = readerRenderTreeHeightLedger.plan(
        realSections.map(createReaderSectionRenderTreeNode),
        effectiveWindowOptions,
        READER_SECTION_TREE_LAYOUT
      );
      const sectionsHtml = sectionPlan.map(({ node, estimatedHeight, offsetTop, shouldRender }) => shouldRender
        ? renderReaderSection(
          node.item as VisualSection,
          createChildRenderTreeWindowOptions(effectiveWindowOptions, offsetTop, 44)
        )
        : renderReaderSectionPlaceholder(node.item as VisualSection, estimatedHeight)
      ).join('');
      return `<div${surfaceAttrs}>${renderSurfaceHeadingStyles()}<div class="reader-document-body"${bodyStyle}>${sectionsHtml}${topLevelAddGhost}</div></div>`;
    });
  }

  function hasReaderSectionContentCandidate(section: VisualSection): boolean {
    return section.blocks.length > 0;
  }

  function renderReaderSectionPlaceholder(section: VisualSection, estimatedHeight: number): string {
    return `<div class="hvy-section-virtual-placeholder" data-hvy-virtual-placeholder="true" data-hvy-virtual-kind="reader" data-section-key="${deps.escapeAttr(section.key)}" style="min-height: ${Math.ceil(estimatedHeight)}px;" aria-hidden="true"></div>`;
  }

  function recordReaderSectionHeight(sectionKey: string, height: number): void {
    const section = deps.findSectionByKey(state.documentSections, sectionKey);
    if (section) {
      readerRenderTreeHeightLedger.record(createReaderSectionRenderTreeNode(section), height);
    }
  }

  function recordReaderBlockHeight(sectionKey: string, blockId: string, height: number): void {
    const block = deps.findBlockByIds(sectionKey, blockId);
    if (block) {
      readerRenderTreeHeightLedger.record(createReaderBlockRenderTreeNode(block), height);
    }
  }

  function renderAiTopLevelSectionAddGhost(location: 'main' | 'sidebar'): string {
    if (state.currentView !== 'ai' || getActiveSearchFilterContext().filtering) {
      return '';
    }
    if (location === 'sidebar' && isPdfReaderDocument()) {
      return '';
    }
    const key = location === 'sidebar' ? '__sidebar_top_level__' : '__top_level__';
    const hasReusableSectionOptions = deps.getSectionDefs().length > 0;
    return `<div class="ghost-section-card add-ghost reusable-section-ghost" data-action="add-top-level-section" data-section-key="${deps.escapeAttr(key)}" data-section-location="${location}">
      <div class="ghost-plus-big">${plusIcon()}</div>
      <div class="ghost-label">Add Section</div>
      ${hasReusableSectionOptions ? `<label class="ghost-component-picker">
        <select data-field="reusable-section-type" data-section-key="${deps.escapeAttr(key)}" aria-label="Section type">
          ${deps.renderReusableSectionOptions(state.addComponentBySection[key] ?? 'blank')}
        </select>
      </label>` : ''}
    </div>`;
  }

  function renderResponsiveSurfaceAttrs(_documentMaxWidth: string): string {
    const preview = state.responsivePreview;
    return ` class="hvy-surface hvy-surface-${deps.escapeAttr(preview)} ${deps.escapeAttr(getHeadingStyleSurfaceClass(state.documentMeta))}"`;
  }

  function renderSurfaceHeadingStyles(): string {
    return renderHeadingStyleElement(state.documentMeta, getHeadingStyleSurfaceClass(state.documentMeta));
  }

  function renderSidebarSections(sections: VisualSection[]): string {
    if (isPdfReaderDocument()) {
      return '';
    }
    return withReaderViewContext(() => {
      resetReaderTableStripeSequence();
      const sidebarSections = orderReaderSections(
        sections.filter((section) => !section.isGhost && section.location === 'sidebar' && !isViewerHiddenSection(section) && isSectionSearchVisible(getActiveSearchFilterContext(), section))
      );
      const topLevelAddGhost = renderAiTopLevelSectionAddGhost('sidebar');
      const sidebarSectionsHtml = sidebarSections.map((section) => renderReaderSection(section)).join('');
      if (!sidebarSectionsHtml.trim() && !topLevelAddGhost) {
        return '';
      }
      const surfaceAttrs = renderResponsiveSurfaceAttrs('');
      return `<div${surfaceAttrs}>${renderSurfaceHeadingStyles()}<div class="reader-sidebar-surface-body">${sidebarSectionsHtml}${topLevelAddGhost}</div></div>`;
    });
  }

  function renderSidebarHelpBalloon(sections: VisualSection[]): string {
    if (isPdfReaderDocument()) {
      return '';
    }
    if (state.viewerSidebarHelpDismissed) {
      return '';
    }
    const sidebarSections = sections.filter((section) => !section.isGhost && section.location === 'sidebar' && !isViewerHiddenSection(section));
    if (sidebarSections.length === 0) {
      return '';
    }
    return `<div class="viewer-sidebar-help-balloon" role="note" aria-label="Sections in pullout">
      <div class="viewer-sidebar-help-title">Contains</div>
      <ul>
        ${sidebarSections
        .map((section) => `<li title="${deps.escapeAttr(deps.formatSectionTitle(section.title))}">${deps.escapeHtml(deps.formatSectionTitle(section.title))}</li>`)
        .join('')}
      </ul>
    </div>`;
  }

  function renderReaderSection(section: VisualSection, windowOptions?: ReaderRenderTreeWindowOptions): string {
    if (isViewerHiddenSection(section)) {
      return '';
    }
    const viewContext = getActiveReaderViewContext();
    const targetKey = getSectionReaderViewTargetKey(section);
    if (hasReaderViewModifier(viewContext, targetKey, 'hidden')) {
      return '';
    }
    const searchContext = getActiveSearchFilterContext();
    if (!isSectionSearchVisible(searchContext, section)) {
      return '';
    }
    const effectiveId = deps.getSectionId(section);
    const temp = state.tempHighlights.has(effectiveId);
    const modifiers = getReaderViewModifiers(viewContext, targetKey);
    const dimmed = modifiers.has('dimmed') && !state.readerViewActivatedTargets.has(targetKey);
    const searchDimmed = isSectionSearchDeprioritized(searchContext, section);
    const prioritized = isSectionReaderPriority(section, viewContext, targetKey);
    const viewCollapseKey = `reader-view-collapse:${targetKey}`;
    const viewExpanded = state.readerContainerState[viewCollapseKey] ?? !modifiers.has('collapse');
    const authoredOrNavigationExpanded = getReaderSectionExpandedOverride(section, state.readerContainerState) ?? section.expanded;
    const autoExpanded = !modifiers.has('collapse') && !authoredOrNavigationExpanded && shouldAutoExpandAuthoringSection(section);
    const sectionExpanded = modifiers.has('collapse') ? viewExpanded : prioritized || autoExpanded ? true : authoredOrNavigationExpanded;
    const classList = [
      'reader-section',
      section.contained ? '' : 'is-uncontained',
      modifiers.has('collapse')
        ? (sectionExpanded ? '' : 'is-collapsed-preview')
        : (!section.contained || sectionExpanded ? '' : 'is-collapsed-preview'),
      section.highlight || modifiers.has('highlight') ? 'is-highlighted' : '',
      isSectionSearchMatch(searchContext, section) ? 'is-search-match' : '',
      dimmed ? 'is-reader-view-dimmed' : '',
      searchDimmed ? 'is-search-deprioritized' : '',
      temp ? 'is-temp-highlighted' : '',
    ]
      .filter(Boolean)
      .join(' ');

    const contentClass = modifiers.has('collapse') || section.contained
      ? (sectionExpanded ? 'reader-section-content' : 'reader-section-content reader-section-preview')
      : 'reader-section-content';
    const deferExpandedBody = state.readerDeferredSectionBodies?.[section.key] === true;
    const renderCheapPreview = shouldRenderCheapSectionBody(sectionExpanded, deferExpandedBody, searchContext);
    const blocksHtml = renderCheapPreview
      ? renderReaderPreviewBlocks(section, section.blocks)
      : renderReaderSectionChildren(section, windowOptions);
    const childrenHtml = '';
    if (
      !blocksHtml.trim()
      && !childrenHtml.trim()
      && !isSectionSearchMatch(searchContext, section)
      && !(state.currentView === 'ai' && isAiEditorHostSection(section.key))
    ) {
      return '';
    }
    const content = `<div class="${contentClass}">${blocksHtml}${childrenHtml}${renderAiActiveSectionAddAffordance(section)}</div>`;

    const viewCollapseAttrs = `data-reader-action="toggle-view-collapse" data-reader-view-target="${deps.escapeAttr(targetKey)}" data-reader-view-collapse-key="${deps.escapeAttr(viewCollapseKey)}" aria-expanded="${viewExpanded ? 'true' : 'false'}"`;
    const toggleAttrs = modifiers.has('collapse')
      ? (sectionExpanded ? '' : ` ${viewCollapseAttrs}`)
      : section.contained && sectionExpanded
        ? ''
        : section.contained
          ? ` data-reader-action="toggle-expand" data-section-key="${deps.escapeAttr(section.key)}"`
          : '';

    const suppressSectionToggle = state.currentView === 'ai' && state.activeEditorBlock?.sectionKey === section.key;
    const header = !suppressSectionToggle && (section.contained || modifiers.has('collapse'))
      ? `
        <header class="reader-section-head" aria-label="Section controls">
          <div class="reader-head-actions">
            <button type="button" class="tiny toggle-expand-button" ${modifiers.has('collapse')
        ? viewCollapseAttrs
        : `data-reader-action="toggle-expand" data-section-key="${deps.escapeAttr(section.key)}"`} aria-label="${sectionExpanded ? 'Collapse section' : 'Expand section'
      }">${sectionExpanded ? '-' : '+'}</button>
          </div>
        </header>
      `
      : '';
    const sectionStyle = mergeDocumentCss(getDocumentSectionDefaultCss(state.documentMeta), section.css);

    return `
      <section id="${deps.escapeAttr(effectiveId)}" class="${classList}" data-hvy-virtual-section="reader" data-section-key="${deps.escapeAttr(section.key)}" style="${deps.escapeAttr(sectionStyle)}"${renderReaderViewTargetAttrs(targetKey, dimmed)}${toggleAttrs}>
        ${header}
        ${content}
      </section>
    `;
  }

  function shouldRenderCheapSectionBody(sectionExpanded: boolean, deferExpandedBody: boolean, searchContext: SearchFilterContext): boolean {
    return state.currentView === 'viewer' && !searchContext.active && (!sectionExpanded || deferExpandedBody);
  }

  function shouldAutoExpandAuthoringSection(section: VisualSection): boolean {
    if (state.currentView !== 'ai' || !section.contained) {
      return false;
    }
    return section.blocks.some((block) =>
      deps.resolveBaseComponent(block.schema.component) === 'component-list'
      && !hasComponentListItems(block)
    );
  }

  function renderReaderSectionChildren(
    section: VisualSection,
    windowOptions?: ReaderRenderTreeWindowOptions
  ): string {
    const blocks = getVisibleReaderBlocks(section, section.blocks, false);
    const activeResult = state.search.results.find((result) => result.id === state.search.activeResultId);
    const forceNodeKeys = new Set<string>();
    if (activeResult) {
      blocks.forEach((block) => {
        if (block.id === activeResult.blockId || containsReaderBlockId(block, activeResult.blockId)) {
          forceNodeKeys.add(block.id);
        }
      });

    }
    const effectiveWindowOptions = windowOptions ? { ...windowOptions, forceNodeKeys } : undefined;
    const nodes = [
      ...blocks.map(createReaderBlockRenderTreeNode),
    ];
    const entries = readerRenderTreeHeightLedger.plan(
      nodes,
      effectiveWindowOptions,
      READER_BLOCK_TREE_LAYOUT
    );
    const output: string[] = [];
    for (let index = 0; index < entries.length;) {
      const entry = entries[index];
      if (!entry) break;
      if (entry.shouldRender) {
        const renderOptions = section.contained
          ? {
            trimVerticalStartMargin: index === 0,
            trimVerticalEndMargin: index === entries.length - 1,
          }
          : undefined;
        output.push(withReaderRenderTreeWindow(entry, effectiveWindowOptions, () => (
          renderReaderBlock(section, entry.node.item as VisualBlock, renderOptions)
        )));
        index += 1;
        continue;
      }
      const chunk: Array<RenderTreeWindowEntry<ReaderRenderTreeItem>> = [];
      while (index + chunk.length < entries.length && chunk.length < 20) {
        const candidate = entries[index + chunk.length];
        if (!candidate || candidate.node.kind !== 'block' || candidate.shouldRender) break;
        chunk.push(candidate);
      }
      output.push(`<div class="hvy-section-virtual-placeholder" data-hvy-virtual-placeholder="true" data-hvy-virtual-kind="reader-block-range" data-section-key="${deps.escapeAttr(section.key)}" ${renderRenderTreeRangePlaceholderAttrs(chunk, deps.escapeAttr)} aria-hidden="true"></div>`);
      index += Math.max(1, chunk.length);
    }
    return output.join('');
  }

  function containsReaderBlockId(block: VisualBlock, blockId: string | undefined): boolean {
    if (!blockId) return false;
    let found = false;
    visitBlocksInList([block], (candidate) => {
      if (candidate !== block && candidate.id === blockId) found = true;
    });
    return found;
  }

  function renderReaderBlock(section: VisualSection, block: VisualBlock, options: ReaderBlockRenderOptions = {}): string {
    const previous = editingAffordancesSuppressed;
    editingAffordancesSuppressed = previous || options.suppressEditingAffordances === true;
    try {
      return renderReaderBlockContent(section, block, options);
    } finally {
      editingAffordancesSuppressed = previous;
    }
  }

  function renderReaderBlockContent(section: VisualSection, block: VisualBlock, options: ReaderBlockRenderOptions): string {
    if (options.textPlaceholders || options.omitTextPlaceholderNames) {
      const { textPlaceholders, omitTextPlaceholderNames, ...remainingOptions } = options;
      return withTextPlaceholders({ textPlaceholders, omitTextPlaceholderNames }, () => (
        renderReaderBlock(section, block, remainingOptions)
      ));
    }
    if (isViewerHiddenBlock(block)) {
      return '';
    }
    const viewContext = getActiveReaderViewContext();
    const searchContext = getActiveSearchFilterContext();
    const targetKey = getBlockReaderViewTargetKey(block);
    if (hasReaderViewModifier(viewContext, targetKey, 'hidden')) {
      return '';
    }
    if (!isBlockSearchVisible(searchContext, block)) {
      return '';
    }
    const base = deps.resolveBaseComponent(block.schema.component);
    if (base === 'location-marker') {
      return '';
    }
    if (!editingAffordancesSuppressed && !options.suppressAiEditorDelegation && state.currentView === 'ai' && isAiEditorHostBlock(section.key, block.id)) {
      return deps.renderEditorBlock(section.key, block);
    }
    if (!editingAffordancesSuppressed && !options.suppressAiEditorDelegation && state.currentView === 'ai' && shouldRenderAiPassiveEditorAffordance(base, block)) {
      return deps.renderEditorBlock(section.key, block);
    }
    const modifiers = getReaderViewModifiers(viewContext, targetKey);
    const prioritized = isReaderViewPrioritized(viewContext, targetKey);
    const searchDimmed = isBlockSearchDeprioritized(searchContext, block);
    const forceSearchExpanded = searchContext.filtering && searchContext.filterMode === 'hide' && !searchDimmed;
    const searchRevealed = state.searchRevealedAncestors[`${section.key}:${block.id}`] === true;
    const documentExpanded = isExpandableExpandedInline(block);
    const readerExpanded = base === 'expandable' && !options.ignoreReaderSessionState
      ? getReaderExpandableExpanded(section.key, block, forceSearchExpanded ? true : modifiers.has('collapse') ? false : prioritized ? true : documentExpanded)
      : searchRevealed || documentExpanded;
    const blockDomId = getBlockDomId(block);
    const idAttr = blockDomId ? ` id="${deps.escapeAttr(blockDomId)}"` : '';
    const dimmed = modifiers.has('dimmed') && !state.readerViewActivatedTargets.has(targetKey);
    const responsiveClass = getSurfaceResponsiveClass(section.key, block.id);
    const shellCss = base === 'container' ? getContainerShellCss(block.schema.css, state.documentMeta) : block.schema.css;
    const responsiveCss = compileSurfaceResponsiveCss(shellCss, `.${responsiveClass}`, state.documentMeta);
    const blockClass = [
      'reader-block',
      responsiveClass,
      `reader-block-${base}`,
      block.schema.align === 'left' ? '' : `align-${block.schema.align}`,
      `slot-${block.schema.slot}`,
      state.aiEditTarget.sectionKey === section.key && state.aiEditTarget.blockId === block.id ? 'is-ai-target' : '',
      state.contextMenu?.kind === 'ai' && state.contextMenu.sectionKey === section.key && state.contextMenu.blockId === block.id ? 'is-context-menu-target' : '',
      !editingAffordancesSuppressed && state.currentView === 'ai' && base === 'text' && isAiEditablePlaceholderTextBlock(block) ? 'is-ai-editable-placeholder' : '',
      modifiers.has('highlight') ? 'is-highlighted' : '',
      isBlockSearchMatch(searchContext, block) ? 'is-search-match' : '',
      dimmed ? 'is-reader-view-dimmed' : '',
      searchDimmed ? 'is-search-deprioritized' : '',
      blockDomId && state.tempHighlights.has(blockDomId) ? 'is-temp-highlighted' : '',
    ]
      .filter(Boolean)
      .map((part) => deps.escapeAttr(part))
      .join(' ');
    const expandableAttrs = base === 'expandable'
      ? ` data-reader-action="toggle-expandable" aria-expanded="${readerExpanded ? 'true' : 'false'}"`
      : '';
    const anchor = getReaderButtonAnchor(section, block);
    const visibleState = block.schema.visibleScript.trim() ? 'pending' : 'visible';
    // Image CSS styles the rendered <img> itself. Reapplying it to the reader
    // shell creates a second sized, bordered image frame around the image.
    const blockStyle = base === 'image'
      ? ''
      : sanitizeReaderBlockCss(responsiveCss.inlineCss, options);
    const refreshRenderContextAttrs = [
      options.trimVerticalEdgeMargin ? ' data-reader-trim-vertical-edge-margin="true"' : '',
      options.trimVerticalStartMargin ? ' data-reader-trim-vertical-start-margin="true"' : '',
      options.trimVerticalEndMargin ? ' data-reader-trim-vertical-end-margin="true"' : '',
    ].join('');
    const blockDataAttrs = `data-hvy-virtual-item="reader-block" data-hvy-virtual-shape="${deps.escapeAttr(block.schema.component)}" ${visibleState === 'pending' ? 'data-hvy-dynamic-visibility="true" ' : ''}data-visible-state="${deps.escapeAttr(visibleState)}" data-component="${deps.escapeAttr(block.schema.component)}" data-section-key="${deps.escapeAttr(section.key)}" data-block-id="${deps.escapeAttr(block.id)}"${blockDomId ? ` data-component-id="${deps.escapeAttr(blockDomId)}"` : ''}${anchor.attrs}${expandableAttrs}${refreshRenderContextAttrs}`;
    const helpers = { ...deps.getComponentRenderHelpers(), getTextPlaceholders: () => activeTextPlaceholders };
    type BlockShellPresentation = {
      beforeHtml?: string;
      className?: string;
      defaultStyle?: string;
    };
    const renderBlockShell = (body: string, extraAttrs = '', presentation: BlockShellPresentation = {}): string => {
      const query = searchContext.filtering ? '' : searchContext.query;
      const presentedClass = presentation.className ? ` ${deps.escapeAttr(presentation.className)}` : '';
      const presentedStyle = [presentation.defaultStyle ?? '', blockStyle].filter(Boolean).join(' ');
      return `${responsiveCss.responsiveRules ? `<style>${responsiveCss.responsiveRules}</style>` : ''}${presentation.beforeHtml ?? ''}<div${idAttr} class="${blockClass}${anchor.className}${presentedClass}" ${blockDataAttrs}${extraAttrs}${renderReaderViewTargetAttrs(targetKey, dimmed)} style="${deps.escapeAttr(presentedStyle)}">${highlightSearchHtml(body, query, searchContext.caseSensitive)}${anchor.overlay}</div>`;
    };
    const renderMaybeCollapsedBlockShell = (body: string, presentation: BlockShellPresentation = {}): string => {
      if (!modifiers.has('collapse') || base === 'container' || base === 'expandable') {
        return renderBlockShell(body, '', presentation);
      }
      return renderBlockShell(renderReaderViewCollapseWrapper(targetKey, block, body), '', presentation);
    };
    const emptyTargetContent = state.readerNavigationTarget?.sectionKey === section.key
      && state.readerNavigationTarget.blockId === block.id
      ? '<div class="reader-empty-state" role="status">No content to display yet.</div>'
      : '';
    const renderNonEmptyBlockShell = (body: string, presentation: BlockShellPresentation = {}): string =>
      body.trim() || emptyTargetContent ? renderBlockShell(body.trim() ? body : emptyTargetContent, '', presentation) : '';
    const renderNonEmptyMaybeCollapsedBlockShell = (body: string, presentation: BlockShellPresentation = {}): string =>
      body.trim() || emptyTargetContent ? renderMaybeCollapsedBlockShell(body.trim() ? body : emptyTargetContent, presentation) : '';

    if (base === 'plugin') {
      if (block.schema.plugin === SCRIPTING_PLUGIN_ID) {
        if (state.currentView === 'viewer') {
          return renderMaybeCollapsedBlockShell(renderPluginReader(section, block, helpers));
        }
        if (state.currentView === 'ai') {
          if (block.text.trim().length === 0) {
            return renderMaybeCollapsedBlockShell(renderPluginReader(section, block, helpers));
          }
          const codeReader = renderCodeReader(
            section,
            { ...block, schema: { ...block.schema, codeLanguage: 'python' } } as VisualBlock,
            helpers
          );
          return renderMaybeCollapsedBlockShell(`${codeReader}${renderPluginReader(section, block, helpers)}`);
        }
        if (block.text.trim().length === 0) {
          return renderMaybeCollapsedBlockShell('<div class="plugin-placeholder">Empty script...</div>');
        }
        return renderMaybeCollapsedBlockShell(renderCodeReader(section, { ...block, schema: { ...block.schema, codeLanguage: 'python' } } as VisualBlock, helpers));
      }
      return renderMaybeCollapsedBlockShell(renderPluginReader(section, block, helpers));
    }
    if (base === 'encrypted') {
      if (block.schema.encryptedBlock) {
        return renderReaderBlock(section, block.schema.encryptedBlock, options);
      }
      return '';
    }
    if (base === 'button') {
      return renderMaybeCollapsedBlockShell(renderButtonReader(section, block, helpers));
    }
    if (base === 'container') {
      const readerBlock = modifiers.has('collapse')
        ? { ...block, schema: { ...block.schema, containerExpanded: false } } as VisualBlock
        : forceSearchExpanded
          ? { ...block, schema: { ...block.schema, containerExpanded: true } } as VisualBlock
          : prioritized
            ? { ...block, schema: { ...block.schema, containerExpanded: true } } as VisualBlock
            : block;
      const body = renderContainerReader(section, readerBlock, helpers);
      if (!body.trim()) {
        return '';
      }
      const containerKey = `${section.key}:${block.id}`;
      const expanded = options.ignoreReaderSessionState
        ? state.searchRevealedAncestors[containerKey] === true || readerBlock.schema.containerExpanded
        : helpers.getReaderContainerExpanded(containerKey, readerBlock.schema.containerExpanded);
      const containerToggleAttrs = hasContainerBorderCss(readerBlock.schema.css) && !expanded
        ? ` data-reader-action="toggle-container" data-container-key="${deps.escapeAttr(containerKey)}" aria-expanded="false"`
        : '';
      return renderBlockShell(body, containerToggleAttrs);
    }
    if (base === 'component-list') {
      const listHtml = renderComponentListReader(section, block, helpers);
      const addAffordance = editingAffordancesSuppressed ? '' : renderAiActiveComponentListAddAffordance(section, block);
      return renderNonEmptyMaybeCollapsedBlockShell(`${listHtml}${addAffordance}`);
    }
    if (base === 'grid') {
      deps.ensureGridItems(block.schema);
      const layout = buildGridReaderLayout(section, block, helpers);
      return layout
        ? renderNonEmptyMaybeCollapsedBlockShell(layout.body, {
            beforeHtml: layout.beforeHtml,
            className: layout.className,
            defaultStyle: layout.defaultStyle,
          })
        : '';
    }
    if (base === 'expandable') {
      deps.ensureExpandableBlocks(block);
      const readerBlock = {
        ...block,
        schema: {
          ...block.schema,
          expandableExpanded: readerExpanded,
          expandableAlwaysShowStub: forceSearchExpanded ? true : block.schema.expandableAlwaysShowStub,
        },
      } as VisualBlock;
      return renderNonEmptyBlockShell(renderExpandableReader(section, readerBlock, helpers));
    }
    if (base === 'table') {
      if (!areTablesEnabled()) {
        return renderMaybeCollapsedBlockShell('<div class="plugin-placeholder">Table rendering is disabled in this reference implementation.</div>');
      }
      return renderMaybeCollapsedBlockShell(renderTableReader(section, block, helpers));
    }
    if (base === 'xref-card') {
      return renderMaybeCollapsedBlockShell(renderXrefCardReader(section, block, helpers));
    }
    if (base === 'image') {
      return renderMaybeCollapsedBlockShell(renderImageReader(section, block, helpers));
    }
    if (base === 'carousel') {
      return renderMaybeCollapsedBlockShell(renderCarouselReader(section, block, helpers));
    }
    return renderMaybeCollapsedBlockShell(renderTextReader(section, block, helpers));
  }

  function sanitizeReaderBlockCss(css: string, options: ReaderBlockRenderOptions): string {
    const sanitized = sanitizeInlineCss(css);
    const trimStart = options.trimVerticalEdgeMargin || options.trimVerticalStartMargin;
    const trimEnd = options.trimVerticalEdgeMargin || options.trimVerticalEndMargin;
    if (!trimStart && !trimEnd) {
      return sanitized;
    }
    const separator = sanitized.trim().endsWith(';') || !sanitized.trim() ? '' : ';';
    return `${sanitized}${separator}${trimStart ? ' margin-top: 0;' : ''}${trimEnd ? ' margin-bottom: 0;' : ''}`;
  }

  function isAiEditorHostBlock(sectionKey: string, blockId: string): boolean {
    const host = state.aiEditorHostBlock ?? state.activeEditorBlock ?? null;
    return host?.sectionKey === sectionKey && host.blockId === blockId;
  }

  function isAiEditorHostSection(sectionKey: string): boolean {
    return state.aiEditorHostSectionKey === sectionKey;
  }

  function renderAiActiveSectionAddAffordance(section: VisualSection): string {
    if (state.currentView !== 'ai' || section.lock || !isAiEditorHostSection(section.key)) {
      return '';
    }
    return `<div class="ghost-section-card add-ghost compact-add-component-ghost">
      ${renderAddComponentPicker({
      id: `ai-section:${section.key}`,
      action: 'add-block',
      sectionKey: section.key,
      label: 'Section component type',
    }, {
      escapeAttr: deps.escapeAttr,
      escapeHtml: deps.escapeHtml,
      getComponentDefs: () => getComponentDefsFromMeta(state.documentMeta),
    })}
    </div>`;
  }

  function renderAiActiveComponentListAddAffordance(section: VisualSection, block: VisualBlock): string {
    if (
      state.currentView !== 'ai' ||
      block.schema.lock ||
      !hasComponentListItems(block)
    ) {
      return '';
    }
    return `<div class="ghost-section-card add-ghost component-list-add-ghost" data-action="add-component-list-item" data-section-key="${deps.escapeAttr(
      section.key
    )}" data-block-id="${deps.escapeAttr(block.id)}">
      <div class="ghost-plus-small">${plusIcon()}</div>
      <div class="ghost-label">${deps.escapeHtml(getComponentListAddLabel(block))}</div>
    </div>`;
  }

  function shouldRenderAiPassiveEditorAffordance(base: string, block: VisualBlock): boolean {
    if (base === 'text') {
      return block.text.trim().length === 0;
    }
    if (base === 'component-list') {
      if (!Array.isArray(block.schema.componentListBlocks)) {
        block.schema.componentListBlocks = [];
      }
      return !hasComponentListItems(block);
    }
    if (base === 'image') {
      return block.schema.imageFile.trim().length === 0;
    }
    return false;
  }

  function renderReaderBlocks(section: VisualSection, blocks: VisualBlock[], placeholderOptions: TextPlaceholderContextOptions = {}): string {
    if (placeholderOptions.textPlaceholders || placeholderOptions.omitTextPlaceholderNames) {
      return withTextPlaceholders(placeholderOptions, () => renderReaderBlocks(section, blocks));
    }
    const visibleBlocks = getVisibleReaderBlocks(section, blocks, false);
    const inheritedWindowOptions = activeReaderRenderTreeWindowOptions ? {
      ...activeReaderRenderTreeWindowOptions,
      layoutOffsetTop: (activeReaderRenderTreeWindowOptions.layoutOffsetTop ?? 0) + 64,
    } : undefined;
    const activeResultBlockId = state.search.results.find((result) => result.id === state.search.activeResultId)?.blockId;
    const forceNodeKeys = new Set(visibleBlocks
      .filter((block) => block.id === activeResultBlockId || containsReaderBlockId(block, activeResultBlockId))
      .map((block) => block.id));
    const effectiveWindowOptions = inheritedWindowOptions
      ? { ...inheritedWindowOptions, forceNodeKeys }
      : inheritedWindowOptions;
    return renderReaderBlockPlan(
      section,
      readerRenderTreeHeightLedger.plan(
        visibleBlocks.map(createReaderBlockRenderTreeNode),
        effectiveWindowOptions,
        READER_BLOCK_TREE_LAYOUT
      ),
      effectiveWindowOptions
    );
  }

  function getVisibleReaderBlocks(
    section: VisualSection,
    blocks: VisualBlock[],
    listOrdering: boolean
  ): VisualBlock[] {
    const viewContext = getActiveReaderViewContext();
    const searchContext = getActiveSearchFilterContext();
    return (listOrdering ? orderReaderListBlocks(blocks) : orderReaderBlocks(blocks)).filter((block) => (
      !isAnchoredReaderButton(section, block)
      && !isViewerHiddenBlock(block)
      && !hasReaderViewModifier(viewContext, getBlockReaderViewTargetKey(block), 'hidden')
      && isBlockSearchVisible(searchContext, block)
    ));
  }

  function renderReaderBlockPlan(
    section: VisualSection,
    entries: Array<RenderTreeWindowEntry<ReaderRenderTreeItem>>,
    windowOptions?: ReaderRenderTreeWindowOptions
  ): string {
    const output: string[] = [];
    for (let index = 0; index < entries.length;) {
      const entry = entries[index];
      if (!entry) break;
      if (entry.shouldRender) {
        output.push(withReaderRenderTreeWindow(entry, windowOptions, () => renderReaderBlock(section, entry.node.item as VisualBlock)));
        index += 1;
        continue;
      }
      const chunk: Array<RenderTreeWindowEntry<ReaderRenderTreeItem>> = [];
      while (index + chunk.length < entries.length && chunk.length < 20) {
        const candidate = entries[index + chunk.length];
        if (!candidate || candidate.shouldRender) break;
        chunk.push(candidate);
      }
      if (chunk.length === 0) {
        index += 1;
        continue;
      }
      output.push(`<div class="hvy-section-virtual-placeholder" data-hvy-virtual-placeholder="true" data-hvy-virtual-kind="reader-block-range" data-section-key="${deps.escapeAttr(section.key)}" ${renderRenderTreeRangePlaceholderAttrs(chunk, deps.escapeAttr)} aria-hidden="true"></div>`);
      index += chunk.length;
    }
    return output.join('');
  }

  function withReaderRenderTreeWindow(
    entry: RenderTreeWindowEntry<ReaderRenderTreeItem>,
    windowOptions: ReaderRenderTreeWindowOptions | undefined,
    render: () => string
  ): string {
    const previous = activeReaderRenderTreeWindowOptions;
    activeReaderRenderTreeWindowOptions = createChildRenderTreeWindowOptions(windowOptions, entry.offsetTop) ?? null;
    try {
      return render();
    } finally {
      activeReaderRenderTreeWindowOptions = previous;
    }
  }

  function renderReaderPreviewBlocks(section: VisualSection, blocks: VisualBlock[]): string {
    const previewBlocks = orderReaderBlocks(blocks)
      .filter((block) => !isAnchoredReaderButton(section, block))
      .slice(0, 3)
    return previewBlocks
      .map((block, index) => renderReaderBlock(section, block, section.contained
        ? {
          trimVerticalStartMargin: index === 0,
          trimVerticalEndMargin: index === previewBlocks.length - 1,
        }
        : undefined))
      .join('');
  }

  function renderReaderListBlocks(section: VisualSection, blocks: VisualBlock[]): string {
    const visibleBlocks = getVisibleReaderBlocks(section, blocks, true);
    const inheritedWindowOptions = activeReaderRenderTreeWindowOptions ? {
      ...activeReaderRenderTreeWindowOptions,
      layoutOffsetTop: (activeReaderRenderTreeWindowOptions.layoutOffsetTop ?? 0) + 64,
    } : undefined;
    return renderReaderBlockPlan(
      section,
      readerRenderTreeHeightLedger.plan(
        visibleBlocks.map(createReaderBlockRenderTreeNode),
        inheritedWindowOptions,
        READER_BLOCK_TREE_LAYOUT
      ),
      inheritedWindowOptions
    );
  }

  function renderReaderGridBlocks(
    section: VisualSection,
    blocks: VisualBlock[],
    columns: number,
    renderOptions?: ReaderBlockRenderOptions
  ): Array<{ block: VisualBlock; html: string }> {
    const visibleBlocks = getVisibleReaderBlocks(section, blocks, false);
    const activeResultBlockId = state.search.results.find((result) => result.id === state.search.activeResultId)?.blockId;
    const nestedWindowOptions = activeReaderRenderTreeWindowOptions ? {
      ...activeReaderRenderTreeWindowOptions,
      layoutOffsetTop: (activeReaderRenderTreeWindowOptions.layoutOffsetTop ?? 0) + 64,
      layoutColumns: columns,
      ...(activeResultBlockId ? { forceNodeKeys: new Set([activeResultBlockId]) } : {}),
    } : undefined;
    return readerRenderTreeHeightLedger.plan(
      visibleBlocks.map(createReaderBlockRenderTreeNode),
      nestedWindowOptions,
      READER_BLOCK_TREE_LAYOUT
    ).map((entry) => ({
      block: entry.node.item as VisualBlock,
      html: entry.shouldRender
        ? withReaderRenderTreeWindow(entry, nestedWindowOptions, () => renderReaderBlock(section, entry.node.item as VisualBlock, renderOptions))
        : `<div class="hvy-section-virtual-placeholder" data-hvy-virtual-placeholder="true" data-hvy-virtual-kind="reader-block" data-section-key="${deps.escapeAttr(section.key)}" data-block-id="${deps.escapeAttr((entry.node.item as VisualBlock).id)}"${renderOptions?.trimVerticalEdgeMargin ? ' data-reader-trim-vertical-edge-margin="true"' : ''} style="min-height: ${Math.ceil(entry.estimatedHeight)}px;" aria-hidden="true"></div>`,
    }));
  }

  function orderReaderSections(sections: VisualSection[]): VisualSection[] {
    const viewContext = getActiveReaderViewContext();
    const ordered = orderReaderViewTargets(
      sections,
      viewContext,
      getSectionReaderViewTargetKey,
      state.readerViewActivatedTargets
    );
    return orderSearchFilteredSections(ordered, getActiveSearchFilterContext(), {
      isPriority: (section) => isSectionReaderPriority(section, viewContext, getSectionReaderViewTargetKey(section)),
    });
  }

  function isSectionReaderPriority(section: VisualSection, viewContext: ReaderViewContext, targetKey: ReaderViewTargetKey): boolean {
    return section.priority === true || isReaderViewPrioritized(viewContext, targetKey);
  }

  function orderReaderBlocks(blocks: VisualBlock[]): VisualBlock[] {
    return orderReaderViewTargets(
      blocks,
      getActiveReaderViewContext(),
      getBlockReaderViewTargetKey,
      state.readerViewActivatedTargets,
      { prioritize: false }
    ).filter((block) => isBlockSearchVisible(getActiveSearchFilterContext(), block));
  }

  function orderReaderListBlocks(blocks: VisualBlock[]): VisualBlock[] {
    return orderReaderViewTargets(
      blocks,
      getActiveReaderViewContext(),
      getBlockReaderViewTargetKey,
      state.readerViewActivatedTargets,
      { prioritize: true }
    ).filter((block) =>
      isBlockSearchVisible(getActiveSearchFilterContext(), block)
    );
  }

  function isViewerHiddenSection(section: VisualSection): boolean {
    if (state.currentView === 'viewer') {
      return section.editorOnly || isSectionHiddenByTemplateMarker(section);
    }
    return state.currentView === 'ai' && !state.showAdvancedEditor && isAdvancedOnlySection(section, state.documentMeta);
  }

  function isViewerHiddenBlock(block: VisualBlock): boolean {
    if (state.currentView === 'viewer'
      && (block.schema.editorOnly || isBlockHiddenByTemplateMarker(block) || isHostHiddenPluginBlock(block, state.documentMeta))) {
      return true;
    }
    return state.currentView === 'ai' && !state.showAdvancedEditor && isAdvancedComponentBlock(block, state.documentMeta);
  }

  function isAnchoredReaderButton(section: VisualSection | null, block: VisualBlock): boolean {
    if (!section || state.currentView !== 'ai' || deps.resolveBaseComponent(block.schema.component) !== 'button') {
      return false;
    }
    const targetId = block.schema.buttonPositionTargetId.trim();
    return !!targetId && section.blocks.some((candidate) => candidate !== block && candidate.schema.id.trim() === targetId);
  }

  function getReaderButtonAnchor(section: VisualSection, block: VisualBlock): { className: string; attrs: string; overlay: string } {
    if (editingAffordancesSuppressed || state.currentView !== 'ai') {
      return { className: '', attrs: '', overlay: '' };
    }
    const componentId = block.schema.id.trim();
    const buttons = componentId
      ? section.blocks.filter((candidate) =>
        deps.resolveBaseComponent(candidate.schema.component) === 'button'
        && candidate.schema.buttonPositionTargetId.trim() === componentId
      )
      : [];
    if (buttons.length === 0) {
      return { className: '', attrs: '', overlay: '' };
    }
    const helpers = deps.getComponentRenderHelpers();
    return {
      className: ' hvy-button-position-anchor',
      attrs: ' data-hvy-button-anchor="true"',
      overlay: `<div class="hvy-button-overlay-layer">${buttons.map((button) => renderButtonReader(section, button, helpers)).join('')}</div>`,
    };
  }

  function isReaderViewPrioritizedBlock(block: VisualBlock): boolean {
    return isReaderViewPrioritized(getActiveReaderViewContext(), getBlockReaderViewTargetKey(block));
  }

  function renderReaderViewTargetAttrs(targetKey: ReaderViewTargetKey, dimmed: boolean): string {
    return ` data-reader-view-target="${deps.escapeAttr(targetKey)}"${dimmed ? ' data-reader-view-dimmed="true"' : ''}`;
  }

  function renderReaderViewCollapseWrapper(targetKey: ReaderViewTargetKey, block: VisualBlock, body: string): string {
    const key = `reader-view-collapse:${targetKey}`;
    const expanded = state.readerContainerState[key] ?? false;
    const className = `reader-container reader-view-collapse-wrapper is-collapsible ${expanded ? 'is-expanded' : 'is-collapsed-preview'}`;
    const title = block.schema.id.trim() || block.schema.xrefTitle.trim() || block.schema.containerTitle.trim() || block.schema.component;
    const attrs = `data-reader-action="toggle-view-collapse" data-reader-view-target="${deps.escapeAttr(targetKey)}" data-reader-view-collapse-key="${deps.escapeAttr(key)}" aria-expanded="${expanded ? 'true' : 'false'}"`;
    return `<div class="${deps.escapeAttr(className)}" style="--hvy-container-preview-rem: 5rem;">
      <header class="reader-container-head">
        <div class="reader-container-title">${deps.escapeHtml(title)}</div>
        <div class="reader-container-actions">
          <button type="button" class="tiny toggle-expand-button reader-container-toggle" ${attrs} aria-label="${expanded ? 'Collapse component' : 'Expand component'}">${expanded ? '-' : '+'}</button>
        </div>
      </header>
      <div class="reader-container-body" ${expanded ? '' : attrs}>${body}</div>
    </div>`;
  }

  function getBlockDomId(block: VisualBlock): string {
    return block.schema.id.trim();
  }

  function renderExpandableModals(): string {
    const helpers = deps.getComponentRenderHelpers();
    return state.readerExpandableModals.map(({ sectionKey, blockId }) => {
      const section = deps.findSectionByKey(state.documentSections, sectionKey);
      const block = deps.findBlockByIds(sectionKey, blockId);
      if (!section || !block) {
        return '';
      }
      deps.ensureExpandableBlocks(block);
      return renderExpandableModal(section, block, helpers);
    }).join('');
  }

  function getReaderExpandableExpanded(sectionKey: string, block: VisualBlock, fallback = block.schema.expandableExpanded): boolean {
    const key = `${sectionKey}:${block.id}`;
    return state.readerExpandableState[key] ?? fallback;
  }

  function renderThemeEditor(options: { advanced?: boolean; includePalettePicker?: boolean; includeModalActions?: boolean } = {}): string {
    const includePalettePicker = options.includePalettePicker ?? true;
    const includeModalActions = options.includeModalActions ?? true;
    const theme = state.theme;
    const overrideNames = new Set(Object.keys(theme.colors));
    const helpers = deps.getComponentRenderHelpers();
    const previewSection: VisualSection = {
      key: 'theme-preview-section',
      customId: '',
      contained: true,
      editorOnly: false,
      lock: true,
      idEditorOpen: false,
      isGhost: false,
      title: 'Theme Preview',

      expanded: true,
      highlight: false,
      css: '',
      tags: '',
      description: '',
      location: 'main',
      blocks: [],
    };
    const makePreviewBlock = (id: string, component: string, text: string, schema: Partial<BlockSchema> = {}): VisualBlock => ({
      id,
      text,
      schema: {
        ...defaultBlockSchema(component),
        id,
        ...schema,
      },
      schemaMode: false,
    });
    const previewTextBlock = makePreviewBlock('theme-preview-text', 'text', 'Paragraph with *alternate text*, ~~strikethrough~~, and a fill-in.');
    const previewButtonBlock = makePreviewBlock('theme-preview-button', 'button', '', { buttonLabel: 'Generate' });
    const previewFillInBlock = makePreviewBlock('theme-preview-fill-in', 'text', 'The answer is [____].', { fillIn: true });
    const previewXrefTarget = state.documentSections[0] ? `#${deps.getSectionId(state.documentSections[0])}` : '#';
    const previewXrefBlock = makePreviewBlock('theme-preview-xref', 'xref-card', '', {
      xrefTitle: 'TypeScript',
      xrefDetail: 'Primary language',
      xrefTarget: previewXrefTarget,
    });
    const previewInvalidXrefBlock = makePreviewBlock('theme-preview-xref-invalid', 'xref-card', '', {
      xrefTitle: 'Missing target',
      xrefDetail: 'Invalid reference',
      xrefTarget: '#missing-theme-preview-target',
    });
    const previewTableBlock = makePreviewBlock('theme-preview-table', 'table', '', {
      tableColumns: ['Name', 'Role'],
      tableShowHeader: true,
      tableRows: [{ cells: ['Ada', 'Engineer'] }, { cells: ['Grace', 'Compiler'] }],
    });
    const previewCodeBlock = makePreviewBlock('theme-preview-code', 'code', 'const value = "HVY";', { codeLanguage: 'ts' });
    const previewContainerBlock = makePreviewBlock('theme-preview-container', 'container', '', {
      css: 'margin: 0.5rem 0; border: 1px solid var(--hvy-border);',
      containerTitle: 'Container',
      containerExpanded: false,
      containerCollapsedPreviewRem: 3,
      containerBlocks: [previewTextBlock],
    });
    const previewComponentListBlock = makePreviewBlock('theme-preview-component-list', 'component-list', '', {
      componentListComponent: 'text',
      componentListBlocks: [
        makePreviewBlock('theme-preview-list-one', 'text', 'First grouped item', { sortKeys: { order: 1 }, groupKeys: { type: 'Examples' } }),
        makePreviewBlock('theme-preview-list-two', 'text', 'Second grouped item', { sortKeys: { order: 2 }, groupKeys: { type: 'Examples' } }),
      ],
      componentListDefaultSortKey: 'order',
      componentListDefaultGroupKey: 'type',
      componentListGroupCollapsedPreviewRem: 5,
    });
    const addPreviewAttrs = (html: string, attrs: Record<string, string>): string => {
      const extraClass = attrs.class;
      const restAttrs = Object.entries(attrs)
        .filter(([name]) => name !== 'class')
        .map(([name, value]) => `${name}="${deps.escapeAttr(value)}"`)
        .join(' ');
      return html.replace(/<([a-z][\w:-]*)([^>]*)>/i, (_match, tagName: string, rawAttrs: string) => {
        const attrsWithClass = extraClass
          ? /\sclass="/i.test(rawAttrs)
            ? rawAttrs.replace(/\sclass="([^"]*)"/i, (_classMatch, classValue: string) => ` class="${deps.escapeAttr(`${classValue} ${extraClass}`.trim())}"`)
            : ` class="${deps.escapeAttr(extraClass)}"${rawAttrs}`
          : rawAttrs;
        const joiner = restAttrs ? ' ' : '';
        return `<${tagName}${attrsWithClass}${joiner}${restAttrs}>`;
      });
    };
    const renderDemoSurface = (html: string, stateName: string, filter: string, className = '') => addPreviewAttrs(html, {
      class: `theme-demo-target ${className}`.trim(),
      'data-theme-demo-state': stateName,
      'data-action': 'theme-filter-to-colors',
      'data-theme-filter': filter,
    });
    const renderDemoWrapper = (html: string, stateName: string, filter: string, className = '') => `
      <div
        class="theme-demo-target ${deps.escapeAttr(className)}"
        data-theme-demo-state="${deps.escapeAttr(stateName)}"
        data-action="theme-filter-to-colors"
        data-theme-filter="${deps.escapeAttr(filter)}"
      >${html}</div>`;
    const containerPreview = renderDemoSurface(
      renderContainerReader(previewSection, previewContainerBlock, helpers),
      'collapsed',
      '--hvy-surface --hvy-surface-alt --hvy-text-alt'
    );
    const componentListPreview = renderDemoWrapper(
      renderComponentListReader(previewSection, previewComponentListBlock, helpers),
      'controls',
      '--hvy-surface-alt --hvy-border-input --hvy-shadow --hvy-text-muted',
      'theme-demo-component-list'
    );
    const componentListHoverPreview = componentListPreview
      .replace('data-theme-demo-state="controls"', 'data-theme-demo-state="hover"')
      .replace('--hvy-surface-alt --hvy-border-input --hvy-shadow --hvy-text-muted', '--hvy-xref-card-hover-bg --hvy-border-alt --hvy-text');
    const ghostInputPreview = renderDemoWrapper(
      '<div class="theme-demo-ghost-input">Add component</div>',
      'ghost',
      '--hvy-surface-alt --hvy-ghost-border --hvy-text-muted',
      'theme-demo-ghost-input-wrap'
    );
    const textPreview = renderDemoSurface(
      renderTextReader(previewSection, previewTextBlock, helpers),
      'rest',
      '--hvy-text --hvy-text-alt --hvy-text-muted --hvy-strikethrough-color',
      'theme-demo-rich-text'
    );
    const buttonRestPreview = renderDemoWrapper(
      renderButtonReader(previewSection, previewButtonBlock, helpers),
      'rest',
      '--hvy-button-bg --hvy-button-text --hvy-border-alt',
      'theme-demo-button-stack'
    );
    const buttonHoverPreview = renderDemoWrapper(
      renderButtonReader(previewSection, previewButtonBlock, helpers),
      'hover',
      '--hvy-button-hover-bg --hvy-button-hover-text --hvy-focus --hvy-shadow-md',
      'theme-demo-button-stack'
    );
    const buttonDisabledPreview = renderDemoWrapper(
      '<button type="button" class="secondary" disabled>Disabled</button>',
      'disabled',
      '--hvy-button-disabled-bg --hvy-button-disabled-text',
      'theme-demo-button-stack'
    );
    const fillInPreview = renderDemoSurface(
      renderTextReader(previewSection, previewFillInBlock, helpers),
      'fill-in',
      '--hvy-text --hvy-text-muted --hvy-focus-ring'
    );
    const xrefPreview = renderDemoSurface(
      renderXrefCardReader(previewSection, previewXrefBlock, helpers),
      'rest',
      '--hvy-xref-card-bg --hvy-border --hvy-text --hvy-text-alt --hvy-shadow'
    );
    const xrefHoverPreview = renderDemoSurface(
      renderXrefCardReader(previewSection, previewXrefBlock, helpers),
      'hover',
      '--hvy-xref-card-hover-bg --hvy-focus --hvy-shadow-md'
    );
    const xrefInvalidPreview = renderDemoSurface(
      renderXrefCardReader(previewSection, previewInvalidXrefBlock, helpers),
      'invalid',
      '--hvy-xref-card-bg --hvy-border-alt --hvy-text-muted'
    );
    resetReaderTableStripeSequence();
    const tablePreview = renderDemoSurface(
      renderTableReader(previewSection, previewTableBlock, helpers),
      'header',
      '--hvy-table-header --hvy-table-row-bg-1 --hvy-table-row-bg-2 --hvy-border-input --hvy-text'
    );
    const tableRowOnePreview = tablePreview.replace('data-theme-demo-state="header"', 'data-theme-demo-state="row-1"');
    const tableRowTwoPreview = tablePreview.replace('data-theme-demo-state="header"', 'data-theme-demo-state="row-2"');
    const codePreview = renderDemoSurface(
      renderCodeReader(previewSection, previewCodeBlock, helpers),
      'block',
      '--hvy-code-bg --hvy-code-text --hvy-code-muted --hvy-code-string --hvy-code-builtin --hvy-code-keyword --hvy-code-function --hvy-code-number --hvy-border-input'
    );
    const codeSyntaxPreview = codePreview.replace('data-theme-demo-state="block"', 'data-theme-demo-state="syntax"');
    const previewItems: Array<{
      id: string;
      label: string;
      detail: string;
      className: string;
      variables: string[];
      states: Array<{ id: string; label: string; variables: string[] }>;
      html: string;
    }> = [
        {
          id: 'container',
          label: 'Container',
          detail: 'Reader container shell, title, collapsed preview',
          className: 'theme-preview-container-card',
          variables: ['--hvy-surface', '--hvy-surface-alt', '--hvy-surface-tint', '--hvy-border', '--hvy-text', '--hvy-text-alt', '--hvy-focus-ring', '--hvy-focus-glow'],
          states: [
            { id: 'collapsed', label: 'Collapsed', variables: ['--hvy-surface', '--hvy-surface-alt', '--hvy-text-alt'] },
            { id: 'target', label: 'Target', variables: ['--hvy-surface', '--hvy-surface-tint', '--hvy-focus-ring', '--hvy-focus-glow'] },
          ],
          html: containerPreview,
        },
        {
          id: 'component-list',
          label: 'Component List',
          detail: 'Reader controls, hover state, and editor ghost input',
          className: 'theme-preview-component-list-card',
          variables: ['--hvy-surface', '--hvy-surface-alt', '--hvy-border-input', '--hvy-border-alt', '--hvy-ghost-border', '--hvy-text', '--hvy-text-muted', '--hvy-xref-card-hover-bg', '--hvy-shadow'],
          states: [
            { id: 'controls', label: 'Controls', variables: ['--hvy-surface-alt', '--hvy-border-input', '--hvy-shadow', '--hvy-text-muted'] },
            { id: 'hover', label: 'Hover', variables: ['--hvy-xref-card-hover-bg', '--hvy-border-alt', '--hvy-text'] },
            { id: 'ghost', label: 'Ghost', variables: ['--hvy-surface-alt', '--hvy-ghost-border', '--hvy-text-muted'] },
          ],
          html: `${componentListPreview}${componentListHoverPreview}${ghostInputPreview}`,
        },
        {
          id: 'button',
          label: 'Button',
          detail: 'Primary button rest, hover, and disabled states',
          className: 'theme-preview-button-card',
          variables: ['--hvy-button-bg', '--hvy-button-text', '--hvy-button-hover-bg', '--hvy-button-hover-text', '--hvy-button-disabled-bg', '--hvy-button-disabled-text', '--hvy-border-alt', '--hvy-focus', '--hvy-shadow-md'],
          states: [
            { id: 'rest', label: 'Rest', variables: ['--hvy-button-bg', '--hvy-button-text', '--hvy-border-alt'] },
            { id: 'hover', label: 'Hover', variables: ['--hvy-button-hover-bg', '--hvy-button-hover-text', '--hvy-focus', '--hvy-shadow-md'] },
            { id: 'disabled', label: 'Disabled', variables: ['--hvy-button-disabled-bg', '--hvy-button-disabled-text'] },
          ],
          html: `${buttonRestPreview}${buttonHoverPreview}${buttonDisabledPreview}`,
        },
        {
          id: 'text',
          label: 'Text',
          detail: 'Rich text, fill-ins, quotes, and AI target state',
          className: 'theme-preview-text-card',
          variables: ['--hvy-strikethrough-color', '--hvy-text', '--hvy-text-alt', '--hvy-text-muted', '--hvy-surface', '--hvy-surface-alt', '--hvy-surface-tint', '--hvy-border-alt', '--hvy-focus-ring', '--hvy-focus-glow'],
          states: [
            { id: 'rest', label: 'Rest', variables: ['--hvy-text', '--hvy-text-alt', '--hvy-text-muted', '--hvy-strikethrough-color'] },
            { id: 'fill-in', label: 'Fill-in', variables: ['--hvy-text', '--hvy-text-muted', '--hvy-focus-ring'] },
            { id: 'target', label: 'Target', variables: ['--hvy-surface', '--hvy-surface-tint', '--hvy-focus-ring', '--hvy-focus-glow'] },
          ],
          html: `<div class="theme-demo-text">
          ${textPreview}
          ${fillInPreview}
          <button type="button" class="theme-demo-target theme-demo-ai-target" data-theme-demo-state="target" data-action="theme-filter-to-colors" data-theme-filter="--hvy-surface --hvy-surface-tint --hvy-focus-ring --hvy-focus-glow" title="Filter to highlighted text target colors">AI target</button>
        </div>`,
        },
        {
          id: 'xref',
          label: 'Xref Card',
          detail: 'Reference card rest, invalid, and hover colors',
          className: 'theme-preview-xref-card',
          variables: ['--hvy-xref-card-bg', '--hvy-xref-card-hover-bg', '--hvy-border', '--hvy-border-alt', '--hvy-focus', '--hvy-text', '--hvy-text-alt', '--hvy-text-muted', '--hvy-shadow', '--hvy-shadow-md'],
          states: [
            { id: 'rest', label: 'Rest', variables: ['--hvy-xref-card-bg', '--hvy-border', '--hvy-text', '--hvy-text-alt', '--hvy-shadow'] },
            { id: 'hover', label: 'Hover', variables: ['--hvy-xref-card-hover-bg', '--hvy-focus', '--hvy-shadow-md'] },
            { id: 'invalid', label: 'Invalid', variables: ['--hvy-xref-card-bg', '--hvy-border-alt', '--hvy-text-muted'] },
          ],
          html: `<div class="theme-demo-xref-stack">${xrefPreview}${xrefHoverPreview}${xrefInvalidPreview}</div>`,
        },
        {
          id: 'highlights',
          label: 'Highlights',
          detail: 'Search result and xref jump states',
          className: 'theme-preview-highlight-card',
          variables: ['--hvy-highlight-1', '--hvy-highlight-2', '--hvy-button-bg', '--hvy-surface'],
          states: [
            { id: 'search', label: 'Search Border', variables: ['--hvy-highlight-2'] },
            { id: 'active', label: 'Active', variables: ['--hvy-highlight-2'] },
            { id: 'jump', label: 'Xref Jump', variables: ['--hvy-button-bg', '--hvy-surface'] },
          ],
          html: `<div class="theme-demo-highlight">
          <button type="button" class="theme-demo-target" data-theme-demo-state="search" data-action="theme-filter-to-colors" data-theme-filter="--hvy-highlight-2" title="Filter to search match border color">Matched result</button>
          <button type="button" class="theme-demo-target theme-demo-highlight-active" data-theme-demo-state="active" data-action="theme-filter-to-colors" data-theme-filter="--hvy-highlight-2" title="Filter to active search result colors">active result</button>
          <button type="button" class="theme-demo-target theme-demo-highlight-jump" data-theme-demo-state="jump" data-action="theme-filter-to-colors" data-theme-filter="--hvy-button-bg --hvy-surface" title="Filter to xref jump flash colors">xref jump</button>
        </div>`,
        },
        {
          id: 'table',
          label: 'Table',
          detail: 'Header and alternating rows',
          className: 'theme-preview-table-card',
          variables: ['--hvy-table-header', '--hvy-table-row-bg-1', '--hvy-table-row-bg-2', '--hvy-border-input', '--hvy-text'],
          states: [
            { id: 'header', label: 'Header', variables: ['--hvy-table-header', '--hvy-text', '--hvy-border-input'] },
            { id: 'row-1', label: 'Row 1', variables: ['--hvy-table-row-bg-1', '--hvy-text', '--hvy-border-input'] },
            { id: 'row-2', label: 'Row 2', variables: ['--hvy-table-row-bg-2', '--hvy-text', '--hvy-border-input'] },
          ],
          html: `<div class="theme-demo-table-stack">${tablePreview}${tableRowOnePreview}${tableRowTwoPreview}</div>`,
        },
        {
          id: 'diagnostics',
          label: 'Diagnostics',
          detail: 'Reader warnings and raw editor errors',
          className: 'theme-preview-diagnostics-card',
          variables: ['--hvy-warning-bg', '--hvy-warning-border', '--hvy-warning-text', '--hvy-danger', '--hvy-surface', '--hvy-border', '--hvy-text-alt'],
          states: [
            { id: 'warning', label: 'Warning', variables: ['--hvy-warning-bg', '--hvy-warning-border', '--hvy-warning-text'] },
            { id: 'error', label: 'Error', variables: ['--hvy-danger', '--hvy-surface', '--hvy-border'] },
          ],
          html: `<div class="theme-demo-diagnostics">
          <button type="button" class="theme-demo-target theme-demo-warning" data-theme-demo-state="warning" data-action="theme-filter-to-colors" data-theme-filter="--hvy-warning-bg --hvy-warning-border --hvy-warning-text" title="Filter to reader warning colors">Warning</button>
          <button type="button" class="theme-demo-target theme-demo-error" data-theme-demo-state="error" data-action="theme-filter-to-colors" data-theme-filter="--hvy-danger --hvy-surface --hvy-border" title="Filter to raw editor error colors">Error</button>
        </div>`,
        },
        {
          id: 'code',
          label: 'Code',
          detail: 'Text code block and syntax colors',
          className: 'theme-preview-code-card',
          variables: ['--hvy-code-bg', '--hvy-code-text', '--hvy-code-muted', '--hvy-code-string', '--hvy-code-builtin', '--hvy-code-keyword', '--hvy-code-function', '--hvy-code-number'],
          states: [
            { id: 'block', label: 'Block', variables: ['--hvy-code-bg', '--hvy-code-text', '--hvy-code-muted', '--hvy-border-input'] },
            { id: 'syntax', label: 'Syntax', variables: ['--hvy-code-string', '--hvy-code-builtin', '--hvy-code-keyword', '--hvy-code-function', '--hvy-code-number'] },
          ],
          html: `${codePreview}${codeSyntaxPreview}`,
        },
      ];
    const previewPicker = previewItems.map((item, index) => `<button
      type="button"
      class="theme-component-picker-button${index === 0 ? ' is-active' : ''}"
      data-action="theme-preview-select-component"
      data-theme-component="${deps.escapeAttr(item.id)}"
    >${deps.escapeHtml(item.label)}</button>`).join('');
    const previewCards = previewItems.map((item, index) => {
      const filter = item.variables.join(' ');
      const stateButtons = item.states.map((previewState, stateIndex) => `<button
        type="button"
        class="theme-preview-state-button${stateIndex === 0 ? ' is-active' : ''}"
        data-action="theme-preview-set-state"
        data-theme-state="${deps.escapeAttr(previewState.id)}"
        data-theme-filter="${deps.escapeAttr(previewState.variables.join(' '))}"
      >${deps.escapeHtml(previewState.label)}</button>`).join('');
      return `<article
        class="theme-preview-card ${deps.escapeAttr(item.className)}${index === 0 ? ' is-active' : ''}"
        data-theme-preview-component="${deps.escapeAttr(item.id)}"
        data-theme-preview-state="${deps.escapeAttr(item.states[0]?.id ?? 'rest')}"
      >
        <span class="theme-preview-card-copy">
          <strong>${deps.escapeHtml(item.label)}</strong>
          <span>${deps.escapeHtml(item.detail)}</span>
        </span>
        <span class="theme-preview-state-row">${stateButtons}</span>
        ${item.html}
        <button
          type="button"
          class="theme-preview-all"
          data-action="theme-filter-to-colors"
          data-theme-filter="${deps.escapeAttr(filter)}"
          title="${deps.escapeAttr(`Filter to all ${item.label} colors`)}"
        >All ${deps.escapeHtml(item.label)} colors</button>
      </article>`;
    }).join('');
    const matchedPaletteId = state.paletteOverrideId ?? getMatchedPaletteId(theme.colors);
    const documentThemeSelected = state.paletteOverrideId === null;
    const documentPaletteCard = `
        <article class="theme-palette-card${documentThemeSelected ? ' is-selected' : ''}">
          <div class="theme-palette-preview theme-palette-preview-document" aria-hidden="true">
            <span></span>
            <span></span>
            <span></span>
          </div>
          <div class="theme-palette-copy">
            <strong>Document Theme</strong>
            <span>Use the theme stored in the current HVY file.</span>
          </div>
          <button
            type="button"
            class="${documentThemeSelected ? 'secondary' : 'ghost'}"
            data-action="theme-clear-palette-override"
            aria-pressed="${documentThemeSelected ? 'true' : 'false'}"
          >${documentThemeSelected ? 'Applied' : 'Apply'}</button>
        </article>
      `;
    const paletteCards = HVY_PALETTES.map((palette) => {
      const isSelected = matchedPaletteId === palette.id;
      const previewStyle = [
        `--palette-preview-bg: ${palette.colors['--hvy-bg'] ?? 'transparent'}`,
        `--palette-preview-bg-alt: ${palette.colors['--hvy-bg-alt'] ?? palette.colors['--hvy-bg'] ?? 'transparent'}`,
        `--palette-preview-surface: ${palette.colors['--hvy-surface'] ?? 'transparent'}`,
        `--palette-preview-text: ${palette.colors['--hvy-text'] ?? 'currentColor'}`,
        `--palette-preview-accent: ${palette.colors['--hvy-accent-1'] ?? 'currentColor'}`,
        `--palette-preview-accent-2: ${palette.colors['--hvy-accent-2'] ?? 'currentColor'}`,
      ].join('; ');
      return `
        <article class="theme-palette-card${isSelected ? ' is-selected' : ''}" style="${deps.escapeAttr(previewStyle)}">
          <div class="theme-palette-preview" aria-hidden="true">
            <span></span>
            <span></span>
            <span></span>
          </div>
          <div class="theme-palette-copy">
            <strong>${deps.escapeHtml(palette.name)}</strong>
            <span>${deps.escapeHtml(palette.description)}</span>
          </div>
          <button
            type="button"
            class="${isSelected ? 'secondary' : 'ghost'}"
            data-action="theme-apply-palette"
            data-palette-id="${deps.escapeAttr(palette.id)}"
            aria-pressed="${isSelected ? 'true' : 'false'}"
          >${isSelected ? 'Applied' : 'Apply'}</button>
        </article>
      `;
    }).join('');
    const rows = THEME_COLOR_NAMES.map((name) => {
      const isOverridden = overrideNames.has(name);
      const value = isOverridden ? theme.colors[name] : getResolvedThemeColor(name);
      const resetValue = isOverridden ? getThemeResetColor(name) : '';
      const pickerValue = colorValueToPickerHex(value);
      const alphaValue = colorValueToAlpha(value);
      return `
        <div class="theme-color-row${isOverridden ? ' theme-color-row--override' : ''}" data-theme-color-name="${deps.escapeAttr(name)}" data-theme-search="${deps.escapeAttr(`${name} ${getThemeColorLabel(name)} ${value}`)}">
          <div class="theme-color-meta">
            <strong>${deps.escapeHtml(getThemeColorLabel(name))}</strong>
            <span class="theme-color-var">${deps.escapeHtml(name)}</span>
          </div>
          <input
            class="theme-color-picker"
            type="color"
            data-field="theme-color-picker"
            data-color-name="${deps.escapeAttr(name)}"
            value="${deps.escapeAttr(pickerValue)}"
            aria-label="${deps.escapeAttr(getThemeColorLabel(name))} color picker"
          />
          <input
            class="theme-color-value"
            data-field="theme-color-value"
            data-color-name="${deps.escapeAttr(name)}"
            value="${deps.escapeAttr(value)}"
            placeholder="CSS color"
            aria-label="${deps.escapeAttr(getThemeColorLabel(name))} color value"
          />
          <label class="theme-alpha-control" title="Alpha">
            <span>A</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              data-field="theme-color-alpha"
              data-color-name="${deps.escapeAttr(name)}"
              value="${deps.escapeAttr(String(alphaValue))}"
              aria-label="${deps.escapeAttr(getThemeColorLabel(name))} alpha"
            />
            <output>${deps.escapeHtml(String(Math.round(alphaValue * 100)))}</output>
          </label>
          ${isOverridden
          ? `<span class="theme-color-reset-group">
                <button type="button" class="ghost theme-color-action" data-action="theme-reset-color" data-color-name="${deps.escapeAttr(name)}" title="Reset to default">Reset</button>
                <span class="theme-color-reset-swatch" style="${resetValue ? `background: ${deps.escapeAttr(resetValue)};` : ''}" title="${deps.escapeAttr(`Reset value: ${resetValue}`)}" aria-hidden="true"></span>
              </span>`
          : '<span class="theme-color-action theme-color-default muted">default</span>'}
        </div>
      `;
    }).join('');
    const customNames = Object.keys(theme.colors).filter((name) => !(THEME_COLOR_NAMES as readonly string[]).includes(name));
    const customRows = customNames.map((name) => {
      const value = theme.colors[name] ?? '';
      return `
        <div class="theme-color-row theme-color-row--override" data-theme-color-name="${deps.escapeAttr(name)}" data-theme-search="${deps.escapeAttr(`${name} ${getThemeColorLabel(name)} ${value} custom`)}">
          <input
            class="theme-color-name"
            data-field="theme-color-name"
            data-color-name="${deps.escapeAttr(name)}"
            value="${deps.escapeAttr(name)}"
            aria-label="Custom color variable name"
          />
          <input
            class="theme-color-value"
            data-field="theme-color-value"
            data-color-name="${deps.escapeAttr(name)}"
            value="${deps.escapeAttr(value)}"
            placeholder="CSS color"
            aria-label="Custom color value"
          />
          <span class="theme-color-swatch" style="${value ? `background: ${deps.escapeAttr(value)};` : ''}" aria-hidden="true"></span>
          <button type="button" class="ghost" data-action="theme-remove-color" data-color-name="${deps.escapeAttr(name)}" title="Remove">Remove</button>
        </div>
      `;
    }).join('');
    return `
        <section class="theme-modal${options.advanced ? ' theme-modal--advanced' : ''}">
          <div class="modal-head">
            <h3>Theme Colors</h3>
            ${includeModalActions ? '<button type="button" class="hvy-button" data-modal-action="close">Close</button>' : ''}
          </div>
          <p class="muted">
            Adjust the document theme with a color picker or by typing any valid CSS color value.
            Overrides are saved with the document.
          </p>
          ${includePalettePicker
        ? `<div class="theme-palette-grid" aria-label="Theme palettes">
                ${documentPaletteCard}
                ${paletteCards}
              </div>`
        : ''}
          <div class="theme-component-preview-picker" aria-label="Theme component preview picker">
            ${previewPicker}
          </div>
          <div class="theme-preview-grid" aria-label="Theme component preview">
            ${previewCards}
          </div>
          <label class="theme-filter-shell">
            <span>Filter Colors</span>
            <input
              type="search"
              data-field="theme-color-filter"
              placeholder="Type a token, role, component, or click a preview..."
              autocomplete="off"
              spellcheck="false"
            />
          </label>
          <div class="theme-color-list">
            ${rows}
          </div>
          <div class="theme-filter-empty muted" hidden>No matching theme colors.</div>
          ${customRows
        ? `<div class="theme-custom-section">
                <div class="theme-custom-head">
                  <h4>Custom Variables</h4>
                  <p class="muted">Use raw CSS variable names for custom theme entries.</p>
                </div>
                <div class="theme-color-list theme-color-list--custom">
                  ${customRows}
                </div>
              </div>`
        : ''}
          <div class="link-inline-actions">
            ${includeModalActions ? '<button type="button" class="secondary" data-modal-action="close">Done</button>' : ''}
          </div>
        </section>
    `;
  }

  function renderThemeModal(): string {
    return `
      <div id="modalRoot" class="modal-root">
        <div class="modal-overlay" data-modal-action="close-overlay"></div>
        <section class="modal-panel">
          ${renderThemeEditor({
      advanced: state.themeModalMode === 'advanced',
      includePalettePicker: true,
      includeModalActions: true,
    })}
        </section>
      </div>
    `;
  }

  function hasPdfTemplateImportTokenUsage(usage: import('../types').ChatTokenUsage): boolean {
    return Object.values(usage).some((value) => typeof value === 'number');
  }

  function formatPdfTemplateImportTokenUsage(usage: import('../types').ChatTokenUsage): string {
    return [
      typeof usage.inputTokens === 'number' ? `input ${usage.inputTokens}` : '',
      typeof usage.outputTokens === 'number' ? `output ${usage.outputTokens}` : '',
      typeof usage.totalTokens === 'number' ? `total ${usage.totalTokens}` : '',
      typeof usage.cachedTokens === 'number' ? `cached ${usage.cachedTokens}` : '',
      typeof usage.reasoningTokens === 'number' ? `reasoning ${usage.reasoningTokens}` : '',
    ].filter(Boolean).join(' / ');
  }

  function formatPdfTemplateImportStepStatus(status: import('../types').PdfTemplateImportStepState['status']): string {
    if (status === 'complete') return 'Done';
    if (status === 'running') return 'Running';
    if (status === 'error') return 'Error';
    return 'Pending';
  }

  function renderPdfTemplateImportRequestLog(entries: import('../types').PdfTemplateImportRequestLogEntry[]): string {
    if (entries.length === 0) {
      return '';
    }
    return `<details class="pdf-template-import-log">
      <summary>LLM request log (${entries.length})</summary>
      <div class="pdf-template-import-log-list">
        ${entries.map((entry) => `
          <details class="pdf-template-import-log-entry">
            <summary>${deps.escapeHtml(`${entry.callIndex}. ${entry.debugLabel}`)}</summary>
            <pre>${deps.escapeHtml(JSON.stringify(entry.request, null, 2))}</pre>
          </details>
        `).join('')}
      </div>
    </details>`;
  }

  function renderModal(): string {
    if (state.themeModalOpen) {
      return renderThemeModal();
    }
    if (state.captionTextModal) {
      return renderCaptionTextModal();
    }
    if (state.encryptionModal) {
      const block = deps.findBlockByIds(state.encryptionModal.sectionKey, state.encryptionModal.blockId);
      if (!block) {
        return '';
      }
      if (block.schema.kind !== 'encrypted') {
        return `
          <div id="modalRoot" class="modal-root">
            <div class="modal-overlay" data-modal-action="close-overlay"></div>
            <section class="modal-panel component-meta-modal encryption-management-modal" role="dialog" aria-modal="true" aria-labelledby="encryptionCreationTitle">
              <div class="modal-head">
                <div>
                  <h3 id="encryptionCreationTitle">Encrypt component</h3>
                  <p class="muted">Generate a new key and protect this component.</p>
                </div>
                <button type="button" class="ghost remove-x" data-modal-action="close" aria-label="Close encryption setup" title="Close">${closeIcon()}</button>
              </div>
              <div class="encryption-key-card">
                <span>Key ID</span>
                <code>Generated when encrypted</code>
              </div>
              <p class="muted">The key ID is stored in the HVY document. The encryption key is returned to the host and must be retained separately.</p>
              <div class="encryption-creation-actions">
                <button type="button" class="ghost" data-modal-action="close">Cancel</button>
                <button type="button" class="secondary" data-modal-action="generate-component-encryption">Generate key &amp; encrypt</button>
              </div>
            </section>
          </div>
        `;
      }
      const unlocked = Boolean(block.schema.encryptedBlock);
      return `
        <div id="modalRoot" class="modal-root">
          <div class="modal-overlay" data-modal-action="close-overlay"></div>
          <section class="modal-panel component-meta-modal encryption-management-modal" role="dialog" aria-modal="true" aria-labelledby="encryptionManagementTitle">
            <div class="modal-head">
              <div>
                <h3 id="encryptionManagementTitle">Encrypted component</h3>
                <p class="muted">Manage the encryption protecting this component.</p>
              </div>
              <button type="button" class="ghost remove-x" data-modal-action="close" aria-label="Close encryption settings" title="Close">${closeIcon()}</button>
            </div>
            <div class="encryption-key-card">
              <span>Key ID</span>
              <code>${deps.escapeHtml(block.schema.keyId || '(missing)')}</code>
            </div>
            ${unlocked ? '' : '<p class="raw-editor-error" role="alert">The encryption key is unavailable. Supply the key before changing or removing encryption.</p>'}
            <div class="encryption-management-actions">
              <div>
                <strong>Change key</strong>
                <span>Generate a new key and discard the current key.</span>
                <button type="button" class="secondary" data-modal-action="change-encryption-key" ${unlocked ? '' : 'disabled'}>Change key</button>
              </div>
              <div class="encryption-remove-action">
                <strong>Remove encryption</strong>
                <span>Restore the component as ordinary HVY content and discard its key.</span>
                <button type="button" class="danger" data-modal-action="remove-component-encryption" ${unlocked ? '' : 'disabled'}>Remove encryption</button>
              </div>
            </div>
          </section>
        </div>
      `;
    }
    if (state.pdfTemplateImportModal) {
      const modal = state.pdfTemplateImportModal;
      return `
        <div id="modalRoot" class="modal-root">
          <div class="modal-overlay" data-modal-action="${modal.isRunning ? '' : 'close-overlay'}"></div>
          <section class="modal-panel component-meta-modal pdf-template-import-modal">
            <div class="modal-head">
              <h3>Export PDF From PHVY</h3>
              ${modal.isRunning ? '' : `<button type="button" class="ghost remove-x" data-modal-action="close" aria-label="Close PDF export" title="Close">${closeIcon()}</button>`}
            </div>
            <p class="muted">Choose a PHVY template. The current document will be imported into it before the PDF is rendered.</p>
            ${modal.error ? `<div class="raw-editor-error" role="alert">${deps.escapeHtml(modal.error)}</div>` : ''}
            ${modal.status ? `<p class="pdf-template-import-status">${deps.escapeHtml(modal.status)}</p>` : ''}
            ${ENABLE_PDF_TEMPLATE_IMPORT_STEPPER
          ? `<ol class="pdf-template-import-stepper">
                  ${modal.steps.map((step) => `
                    <li class="pdf-template-import-step is-${deps.escapeAttr(step.status)}">
                      <span class="pdf-template-import-step-state">${deps.escapeHtml(formatPdfTemplateImportStepStatus(step.status))}</span>
                      <span class="pdf-template-import-step-label">${deps.escapeHtml(step.label)}</span>
                      ${hasPdfTemplateImportTokenUsage(step.tokenUsage) ? `<span class="pdf-template-import-step-tokens">${deps.escapeHtml(formatPdfTemplateImportTokenUsage(step.tokenUsage))}</span>` : ''}
                    </li>
                  `).join('')}
                </ol>`
          : ''}
            ${hasPdfTemplateImportTokenUsage(modal.totalTokenUsage)
          ? `<p class="pdf-template-import-token-total">${deps.escapeHtml(`Total ${formatPdfTemplateImportTokenUsage(modal.totalTokenUsage)}`)}</p>`
          : ''}
            ${ENABLE_PDF_TEMPLATE_IMPORT_STEPPER && modal.awaitingLlmStep
          ? `<div class="pdf-template-import-next-step">
                  <button type="button" class="secondary" data-modal-action="pdf-template-import-next-llm">Run Next LLM Step</button>
                </div>`
          : ''}
            ${renderPdfTemplateImportRequestLog(modal.requestLog)}
            <label class="pdf-template-import-picker">
              <span>PHVY Template</span>
              <input id="pdfTemplateFileInput" type="file" accept=".phvy,text/phvy" ${modal.isRunning ? 'disabled' : ''} />
            </label>
            <div class="link-inline-actions reusable-save-actions">
              <button type="button" class="ghost" data-modal-action="close" ${modal.isRunning ? 'disabled' : ''}>Cancel</button>
              <button type="button" class="secondary" data-modal-action="pdf-template-import-export" ${modal.isRunning ? 'disabled' : ''}>Import & Export</button>
            </div>
          </section>
        </div>
      `;
    }
    if (state.reusableSaveModal) {
      const existingName = state.reusableSaveModal.existingName;
      const title = existingName
        ? state.reusableSaveModal.kind === 'component' ? 'Update Component Template' : 'Update Section Template'
        : state.reusableSaveModal.kind === 'section'
          ? 'Save As Section Template'
          : 'Save As Component Template';
      const help =
        existingName
          ? state.reusableSaveModal.kind === 'component'
            ? `This component already uses "${deps.escapeHtml(existingName)}". Update that component template, save this component as a new template, or add it as a flavor.`
            : `This section already uses "${deps.escapeHtml(existingName)}". Update that section template, save this section as a new template, or add it as a flavor.`
          : state.reusableSaveModal.kind === 'section'
            ? 'This saves a cloned section template, including its current components.'
            : 'This saves a cloned component template, including pre-filled values and nested children.';
      return `
        <div id="modalRoot" class="modal-root">
          <div class="modal-overlay" data-modal-action="close-overlay"></div>
          <section class="modal-panel component-meta-modal">
            <div class="modal-head">
              <h3>${title}</h3>
              <button type="button" class="hvy-button" data-modal-action="close">Close</button>
            </div>
            <p class="muted">${help}</p>
            ${existingName
          ? `<div class="reusable-existing-option">
                  <div>
                    <strong>${deps.escapeHtml(existingName)}</strong>
                    <span>Update the existing ${state.reusableSaveModal.kind === 'component' ? 'component' : 'section'} template definition.</span>
                  </div>
                  <button type="button" class="secondary" data-modal-action="update-reusable">Update Existing</button>
                </div>`
          : ''}
            <label>
              <span>${existingName ? 'New Name' : 'Name'}</span>
              <input id="reusableNameInput" value="${deps.escapeAttr(state.reusableSaveModal.draftName)}" placeholder="Callout, Pricing Table, FAQ Section..." autofocus />
            </label>
            ${existingName
          ? `<label>
                  <span>Flavor Description</span>
                  <textarea id="reusableFlavorDescriptionInput" rows="3" placeholder="Describe when this flavor should be used."></textarea>
                </label>`
          : ''}
            <div class="link-inline-actions reusable-save-actions">
              <button type="button" class="ghost" data-modal-action="close">Cancel</button>
              ${existingName ? '<button type="button" class="ghost" data-modal-action="add-reusable-flavor">Add Flavor</button>' : ''}
              <button type="button" class="${existingName ? 'ghost' : 'secondary'}" data-modal-action="save-reusable">${existingName ? 'Save As New' : 'Save Template'}</button>
            </div>
          </section>
        </div>
      `;
    }

    if (state.reusableTemplateModal) {
      const definition = getComponentDefsFromMeta(state.documentMeta).find((item) => item.name === state.reusableTemplateModal?.component);
      const variables = extractReusableTemplateVariablesFromDefinition(definition);
      const modalTitle = `Add ${humanizeComponentName(state.reusableTemplateModal.component)}`;
      let hasUnavailablePicker = false;
      let hasTargetPicker = false;
      const fields = variables.map((variable) => {
        const id = `reusableTemplateValue_${variable.name}`;
        const label = deps.escapeHtml(variable.label);
        const xrefTargetTagFilter = getTemplateVariableXrefTargetTagFilter(definition, variable.name);
        const outputGenerator = variable.generator ? getOutputGenerator(variable.generator) : null;
        const generatorButton = outputGenerator
          ? `<button
              type="button"
              class="ghost template-generator-button"
              data-modal-action="run-template-generator"
              data-template-generator="${deps.escapeAttr(outputGenerator.key)}"
              data-template-variable-target="${deps.escapeAttr(variable.name)}"
              data-required-variables="${deps.escapeAttr((outputGenerator.requiredVariables ?? []).join(','))}"
              aria-label="${deps.escapeAttr(variable.generatorLabel || outputGenerator.label || 'Generate')}"
              disabled
            >${deps.escapeHtml(variable.generatorLabel || outputGenerator.label || 'Generate')}</button>`
          : '';
        const status = outputGenerator
          ? `<span class="template-generator-status" data-template-generator-status="${deps.escapeAttr(variable.name)}"></span>`
          : '';
        const labelHead = `<span class="template-field-label-row"><span>${label}</span>${generatorButton}</span>`;
        if (xrefTargetTagFilter) {
          hasTargetPicker = true;
          const insertionTarget = state.reusableTemplateModal!.target;
          const list = insertionTarget.kind === 'component-list'
            ? deps.findBlockByIds(insertionTarget.sectionKey, insertionTarget.blockId) ?? undefined
            : undefined;
          const targetOptions = deps.getComponentRenderHelpers().getXrefTargetOptions(xrefTargetTagFilter, { list });
          if (targetOptions.length === 0) {
            hasUnavailablePicker = true;
          }
          return `<label class="template-target-picker">
              ${labelHead}
              <input
                id="${deps.escapeAttr(id)}"
                data-template-variable="${deps.escapeAttr(variable.name)}"
                list="${deps.escapeAttr(`${id}_targets`)}"
                placeholder="${targetOptions.length === 0 ? 'No targets available' : 'Type or pick a target'}"
                ${targetOptions.length === 0 ? 'disabled' : ''}
              />
              <datalist id="${deps.escapeAttr(`${id}_targets`)}">
                ${targetOptions.map((option) => `<option value="${deps.escapeAttr(option.value)}" label="${deps.escapeAttr(option.label)}">${deps.escapeHtml(option.label)}</option>`).join('')}
              </datalist>
              ${status}
              ${targetOptions.length === 0 ? `<p class="template-picker-empty">No ${deps.escapeHtml(xrefTargetTagFilter)} targets available yet.</p>` : ''}
            </label>`;
        }
        return variable.type === 'block'
          ? `<label>
              ${labelHead}
              <textarea id="${deps.escapeAttr(id)}" data-template-variable="${deps.escapeAttr(variable.name)}" rows="5"></textarea>
              ${status}
            </label>`
          : `<label>
              ${labelHead}
              <input id="${deps.escapeAttr(id)}" data-template-variable="${deps.escapeAttr(variable.name)}"${variable.type === 'url' ? ' inputmode="url" spellcheck="false"' : ''} />
              ${status}
            </label>`;
      }).join('');
      return `
        <div id="modalRoot" class="modal-root">
          <div class="modal-overlay" data-modal-action="close-overlay"></div>
          <section class="modal-panel component-meta-modal reusable-template-modal ${hasTargetPicker ? 'template-picker-modal' : ''}">
            <div class="modal-head">
              <h3>${deps.escapeHtml(modalTitle)}</h3>
              <button type="button" class="ghost remove-x" data-modal-action="close" aria-label="Close ${deps.escapeAttr(modalTitle)}" title="Close">${closeIcon()}</button>
            </div>
            <div class="modal-field-stack">
              ${fields}
            </div>
            <div class="link-inline-actions reusable-save-actions">
              <button type="button" class="ghost" data-modal-action="close">Cancel</button>
              <button type="button" class="secondary" data-modal-action="insert-reusable-template" ${hasUnavailablePicker ? 'disabled' : ''}>Add</button>
            </div>
          </section>
        </div>
      `;
    }

    const flavorManagerModal = renderReusableFlavorManagerModal();
    if (flavorManagerModal) {
      return flavorManagerModal;
    }

    const nestedTemplateMetaModal = renderNestedTemplateMetaModal();
    if (nestedTemplateMetaModal) {
      return nestedTemplateMetaModal;
    }

    if (state.reusableDefinitionEditModal) {
      const modal = state.reusableDefinitionEditModal;
      const componentDefinitions = getComponentDefsFromMeta(state.documentMeta);
      const sectionDefinitions = getSectionDefsFromMeta(state.documentMeta);
      const componentDefinition = modal.kind === 'component' ? componentDefinitions[modal.index] : null;
      const sectionDefinition = modal.kind === 'section' ? sectionDefinitions[modal.index] : null;
      const definition = componentDefinition ?? sectionDefinition;
      if (!definition) {
        return '';
      }
      const title = modal.kind === 'component'
        ? `Edit ${definition.name || 'Component Template'}`
        : `Edit ${definition.name || 'Section Template'}`;
      const activeFlavorIndex = modal.activeFlavorIndex ?? null;
      const componentFlavor = activeFlavorIndex === null ? null : componentDefinition?.flavors?.[activeFlavorIndex] ?? null;
      const sectionFlavor = activeFlavorIndex === null ? null : sectionDefinition?.flavors?.[activeFlavorIndex] ?? null;
      let componentTemplate = componentDefinition
        ? componentFlavor
          ? componentFlavor.template ?? (componentFlavor.schema ? {
            id: `template-flavor-${modal.index}-${activeFlavorIndex}`,
            text: '',
            schema: schemaFromUnknown({ ...(componentFlavor.schema ?? {}), component: definition.name }, new WeakSet<object>(), state.documentMeta),
            schemaMode: false,
          } : null)
          : !componentDefinition.template && !componentDefinition.schema
            ? null
            : getReusableTemplate(componentDefinition)
        : null;
      if (componentFlavor && componentTemplate && !componentFlavor.template) {
        componentFlavor.template = componentTemplate;
      }
      if (componentTemplate) {
        componentTemplate.schema = schemaFromUnknown(
          { ...(componentTemplate.schema as unknown as Record<string, unknown>), component: definition.name },
          new WeakSet<object>(),
          state.documentMeta
        );
      }
      const sectionTemplate = sectionFlavor?.template ?? sectionDefinition?.template ?? null;
      const componentTemplateSectionKey = `${REUSABLE_SECTION_PREFIX}${definition.name}${activeFlavorIndex === null ? '' : `:flavor:${activeFlavorIndex}`}`;
      const sectionTemplateKey = sectionTemplate?.key || `section-def:${definition.name}`;
      const activeVariables = componentDefinition
        ? componentFlavor
          ? extractReusableTemplateVariablesFromFlavor(componentFlavor, componentDefinition.templateVariables)
          : extractReusableTemplateVariablesFromDefinition(componentDefinition)
        : sectionFlavor
          ? extractReusableTemplateVariablesFromSectionFlavor(sectionFlavor, sectionDefinition?.templateVariables)
          : extractReusableTemplateVariablesFromSectionDefinition(sectionDefinition!);
      const variableOwner = componentFlavor ?? sectionFlavor ?? componentDefinition ?? sectionDefinition;
      const ownerReferencedVariableNames = new Set(activeVariables.map((variable) => variable.name));
      if (!componentFlavor && !sectionFlavor) {
        if (componentDefinition) {
          componentDefinition.flavors?.forEach((flavor) => {
            extractReusableTemplateVariablesFromFlavor(flavor, componentDefinition.templateVariables)
              .forEach((variable) => ownerReferencedVariableNames.add(variable.name));
          });
        } else if (sectionDefinition) {
          sectionDefinition.flavors?.forEach((flavor) => {
            extractReusableTemplateVariablesFromSectionFlavor(flavor, sectionDefinition.templateVariables)
              .forEach((variable) => ownerReferencedVariableNames.add(variable.name));
          });
        }
      }
      const displayedVariables = [
        ...activeVariables.map((variable) => ({ ...variable, referenced: true })),
        ...Object.entries(variableOwner?.templateVariables ?? {})
          .filter(([name]) => !ownerReferencedVariableNames.has(name))
          .map(([name, config]) => ({
            name,
            type: 'text' as const,
            label: config.label || name,
            ...(config.generator ? { generator: config.generator } : {}),
            ...(config.generatorLabel ? { generatorLabel: config.generatorLabel } : {}),
            referenced: false,
          })),
      ];
      const flavors = definition.flavors ?? [];
      const canAddFlavor = modal.kind === 'section' || Boolean(componentDefinition?.template);
      const flavorAction = `<div class="reusable-definition-flavor-entry">
        ${activeFlavorIndex === null ? '' : `<span class="reusable-definition-active-flavor">Editing ${deps.escapeHtml((componentFlavor ?? sectionFlavor)?.name ?? 'flavor')}</span>`}
        <button type="button" class="ghost" data-modal-action="${flavors.length === 0 ? 'reusable-definition-add-flavor' : 'reusable-definition-open-flavors'}"${canAddFlavor ? '' : ' disabled'}>${flavors.length === 0 ? 'Add Flavor' : 'Flavors…'}</button>
      </div>`;
      return `
        <div id="modalRoot" class="modal-root">
          <div class="modal-overlay" data-modal-action="reusable-definition-cancel"></div>
          <section class="modal-panel reusable-definition-modal">
            <div class="modal-head">
              <h3>${deps.escapeHtml(title)}</h3>
              <div class="modal-head-actions">
                <button type="button" class="ghost remove-x" data-modal-action="reusable-definition-close" aria-label="Close ${deps.escapeAttr(title)}" title="Close">${closeIcon()}</button>
              </div>
            </div>
            <div class="reusable-definition-scroll-body">
            ${modal.error ? `<div class="raw-editor-error" role="alert">${deps.escapeHtml(modal.error)}</div>` : ''}
            ${activeFlavorIndex === null ? '' : `<div class="reusable-definition-flavor-settings">
              <label><span>Description</span><input data-field="builder-flavor-description" value="${deps.escapeAttr((componentFlavor ?? sectionFlavor)?.description ?? '')}" /></label>
              <button type="button" class="ghost" data-modal-action="reusable-definition-flavor-left"${activeFlavorIndex === 0 ? ' disabled' : ''}>Move left</button>
              <button type="button" class="ghost" data-modal-action="reusable-definition-flavor-right"${activeFlavorIndex >= (definition.flavors?.length ?? 0) - 1 ? ' disabled' : ''}>Move right</button>
              <button type="button" class="danger" data-modal-action="reusable-definition-flavor-remove">Remove Flavor</button>
            </div>`}
            <div class="reusable-definition-editor">
                  ${componentDefinition
          ? `<div class="reusable-definition-hvy-surface">
                        <div class="editor-grid reusable-definition-identity">
                          <label><span>Name</span><input data-field="${componentFlavor ? 'builder-flavor-name' : 'builder-definition-name'}" value="${deps.escapeAttr(componentFlavor?.name ?? modal.draftName ?? definition.name)}" /></label>
                          ${flavorAction}
                        </div>
                        ${componentTemplate ? `<div class="reusable-definition-component-head"><strong>Component</strong><button type="button" class="ghost" data-action="open-component-meta" data-section-key="${deps.escapeAttr(componentTemplateSectionKey)}" data-block-id="${deps.escapeAttr(componentTemplate.id)}">Meta</button></div>${deps.renderEditorBlock(componentTemplateSectionKey, componentTemplate, [])}` : `<div class="ghost-section-card add-ghost compact-add-component-ghost reusable-definition-empty-component">${renderAddComponentPicker({
            id: `reusable-definition:${definition.name}`,
            action: 'reusable-definition-add-component',
            sectionKey: componentTemplateSectionKey,
            label: 'Section component type',
            componentFilter: (componentName) => componentName !== definition.name,
            componentDisabledReason: (componentName) => componentName === definition.name ? 'A template cannot use itself as its base component' : null,
          }, {
            escapeAttr: deps.escapeAttr,
            escapeHtml: deps.escapeHtml,
            getComponentDefs: () => getComponentDefsFromMeta(state.documentMeta),
          })}</div>`}
                      </div>`
          : ''}
                  ${sectionTemplate
          ? `<div class="reusable-definition-section-surface">
                        <div class="editor-grid reusable-definition-identity">
                          <label><span>Name</span><input data-field="${sectionFlavor ? 'builder-flavor-name' : 'builder-definition-name'}" value="${deps.escapeAttr(sectionFlavor?.name ?? modal.draftName ?? definition.name)}" /></label>
                          ${flavorAction}
                        </div>
                        <label>
                          <span>Section Title</span>
                          <input data-field="section-title" data-section-key="${deps.escapeAttr(sectionTemplateKey)}" value="${deps.escapeAttr(sectionTemplate.title)}" />
                        </label>
                        <label class="checkbox-label">
                          <span>Locked</span>
                          <input type="checkbox" data-field="section-lock" data-section-key="${deps.escapeAttr(sectionTemplateKey)}" ${sectionTemplate.lock ? 'checked' : ''} />
                        </label>
                        <button type="button" class="ghost" data-action="focus-modal" data-section-key="${deps.escapeAttr(sectionTemplateKey)}">Meta</button>
                        ${sectionTemplate.blocks.map((block) => deps.renderEditorBlock(sectionTemplateKey, block, [sectionTemplate])).join('')}
                      </div>`
          : ''}
                  <aside class="reusable-template-variable-panel">
                    <div class="meta-panel-head"><strong>Template Values</strong><span class="muted">Select text, then choose Use as…</span></div>
                    ${displayedVariables.length === 0 ? '<div class="muted">No template values yet.</div>' : displayedVariables.map((variable) => `<div class="template-variable-card${variable.referenced ? '' : ' is-unreferenced'}" data-template-variable-card="${deps.escapeAttr(variable.name)}">
                      <span class="template-variable-unreferenced-label">template value will be deleted on save</span>
                      <label><span>Name</span><input data-field="builder-template-variable-name" data-variable-name="${deps.escapeAttr(variable.name)}" value="${deps.escapeAttr(variable.name)}"${variable.referenced ? '' : ' disabled'} /></label>
                      <label><span>Type</span><select data-field="builder-template-variable-type" data-variable-name="${deps.escapeAttr(variable.name)}"${variable.referenced ? '' : ' disabled'}><option value="text"${variable.type === 'text' ? ' selected' : ''}>Single-line text</option><option value="block"${variable.type === 'block' ? ' selected' : ''}>Multi-line block</option><option value="url"${variable.type === 'url' ? ' selected' : ''}>URL</option></select></label>
                      <label><span>Label</span><input data-field="builder-template-variable-label" data-variable-name="${deps.escapeAttr(variable.name)}" value="${deps.escapeAttr(variable.label)}"${variable.referenced ? '' : ' disabled'} /></label>
                      <section class="template-variable-generator-config">
                        <div class="template-variable-generator-head"><strong>Generator</strong><span class="muted">Optional AI value generator</span></div>
                        <div class="template-variable-generator-fields">
                          <label><span>Generator</span><select data-field="builder-template-variable-generator" data-variable-name="${deps.escapeAttr(variable.name)}"${variable.referenced ? '' : ' disabled'}><option value="">None</option>${getAvailableOutputGenerators().map((generator) => `<option value="${deps.escapeAttr(generator.key)}"${generator.key === variable.generator ? ' selected' : ''}>${deps.escapeHtml(generator.label || generator.key)}</option>`).join('')}</select></label>
                          ${variable.generator ? `<label><span>Button Label</span><input data-field="builder-template-variable-generator-label" data-variable-name="${deps.escapeAttr(variable.name)}" value="${deps.escapeAttr(variable.generatorLabel ?? '')}" placeholder="Use generator label"${variable.referenced ? '' : ' disabled'} /></label>` : ''}
                        </div>
                      </section>
                    </div>`).join('')}
                  </aside>
                </div>
            </div>
            <div class="link-inline-actions reusable-save-actions reusable-definition-footer">
              <button type="button" class="ghost" data-modal-action="reusable-definition-cancel">Cancel</button>
              <button type="button" class="secondary" data-modal-action="save-reusable-definition-close">Save Template</button>
            </div>
          </section>
        </div>
      `;
    }

    if (state.sectionTemplateFlavorModal) {
      const definition = getSectionDefsFromMeta(state.documentMeta).find((item) => item.name === state.sectionTemplateFlavorModal?.templateName);
      const flavors = (definition?.flavors ?? []).filter((flavor) => flavor.name.trim().length > 0 && !!flavor.template);
      if (!definition || flavors.length === 0) {
        return '';
      }
      const modalTitle = `Choose ${definition.name} Flavor`;
      return `
        <div id="modalRoot" class="modal-root">
          <div class="modal-overlay" data-modal-action="close-overlay"></div>
          <section class="modal-panel component-meta-modal section-template-flavor-modal">
            <div class="modal-head">
              <h3>${deps.escapeHtml(modalTitle)}</h3>
              <button type="button" class="ghost remove-x" data-modal-action="close" aria-label="Close ${deps.escapeAttr(modalTitle)}" title="Close">${closeIcon()}</button>
            </div>
            <p class="muted">Pick the section structure to insert.</p>
            <div class="section-template-flavor-list">
              ${flavors.map((flavor) => `
                <button type="button" class="section-template-flavor-option" data-modal-action="choose-section-template-flavor" data-section-template-name="${deps.escapeAttr(definition.name)}" data-section-template-flavor="${deps.escapeAttr(flavor.name)}">
                  <span class="section-template-flavor-name">${deps.escapeHtml(flavor.name)}</span>
                  ${flavor.description?.trim()
          ? `<span class="section-template-flavor-description">${deps.escapeHtml(flavor.description.trim())}</span>`
          : '<span class="section-template-flavor-description muted">No description.</span>'
        }
                </button>
              `).join('')}
            </div>
            <div class="link-inline-actions reusable-save-actions">
              <button type="button" class="ghost" data-modal-action="close">Cancel</button>
            </div>
          </section>
        </div>
      `;
    }

    if (state.componentMetaModal) {
      return renderComponentMetaModal();
    }

    if (state.dbTableQueryModal) {
      const queryModal = state.dbTableQueryModal;
      const placeholderTableName = queryModal.tableName.trim().length > 0 ? queryModal.tableName.trim() : '<table_name>';
      return `
        <div id="modalRoot" class="modal-root">
          <div class="modal-overlay" data-modal-action="close-overlay"></div>
          <section class="modal-panel component-meta-modal">
            <div class="modal-head">
              <h3>DB Table Query</h3>
              <button type="button" class="hvy-button" data-modal-action="close">Close</button>
            </div>
            ${queryModal.error ? `<div class="raw-editor-error" role="alert">${deps.escapeHtml(queryModal.error)}</div>` : ''}
            <div class="modal-field-stack">
              <label>
                <span>Query</span>
                <textarea
                  id="dbTableQueryInput"
                  class="db-table-query-input"
                  rows="10"
                  spellcheck="false"
                  placeholder="${deps.escapeAttr(`SELECT * FROM ${placeholderTableName}`)}"
                >${deps.escapeHtml(queryModal.draftQuery)}</textarea>
              </label>
              <label class="checkbox-label">
                <input
                  id="dbTableQueryDynamicWindowInput"
                  type="checkbox"
                  ${queryModal.dynamicWindow ? 'checked' : ''}
                />
                <span>Dynamic offset and limit</span>
              </label>
              ${queryModal.dynamicWindow ? '' : `<label>
                <span>Rows limited to</span>
                <input
                  id="dbTableQueryLimitInput"
                  type="number"
                  min="1"
                  max="100"
                  value="${deps.escapeAttr(String(queryModal.queryLimit))}"
                />
              </label>`}
            </div>
            <div class="link-inline-actions reusable-save-actions">
              <button type="button" class="ghost" data-modal-action="close">Cancel</button>
              <button type="button" class="secondary" data-modal-action="db-table-query-save">Save</button>
            </div>
          </section>
        </div>
      `;
    }

    if (state.dbTableRowComponentModal) {
      const rowModal = state.dbTableRowComponentModal;
      const section = deps.findSectionByKey(state.documentSections, rowModal.sectionKey);
      if (!section) {
        return '';
      }
      const attachedBlocks = rowModal.blocks;
      let rawPreviewBlocks: VisualBlock[] = [];
      if (rowModal.mode === 'raw') {
        try {
          rawPreviewBlocks = rowModal.rawDraft.trim().length > 0 ? parseAttachedComponentBlocks(rowModal.rawDraft) : [];
        } catch {
          rawPreviewBlocks = [];
        }
      }
      const addKey = `db-table-row-component:${rowModal.sectionKey}:${rowModal.rowId}`;
      return `
        <div id="modalRoot" class="modal-root">
          <div class="modal-overlay" data-modal-action="close-overlay"></div>
          <section class="modal-panel component-meta-modal">
            <div class="modal-head">
              <h3>${deps.escapeHtml(rowModal.tableName)} / ${deps.escapeHtml(String(rowModal.rowId))}</h3>
              <div class="modal-head-actions">
                ${rowModal.readOnly
          ? ''
          : `<div class="editor-mode-toggle">
                      <button type="button" class="${rowModal.mode === 'basic' ? 'secondary' : 'ghost'}" data-modal-action="db-table-row-component-mode" data-modal-mode="basic">Basic</button>
                      <button type="button" class="${rowModal.mode === 'advanced' ? 'secondary' : 'ghost'}" data-modal-action="db-table-row-component-mode" data-modal-mode="advanced">Advanced</button>
                      <button type="button" class="${rowModal.mode === 'raw' ? 'secondary' : 'ghost'}" data-modal-action="db-table-row-component-mode" data-modal-mode="raw">Raw</button>
                    </div>`}
                <button type="button" class="hvy-button" data-modal-action="close">Close</button>
              </div>
            </div>
            <p class="muted">
              ${rowModal.readOnly
          ? 'Component(s) attached to this row.'
          : 'Add component(s) to this row.'}
            </p>
            ${rowModal.error ? `<div class="raw-editor-error" role="alert">${deps.escapeHtml(rowModal.error)}</div>` : ''}
            ${rowModal.readOnly
          ? ''
          : rowModal.mode === 'raw'
            ? `<label>
                    <span>Attached HVY</span>
                    <textarea id="dbTableRowComponentRawInput" class="raw-editor-textarea" spellcheck="false">${deps.escapeHtml(rowModal.rawDraft)}</textarea>
                  </label>
                  <div class="link-inline-actions reusable-save-actions">
                    <button type="button" class="ghost" data-modal-action="close">Cancel</button>
                    <button type="button" class="ghost" data-modal-action="db-table-row-component-clear">Remove</button>
                    <button type="button" class="secondary" data-modal-action="db-table-row-component-save">Save</button>
                  </div>`
            : attachedBlocks.length > 0
              ? `<div class="db-table-row-component-modal-stack">
                    ${attachedBlocks.map((block) => deps.renderEditorBlock(rowModal.sectionKey, block)).join('')}
                  </div>
                  <div class="ghost-section-card add-ghost db-table-row-component-ghost" data-action="db-table-row-component-add-block" data-section-key="${deps.escapeAttr(
                rowModal.sectionKey
              )}">
                    <div class="ghost-plus-big">${plusIcon()}</div>
                    <div class="ghost-label">Add Component</div>
                    <label class="ghost-component-picker">
                      <select
                        aria-label="Row component type"
                        data-field="row-details-new-component-type"
                        data-row-details-key="${deps.escapeAttr(addKey)}"
                      >
                        <option value=""${!(state.addComponentBySection[addKey] ?? '').trim() ? ' selected' : ''}>Select component</option>
                        ${deps.renderComponentOptions(state.addComponentBySection[addKey] ?? '')}
                      </select>
                    </label>
                  </div>
                  <div class="link-inline-actions reusable-save-actions">
                    <button type="button" class="ghost" data-modal-action="close">Cancel</button>
                    <button type="button" class="ghost" data-modal-action="db-table-row-component-clear">Remove</button>
                    <button type="button" class="secondary" data-modal-action="db-table-row-component-save">Save</button>
                  </div>`
              : `<div class="ghost-section-card add-ghost db-table-row-component-ghost" data-action="db-table-row-component-add-block" data-section-key="${deps.escapeAttr(
                state.dbTableRowComponentModal.sectionKey
              )}">
                    <div class="ghost-plus-big">${plusIcon()}</div>
                    <div class="ghost-label">Add Component</div>
                    <label class="ghost-component-picker">
                      <select
                        aria-label="Row component type"
                        data-field="row-details-new-component-type"
                        data-row-details-key="${deps.escapeAttr(addKey)}"
                      >
                        <option value=""${!(state.addComponentBySection[addKey] ?? '').trim() ? ' selected' : ''}>Select component</option>
                        ${deps.renderComponentOptions(state.addComponentBySection[addKey] ?? '')}
                      </select>
                    </label>
                  </div>
                  <div class="link-inline-actions reusable-save-actions">
                    <button type="button" class="ghost" data-modal-action="close">Cancel</button>
                  </div>`
        }
            ${(rowModal.mode === 'raw' ? rawPreviewBlocks : attachedBlocks).length > 0
          ? (rowModal.mode === 'raw' ? rawPreviewBlocks : attachedBlocks)
            .map(
              (block) => `<div class="reader-block slot-center" style="${deps.escapeAttr(sanitizeInlineCss(block.schema.css))}">
                        ${renderReaderBlock(section, block)}
                      </div>`
            )
            .join('')
          : rowModal.readOnly
            ? '<div class="plugin-placeholder">No attached component found for this row.</div>'
            : rowModal.mode === 'raw'
              ? '<div class="plugin-placeholder">Enter valid HVY fragments to preview them here.</div>'
              : ''
        }
          </section>
        </div>
      `;
    }

    return renderSectionMetaModal();
  }

  function renderReusableFlavorManagerModal(): string {
    const modal = state.reusableDefinitionEditModal;
    const manager = modal?.flavorManager;
    if (!modal || !manager) return '';
    const definition = modal.kind === 'component'
      ? getComponentDefsFromMeta(state.documentMeta)[modal.index]
      : getSectionDefsFromMeta(state.documentMeta)[modal.index];
    if (!definition) return '';
    const flavors = definition.flavors ?? [];
    const modalTitle = manager.mode === 'create' ? `New ${definition.name} Flavor` : `${definition.name} Flavors`;
    if (manager.mode === 'create') {
      const sourceFlavor = manager.sourceIndex == null ? null : flavors[manager.sourceIndex] ?? null;
      return `
        <div id="modalRoot" class="modal-root">
          <div class="modal-overlay" data-modal-action="reusable-definition-flavor-manager-close"></div>
          <section class="modal-panel reusable-flavor-manager-modal">
            <div class="modal-head">
              <h3>${deps.escapeHtml(modalTitle)}</h3>
              <button type="button" class="ghost remove-x" data-modal-action="reusable-definition-flavor-manager-close" aria-label="Close ${deps.escapeAttr(modalTitle)}" title="Close">${closeIcon()}</button>
            </div>
            <p class="muted">Starts as a copy of ${deps.escapeHtml(sourceFlavor?.name ?? definition.name)}.</p>
            ${manager.error ? `<div class="raw-editor-error" role="alert">${deps.escapeHtml(manager.error)}</div>` : ''}
            <div class="reusable-flavor-creator-fields">
              <label><span>Name</span><input data-field="builder-flavor-creator-name" value="${deps.escapeAttr(manager.draftName)}" autofocus /></label>
              <label><span>Description</span><textarea data-field="builder-flavor-creator-description" rows="3" placeholder="Describe when this flavor should be used.">${deps.escapeHtml(manager.draftDescription)}</textarea></label>
            </div>
            <div class="link-inline-actions reusable-save-actions">
              <button type="button" class="ghost" data-modal-action="reusable-definition-flavor-manager-close">Cancel</button>
              <button type="button" class="secondary" data-modal-action="reusable-definition-flavor-manager-create">Create Flavor</button>
            </div>
          </section>
        </div>`;
    }
    if (flavors.length === 0) return '';
    const selectedIndex = Math.max(0, Math.min(manager.selectedIndex, flavors.length - 1));
    const selectedFlavor = flavors[selectedIndex]!;
    const previewHtml = renderReusableFlavorPreview(modal.kind, definition.name, selectedFlavor, selectedIndex);
    return `
      <div id="modalRoot" class="modal-root">
        <div class="modal-overlay" data-modal-action="reusable-definition-flavor-manager-close"></div>
        <section class="modal-panel reusable-flavor-manager-modal">
          <div class="modal-head">
            <h3>${deps.escapeHtml(modalTitle)}</h3>
            <button type="button" class="ghost remove-x" data-modal-action="reusable-definition-flavor-manager-close" aria-label="Close ${deps.escapeAttr(modalTitle)}" title="Close">${closeIcon()}</button>
          </div>
          <label class="reusable-flavor-manager-picker"><span>Flavor</span><select data-field="builder-flavor-manager-picker">${flavors.map((flavor, index) => `<option value="${index}"${index === selectedIndex ? ' selected' : ''}>${deps.escapeHtml(flavor.name)}</option>`).join('')}<option value="new">Add Flavor…</option></select></label>
          ${selectedFlavor.description?.trim() ? `<p class="muted">${deps.escapeHtml(selectedFlavor.description.trim())}</p>` : ''}
          <div class="reusable-flavor-preview">${previewHtml}</div>
          <div class="link-inline-actions reusable-save-actions">
            <button type="button" class="ghost" data-modal-action="reusable-definition-flavor-manager-main">Edit Main Template</button>
            <button type="button" class="secondary" data-modal-action="reusable-definition-flavor-manager-edit">Edit Flavor</button>
          </div>
        </section>
      </div>`;
  }

  function renderReusableFlavorPreview(kind: 'component' | 'section', definitionName: string, flavor: any, flavorIndex: number): string {
    if (kind === 'component') {
      const template = flavor.template ?? (flavor.schema ? {
        id: `template-flavor-preview-${flavorIndex}`,
        text: '',
        schema: schemaFromUnknown({ ...(flavor.schema ?? {}), component: definitionName }, new WeakSet<object>(), state.documentMeta),
        schemaMode: false,
      } : null);
      if (!template) return '<p class="muted">This flavor has no component preview.</p>';
      const previewSection = createEmptySectionWithMeta('text', false, state.documentMeta);
      previewSection.key = `__reusable_flavor_preview__:${definitionName}:${flavorIndex}`;
      return renderReaderBlock(previewSection, template, { ignoreReaderSessionState: true });
    }
    const template = flavor.template as VisualSection | undefined;
    if (!template) return '<p class="muted">This flavor has no section preview.</p>';
    return `<div class="reusable-flavor-section-preview"><strong>${deps.escapeHtml(template.title)}</strong>${template.blocks.map((block) => renderReaderBlock(template, block, { ignoreReaderSessionState: true })).join('')}</div>`;
  }

  function renderNestedTemplateMetaModal(): string {
    if (!state.reusableDefinitionEditModal) {
      return '';
    }
    if (state.componentMetaModal) {
      return renderComponentMetaModal();
    }
    if (state.modalSectionKey) {
      return renderSectionMetaModal();
    }
    return '';
  }

  function renderComponentMetaModal(): string {
    if (!state.componentMetaModal) {
      return '';
    }
    const block = deps.findBlockByIds(state.componentMetaModal.sectionKey, state.componentMetaModal.blockId);
    if (!block) {
      return '';
    }
    return `
      <div id="modalRoot" class="modal-root">
        <div class="modal-overlay" data-modal-action="close-overlay"></div>
        <section class="modal-panel component-meta-modal">
          <div class="modal-head">
            <h3>Component Meta: ${deps.escapeHtml(block.schema.component)}</h3>
            <div class="modal-head-actions">
              <button
                type="button"
                class="ghost lock-toggle-button"
                data-modal-action="toggle-component-lock"
                data-section-key="${deps.escapeAttr(state.componentMetaModal.sectionKey)}"
                data-block-id="${deps.escapeAttr(state.componentMetaModal.blockId)}"
                aria-pressed="${block.schema.lock ? 'true' : 'false'}"
                title="${block.schema.lock ? 'Unlock' : 'Lock'}"
                aria-label="${block.schema.lock ? 'Unlock' : 'Lock'}"
              >${block.schema.lock ? '🔓 Unlock' : '🔒 Lock'}</button>
              <button type="button" class="hvy-button" data-modal-action="close">Close</button>
            </div>
          </div>
          <p class="muted">Meta is optional and can be used by readers, indexing, and plugins.</p>
          ${deps.renderBlockMetaFields(state.componentMetaModal.sectionKey, block)}
        </section>
      </div>
    `;
  }

  function renderCaptionTextModal(): string {
    const modal = state.captionTextModal;
    if (!modal) {
      return '';
    }
    const block = deps.findBlockByIds(modal.target.sectionKey, modal.target.blockId);
    if (!block) {
      return '';
    }
    const caption = modal.target.kind === 'image'
      ? block.schema.kind === 'image' ? normalizeTextCaption(block.schema.caption) : null
      : normalizeTextCaption(block.schema.pluginConfig[modal.target.configKey]);
    const draft = caption ?? createDefaultTextCaption();
    const helpers = deps.getComponentRenderHelpers();
    const align = draft.schema.align;
    const alignStyle = align === 'left' ? '' : ` style="text-align: ${deps.escapeAttr(align)};"`;
    return `
      <div id="modalRoot" class="modal-root">
        <div class="modal-overlay" data-modal-action="close-overlay"></div>
        <div class="caption-text-modal-shell" role="dialog" aria-modal="true" aria-labelledby="captionTextModalTitle">
          <section class="modal-panel component-meta-modal caption-text-modal">
            <div class="modal-head">
              <h3 id="captionTextModalTitle">${deps.escapeHtml(modal.title)}</h3>
            </div>
            <div class="caption-text-modal-editor">
              ${helpers.renderRichToolbar(modal.target.sectionKey, modal.target.blockId, {
      field: 'caption-rich',
      includeDismiss: false,
      includeAlign: true,
      align,
      currentMarkdown: draft.text,
      textLineStyles: helpers.getTextLineStyles?.() ?? {},
    })}
              <div
                class="rich-editor caption-rich-editor"
                contenteditable="true"
                spellcheck="true"
                data-section-key="${deps.escapeAttr(modal.target.sectionKey)}"
                data-block-id="${deps.escapeAttr(modal.target.blockId)}"
                data-field="caption-rich"
                ${alignStyle}
              >${helpers.markdownToEditorHtml(draft.text)}</div>
            </div>
            <div class="caption-text-modal-preview">
              <div class="caption-text-modal-preview-label">Preview</div>
              <figcaption class="image-caption"${alignStyle}>${renderTextCaptionHtml(draft, helpers)}</figcaption>
            </div>
          </section>
          <button type="button" class="ghost remove-x caption-text-modal-close" data-modal-action="close" aria-label="Close ${deps.escapeAttr(modal.title)}" title="Close">${closeIcon()}</button>
        </div>
      </div>
    `;
  }

  function renderSectionMetaModal(): string {
    if (!state.modalSectionKey) {
      return '';
    }

    const section = deps.findSectionByKey(state.documentSections, state.modalSectionKey);
    if (!section) {
      return '';
    }

    return `
      <div id="modalRoot" class="modal-root">
        <div class="modal-overlay" data-modal-action="close-overlay"></div>
        <section class="modal-panel section-meta-modal">
          <div class="modal-head">
            <h3 id="modalTitle">Section Meta: ${deps.escapeHtml(deps.formatSectionTitle(section.title))} <code>#${deps.escapeHtml(
      deps.getSectionId(section)
    )}</code></h3>
            <div class="modal-head-actions">
              <button
                type="button"
                class="ghost lock-toggle-button"
                data-modal-action="toggle-section-lock"
                data-section-key="${deps.escapeAttr(section.key)}"
                aria-pressed="${section.lock ? 'true' : 'false'}"
                title="${section.lock ? 'Unlock' : 'Lock'}"
                aria-label="${section.lock ? 'Unlock' : 'Lock'}"
              >${section.lock ? '🔓 Unlock' : '🔒 Lock'}</button>
              <button type="button" class="hvy-button" data-modal-action="close">Close</button>
            </div>
          </div>
          <p class="muted">Edit section-level metadata and reader styling.</p>
          <div class="modal-field-stack">
            <label>
              <span>Custom ID (optional)</span>
              <input
                data-section-key="${deps.escapeAttr(section.key)}"
                data-field="section-custom-id"
                value="${deps.escapeAttr(section.customId)}"
                placeholder="Blank keeps generated ID"
              />
            </label>
            ${renderCssFieldWithVisualEditor({
      label: 'Style via CSS',
      value: section.css,
      textareaId: 'modalCssInput',
      textareaRows: 3,
      textareaPlaceholder: 'padding: 0.75rem; border-radius: 8px;',
      ariaLabelPrefix: 'Section',
    })}
            <label>
              <span>Tags</span>
              ${renderTagEditor(
      'section-tags',
      section.tags,
      { sectionKey: section.key, placeholder: 'Add a tag' },
      { escapeAttr: deps.escapeAttr, escapeHtml: deps.escapeHtml }
    )}
            </label>
            <label>
              <span class="description-label-with-action">Description${section.description.trim()
        ? ''
        : ` <button type="button" class="ghost inline-generate-description" data-action="generate-section-description" data-section-key="${deps.escapeAttr(section.key)}">Generate</button>`
      }</span>
              <textarea
                rows="3"
                data-section-key="${deps.escapeAttr(section.key)}"
                data-field="section-description"
              >${deps.escapeHtml(section.description)}</textarea>
            </label>
            <div style="display: flex; gap: 1rem; flex-wrap: wrap;">
              <label class="checkbox-label">
                <input
                  type="checkbox"
                  data-section-key="${deps.escapeAttr(section.key)}"
                  data-field="section-contained"
                  ${section.contained ? 'checked' : ''}
                />
                Contained
              </label>
              <label class="checkbox-label">
                <input
                  type="checkbox"
                  data-section-key="${deps.escapeAttr(section.key)}"
                  data-field="section-highlight"
                  ${section.highlight ? 'checked' : ''}
                />
                Highlight
              </label>
              <label class="checkbox-label">
                <input
                  type="checkbox"
                  data-section-key="${deps.escapeAttr(section.key)}"
                  data-field="section-priority"
                  ${section.priority ? 'checked' : ''}
                />
                Priority
              </label>
              <label class="checkbox-label">
                <input
                  type="checkbox"
                  data-section-key="${deps.escapeAttr(section.key)}"
                  data-field="section-editor-only"
                  ${section.editorOnly ? 'checked' : ''}
                />
                Editor Only
              </label>
              <label class="checkbox-label">
                <input
                  type="checkbox"
                  data-section-key="${deps.escapeAttr(section.key)}"
                  data-field="section-exclude-from-import"
                  ${section.excludeFromImport ? 'checked' : ''}
                />
                Exclude From Import
              </label>
              ${isPdfReaderDocument() ? `<label class="checkbox-label">
                <input
                  type="checkbox"
                  data-section-key="${deps.escapeAttr(section.key)}"
                  data-field="section-start-on-new-page"
                  ${section.startOnNewPage ? 'checked' : ''}
                />
                Start on new page
              </label>` : ''}
            </div>
          </div>
        </section>
      </div>
    `;
  }

  function renderLinkInlineModal(): string {
    return `
      <div id="linkInlineModal" class="link-inline-modal" aria-hidden="true">
        <div class="link-inline-overlay" data-link-modal-action="cancel"></div>
        <section class="link-inline-panel">
          <h4>Add Link</h4>
          <div class="link-target-modes" role="tablist" aria-label="Link target type">
            <button type="button" class="link-target-mode is-active" data-link-target-mode="web" role="tab" aria-selected="true">Web</button>
            <button type="button" class="link-target-mode" data-link-target-mode="document" role="tab" aria-selected="false">This Document</button>
            ${state.crossDocumentLinksEnabled ? '<button type="button" class="link-target-mode" data-link-target-mode="workspace" role="tab" aria-selected="false">Workspace</button>' : ''}
            <button type="button" class="link-target-mode" data-link-target-mode="attachment" role="tab" aria-selected="false">Attachment</button>
          </div>
          <label class="link-target-input-wrap">
            <span data-link-target-input-label="true">Web address</span>
            <input id="linkInlineInput" placeholder="https://... or mailto:..." />
          </label>
          ${renderLinkDocumentPicker()}
          ${renderLinkAttachmentPicker()}
          <div class="link-inline-actions">
            <button type="button" class="ghost" data-link-modal-action="cancel">Cancel</button>
            <button type="button" class="secondary" data-link-modal-action="apply">Apply</button>
          </div>
        </section>
      </div>
    `;
  }

  function renderWarnings(): string {
    const duplicateIds = deps.findDuplicateSectionIds(state.documentSections);
    if (duplicateIds.length === 0) {
      return '';
    }
    return duplicateIds
      .map((id) => `<div class="warn">Duplicate section id detected: <code>${deps.escapeHtml(id)}</code></div>`)
      .join('');
  }

  function getTemplateVariableXrefTargetTagFilter(definition: ComponentDefinition | undefined, variableName: string): string {
    const schema = definition?.template?.schema ?? definition?.schema;
    const target = schema?.xrefTarget ?? '';
    if (!schema || !target || !templateStringContainsVariable(target, variableName)) {
      return '';
    }
    return schema.xrefTargetTagFilter.trim();
  }

  function templateStringContainsVariable(value: string, variableName: string): boolean {
    const escaped = variableName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`{%\\s*${escaped}\\s*(?:\\|\\s*(?:text|block)\\s*)?%}`).test(value);
  }

  function humanizeComponentName(name: string): string {
    return name
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()
      .replace(/\b\w/g, (letter) => letter.toUpperCase());
  }

  return {
    renderNavigation,
    renderReaderSections,
    renderExpandableModals,
    renderSidebarSections,
    renderSidebarHelpBalloon,
    renderReaderSection,
    renderReaderBlock,
    renderReaderGridBlocks,
    renderReaderBlocks,
    renderReaderListBlocks,
    orderReaderBlocks,
    orderReaderListBlocks,
    isReaderViewPrioritizedBlock,
    renderThemeEditor,
    renderModal,
    renderLinkInlineModal,
    renderWarnings,
    recordReaderSectionHeight,
    recordReaderBlockHeight,
  };
}
