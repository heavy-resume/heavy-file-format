import type { JsonObject } from '../hvy/types';

export type Align = 'left' | 'center' | 'right';
export type Slot = 'left' | 'center' | 'right';

export interface TableRow {
  cells: string[];
  editorCreatedByEnter?: boolean;
}

export interface CarouselImage {
  imageFile: string;
  imageAlt: string;
  caption: string;
}

export type SortKeyValue = number | string;

export interface GridItem {
  id: string;
  idGenerated?: boolean;
  css?: string;
  block: VisualBlock;
}

export type ExpandablePresentation = 'inline' | 'modal';

export interface ExpandablePart {
  lock: boolean;
  children: VisualBlock[];
}

export type BuiltinComponentName =
  | 'text'
  | 'code'
  | 'container'
  | 'component-list'
  | 'grid'
  | 'expandable'
  | 'table'
  | 'image'
  | 'carousel'
  | 'button'
  | 'location-marker'
  | 'encrypted'
  | 'plugin'
  | 'xref-card';

export interface BaseBlockSchema {
  kind: BuiltinComponentName;
  id: string;
  component: string;
  editorOnly: boolean;
  lock: boolean;
  align: Align;
  slot: Slot;
  css: string;
  sortKeys: Record<string, SortKeyValue>;
  derivedSortKeyNames: string[];
  derivedGroupKeyNames: string[];
  groupKeys: Record<string, string>;
  tags: string;
  description: string;
  hideIfYes: string;
  visibleScript: string;
  placeholder: string;
  fillIn: boolean;
  showCopy: boolean;
  metaOpen: boolean;
  xrefTitle: string;
  xrefDetail: string;
}

export interface TextBlockSchema extends BaseBlockSchema {
  kind: 'text';
}

export interface CodeBlockSchema extends BaseBlockSchema {
  kind: 'code';
  codeLanguage: string;
}

export interface ContainerBlockSchema extends BaseBlockSchema {
  kind: 'container';
  containerBlocks: VisualBlock[];
  containerTitle: string;
  containerExpanded: boolean;
  containerCollapsedPreviewRem: number;
  noSave: boolean;
}

export interface ComponentListBlockSchema extends BaseBlockSchema {
  kind: 'component-list';
  componentListComponent: string;
  componentListItemLabel: string;
  componentListBlocks: VisualBlock[];
  componentListDefaultSortKey: string;
  componentListDefaultSortDirection: 'asc' | 'desc';
  componentListDefaultGroupKey: string;
  componentListGroupsExpanded: boolean;
  componentListGroupCollapsedPreviewRem: number;
}

export interface GridBlockSchema extends BaseBlockSchema {
  kind: 'grid';
  gridColumns: number;
  gridStackWidth: string;
  gridItems: GridItem[];
}

export interface ExpandableBlockSchema extends BaseBlockSchema {
  kind: 'expandable';
  expandableStubComponent: string;
  expandableContentComponent: string;
  expandableStub: string;
  expandableStubCss: string;
  expandableStubDescription: string;
  expandableStubBlocks: ExpandablePart;
  expandableAlwaysShowStub: boolean;
  expandableExpanded: boolean;
  expandablePresentation: ExpandablePresentation;
  expandableContentCss: string;
  expandableContentDescription: string;
  expandableContentTitle: string;
  expandableContentBlocks: ExpandablePart;
}

export interface TableBlockSchema extends BaseBlockSchema {
  kind: 'table';
  tableColumns: string[];
  tableColumnProperties: TableColumnPropertiesMap;
  tableShowHeader: boolean;
  tableRows: TableRow[];
}

export type TableColumnAlignment = 'left' | 'center' | 'right';

export interface TableColumnProperties {
  width?: string;
  wrap?: boolean;
  truncate?: boolean;
  align?: TableColumnAlignment;
  headerAlign?: TableColumnAlignment;
}

export type TableColumnPropertiesMap = Record<string, TableColumnProperties>;

export interface ImageBlockSchema extends BaseBlockSchema {
  kind: 'image';
  imageFile: string;
  imageAlt: string;
  caption: TextCaptionPayload | null;
  allowDocumentImageReuse: boolean;
}

export interface TextCaptionPayload {
  text: string;
  schema: TextBlockSchema;
}

export interface CarouselBlockSchema extends BaseBlockSchema {
  kind: 'carousel';
  carouselImages: CarouselImage[];
  allowDocumentImageReuse: boolean;
  carouselDurationMs: number;
  carouselPauseOnHover: boolean;
  carouselShowControls: boolean;
  carouselShowIndicators: boolean;
  carouselShowFrame: boolean;
}

export interface ButtonBlockSchema extends BaseBlockSchema {
  kind: 'button';
  buttonLabel: string;
  buttonAction: 'ai-generate';
  buttonVisibleScript: string;
  buttonSourceScript: string;
  buttonPrompt: string;
  buttonTargetScript: string;
  buttonInputCharLimit: number;
  buttonOutputCharLimit: number;
  buttonPositionTargetId: string;
  buttonCss: string;
}

export interface LocationMarkerBlockSchema extends BaseBlockSchema {
  kind: 'location-marker';
  locationMarkerName: string;
}

export interface EncryptedBlockSchema extends BaseBlockSchema {
  kind: 'encrypted';
  keyId: string;
  encryptedAttachmentId: string;
  encryptedBlock: VisualBlock | null;
  encryptedDirty: boolean;
  encryptedError: string;
}

export interface PluginBlockSchema extends BaseBlockSchema {
  kind: 'plugin';
  plugin: string;
  pluginConfig: JsonObject;
  pluginSortValues: Record<string, SortKeyValue>;
  pluginGroupValues: Record<string, string>;
}

export interface XrefCardBlockSchema extends BaseBlockSchema {
  kind: 'xref-card';
  xrefTarget: string;
  xrefTargetTagFilter: string;
}

export type ComponentBlockSchema =
  | TextBlockSchema
  | CodeBlockSchema
  | ContainerBlockSchema
  | ComponentListBlockSchema
  | GridBlockSchema
  | ExpandableBlockSchema
  | TableBlockSchema
  | ImageBlockSchema
  | CarouselBlockSchema
  | ButtonBlockSchema
  | LocationMarkerBlockSchema
  | EncryptedBlockSchema
  | PluginBlockSchema
  | XrefCardBlockSchema;

interface RuntimeSchemaFieldAccess {
  codeLanguage: string;
  containerBlocks: VisualBlock[];
  containerTitle: string;
  containerExpanded: boolean;
  containerCollapsedPreviewRem: number;
  noSave: boolean;
  componentListComponent: string;
  componentListItemLabel: string;
  componentListBlocks: VisualBlock[];
  componentListDefaultSortKey: string;
  componentListDefaultSortDirection: 'asc' | 'desc';
  componentListDefaultGroupKey: string;
  componentListGroupsExpanded: boolean;
  componentListGroupCollapsedPreviewRem: number;
  gridColumns: number;
  gridStackWidth: string;
  gridItems: GridItem[];
  xrefTarget: string;
  xrefTargetTagFilter: string;
  plugin: string;
  pluginConfig: JsonObject;
  pluginSortValues: Record<string, SortKeyValue>;
  pluginGroupValues: Record<string, string>;
  expandableStubComponent: string;
  expandableContentComponent: string;
  expandableStub: string;
  expandableStubCss: string;
  expandableStubDescription: string;
  expandableStubBlocks: ExpandablePart;
  expandableAlwaysShowStub: boolean;
  expandableExpanded: boolean;
  expandablePresentation: ExpandablePresentation;
  expandableContentCss: string;
  expandableContentDescription: string;
  expandableContentTitle: string;
  expandableContentBlocks: ExpandablePart;
  tableColumns: string[];
  tableColumnProperties: TableColumnPropertiesMap;
  tableShowHeader: boolean;
  tableRows: TableRow[];
  imageFile: string;
  imageAlt: string;
  caption: TextCaptionPayload | null;
  allowDocumentImageReuse: boolean;
  carouselImages: CarouselImage[];
  carouselDurationMs: number;
  carouselPauseOnHover: boolean;
  carouselShowControls: boolean;
  carouselShowIndicators: boolean;
  carouselShowFrame: boolean;
  buttonLabel: string;
  buttonAction: 'ai-generate';
  buttonVisibleScript: string;
  buttonSourceScript: string;
  buttonPrompt: string;
  buttonTargetScript: string;
  buttonInputCharLimit: number;
  buttonOutputCharLimit: number;
  buttonPositionTargetId: string;
  buttonCss: string;
  locationMarkerName: string;
  keyId: string;
  encryptedAttachmentId: string;
  encryptedBlock: VisualBlock | null;
  encryptedDirty: boolean;
  encryptedError: string;
}

export type BlockSchema = ComponentBlockSchema & RuntimeSchemaFieldAccess;

export interface VisualBlock {
  id: string;
  idGenerated?: boolean;
  text: string;
  schema: BlockSchema;
  schemaMode: boolean;
}

export type SectionLocation = 'main' | 'sidebar';

export interface VisualSection {
  key: string;
  customId: string;
  customIdGenerated?: boolean;
  contained: boolean;
  editorOnly: boolean;
  lock: boolean;
  idEditorOpen: boolean;
  isGhost: boolean;
  title: string;

  expanded: boolean;
  highlight: boolean;
  priority?: boolean;
  startOnNewPage?: boolean;
  css: string;
  tags: string;
  description: string;
  location: SectionLocation;
  hideIfUnmodified?: boolean;
  excludeFromImport?: boolean;
  protectFromImport?: boolean;
  templateKey?: string;
  blocks: VisualBlock[];

}
