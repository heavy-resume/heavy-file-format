import { stringifyYamlUnfolded } from './hvy/yaml-stringify';
import type { BlockSchema, GridItem, TableRow, VisualBlock, VisualSection } from './editor/types';
import type { HvySection, JsonObject } from './hvy/types';
import { parseHvy } from './hvy/parser';
import { convertMarkdownToHvyDocument } from './markdown-import';
import type { DocumentAttachment, VisualDocument } from './types';
import {
  attachStoreToDocument,
  createLazyAttachmentStore,
  ensureDocumentAttachmentStore,
  getAttachmentDescriptors,
  type HvyAttachmentDescriptor,
} from './attachment-store';
import { makeId, sanitizeOptionalId } from './utils';
import { resolveBaseComponentFromMeta, isBuiltinComponentName, getComponentDefsFromMeta } from './component-definition-helpers';
import { resolveReusableTemplateTokensInBlock } from './reusable-template-values';
import {
  DEFAULT_READER_MAX_WIDTH,
  DEFAULT_SIDEBAR_MAX_WIDTH,
  DEFAULT_SECTION_CSS,
  defaultBlockSchema,
  schemaFromUnknown,
  createEmptyBlock,
  getDefaultSectionContained,
  normalizeReusableComponentDefinitions,
  normalizeReusableSectionDefinitions,
  parseTableColumnProperties,
  readSectionImportFlags,
} from './document-factory';
import { isPdfAllowedDocumentComponentInstance, isPdfDocument } from './pdf-document-rules';
import { decryptDocumentEnvelopeBytes, isEncryptedDocumentBytes, markDocumentEncrypted, type HvyEncryptionOptions } from './encryption';
import { decryptEncryptedComponents } from './encrypted-component-reader';
import { classifyXrefTarget } from './workspace-links';
import { validateDocumentMetadata } from './document-metadata';
import { parseStaticTableValueMarkdown, serializeStaticTableValueMarkdown } from './table-value-markdown';
import { isReservedHvyPluginName, normalizeHvyPluginDeclarations } from './plugins/declarations';
import { visitBlocks } from './block-traversal';

export interface HvyDiagnostic {
  severity: 'warning' | 'error';
  code: string;
  message: string;
}

export interface DeserializeDocumentResult {
  document: VisualDocument;
  diagnostics: HvyDiagnostic[];
}

export const HVY_TAIL_SENTINEL = '--HVY-TAIL--';

export function deserializeDocument(text: string, extension: VisualDocument['extension']): VisualDocument {
  return deserializeDocumentWithDiagnostics(text, extension).document;
}

export function deserializeDocumentBytes(bytes: Uint8Array, extension: VisualDocument['extension']): VisualDocument {
  return deserializeDocumentBytesWithDiagnostics(bytes, extension).document;
}

export async function deserializeDocumentBytesAsync(
  bytes: Uint8Array,
  extension: VisualDocument['extension'],
  options?: { encryption?: HvyEncryptionOptions | null }
): Promise<VisualDocument> {
  if (extension === '.md') {
    return deserializeDocumentBytes(bytes, extension);
  }
  const decrypted = isEncryptedDocumentBytes(bytes)
    ? await decryptDocumentEnvelopeBytes(bytes, options?.encryption ?? null)
    : { bytes, keyId: '' };
  const document = deserializeDocumentBytes(decrypted.bytes, extension);
  if (decrypted.keyId) {
    markDocumentEncrypted(document, decrypted.keyId);
  }
  await decryptEncryptedComponents(document, options?.encryption ?? null);
  return document;
}

export function deserializeDocumentWithDiagnostics(
  text: string,
  extension: VisualDocument['extension']
): DeserializeDocumentResult {
  if (extension === '.md') {
    return {
      document: convertMarkdownToHvyDocument(text),
      diagnostics: [],
    };
  }

  const extractedTail = splitSerializedTailText(text);
  const parsed = parseHvy(extractedTail.text, extension);
  const meta = { ...parsed.meta };
  if (typeof meta.hvy_version === 'undefined') {
    meta.hvy_version = 0.1;
  }
  if (typeof meta.reader_max_width === 'undefined') {
    meta.reader_max_width = DEFAULT_READER_MAX_WIDTH;
  }
  if (typeof meta.sidebar_max_width === 'undefined') {
    meta.sidebar_max_width = DEFAULT_SIDEBAR_MAX_WIDTH;
  }
  if (typeof meta.section_defaults === 'undefined') {
    meta.section_defaults = { css: DEFAULT_SECTION_CSS };
  }
  normalizeReusableComponentDefinitions(meta);
  normalizeReusableSectionDefinitions(meta);

  const diagnostics = parsed.errors.map((message) => mapParserErrorToDiagnostic(message));
  const document: VisualDocument = {
    extension,
    meta,
    sections: parsed.sections.map((section) => mapParsedSection(section, meta, diagnostics)),
    attachments: extractedTail.attachments,
  };
  ensureDocumentAttachmentStore(document);

  validateDocumentSemantics(document, diagnostics);

  return {
    document,
    diagnostics,
  };
}

export function deserializeDocumentBytesWithDiagnostics(
  bytes: Uint8Array,
  extension: VisualDocument['extension']
): DeserializeDocumentResult {
  if (extension === '.md') {
    return deserializeDocumentWithDiagnostics(new TextDecoder().decode(bytes), extension);
  }

  const extractedTail = splitSerializedTailBytes(bytes);
  const result = deserializeDocumentWithDiagnostics(extractedTail.text, extension);
  attachStoreToDocument(result.document, extractedTail.attachmentStore);
  return result;
}

/**
 * A section fragment as a document with the given front matter, so it parses with that document's component and
 * section definitions. Unlike `wrapHvyFragmentAsDocument`, it adds no section: the fragment brings its own.
 */
export function wrapHvySectionFragmentAsDocument(source: string, meta: JsonObject): string {
  return `---
${stringifyYamlUnfolded(meta).trimEnd()}
---

${source.trim()}
`;
}

export function wrapHvyFragmentAsDocument(
  source: string,
  options?: { sectionId?: string; title?: string; meta?: JsonObject }
): string {
  const sectionId = options?.sectionId?.trim() || 'rsp';
  const title = options?.title?.trim() || 'Response';
  const meta: JsonObject = {
    hvy_version: 0.1,
    reader_max_width: DEFAULT_READER_MAX_WIDTH,
    sidebar_max_width: DEFAULT_SIDEBAR_MAX_WIDTH,
    section_defaults: {
      css: DEFAULT_SECTION_CSS,
    },
    ...(options?.meta ?? {}),
  };
  const frontMatter = stringifyYamlUnfolded(meta).trimEnd();
  return `---
${frontMatter}
---

<!--hvy: {"id":"${escapeHvyJsonString(sectionId)}"}-->
#! ${title}

${source.trim()}
`;
}

export function getHvyResponseDiagnostics(source: string): HvyDiagnostic[] {
  return deserializeDocumentWithDiagnostics(wrapHvyFragmentAsDocument(source), '.hvy').diagnostics;
}

export function getHvyDiagnosticUsageHint(diagnostic: HvyDiagnostic): string {
  switch (diagnostic.code) {
    case 'invalid_front_matter':
      return 'Use valid YAML between `---` lines, or omit front matter.';
    case 'invalid_doc_directive_json':
      return 'Document directives must be JSON objects like `<!--hvy:doc {}-->`.';
    case 'invalid_css_directive_json':
      return 'CSS directives must be JSON objects like `<!--hvy:css {}-->`.';
    case 'invalid_section_directive_json':
      return 'Section directives must be JSON objects like `<!--hvy: {"id":"section-id"}-->`.';
    case 'unclosed_css_fence':
      return 'Close CSS blocks with the same fence, for example ```css ... ```.';
    case 'invalid_block_directive_json':
      return 'Component directives must use JSON objects like `<!--hvy:text {}-->`.';
    case 'invalid_slot_index':
      return 'Indexed slots use numeric indexes like `<!--hvy:component-list:0 {}-->`.';
    case 'expandable_slot_without_parent':
      return 'Put expandable slots under `<!--hvy:expandable {}-->`, then add `stub` or `content`.';
    case 'grid_slot_without_parent':
      return 'Put grid slots under `<!--hvy:grid {"gridColumns":2}-->`, then add `<!--hvy:grid:0 {}-->`.';
    case 'component_list_slot_without_parent':
      return 'Put list slots under `<!--hvy:component-list {"componentListComponent":"text"}-->`.';
    case 'container_slots_not_supported':
      return 'Put child blocks directly under `<!--hvy:container {}-->`; container slot directives are not used.';
    case 'table_detail_slots_not_supported':
      return 'Tables are non-interactive in HVY. Wrap the table in `<!--hvy:expandable {}-->` for reveal/hide behavior.';
    case 'expandable_missing_content':
      return 'An expandable needs a content slot like `<!--hvy:expandable:content {}-->`.';
    case 'xref_card_missing_title':
      return 'An xref-card needs `xrefTitle`, for example `<!--hvy:xref-card {"xrefTitle":"Label"}-->`.';
    case 'xref_card_missing_target':
      return 'Add `xrefTarget`, for example `<!--hvy:xref-card {"xrefTarget":"section-id"}-->`.';
    case 'xref_card_invalid_target':
      return 'Use a local id, `#id`, `./relative.hvy`, `../relative.hvy`, or `/workspace/path.hvy`; URL schemes are not valid xref targets.';
    default:
      return 'Return valid HVY with proper section and component directives.';
  }
}

function mapParsedSection(section: HvySection, documentMeta: JsonObject, diagnostics: HvyDiagnostic[]): VisualSection {
  const sectionMeta = section.meta as JsonObject;
  const customId = sanitizeOptionalId(typeof sectionMeta.id === 'string' ? sectionMeta.id : section.id);
  const blocks = parseBlocks(section.contentMarkdown, sectionMeta, documentMeta, diagnostics, section.title || section.id || 'Untitled Section');

  return {
    key: makeId('section'),
    customId,
    customIdGenerated: section.idGenerated === true && typeof sectionMeta.id !== 'string',
    contained: typeof sectionMeta.contained === 'boolean' ? sectionMeta.contained : getDefaultSectionContained(documentMeta),
    editorOnly: sectionMeta.editorOnly === true,
    lock: sectionMeta.lock === true,
    idEditorOpen: false,
    isGhost: false,
    title: section.title || 'Untitled Section',

    expanded: sectionMeta.expanded === false ? false : true,
    highlight: sectionMeta.highlight === true,
    priority: sectionMeta.priority === true,
    startOnNewPage: sectionMeta.startOnNewPage === true,
    css: typeof sectionMeta.css === 'string' ? sectionMeta.css : '',
    tags: typeof sectionMeta.tags === 'string' ? sectionMeta.tags : '',
    description: typeof sectionMeta.description === 'string' ? sectionMeta.description : '',
    location: sectionMeta.location === 'sidebar' ? 'sidebar' : 'main',
    hideIfUnmodified: sectionMeta.hideIfUnmodified === true,
    ...readSectionImportFlags(sectionMeta),
    templateKey: typeof sectionMeta.templateKey === 'string' ? sectionMeta.templateKey : undefined,
    blocks,
  };
}

function parseBlocks(
  contentMarkdown: string,
  sectionMeta: JsonObject,
  documentMeta: JsonObject,
  diagnostics: HvyDiagnostic[],
  sectionLabel: string
): VisualBlock[] {
  const schemas = Array.isArray(sectionMeta.blocks) ? (sectionMeta.blocks as JsonObject[]) : [];
  const lines = contentMarkdown.split(/\r?\n/);
  const directivePattern = /^<!--hvy:([a-z][a-z0-9-]*(?::[a-z0-9-]+)*)\s*(\{.*\})\s*-->$/i;

  type BlockAttach =
    | { kind: 'top' }
    | { kind: 'expandable'; parent: VisualBlock; part: 0 | 1 }
    | { kind: 'grid'; parent: VisualBlock; meta: JsonObject }
    | { kind: 'component-list'; parent: VisualBlock; slotIndex?: number }
    | { kind: 'container'; parent: VisualBlock };
  type StructuredFrame =
    | { kind: 'component'; block: VisualBlock; attach: BlockAttach; indent: number }
    | { kind: 'slot-expandable'; parent: VisualBlock; part: 0 | 1; indent: number }
    | { kind: 'slot-grid'; parent: VisualBlock; meta: JsonObject; indent: number }
    | { kind: 'slot-component-list'; parent: VisualBlock; slotIndex: number; indent: number };

  const blocks: VisualBlock[] = [];
  const frames: StructuredFrame[] = [];
  const definitionsByName = new Map(getComponentDefsFromMeta(documentMeta).map((item) => [item.name, item] as const));
  const componentListOrder = new WeakMap<VisualBlock, Array<{ block: VisualBlock; slotIndex: number | null; sequence: number }>>();
  const schemasWithInlineTableRows = new WeakSet<BlockSchema>();
  let currentText: string[] = [];
  let currentSchema: BlockSchema = defaultBlockSchema();
  let currentAttach: BlockAttach = { kind: 'top' };
  let currentHasDirective = false;
  let currentIndent = 0;
  let currentTextIndent = 0;
  let sequenceCounter = 0;
  let markdownFence: { marker: string; length: number } | null = null;

  const resolveParsedBase = (componentName: string): string => {
    if (isBuiltinComponentName(componentName)) {
      return componentName;
    }
    const defs = Array.isArray(documentMeta.component_defs) ? (documentMeta.component_defs as JsonObject[]) : [];
    const def = defs.find((item) => item && typeof item.name === 'string' && item.name === componentName);
    return typeof def?.baseType === 'string' ? def.baseType : 'text';
  };
  const schemaFromDirectivePayload = (componentName: string, parsed: JsonObject): BlockSchema => {
    const defs = Array.isArray(documentMeta.component_defs) ? (documentMeta.component_defs as JsonObject[]) : [];
    const def = defs.find((item) => item && typeof item.name === 'string' && item.name === componentName);
    const defSchema = def?.schema && typeof def.schema === 'object' && !Array.isArray(def.schema) ? (def.schema as JsonObject) : null;
    const schema = schemaFromUnknown({ ...(defSchema ?? {}), ...parsed, component: componentName }, new WeakSet<object>(), documentMeta);
    if (Object.prototype.hasOwnProperty.call(parsed, 'tableRows')) {
      schemasWithInlineTableRows.add(schema);
    }
    return schema;
  };

  const flush = (): void => {
    if (!currentHasDirective && currentText.length === 0) {
      return;
    }
    const normalizedText = normalizeParsedBlockText(currentText, currentTextIndent);
    if (!currentHasDirective && normalizedText.trim().length === 0) {
      currentText = [];
      return;
    }
    // When plain text appears inside an open container frame (no explicit directive
    // set the attach), implicitly route it into that container rather than top level.
    let effectiveAttach = currentAttach;
    if (!currentHasDirective && effectiveAttach.kind === 'top') {
      effectiveAttach = getCurrentAttach();
    }
    const parsedTableRows = currentSchema.kind === 'table'
      ? parseStaticTableValueMarkdown(normalizedText, currentSchema.tableColumns.length)
      : null;
    if (parsedTableRows && !schemasWithInlineTableRows.has(currentSchema)) {
      currentSchema.tableRows = parsedTableRows;
    }
    const block: VisualBlock = {
      id: makeId('block'),
      text: parsedTableRows ? '' : normalizedText,
      schema: currentSchema,
      schemaMode: false,
    };
    attachBlock(block, effectiveAttach);
    currentText = [];
    currentSchema = defaultBlockSchema();
    currentAttach = { kind: 'top' };
    currentHasDirective = false;
    currentTextIndent = 0;
  };

  const closeFrame = (): void => {
    flush();
    const frame = frames.pop();
    if (frame?.kind === 'component') {
      attachBlock(frame.block, frame.attach);
    }
  };

  const closeFramesUntil = (parentBase: string | null): VisualBlock | undefined => {
    flush();
    if (parentBase === null) {
      while (frames.length > 0) {
        closeFrame();
      }
      return undefined;
    }
    while (frames.length > 0) {
      const frame = frames[frames.length - 1];
      if (frame.kind === 'component' && resolveParsedBase(frame.block.schema.component) === parentBase) {
        break;
      }
      closeFrame();
    }
    const frame = frames[frames.length - 1];
    return frame?.kind === 'component' ? frame.block : undefined;
  };

  const closeFramesAtOrAboveIndent = (indent: number): void => {
    flush();
    while (frames.length > 0 && shouldCloseFrameForIndent(frames[frames.length - 1], indent)) {
      closeFrame();
    }
  };

  const getCurrentAttach = (): BlockAttach => {
    const frame = frames[frames.length - 1];
    if (!frame) {
      return { kind: 'top' };
    }
    if (frame.kind === 'slot-expandable') {
      return { kind: 'expandable', parent: frame.parent, part: frame.part };
    }
    if (frame.kind === 'slot-grid') {
      return { kind: 'grid', parent: frame.parent, meta: frame.meta };
    }
    if (frame.kind === 'slot-component-list') {
      return { kind: 'component-list', parent: frame.parent, slotIndex: frame.slotIndex };
    }
    const base = resolveParsedBase(frame.block.schema.component);
    if (base === 'component-list') {
      return { kind: 'component-list', parent: frame.block };
    }
    if (base === 'container') {
      return { kind: 'container', parent: frame.block };
    }
    return { kind: 'top' };
  };

  const findOrCreateParentFrame = (
    parentBase: 'expandable' | 'grid' | 'component-list' | 'container',
    lineNumber: number,
    code: HvyDiagnostic['code'],
    message: string
  ): VisualBlock => {
    const parent = closeFramesUntil(parentBase);
    if (parent) {
      return parent;
    }
    diagnostics.push({
      severity: 'warning',
      code,
      message: formatSectionDiagnostic(sectionLabel, lineNumber, message),
    });
    const fallback = createEmptyBlock(parentBase, true);
    frames.push({
      kind: 'component',
      block: fallback,
      attach: { kind: 'top' },
      indent: Math.max(0, currentIndent - 1),
    });
    return fallback;
  };

  const attachBlock = (block: VisualBlock, attach: BlockAttach): void => {
    // A document instance never keeps unresolved template tokens: anything the instance did not
    // override falls back to its definition, which still holds `{% variable %}` placeholders.
    // Builtin blocks have no definition to inherit from, and nested ones are covered when their
    // component-template ancestor is attached.
    const definition = definitionsByName.get(block.schema.component);
    if (definition) {
      resolveReusableTemplateTokensInBlock(block, definition);
    }
    if (attach.kind === 'expandable') {
      if (attach.part === 0) {
        attach.parent.schema.expandableStubBlocks.children.push(block);
      } else {
        attach.parent.schema.expandableContentBlocks.children.push(block);
      }
      return;
    }
    if (attach.kind === 'grid') {
      const authoredId = typeof attach.meta.id === 'string' && attach.meta.id.trim().length > 0 ? attach.meta.id : '';
      attach.parent.schema.gridItems.push({
        id: authoredId || makeId('griditem'),
        idGenerated: !authoredId,
        css: typeof attach.meta.css === 'string' ? attach.meta.css : '',
        block,
      });
      return;
    }
    if (attach.kind === 'component-list') {
      const items = componentListOrder.get(attach.parent) ?? [];
      items.push({
        block,
        slotIndex: typeof attach.slotIndex === 'number' ? attach.slotIndex : null,
        sequence: sequenceCounter++,
      });
      items.sort((left, right) => {
        if (left.slotIndex === null && right.slotIndex === null) {
          return left.sequence - right.sequence;
        }
        if (left.slotIndex === null) {
          return -1;
        }
        if (right.slotIndex === null) {
          return 1;
        }
        if (left.slotIndex !== right.slotIndex) {
          return left.slotIndex - right.slotIndex;
        }
        return left.sequence - right.sequence;
      });
      componentListOrder.set(attach.parent, items);
      attach.parent.schema.componentListBlocks = items.map((item) => item.block);
      return;
    }
    if (attach.kind === 'container') {
      attach.parent.schema.containerBlocks.push(block);
      return;
    }
    blocks.push(block);
  };

  const openOrQueueBlock = (schema: BlockSchema, attach: BlockAttach): void => {
    const base = resolveParsedBase(schema.component);
    if (base === 'expandable') {
      schema.expandableStubBlocks = { lock: false, children: [] };
      schema.expandableContentBlocks = { lock: false, children: [] };
    } else if (base === 'grid') {
      schema.gridItems = [];
    } else if (base === 'component-list') {
      schema.componentListBlocks = [];
    } else if (base === 'container') {
      schema.containerBlocks = [];
    } else {
      currentSchema = schema;
      currentAttach = attach;
      currentHasDirective = true;
      currentTextIndent = currentIndent + 1;
      return;
    }

    frames.push({
      kind: 'component',
      block: {
        id: makeId('block'),
        text: '',
        schema,
        schemaMode: false,
      },
      attach,
      indent: currentIndent,
    });
  };

  lines.forEach((line, lineIndex) => {
    const fence = parseMarkdownFenceLine(line);
    if (markdownFence) {
      currentText.push(line);
      if (fence && fence.marker === markdownFence.marker && fence.length >= markdownFence.length) {
        markdownFence = null;
      }
      return;
    }
    if (fence) {
      markdownFence = { marker: fence.marker, length: fence.length };
      currentText.push(line);
      return;
    }

    if (isStructuralHvyClosingComment(line)) {
      return;
    }

    const match = line.trim().match(directivePattern);
    if (!match) {
      currentText.push(line);
      return;
    }

    currentIndent = (line.match(/^( *)/) ?? ['', ''])[1].length;
    closeFramesAtOrAboveIndent(currentIndent);

    const directive = (match[1] ?? 'block').toLowerCase();
    const [name, ...rawParts] = directive.split(':');
    const indexes = rawParts.map((part) => Number.parseInt(part, 10));
    const allIndexesValid = indexes.every((index) => Number.isFinite(index));

    try {
      const parsed = JSON.parse(match[2] ?? '{}') as JsonObject;

      if (name === 'expandable' && rawParts.length === 1 && (rawParts[0] === 'stub' || rawParts[0] === 'content')) {
        const parent = findOrCreateParentFrame(
          'expandable',
          lineIndex + 1,
          'expandable_slot_without_parent',
          'Expandable stub/content was provided without an enclosing expandable block.'
        );
        const part: 0 | 1 = rawParts[0] === 'stub' ? 0 : 1;
        const keys = Object.keys(parsed);
        const slotMetadataKeys = part === 0 ? ['lock', 'css', 'description'] : ['lock', 'css', 'description', 'title'];
        const slotMetadataOnly = keys.every((key) => slotMetadataKeys.includes(key));
        if (!slotMetadataOnly) {
          return;
        }
        const slotCss = typeof parsed.css === 'string' ? parsed.css : '';
        const slotDescription = typeof parsed.description === 'string' ? parsed.description : '';
        if (part === 0) {
          parent.schema.expandableStubCss = slotCss;
          parent.schema.expandableStubDescription = slotDescription;
        } else {
          parent.schema.expandableContentCss = slotCss;
          parent.schema.expandableContentDescription = slotDescription;
          parent.schema.expandableContentTitle = typeof parsed.title === 'string' ? parsed.title : '';
        }
        frames.push({
          kind: 'slot-expandable',
          parent,
          part,
          indent: currentIndent,
        });
        return;
      }

      if (rawParts.length > 0 && !allIndexesValid) {
        diagnostics.push({
          severity: 'error',
          code: 'invalid_slot_index',
          message: formatSectionDiagnostic(sectionLabel, lineIndex + 1, `Directive "${directive}" uses a non-numeric slot index.`),
        });
        return;
      }

      if (name === 'grid' && indexes.length === 1) {
        if (typeof parsed.component === 'string' || typeof parsed.type === 'string') {
          return;
        }
        const parent = findOrCreateParentFrame(
          'grid',
          lineIndex + 1,
          'grid_slot_without_parent',
          'Grid slot was provided without an enclosing grid block.'
        );
        frames.push({
          kind: 'slot-grid',
          parent,
          meta: parsed,
          indent: currentIndent,
        });
      } else if (name === 'component-list' && indexes.length === 1) {
        if (typeof parsed.component === 'string' || typeof parsed.type === 'string') {
          return;
        }
        const parent = findOrCreateParentFrame(
          'component-list',
          lineIndex + 1,
          'component_list_slot_without_parent',
          'Component-list slot was provided without an enclosing component-list block.'
        );
        frames.push({
          kind: 'slot-component-list',
          parent,
          slotIndex: indexes[0],
          indent: currentIndent,
        });
      } else if (name === 'container' && indexes.length > 0) {
        diagnostics.push({
          severity: 'error',
          code: 'container_slots_not_supported',
          message: formatSectionDiagnostic(sectionLabel, lineIndex + 1, 'Container slot directives are not supported. Put child blocks directly under the container directive.'),
        });
      } else if (name === 'table' && indexes.length === 2) {
        diagnostics.push({
          severity: 'error',
          code: 'table_detail_slots_not_supported',
          message: formatSectionDiagnostic(
            sectionLabel,
            lineIndex + 1,
            'Table detail slots are not supported. Wrap the table in an expandable for reveal/hide behavior.'
          ),
        });
      } else {
        if (directive === 'block') {
          const componentName = typeof parsed.component === 'string' ? parsed.component : 'text';
          openOrQueueBlock(schemaFromDirectivePayload(componentName, parsed), getCurrentAttach());
        } else {
          const componentName = isBuiltinComponentName(directive) ? directive : (match[1] ?? directive);
          openOrQueueBlock(schemaFromDirectivePayload(componentName, parsed), getCurrentAttach());
        }
      }
    } catch {
      diagnostics.push({
        severity: 'error',
        code: 'invalid_block_directive_json',
        message: formatSectionDiagnostic(sectionLabel, lineIndex + 1, `Directive "${directive}" has invalid JSON.`),
      });
      currentSchema = defaultBlockSchema();
      currentAttach = { kind: 'top' };
      currentHasDirective = false;
    }
  });

  flush();
  while (frames.length > 0) {
    closeFrame();
  }

  if (blocks.length === 0) {
    return [];
  }

  return blocks.map((block, index) => ({
    ...block,
    schema: schemaFromUnknown(schemas[index] ?? block.schema, new WeakSet<object>(), documentMeta),
  }));
}

function isStructuralHvyClosingComment(line: string): boolean {
  return /^<!--\s*\/\s*hvy:(?!(?:alt|nowrap)\b)[a-z][a-z0-9-]*(?::[a-z0-9-]+)*\s*-->$/i.test(line.trim());
}

function mapParserErrorToDiagnostic(message: string): HvyDiagnostic {
  const lineMatch = message.match(/^Line (\d+):\s*(.*)$/);
  const linePrefix = lineMatch ? `Line ${lineMatch[1]}: ` : '';
  const detail = lineMatch ? lineMatch[2] : message;

  if (detail === 'invalid hvy:doc directive JSON.') {
    return { severity: 'error', code: 'invalid_doc_directive_json', message: `${linePrefix}Document directive has invalid JSON.` };
  }
  if (detail === 'invalid hvy:css directive JSON.') {
    return { severity: 'error', code: 'invalid_css_directive_json', message: `${linePrefix}CSS directive has invalid JSON.` };
  }
  if (detail === 'invalid section hvy directive JSON.') {
    return { severity: 'error', code: 'invalid_section_directive_json', message: `${linePrefix}Section directive has invalid JSON.` };
  }
  if (detail === 'unclosed CSS fence.') {
    return { severity: 'error', code: 'unclosed_css_fence', message: `${linePrefix}CSS fence is not closed.` };
  }
  if (message === 'Invalid YAML front matter.') {
    return { severity: 'error', code: 'invalid_front_matter', message };
  }
  return { severity: 'warning', code: 'parse_warning', message };
}

function formatSectionDiagnostic(sectionLabel: string, lineNumber: number, detail: string): string {
  return `Section "${sectionLabel}", line ${lineNumber}: ${detail}`;
}

function escapeHvyJsonString(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
}

function validateDocumentSemantics(document: VisualDocument, diagnostics: HvyDiagnostic[]): void {
  if (typeof document.meta.metadata !== 'undefined') {
    const issue = validateDocumentMetadata(document.meta.metadata);
    if (issue) {
      diagnostics.push({ severity: 'error', code: 'invalid_document_metadata', message: issue.message });
    }
  }
  for (const section of document.sections) {
    validateSectionSemantics(section, document, diagnostics);
  }
}

function validateSectionSemantics(section: VisualSection, document: VisualDocument, diagnostics: HvyDiagnostic[]): void {
  const sectionLabel = section.title || section.customId || 'Untitled Section';
  if (isPdfDocument(document) && section.location === 'sidebar') {
    diagnostics.push({
      severity: 'error',
      code: 'phvy_sidebar_not_supported',
      message: `Section "${sectionLabel}": PHVY cannot use sidebar sections.`,
    });
  }
  for (const block of section.blocks) {
    validateBlockSemantics(block, sectionLabel, document, diagnostics);
  }
}

function validateBlockSemantics(block: VisualBlock, sectionLabel: string, document: VisualDocument, diagnostics: HvyDiagnostic[]): void {
  const baseComponent = resolveBaseComponentFromMeta(block.schema.component, document.meta);

  if (isPdfDocument(document) && !isPdfAllowedDocumentComponentInstance(block.schema.component, document.meta, block.schema.plugin)) {
    const label = block.schema.component === 'plugin' ? block.schema.plugin || 'plugin' : block.schema.component;
    diagnostics.push({
      severity: 'error',
      code: 'phvy_component_not_supported',
      message: `Section "${sectionLabel}": PHVY cannot use component "${label}".`,
    });
  }

  if (baseComponent === 'expandable') {
    if ((block.schema.expandableContentBlocks.children ?? []).length === 0) {
      diagnostics.push({
        severity: 'error',
        code: 'expandable_missing_content',
        message: `Section "${sectionLabel}": expandable block is missing expanded content.`,
      });
    }
  }

  if (baseComponent === 'xref-card') {
    if (block.schema.xrefTitle.trim().length === 0) {
      diagnostics.push({
        severity: 'error',
        code: 'xref_card_missing_title',
        message: `Section "${sectionLabel}": xref-card is missing xrefTitle.`,
      });
    }
    const xrefTarget = block.schema.xrefTarget.trim();
    const classifiedTarget = classifyXrefTarget(xrefTarget);
    if (xrefTarget.length === 0) {
      diagnostics.push({
        severity: 'warning',
        code: 'xref_card_missing_target',
        message: `Section "${sectionLabel}": xref-card is missing xrefTarget and will be disabled.`,
      });
    } else if (classifiedTarget.kind === 'invalid') {
      diagnostics.push({
        severity: 'error',
        code: 'xref_card_invalid_target',
        message: `Section "${sectionLabel}": xref-card has invalid xrefTarget "${escapeHvyJsonString(xrefTarget)}".`,
      });
    }
  }

  for (const child of block.schema.containerBlocks ?? []) {
    validateBlockSemantics(child, sectionLabel, document, diagnostics);
  }
  for (const child of block.schema.componentListBlocks ?? []) {
    validateBlockSemantics(child, sectionLabel, document, diagnostics);
  }
  for (const child of block.schema.expandableStubBlocks?.children ?? []) {
    validateBlockSemantics(child, sectionLabel, document, diagnostics);
  }
  for (const child of block.schema.expandableContentBlocks?.children ?? []) {
    validateBlockSemantics(child, sectionLabel, document, diagnostics);
  }
  for (const item of block.schema.gridItems ?? []) {
    validateBlockSemantics(item.block, sectionLabel, document, diagnostics);
  }
}

function normalizeParsedBlockText(lines: string[], indent: number): string {
  if (lines.length === 0) {
    return '';
  }

  const prefix = ' '.repeat(indent);
  const stripped = lines.map((line) => (indent > 0 && line.startsWith(prefix) ? line.slice(indent) : line));
  let start = 0;
  let end = stripped.length;

  while (start < end && stripped[start]?.trim().length === 0) {
    start += 1;
  }
  while (end > start && stripped[end - 1]?.trim().length === 0) {
    end -= 1;
  }

  return normalizeEscapedMarkdownFenceLines(stripCommonIndent(stripped.slice(start, end))).join('\n');
}

function parseMarkdownFenceLine(line: string): { marker: '`' | '~'; length: number } | null {
  const match = line.trim().match(/^\\?([`~]{3,})(?:[\w-]+)?\s*$/);
  if (!match) {
    return null;
  }
  const fence = match[1] ?? '';
  const marker = fence[0] as '`' | '~' | undefined;
  return marker ? { marker, length: fence.length } : null;
}

function normalizeEscapedMarkdownFenceLines(lines: string[]): string[] {
  return lines.map((line) => line.replace(/^(\s*)\\(```+|~~~+)/, '$1$2'));
}

function stripCommonIndent(lines: string[]): string[] {
  const indents = lines
    .filter((line) => line.trim().length > 0)
    .map((line) => (line.match(/^ */) ?? [''])[0].length);
  const minIndent = indents.length > 0 ? Math.min(...indents) : 0;

  if (minIndent === 0) {
    return lines;
  }

  const prefix = ' '.repeat(minIndent);
  return lines.map((line) => (line.startsWith(prefix) ? line.slice(minIndent) : line));
}

function shouldCloseFrameForIndent(
  frame:
    | { kind: 'component'; indent: number }
    | { kind: 'slot-expandable'; indent: number }
    | { kind: 'slot-grid'; indent: number }
    | { kind: 'slot-component-list'; indent: number }
    | { kind: 'slot-table-details'; indent: number },
  indent: number
): boolean {
  if (frame.kind === 'component') {
    return frame.indent >= indent;
  }
  return frame.indent > indent;
}

const SERIALIZED_TEXT_WRAP_COLUMN = 120;
const SERIALIZED_TEXT_WRAP_EXCLUDED_COMPONENTS = new Set(['code']);

// Serialize a component def to clean YAML format:
// - strips `component` from the root schema (redundant with `baseType`)
// - stores root body text in `text` and strips `template` (runtime-only)
// - preserves concrete nested component snapshots and explicit shorthand references
export function serializeComponentDefinition(raw: JsonObject, documentMeta: JsonObject | null = null): JsonObject {
  const result: JsonObject = {};
  const baseType = typeof raw.baseType === 'string' ? raw.baseType : undefined;
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'template') continue; // runtime-only; derived from schema
    if (key === 'schema') {
      if (value && typeof value === 'object') {
        result.schema = cleanComponentDefSchema(value as JsonObject, true, baseType, documentMeta);
      }
    } else if (key === 'flavors' && Array.isArray(value)) {
      result.flavors = value.map((flavor) => cleanComponentDefFlavor(flavor as JsonObject, baseType, documentMeta));
    } else {
      result[key] = value;
    }
  }
  const text = (raw.template as JsonObject | undefined)?.text ?? raw.text;
  if (typeof text === 'string' && text.length > 0) result.text = text;
  else delete result.text;
  return result;
}

function cleanComponentDefFlavor(flavor: JsonObject, baseType?: string, documentMeta: JsonObject | null = null): JsonObject {
  const result: JsonObject = {};
  for (const [key, value] of Object.entries(flavor)) {
    if (key === 'template') continue;
    if (key === 'schema') {
      if (value && typeof value === 'object') {
        result.schema = cleanComponentDefSchema(value as JsonObject, true, baseType, documentMeta);
      }
    } else {
      result[key] = value;
    }
  }
  const text = (flavor.template as JsonObject | undefined)?.text ?? flavor.text;
  if (typeof text === 'string' && text.length > 0) result.text = text;
  else delete result.text;
  return result;
}

function cleanComponentDefSchema(schema: JsonObject, stripRootComponent = false, componentHint?: string, documentMeta: JsonObject | null = null): JsonObject {
  const componentName = stripRootComponent && componentHint
    ? componentHint
    : typeof schema.component === 'string'
      ? schema.component
      : componentHint ?? 'text';
  const parsed = schemaFromUnknown({ ...schema, component: componentName }, new WeakSet<object>(), documentMeta);
  // Definition trees contain concrete editable snapshots. Resolve custom types, but do not
  // subtract another definition's defaults: nested schema readers expect complete values.
  const typeMeta: JsonObject = { component_defs: Array.isArray(documentMeta?.component_defs)
    ? (documentMeta.component_defs as JsonObject[]).map((definition) => ({ name: definition.name, baseType: definition.baseType })) : [] };
  const result = serializeBlockSchema(parsed, { omitComponent: stripRootComponent }, typeMeta);
  const baseComponent = resolveBaseComponentFromMeta(parsed.component, documentMeta);
  if (baseComponent === 'expandable') {
    addCleanExpandablePart(result, 'expandableStubBlocks', parsed.expandableStubBlocks, { css: parsed.expandableStubCss, description: parsed.expandableStubDescription }, documentMeta);
    addCleanExpandablePart(result, 'expandableContentBlocks', parsed.expandableContentBlocks, { css: parsed.expandableContentCss, description: parsed.expandableContentDescription, title: parsed.expandableContentTitle }, documentMeta);
  }
  return result;
}

function addCleanExpandablePart(
  result: JsonObject,
  key: 'expandableStubBlocks' | 'expandableContentBlocks',
  part: BlockSchema['expandableStubBlocks'],
  metadata: Record<string, string>,
  documentMeta: JsonObject | null
): void {
  const children = part.children.map((block) => cleanComponentDefBlock(block as unknown as JsonObject, documentMeta));
  const filledMetadata = Object.entries(metadata).filter(([, value]) => value.trim().length > 0);
  if (children.length === 0 && part.lock !== true && filledMetadata.length === 0) {
    return;
  }
  const cleanPart: JsonObject = { children };
  if (part.lock === true) {
    cleanPart.lock = true;
  }
  filledMetadata.forEach(([name, value]) => {
    cleanPart[name] = value;
  });
  result[key] = cleanPart;
}

function cleanComponentDefBlock(block: JsonObject, documentMeta: JsonObject | null): JsonObject {
  // Determine component from either the shorthand { component } or { schema: { component } } format
  const component = (() => {
    if (block.schema && typeof block.schema === 'object') {
      const s = block.schema as JsonObject;
      if (typeof s.component === 'string') return s.component;
    }
    if (typeof block.component === 'string') return block.component;
    return undefined;
  })();

  if (component && !block.schema) {
    // Preserve an explicit shorthand reference; concrete snapshots retain their edits.
    return { component };
  }

  if (component && !isBuiltinComponentName(component) && matchesComponentDefinition(block, component, documentMeta)) {
    return { component };
  }

  // Concrete component: keep text and recursively clean its schema
  const result: JsonObject = {};
  if (typeof block.text === 'string') result.text = block.text;
  if (block.schema && typeof block.schema === 'object') {
    result.schema = cleanComponentDefSchema(block.schema as JsonObject, false, undefined, documentMeta);
  }
  return result;
}

function matchesComponentDefinition(block: JsonObject, component: string, documentMeta: JsonObject | null): boolean {
  const schema = block.schema as JsonObject | undefined;
  if (!schema || (typeof schema.id === 'string' && schema.id.trim())) return false;
  const definition = getComponentDefsFromMeta(documentMeta).find((candidate) => candidate.name === component);
  if (!definition) return false;
  const source = definition.template;
  const expectedText = source?.text ?? definition.text ?? '';
  if ((block.text ?? '') !== expectedText) return false;
  const typeMeta: JsonObject = { component_defs: getComponentDefsFromMeta(documentMeta)
    .map((candidate) => ({ name: candidate.name, baseType: candidate.baseType })) };
  const actualSchema = schemaFromUnknown(schema, new WeakSet<object>(), documentMeta);
  const expectedSchema = schemaFromUnknown({ ...(source?.schema ?? definition.schema ?? {}), component }, new WeakSet<object>(), documentMeta);
  return JSON.stringify(serializeBlockSchema(actualSchema, {}, typeMeta)) === JSON.stringify(serializeBlockSchema(expectedSchema, {}, typeMeta));
}

export function serializeDocument(document: VisualDocument): string {
  const frontMatter = `---\n${serializeDocumentHeaderYaml(document)}\n---\n`;
  const body = trimBoundaryNewlines(
    document.sections
      .filter((section) => !section.isGhost)
      .map((section) => serializeSection(section, document.meta))
      .join('\n')
  );
  const textBody = `${frontMatter}\n${body}\n`;
  return appendSerializedTailPreamble(textBody, getAttachmentDescriptors(document));
}

export function serializeSectionFragment(section: VisualSection, documentMeta: JsonObject | null = null): string {
  return serializeSection(section, documentMeta);
}

export function serializeDocumentBytes(document: VisualDocument): Uint8Array {
  const encoder = new TextEncoder();
  const textBytes = encoder.encode(serializeDocument(document));
  const attachments = ensureDocumentAttachmentStore(document).list();
  const tailLength = attachments.reduce((sum, entry) => sum + entry.bytes.length, 0);
  if (tailLength === 0) {
    return textBytes;
  }

  const combined = new Uint8Array(textBytes.length + tailLength);
  combined.set(textBytes, 0);
  let offset = textBytes.length;
  for (const entry of attachments) {
    combined.set(entry.bytes, offset);
    offset += entry.bytes.length;
  }
  return combined;
}

// Header YAML dominates serialization for documents with large reusable definitions and
// rarely changes, so it is reused until its inputs do. The body is cheap and not cached.
const headerYamlCache = new WeakMap<VisualDocument, { inputs: string; yaml: string }>();

export function serializeDocumentHeaderYaml(document: VisualDocument): string {
  const serializedMeta: JsonObject = { ...document.meta };
  const builtInPluginDeclarations = collectBuiltInPluginDeclarations(document);
  if (builtInPluginDeclarations.length > 0) {
    serializedMeta.plugins = builtInPluginDeclarations;
  }
  const inputs = JSON.stringify(serializedMeta);
  const cached = headerYamlCache.get(document);
  if (cached?.inputs === inputs) {
    return cached.yaml;
  }
  const yaml = buildDocumentHeaderYaml(document, serializedMeta);
  headerYamlCache.set(document, { inputs, yaml });
  return yaml;
}

function buildDocumentHeaderYaml(document: VisualDocument, serializedMeta: JsonObject): string {
  if (Array.isArray(serializedMeta.component_defs)) {
    serializedMeta.component_defs = (serializedMeta.component_defs as unknown[])
      .filter((def): def is JsonObject => !!def && typeof def === 'object')
      .map((def) => serializeComponentDefinition(def, document.meta));
  }
  if (Array.isArray(serializedMeta.section_defs)) {
    serializedMeta.section_defs = (serializedMeta.section_defs as unknown[])
      .filter((def): def is JsonObject => !!def && typeof def === 'object')
      .map((def) => serializeSectionDef(def, document.meta));
  }
  const headerMeta = stripEditorStateFromSerializedValue({
    ...serializedMeta,
    hvy_version: document.meta.hvy_version ?? 0.1,
  }) as JsonObject;
  return stringifyYamlUnfolded(headerMeta).trim();
}

function collectBuiltInPluginDeclarations(document: VisualDocument): JsonObject[] {
  const declarations = normalizeHvyPluginDeclarations(document.meta.plugins);
  const declaredIds = new Set(declarations.flatMap((declaration) => (
    typeof declaration.id === 'string' && declaration.id.trim() ? [declaration.id.trim()] : []
  )));
  visitBlocks(document.sections, (block) => {
    if (block.schema.kind !== 'plugin') return;
    const pluginId = block.schema.plugin.trim();
    if (!isReservedHvyPluginName(pluginId) || declaredIds.has(pluginId)) return;
    declarations.push({ id: pluginId });
    declaredIds.add(pluginId);
  });
  return declarations;
}

function serializeSectionDef(raw: JsonObject, documentMeta: JsonObject | null): JsonObject {
  const result: JsonObject = {};
  if (typeof raw.name === 'string') {
    result.name = raw.name;
  }
  if (typeof raw.key === 'string' && raw.key.trim().length > 0) {
    result.key = raw.key;
  }
  if (raw.repeatable === true) {
    result.repeatable = true;
  }
  if (raw.templateVariables && typeof raw.templateVariables === 'object') result.templateVariables = raw.templateVariables;
  if (raw.template && typeof raw.template === 'object') {
    result.template = cleanSectionTemplate(raw.template as Partial<VisualSection> & JsonObject, documentMeta);
  }
  if (Array.isArray(raw.flavors)) {
    const flavors = raw.flavors
      .filter((flavor): flavor is JsonObject => !!flavor && typeof flavor === 'object')
      .map((flavor) => {
        const cleaned: JsonObject = {};
        if (typeof flavor.name === 'string') {
          cleaned.name = flavor.name;
        }
        if (typeof flavor.description === 'string' && flavor.description.trim().length > 0) {
          cleaned.description = flavor.description;
        }
        if (flavor.templateVariables && typeof flavor.templateVariables === 'object') {
          cleaned.templateVariables = flavor.templateVariables;
        }
        if (flavor.template && typeof flavor.template === 'object') {
          cleaned.template = cleanSectionTemplate(flavor.template as Partial<VisualSection> & JsonObject, documentMeta);
        }
        return cleaned;
      })
      .filter((flavor) => typeof flavor.name === 'string' && flavor.name.trim().length > 0 && !!flavor.template);
    if (flavors.length > 0) {
      result.flavors = flavors;
    }
  }
  return result;
}

function cleanSectionTemplate(section: Partial<VisualSection> & JsonObject, documentMeta: JsonObject | null): JsonObject {
  const result: JsonObject = {};
  const id = typeof section.customId === 'string' ? section.customId : typeof section.id === 'string' ? section.id : '';
  if (id.trim().length > 0) {
    result.id = id;
  }
  result.title = typeof section.title === 'string' ? section.title : 'Untitled Section';
  if (section.contained === false) {
    result.contained = false;
  }
  if (section.editorOnly === true) {
    result.editorOnly = true;
  }
  if (section.lock === true) {
    result.lock = true;
  }
  if (section.expanded === false) {
    result.expanded = false;
  }
  if (section.highlight === true) {
    result.highlight = true;
  }
  if (section.priority === true) {
    result.priority = true;
  }
  if (section.startOnNewPage === true) {
    result.startOnNewPage = true;
  }
  if (typeof section.css === 'string' && section.css.trim().length > 0) {
    result.css = section.css;
  }
  if (typeof section.tags === 'string' && section.tags.trim().length > 0) {
    result.tags = section.tags;
  }
  if (typeof section.description === 'string' && section.description.trim().length > 0) {
    result.description = section.description;
  }
  if (section.location === 'sidebar') {
    result.location = 'sidebar';
  }
  if (section.hideIfUnmodified === true) {
    result.hideIfUnmodified = true;
  }
  if (section.excludeFromImport === true) {
    result.excludeFromImport = true;
  }
  if (section.protectFromImport === true) {
    result.protectFromImport = true;
  }
  result.blocks = Array.isArray(section.blocks) ? section.blocks.map((block) => cleanComponentDefBlock(block as unknown as JsonObject, documentMeta)) : [];
  return result;
}

export function serializeBlockFragment(block: VisualBlock, documentMeta: JsonObject | null = null): string {
  return trimBoundaryNewlines(serializeBlock(block, 0, documentMeta));
}

function stripEditorStateFromSerializedValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => stripEditorStateFromSerializedValue(item));
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  const cleaned: JsonObject = {};
  Object.entries(value as JsonObject).forEach(([key, item]) => {
    if (key === 'schemaMode' || key === 'idGenerated') {
      return;
    }
    cleaned[key] = stripEditorStateFromSerializedValue(item) as JsonObject[keyof JsonObject];
  });
  return cleaned;
}

function appendSerializedTailPreamble(text: string, attachments: HvyAttachmentDescriptor[]): string {
  if (attachments.length === 0) {
    return text;
  }

  const trimmed = text.endsWith('\n') ? text.slice(0, -1) : text;
  const directives = attachments
    .map((attachment) => {
      const meta: JsonObject = { id: attachment.id, ...attachment.meta, length: attachment.length };
      return `<!--hvy:tail ${JSON.stringify(meta)}-->`;
    })
    .join('\n');
  return `${trimmed}\n${directives}\n${HVY_TAIL_SENTINEL}\n`;
}

function parseTailDirectives(directiveBlock: string): HvyAttachmentDescriptor[] | null {
  const lines = directiveBlock.split('\n').filter((line) => line.length > 0);
  if (lines.length === 0) {
    return null;
  }
  const attachments: HvyAttachmentDescriptor[] = [];
  for (const line of lines) {
    const match = line.match(/^<!--hvy:tail\s+(\{.*\})\s*-->$/);
    if (!match) {
      return null;
    }
    try {
      const parsed = JSON.parse(match[1] ?? '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return null;
      }
      const obj = parsed as JsonObject;
      const id = typeof obj.id === 'string' ? obj.id : '';
      const meta: JsonObject = { ...obj };
      const length = typeof obj.length === 'number' && Number.isFinite(obj.length)
        ? Math.max(0, Math.floor(obj.length))
        : 0;
      delete meta.id;
      delete meta.length;
      attachments.push({
        id,
        meta,
        length,
      });
    } catch {
      return null;
    }
  }
  return attachments;
}

function splitSerializedTailText(text: string): { text: string; attachments: DocumentAttachment[] } {
  const normalized = text.replace(/\r\n/g, '\n');
  const sentinelTail = `\n${HVY_TAIL_SENTINEL}\n`;
  const sentinelTailNoNewline = `\n${HVY_TAIL_SENTINEL}`;
  let sentinelIndex = -1;
  let sentinelLength = 0;
  if (normalized.endsWith(sentinelTail)) {
    sentinelIndex = normalized.length - sentinelTail.length;
    sentinelLength = sentinelTail.length;
  } else if (normalized.endsWith(sentinelTailNoNewline)) {
    sentinelIndex = normalized.length - sentinelTailNoNewline.length;
    sentinelLength = sentinelTailNoNewline.length;
  } else {
    return { text, attachments: [] };
  }

  // Find start of consecutive hvy:tail directive block.
  let directiveStart = sentinelIndex;
  while (directiveStart > 0) {
    const prevNewline = normalized.lastIndexOf('\n', directiveStart - 1);
    const lineStart = prevNewline + 1;
    const lineEnd = directiveStart;
    const candidate = normalized.slice(lineStart, lineEnd);
    if (/^<!--hvy:tail\s+\{.*\}\s*-->$/.test(candidate)) {
      directiveStart = prevNewline;
    } else {
      break;
    }
  }

  if (directiveStart === sentinelIndex) {
    return { text, attachments: [] };
  }

  const directiveBlock = normalized.slice(directiveStart + 1, sentinelIndex);
  const attachments = parseTailDirectives(directiveBlock);
  if (!attachments) {
    return { text, attachments: [] };
  }

  const remainingText = normalized.slice(0, directiveStart);
  // Account for sentinel length consumed (text-only path: no bytes).
  void sentinelLength;
  return {
    text: remainingText,
    attachments: attachments.map((attachment) => ({
      id: attachment.id,
      meta: attachment.meta,
      bytes: new Uint8Array(),
    })),
  };
}

function splitSerializedTailBytes(bytes: Uint8Array): { text: string; attachmentStore: ReturnType<typeof createLazyAttachmentStore> } {
  const decoder = new TextDecoder();
  const sentinelNeedle = new TextEncoder().encode(`\n${HVY_TAIL_SENTINEL}\n`);
  const sentinelIndex = lastIndexOfBytes(bytes, sentinelNeedle);
  if (sentinelIndex < 0) {
    return { text: decoder.decode(bytes), attachmentStore: createLazyAttachmentStore([]) };
  }
  const prefixText = decoder.decode(bytes.slice(0, sentinelIndex)).replace(/\r\n/g, '\n');
  const fullPrefixText = `${prefixText}\n${HVY_TAIL_SENTINEL}\n`;

  // Find consecutive hvy:tail directive block immediately preceding the sentinel.
  let directiveStart = prefixText.length;
  while (directiveStart > 0) {
    const prevNewline = prefixText.lastIndexOf('\n', directiveStart - 1);
    const lineStart = prevNewline + 1;
    const lineEnd = directiveStart;
    const candidate = prefixText.slice(lineStart, lineEnd);
    if (/^<!--hvy:tail\s+\{.*\}\s*-->$/.test(candidate)) {
      directiveStart = prevNewline;
    } else {
      break;
    }
  }

  if (directiveStart === prefixText.length) {
    return { text: decoder.decode(bytes), attachmentStore: createLazyAttachmentStore([]) };
  }

  const directiveBlock = prefixText.slice(directiveStart + 1);
  const parsedAttachments = parseTailDirectives(directiveBlock);
  if (!parsedAttachments) {
    return { text: decoder.decode(bytes), attachmentStore: createLazyAttachmentStore([]) };
  }

  const tailStart = sentinelIndex + sentinelNeedle.length;

  let offset = 0;
  const lazyEntries = parsedAttachments.map((attachment) => {
    const available = Math.max(0, bytes.length - tailStart - offset);
    const length = Math.min(attachment.length, available);
    const entry = {
      id: attachment.id,
      meta: attachment.meta,
      length,
      source: {
        bytes,
        offset: tailStart + offset,
        length,
      },
    };
    offset += length;
    return entry;
  });

  return {
    text: fullPrefixText.slice(0, directiveStart),
    attachmentStore: createLazyAttachmentStore(lazyEntries),
  };
}

function lastIndexOfBytes(source: Uint8Array, needle: Uint8Array): number {
  if (needle.length === 0 || source.length < needle.length) {
    return -1;
  }
  for (let i = source.length - needle.length; i >= 0; i -= 1) {
    let matches = true;
    for (let j = 0; j < needle.length; j += 1) {
      if (source[i + j] !== needle[j]) {
        matches = false;
        break;
      }
    }
    if (matches) {
      return i;
    }
  }
  return -1;
}

function serializeSection(section: VisualSection, documentMeta: JsonObject | null): string {
  const heading = `#! ${section.title}`;
  const authoredId = section.customIdGenerated === true ? '' : section.customId.trim();
  const meta: JsonObject = {
    ...(authoredId.length > 0 ? { id: authoredId } : {}),
    lock: section.lock,
    expanded: section.expanded,
    highlight: section.highlight,
  };
  const defaultContained = getDefaultSectionContained(documentMeta);
  if (section.contained !== defaultContained) {
    meta.contained = section.contained;
  }
  if (section.editorOnly) {
    meta.editorOnly = true;
  }
  if (section.priority === true) {
    meta.priority = true;
  }
  if (section.startOnNewPage === true) {
    meta.startOnNewPage = true;
  }
  if (section.css.trim().length > 0) {
    meta.css = section.css;
  }
  if (section.tags.trim().length > 0) {
    meta.tags = section.tags;
  }
  if (section.description.trim().length > 0) {
    meta.description = section.description;
  }
  if (section.location === 'sidebar') {
    meta.location = 'sidebar';
  }
  if (section.hideIfUnmodified === true) {
    meta.hideIfUnmodified = true;
  }
  if (section.excludeFromImport === true) {
    meta.excludeFromImport = true;
  }
  if (section.protectFromImport === true) {
    meta.protectFromImport = true;
  }
  if (section.templateKey && section.templateKey.trim().length > 0) {
    meta.templateKey = section.templateKey;
  }

  const directive = `<!--hvy: ${JSON.stringify(meta)}-->`;

  const blockText = section.blocks
    .map((block) => serializeBlock(block, 1, documentMeta))
    .join('\n\n');

  return `${directive}\n${heading}\n\n${blockText}`;
}

function serializeBlockSchema(
  schema: BlockSchema,
  options: {
    omitId?: boolean;
    omitComponent?: boolean;
    omitContainerBlocks?: boolean;
    omitComponentListBlocks?: boolean;
    omitExpandableBlocks?: boolean;
    omitGridItems?: boolean;
    omitTableRows?: boolean;
  } = {},
  documentMeta: JsonObject | null = null
): JsonObject {
  const component = resolveBaseComponentFromMeta(schema.component, documentMeta);
  const defaults = getSerializationSchemaDefaults(schema.component, component, documentMeta);
  const payload: JsonObject = {};

  if (!options.omitId) {
    addIfChanged(payload, 'id', schema.id, defaults.id);
  }
  if (!options.omitComponent) {
    payload.component = schema.component;
  }
  addIfChanged(payload, 'editorOnly', schema.editorOnly, defaults.editorOnly);
  addIfChanged(payload, 'lock', schema.lock, defaults.lock);
  addIfChanged(payload, 'align', schema.align, defaults.align);
  addIfChanged(payload, 'slot', schema.slot, defaults.slot);
  addIfChanged(payload, 'css', schema.css, defaults.css);
  if (Object.keys(schema.sortKeys).length > 0) {
    payload.sortKeys = schema.sortKeys;
  }
  if (schema.derivedSortKeyNames.length > 0) {
    payload.derivedSortKeyNames = schema.derivedSortKeyNames;
  }
  if (schema.derivedGroupKeyNames.length > 0) {
    payload.derivedGroupKeyNames = schema.derivedGroupKeyNames;
  }
  if (Object.keys(schema.groupKeys).length > 0) {
    payload.groupKeys = schema.groupKeys;
  }
  addIfChanged(payload, 'tags', schema.tags, defaults.tags);
  addIfChanged(payload, 'description', schema.description, defaults.description);
  addIfChanged(payload, 'hideIfYes', schema.hideIfYes, defaults.hideIfYes);
  addIfChanged(payload, 'visibleScript', schema.visibleScript, defaults.visibleScript);
  addIfChanged(payload, 'placeholder', schema.placeholder, defaults.placeholder);
  addIfChanged(payload, 'fillIn', schema.fillIn, defaults.fillIn);
  addIfChanged(payload, 'xrefTitle', schema.xrefTitle, defaults.xrefTitle);
  addIfChanged(payload, 'xrefDetail', schema.xrefDetail, defaults.xrefDetail);

  if (component === 'text') {
    addIfChanged(payload, 'showCopy', schema.showCopy, defaults.showCopy);
  }

  if (component === 'code') {
    addIfChanged(payload, 'codeLanguage', schema.codeLanguage, defaults.codeLanguage);
  }
  if (component === 'xref-card') {
    addIfChanged(payload, 'xrefTarget', schema.xrefTarget, defaults.xrefTarget);
    addIfChanged(payload, 'xrefTargetTagFilter', schema.xrefTargetTagFilter, defaults.xrefTargetTagFilter);
  }
  if (component === 'container') {
    addIfChanged(payload, 'containerTitle', schema.containerTitle, defaults.containerTitle);
    addIfChanged(payload, 'containerExpanded', schema.containerExpanded, defaults.containerExpanded);
    addIfChanged(payload, 'containerCollapsedPreviewRem', schema.containerCollapsedPreviewRem, defaults.containerCollapsedPreviewRem);
    addIfChanged(payload, 'noSave', schema.noSave, defaults.noSave);
    // noSave children are runtime content (e.g. script output) and never written.
    if (!options.omitContainerBlocks && !schema.noSave) {
      addBlockArrayIfPresent(payload, 'containerBlocks', schema.containerBlocks, documentMeta);
    }
  }
  if (component === 'component-list') {
    addIfChanged(payload, 'componentListComponent', schema.componentListComponent, defaults.componentListComponent);
    addIfChanged(payload, 'componentListItemLabel', schema.componentListItemLabel, defaults.componentListItemLabel);
    addIfChanged(payload, 'componentListDefaultSortKey', schema.componentListDefaultSortKey, defaults.componentListDefaultSortKey);
    addIfChanged(payload, 'componentListDefaultSortDirection', schema.componentListDefaultSortDirection, defaults.componentListDefaultSortDirection);
    addIfChanged(payload, 'componentListDefaultGroupKey', schema.componentListDefaultGroupKey, defaults.componentListDefaultGroupKey);
    addIfChanged(payload, 'componentListGroupsExpanded', schema.componentListGroupsExpanded, defaults.componentListGroupsExpanded);
    addIfChanged(payload, 'componentListGroupCollapsedPreviewRem', schema.componentListGroupCollapsedPreviewRem, defaults.componentListGroupCollapsedPreviewRem);
    if (!options.omitComponentListBlocks) {
      addBlockArrayIfPresent(payload, 'componentListBlocks', schema.componentListBlocks, documentMeta);
    }
  }
  if (component === 'grid') {
    addIfChanged(payload, 'gridColumns', schema.gridColumns, defaults.gridColumns);
    addIfChanged(payload, 'gridStackWidth', schema.gridStackWidth, defaults.gridStackWidth);
    if (!options.omitGridItems && schema.gridItems.length > 0) {
      payload.gridItems = schema.gridItems.map((item) => ({
        ...(item.idGenerated ? {} : { id: item.id }),
        ...(item.css?.trim() ? { css: item.css } : {}),
        block: serializeVisualBlock(item.block, documentMeta),
      }));
    }
  }
  if (component === 'plugin') {
    addIfChanged(payload, 'plugin', schema.plugin, defaults.plugin);
    if (Object.keys(schema.pluginConfig).length > 0) {
      payload.pluginConfig = stripEditorStateFromSerializedValue(schema.pluginConfig) as JsonObject;
    }
    if (Object.keys(schema.pluginSortValues).length > 0) {
      payload.pluginSortValues = schema.pluginSortValues;
    }
    if (Object.keys(schema.pluginGroupValues).length > 0) {
      payload.pluginGroupValues = schema.pluginGroupValues;
    }
  }
  if (component === 'expandable') {
    addIfChanged(payload, 'expandableAlwaysShowStub', schema.expandableAlwaysShowStub, defaults.expandableAlwaysShowStub);
    addIfChanged(payload, 'expandableExpanded', schema.expandableExpanded, defaults.expandableExpanded);
    addIfChanged(payload, 'expandablePresentation', schema.expandablePresentation, defaults.expandablePresentation);
    // Stub/content blocks are serialized as nested block directives, not inline in schema JSON.
  }
  if (component === 'table') {
    addArrayIfChanged(payload, 'tableColumns', schema.tableColumns, defaults.tableColumns);
    const tableColumnProperties = parseTableColumnProperties(schema.tableColumnProperties);
    if (Object.keys(tableColumnProperties).length > 0) {
      payload.tableColumnProperties = tableColumnProperties;
    }
    addIfChanged(payload, 'tableShowHeader', schema.tableShowHeader, defaults.tableShowHeader);
    if (!options.omitTableRows && schema.tableRows.length > 0) {
      payload.tableRows = schema.tableRows.map((row) => serializeTableRow(row));
    }
  }
  if (component === 'image') {
    addIfChanged(payload, 'imageFile', schema.imageFile, defaults.imageFile);
    addIfChanged(payload, 'imageAlt', schema.imageAlt, defaults.imageAlt);
    addIfChanged(payload, 'caption', schema.caption, defaults.caption);
    addIfChanged(payload, 'allowDocumentImageReuse', schema.allowDocumentImageReuse, defaults.allowDocumentImageReuse);
  }
  if (component === 'carousel') {
    addArrayIfChanged(payload, 'carouselImages', schema.carouselImages, defaults.carouselImages);
    addIfChanged(payload, 'allowDocumentImageReuse', schema.allowDocumentImageReuse, defaults.allowDocumentImageReuse);
    addIfChanged(payload, 'carouselDurationMs', schema.carouselDurationMs, defaults.carouselDurationMs);
    addIfChanged(payload, 'carouselPauseOnHover', schema.carouselPauseOnHover, defaults.carouselPauseOnHover);
    addIfChanged(payload, 'carouselShowControls', schema.carouselShowControls, defaults.carouselShowControls);
    addIfChanged(payload, 'carouselShowIndicators', schema.carouselShowIndicators, defaults.carouselShowIndicators);
    addIfChanged(payload, 'carouselShowFrame', schema.carouselShowFrame, defaults.carouselShowFrame);
  }
  if (component === 'button') {
    addIfChanged(payload, 'buttonLabel', schema.buttonLabel, defaults.buttonLabel);
    addIfChanged(payload, 'buttonAction', schema.buttonAction, defaults.buttonAction);
    addIfChanged(payload, 'buttonVisibleScript', schema.buttonVisibleScript, defaults.buttonVisibleScript);
    addIfChanged(payload, 'buttonSourceScript', schema.buttonSourceScript, defaults.buttonSourceScript);
    addIfChanged(payload, 'buttonPrompt', schema.buttonPrompt, defaults.buttonPrompt);
    addIfChanged(payload, 'buttonTargetScript', schema.buttonTargetScript, defaults.buttonTargetScript);
    addIfChanged(payload, 'buttonInputCharLimit', schema.buttonInputCharLimit, defaults.buttonInputCharLimit);
    addIfChanged(payload, 'buttonOutputCharLimit', schema.buttonOutputCharLimit, defaults.buttonOutputCharLimit);
    addIfChanged(payload, 'buttonPositionTargetId', schema.buttonPositionTargetId, defaults.buttonPositionTargetId);
    addIfChanged(payload, 'buttonCss', schema.buttonCss, defaults.buttonCss);
  }
  if (component === 'location-marker') {
    addIfChanged(payload, 'locationMarkerName', schema.locationMarkerName, defaults.locationMarkerName);
  }
  if (component === 'encrypted') {
    addIfChanged(payload, 'keyId', schema.keyId, defaults.keyId);
  }

  return payload;
}

function getSerializationSchemaDefaults(componentName: string, baseComponent: string, documentMeta: JsonObject | null): BlockSchema {
  const defaults = defaultBlockSchema(baseComponent);
  if (!documentMeta || componentName === baseComponent) {
    return defaults;
  }
  const defs = Array.isArray(documentMeta.component_defs) ? (documentMeta.component_defs as JsonObject[]) : [];
  const def = defs.find((item) => item && typeof item.name === 'string' && item.name === componentName);
  if (!def?.schema || typeof def.schema !== 'object' || Array.isArray(def.schema)) {
    return defaults;
  }
  return schemaFromUnknown({ ...(def.schema as JsonObject), component: baseComponent });
}

function serializeBlock(
  block: VisualBlock,
  indent: number,
  documentMeta: JsonObject | null,
  override?: { name: string; schema?: JsonObject }
): string {
  const blockDirective = override ?? serializeBlockDirective(block, documentMeta);
  const schemaDirective = `${' '.repeat(indent)}<!--hvy:${blockDirective.name} ${JSON.stringify(blockDirective.schema)}-->`;
  const nested = serializeNestedBlocks(block, indent + 1, documentMeta);
  const baseComponent = resolveBaseComponentFromMeta(block.schema.component, documentMeta);
  const text = baseComponent === 'table' && block.text.trim().length === 0
    ? indentMultiline(serializeStaticTableValueMarkdown(block.schema.tableColumns, block.schema.tableRows), indent + 1)
    : serializeBlockText(block, indent + 1, documentMeta);
  return [schemaDirective, text, nested].filter((part) => part.length > 0).join('\n');
}

function serializeBlockDirective(block: VisualBlock, documentMeta: JsonObject | null): { name: string; schema: JsonObject } {
  const schema = block.schema;
  const component = schema.component.trim();
  const omitId = block.idGenerated === true;
  const omitTableRows = resolveBaseComponentFromMeta(component, documentMeta) === 'table' && block.text.trim().length === 0;
  if (/^[a-z][a-z0-9-]*$/i.test(component) && !['block', 'doc', 'css'].includes(component)) {
    return {
      name: component,
      schema: serializeBlockSchema(schema, { omitId, omitComponent: true, omitTableRows, ...nestedBlockOmitOptions(schema, documentMeta) }, documentMeta),
    };
  }
  return {
    name: 'block',
    schema: serializeBlockSchema(schema, { omitId, omitTableRows, ...nestedBlockOmitOptions(schema, documentMeta) }, documentMeta),
  };
}

function indentMultiline(text: string, indent: number): string {
  if (text.length === 0) {
    return '';
  }
  const prefix = ' '.repeat(indent);
  return `${prefix}${text.replaceAll('\n', `\n${prefix}`)}`;
}

function serializeBlockText(block: VisualBlock, indent: number, documentMeta: JsonObject | null): string {
  const text = trimBoundaryNewlines(block.text);
  if (text.length === 0) {
    return '';
  }
  const wrapped = shouldWrapSerializedBlockText(block, documentMeta)
    ? wrapSerializableText(text, Math.max(20, SERIALIZED_TEXT_WRAP_COLUMN - indent))
    : text;
  return indentMultiline(wrapped, indent);
}

function shouldWrapSerializedBlockText(block: VisualBlock, documentMeta: JsonObject | null): boolean {
  if (SERIALIZED_TEXT_WRAP_EXCLUDED_COMPONENTS.has(block.schema.component)) {
    return false;
  }
  if (block.schema.component === 'text') {
    return true;
  }
  return !isBuiltinComponentName(block.schema.component) && resolveBaseComponentFromMeta(block.schema.component, documentMeta) === 'text';
}

function wrapSerializableText(text: string, column: number): string {
  const lines = text.split('\n');
  const result: string[] = [];
  let fence: { marker: '`' | '~'; length: number } | null = null;

  for (const line of lines) {
    const parsedFence = parseMarkdownFenceLine(line);
    if (parsedFence) {
      result.push(line);
      fence = fence ? null : parsedFence;
      continue;
    }
    if (fence || shouldPreserveSerializedTextLine(line)) {
      result.push(line);
      continue;
    }
    result.push(...wrapSerializableTextLine(line, column));
  }

  return result.join('\n');
}

function shouldPreserveSerializedTextLine(line: string): boolean {
  const trimmed = line.trim();
  return (
    trimmed.length === 0 ||
    / {2,}$/.test(line) ||
    /^(\|| {0,3}(?:[-*+]\s+|\d+[.)]\s+))/.test(line) ||
    /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line) ||
    /^ {0,3}#{1,6}\s/.test(line) ||
    /^ {0,3}>/.test(line) ||
    /^ {4,}\S/.test(line) ||
    /<!--\s*value\b/.test(line)
  );
}

function wrapSerializableTextLine(line: string, column: number): string[] {
  if (line.length <= column || !/\s/.test(line.trim())) {
    return [line];
  }

  const leading = line.match(/^ */)?.[0] ?? '';
  const markerMatch = line.slice(leading.length).match(/^(\^[-A-Za-z0-9_]+\^\s*)/);
  const firstPrefix = `${leading}${markerMatch?.[1] ?? ''}`;
  const restPrefix = leading;
  let remaining = line.slice(firstPrefix.length).trimStart();
  const wrapped: string[] = [];
  let prefix = firstPrefix;

  while (remaining.length > 0) {
    const limit = Math.max(20, column - prefix.length);
    if (remaining.length <= limit) {
      wrapped.push(`${prefix}${remaining}`);
      break;
    }
    const breakIndex = findWrapBreakIndex(remaining, limit);
    wrapped.push(`${prefix}${remaining.slice(0, breakIndex).trimEnd()}`);
    remaining = remaining.slice(breakIndex).trimStart();
    prefix = restPrefix;
  }

  return wrapped.length > 0 ? wrapped : [line];
}

function findWrapBreakIndex(text: string, limit: number): number {
  for (let index = Math.min(limit, text.length - 1); index > 0; index -= 1) {
    if (/\s/.test(text[index])) {
      return index;
    }
  }
  for (let index = limit + 1; index < text.length; index += 1) {
    if (/\s/.test(text[index])) {
      return index;
    }
  }
  return text.length;
}

function trimBoundaryNewlines(text: string): string {
  if (text.trim().length === 0) {
    return '';
  }
  let start = 0;
  let end = text.length;
  while (text[start] === '\n') {
    start += 1;
  }
  while (text[end - 1] === '\n') {
    end -= 1;
  }
  return text.slice(start, end);
}

function serializeSlotDirective(name: string, schema: JsonObject, indent: number): string {
  return `${' '.repeat(indent)}<!--hvy:${name} ${JSON.stringify(schema)}-->`;
}

function serializeSlotWithChild(name: string, schema: JsonObject, child: VisualBlock, indent: number, documentMeta: JsonObject | null): string {
  return [serializeSlotDirective(name, schema, indent), serializeBlock(child, indent + 1, documentMeta)].join('\n\n');
}

function buildExpandablePartPayload(expandableBlock: VisualBlock, part: 0 | 1): JsonObject {
  const payload: JsonObject = {};
  const css = part === 0 ? expandableBlock.schema.expandableStubCss ?? '' : expandableBlock.schema.expandableContentCss ?? '';
  const description = part === 0 ? expandableBlock.schema.expandableStubDescription ?? '' : expandableBlock.schema.expandableContentDescription ?? '';
  if (css.trim().length > 0) {
    payload.css = css;
  }
  if (description.trim().length > 0) {
    payload.description = description;
  }
  const title = part === 1 ? expandableBlock.schema.expandableContentTitle ?? '' : '';
  if (title.trim().length > 0) {
    payload.title = title;
  }
  return payload;
}

function serializeExpandablePart(
  expandableBlock: VisualBlock,
  children: VisualBlock[],
  part: 0 | 1,
  _lock: boolean,
  indent: number,
  documentMeta: JsonObject | null
): string {
  const name = `expandable:${part === 0 ? 'stub' : 'content'}`;
  const payload = buildExpandablePartPayload(expandableBlock, part);
  if (children.length === 0) {
    return Object.keys(payload).length > 0 ? serializeSlotDirective(name, payload, indent) : '';
  }
  return [
    serializeSlotDirective(name, payload, indent),
    children.map((child) => serializeBlock(child, indent + 1, documentMeta)).join('\n\n'),
  ].join('\n\n');
}

function serializeGridItemBlock(item: GridItem, index: number, indent: number, documentMeta: JsonObject | null): string {
  return serializeSlotWithChild(
    `grid:${index}`,
    {
      ...(item.idGenerated ? {} : { id: item.id }),
      ...(item.css?.trim() ? { css: item.css } : {}),
    },
    item.block,
    indent,
    documentMeta
  );
}

function serializeComponentListItemBlock(block: VisualBlock, index: number, indent: number, documentMeta: JsonObject | null): string {
  return serializeSlotWithChild(`component-list:${index}`, {}, block, indent, documentMeta);
}

function serializeNestedBlocks(block: VisualBlock, indent: number, documentMeta: JsonObject | null): string {
  const component = resolveBaseComponentFromMeta(block.schema.component, documentMeta);
  if (component === 'expandable') {
    const stub = block.schema.expandableStubBlocks ?? { lock: false, children: [] };
    const content = block.schema.expandableContentBlocks ?? { lock: false, children: [] };
    const stubPart = serializeExpandablePart(block, stub.children, 0, stub.lock, indent, documentMeta);
    const contentPart = serializeExpandablePart(block, content.children, 1, content.lock, indent, documentMeta);
    return [stubPart, contentPart].filter((part) => part.length > 0).join('\n\n');
  }
  if (component === 'grid') {
    return block.schema.gridItems.map((item, index) => serializeGridItemBlock(item, index, indent, documentMeta)).join('\n\n');
  }
  if (component === 'component-list') {
    return block.schema.componentListBlocks
      .map((innerBlock, index) => serializeComponentListItemBlock(innerBlock, index, indent, documentMeta))
      .join('\n\n');
  }
  if (component === 'container') {
    if (block.schema.noSave) {
      return '';
    }
    return block.schema.containerBlocks.map((innerBlock) => serializeBlock(innerBlock, indent, documentMeta)).join('\n\n');
  }
  return '';
}

function nestedBlockOmitOptions(schema: BlockSchema, documentMeta: JsonObject | null): Parameters<typeof serializeBlockSchema>[1] {
  const component = resolveBaseComponentFromMeta(schema.component, documentMeta);
  return {
    omitContainerBlocks: component === 'container',
    omitComponentListBlocks: component === 'component-list',
    omitExpandableBlocks: component === 'expandable',
    omitGridItems: component === 'grid',
  };
}

function serializeVisualBlock(block: VisualBlock, documentMeta: JsonObject | null = null): JsonObject {
  return {
    text: block.text,
    schema: serializeBlockSchema(block.schema, { omitId: block.idGenerated === true }, documentMeta),
  };
}

function serializeTableRow(row: TableRow): JsonObject {
  const serialized: JsonObject = { cells: row.cells };
  return serialized;
}

function addBlockArrayIfPresent(payload: JsonObject, key: string, blocks: VisualBlock[], documentMeta: JsonObject | null): void {
  if (blocks.length === 0) {
    return;
  }
  payload[key] = blocks.map((block) => serializeVisualBlock(block, documentMeta));
}

function addIfChanged(payload: JsonObject, key: string, value: unknown, defaultValue: unknown): void {
  if (value === defaultValue) {
    return;
  }
  if (typeof value === 'string' && value.length === 0) {
    return;
  }
  payload[key] = value as JsonObject[keyof JsonObject];
}

function addArrayIfChanged(payload: JsonObject, key: string, value: unknown[], defaultValue: unknown[]): void {
  if (value.length === defaultValue.length && value.every((item, index) => item === defaultValue[index])) {
    return;
  }
  payload[key] = value;
}
