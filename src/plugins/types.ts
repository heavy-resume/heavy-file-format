import type { JsonObject } from '../hvy/types';
import type { Align, SortKeyValue, VisualBlock } from '../editor/types';
import type { TextCaptionPayload } from '../editor/types';
import type { TextComponentPayload } from '../text-component';
import type { DocumentAttachment, ReusableTemplateModalState, VisualDocument } from '../types';
import type { ReusableTemplateVariableType } from '../reusable-template-values';
import type { ReusableTemplateVariable } from '../reusable-template-values';
import type { ScriptingSession } from './scripting/scripting-session';

// A plugin owns the DOM element it returns. The host treats it as opaque.
// Plugins style themselves using the standard CSS theme variables; nothing is
// enforced.
//
// Configuration is split between two slots and the plugin chooses which to use:
//   - block.schema.pluginConfig — structured JSON (numbers, booleans, enums).
//   - block.text — free text the plugin parses itself (templated strings, etc.).
// Both round-trip through HVY serialization untouched.

export interface HvyPluginDocumentApi {
  getHvy(): string;
}

export interface HvyPluginAttachmentsApi {
  list(): DocumentAttachment[];
  get(id: string): DocumentAttachment | null;
  set(id: string, meta: JsonObject, bytes: Uint8Array): void;
  remove(id: string): void;
}

export interface HvyPluginHeaderApi {
  get(key: string): unknown;
  set(key: string, value: unknown): void;
}

export interface HvyPluginEditorContext {
  mode: 'view' | 'edit';
  // Conventional levels: 0 = hidden/compact, 1 = basic, 2 = advanced.
  detailLevel: number;
}

export interface HvyPluginTextEditorMountOptions {
  value: string;
  align?: Align;
  placeholder?: string;
  includeAlign?: boolean;
  includeFillIn?: boolean;
  disabled?: boolean;
  onChange: (markdown: string) => void;
}

export interface HvyPluginTextEditorInstance {
  element: HTMLElement;
  editable: HTMLElement;
  getValue(): string;
  setValue(markdown: string): void;
  setDisabled(disabled: boolean): void;
  focus(): void;
  unmount(): void;
}

export interface HvyPluginComponentTemplateFlavorInfo {
  name: string;
  description?: string;
}

export interface HvyPluginComponentTemplateInfo {
  name: string;
  baseType: string;
  description?: string;
  tags?: string;
  flavors: HvyPluginComponentTemplateFlavorInfo[];
}

export interface HvyPluginComponentTemplateSelection {
  template: string;
  flavor?: string;
}

export interface HvyPluginComponentTemplateRenderOptions extends HvyPluginComponentTemplateSelection {
  values: Record<string, string>;
  /** Components keyed by location-marker name. Each inserted occurrence is cloned. */
  locations?: Record<string, VisualBlock>;
}

export interface HvyPluginComponentTemplateRenderInstance {
  element: HTMLElement;
  getBlock(): VisualBlock;
  update(options: HvyPluginComponentTemplateRenderOptions): void;
  refresh(): void;
  unmount(): void;
}

export interface HvyPluginComponentTemplateValuesOptions extends HvyPluginComponentTemplateSelection {
  values?: Record<string, string>;
  onChange(values: Record<string, string>): void;
}

export interface HvyPluginComponentTemplateValuesInstance {
  element: HTMLElement;
  getValues(): Record<string, string>;
  setValues(values: Record<string, string>): void;
  setSelection(selection: HvyPluginComponentTemplateSelection): void;
  focus(variable?: string): void;
  unmount(): void;
}

export interface HvyPluginComponentTemplatesApi {
  list(): HvyPluginComponentTemplateInfo[];
  variables(selection: HvyPluginComponentTemplateSelection): ReusableTemplateVariable[];
  locations(selection: HvyPluginComponentTemplateSelection): string[];
  materialize(options: HvyPluginComponentTemplateRenderOptions): VisualBlock;
  render(options: HvyPluginComponentTemplateRenderOptions): HvyPluginComponentTemplateRenderInstance;
  mountValues(options: HvyPluginComponentTemplateValuesOptions): HvyPluginComponentTemplateValuesInstance;
}

export interface HvyPluginContext {
  mode: 'editor' | 'reader';
  view: 'editor' | 'viewer' | 'ai';
  hostRoot: HTMLElement;
  editor: HvyPluginEditorContext;
  sectionKey: string;
  block: VisualBlock;
  document: HvyPluginDocumentApi;
  attachments: HvyPluginAttachmentsApi;
  header: HvyPluginHeaderApi;
  history: HvyPluginHistoryApi;
  // Ephemeral state for the open document, shared with scripts' `session`.
  session: ScriptingSession;
  // Raw document — exposed so plugins like db-table that already integrate
  // deeply with the visual document tree can do so. Most plugins should not
  // reach for this and use the typed APIs above instead.
  rawDocument: VisualDocument;
  // Persist a config field. Updates block.schema.pluginConfig, refreshes this
  // plugin instance in place, and refreshes reader panels. It must not force a
  // full app re-render on ordinary typing because that drops focus/caret state.
  // A patch key whose value is `undefined` removes that field from the config.
  setConfig(patch: JsonObject): void;
  // Persist plugin-interpreted text (block.text), refreshing this plugin
  // instance in place and reader panels without a full app re-render.
  setText(text: string): void;
  // Persist block-level presentation CSS for plugin-owned controls such as
  // size/alignment presets, refreshing this plugin instance and reader panels.
  setCss(css: string): void;
  // Run the host's active rendered-link observer over plugin-owned DOM that was
  // inserted after the normal HVY render pass, such as async API results.
  observeLinks(root: ParentNode): void;
  caption: {
    createDefaultTextCaption(text?: string): TextCaptionPayload;
    openTextCaptionModal(options: { title?: string; configKey?: string; value?: TextCaptionPayload | null; onChange?: (next: TextCaptionPayload | null) => void }): void;
    renderTextCaption(value: TextCaptionPayload | null): HTMLElement | null;
  };
  text: {
    createDefaultText(text?: string): TextComponentPayload;
    renderText(value: string | TextComponentPayload | null): HTMLElement | null;
  };
  textEditor: {
    mount(options: HvyPluginTextEditorMountOptions): HvyPluginTextEditorInstance;
  };
  templates: {
    components: HvyPluginComponentTemplatesApi;
  };
  sortValues: {
    get(key: string): SortKeyValue | undefined;
    set(key: string, value: SortKeyValue): boolean;
    clear(key: string): boolean;
  };
  groupValues: {
    get(key: string): string | undefined;
    set(key: string, value: string): boolean;
    clear(key: string): boolean;
  };
  // Ask the host to re-render. Use sparingly for structural shell changes only;
  // setConfig/setText already refresh the mounted plugin and reader panels.
  requestRerender(): void;
}

export interface HvyPluginInstance {
  element: HTMLElement;
  // Optional refresh hook. Called by the host on every re-render pass when the
  // instance is reused, so the plugin can reflect external state changes
  // (config mutated by AI tools, attachments updated, etc.). Plugins are
  // responsible for preserving focus / cursor state if they replace DOM here.
  refresh?(): void;
  // Optional cleanup hook. Called when the host detects the mount placeholder
  // is gone (block deleted, plugin swapped, document unloaded). Plugins should
  // free any retained resources here. May be omitted if there is nothing to
  // free.
  unmount?(): void;
}

export type HvyPluginFactory = (ctx: HvyPluginContext) => HvyPluginInstance;

export interface HvyPluginComponentDefinition {
  id?: string;
  displayName?: string;
  create: HvyPluginFactory;
}

export interface HvyOutputGeneratorRequest {
  document: VisualDocument;
  component: string;
  variable: string;
  variableType: ReusableTemplateVariableType;
  label: string;
  values: Record<string, string>;
  target: ReusableTemplateModalState['target'];
}

export interface HvyOutputGeneratorResponse {
  answer?: string;
  prompt?: string;
  responseInstructions?: string;
  inputCharLimit?: number;
  outputCharLimit?: number;
}

export interface HvyOutputGenerator {
  key: string;
  label?: string;
  requiredVariables?: string[];
  generate(request: HvyOutputGeneratorRequest): Promise<HvyOutputGeneratorResponse> | HvyOutputGeneratorResponse;
}

export interface HvyPluginPdfStaticRenderContext {
  sectionKey: string;
  block: VisualBlock;
  document: HvyPluginDocumentApi;
  attachments: HvyPluginAttachmentsApi;
  header: HvyPluginHeaderApi;
  rawDocument: VisualDocument;
}

export interface HvyPluginPdfStaticRenderResult {
  blocks?: VisualBlock[];
  block?: VisualBlock;
}

export interface HvyPluginPdfCapability {
  // Return static HVY blocks that the normal PDF renderer already knows how to
  // render. Plugins may update attachments in the context before returning
  // image/carousel blocks that point at those static assets.
  renderStatic(ctx: HvyPluginPdfStaticRenderContext): Promise<HvyPluginPdfStaticRenderResult | VisualBlock[] | VisualBlock | null | undefined> | HvyPluginPdfStaticRenderResult | VisualBlock[] | VisualBlock | null | undefined;
}

export interface HvyPluginHistoryStep {
  // Short description of the user action, e.g. "Draw stroke".
  label: string;
  // Plugin-owned data handed back to the plugin's history capability on undo
  // and redo. Kept in memory only; it never enters the document text.
  data: unknown;
  // Performs the change. Runs once, after the app records the state before it.
  apply(): void;
}

export interface HvyPluginHistoryApi {
  // Records a user action as an app undo step owned by this plugin. Use it for
  // direct user edits only; script-driven changes should write without it.
  record(step: HvyPluginHistoryStep): void;
}

export interface HvyPluginHistoryRestoreContext {
  sectionKey: string;
  blockId: string;
  data: unknown;
  attachments: HvyPluginAttachmentsApi;
}

export interface HvyPluginHistoryCapability {
  // Runs during app undo/redo, independent of any mounted plugin instance. The
  // host rerenders afterwards, so mounted instances pick changes up on refresh.
  undo(ctx: HvyPluginHistoryRestoreContext): void | Promise<void>;
  redo(ctx: HvyPluginHistoryRestoreContext): void | Promise<void>;
}

export interface HvyPluginVisualDescriptionContext {
  block: VisualBlock;
  rawDocument: VisualDocument;
}

export interface HvyPluginVisualDescriptionCapability {
  // Describe user-visible rendered output that is not otherwise represented by
  // ordinary HVY block text. The host uses this for search indexing and
  // agent-facing CLI display, not as authored or editable document content.
  // This capability is synchronous so document indexes and CLI walks remain
  // deterministic snapshots of the current in-memory document.
  describe(ctx: HvyPluginVisualDescriptionContext): string | null | undefined;
}

export interface HvyPluginScriptingContext {
  pluginId: string;
  rawDocument: VisualDocument;
  // Ephemeral state for the open document, shared with scripts' `session`.
  session: ScriptingSession;
  // Call after directly mutating rawDocument so the scripting runtime performs
  // its normal sort/group value synchronization and render refresh.
  markMutated(): void;
}

export type HvyPluginScriptingMethod = (
  args: JsonObject,
  ctx: HvyPluginScriptingContext
) => unknown | Promise<unknown>;

export interface HvyPluginScriptingCapability {
  // Methods are exposed through doc.plugins.call(pluginId, method, args).
  // Sandboxed Python scripts may call only synchronous methods. Trusted power
  // scripts may await either synchronous or asynchronous methods.
  methods: Record<string, HvyPluginScriptingMethod>;
}

export type HvyPluginHookChangeReason = 'load' | 'edit' | 'raw-edit' | 'ai-edit' | 'plugin-edit' | 'script-edit' | 'unknown';

export interface HvyDocumentHookSettledInfo {
  /** False when an external edit arrived during this run and a follow-up hook pass is queued. */
  settledCleanly: boolean;
}

export interface HvyDocumentHookContext {
  document: VisualDocument;
  view: 'editor' | 'viewer' | 'ai';
  changeReason: HvyPluginHookChangeReason;
  /**
   * True when the caller renders once after every hook settles, so hooks
   * should apply document edits without requesting a render of their own.
   */
  hostRendersAfter: boolean;
  /** The document's text when this hook run was scheduled, for detecting changes without serializing again. */
  serializedDocument: string;
  /** Called with the document's text once every hook in this run has finished, if it is still the current document. */
  onSettled(listener: (serializedDocument: string, info: HvyDocumentHookSettledInfo) => void): void;
  refreshPlugins(pluginId?: string): void;
  requestRerender(): void;
  isCurrentDocument(): boolean;
}

export interface HvyPluginHookHandler {
  priority?: number;
  run(ctx: HvyDocumentHookContext): void | Promise<void>;
}

export interface HvyPluginHooks {
  documentLoad?: HvyPluginHookHandler | HvyPluginHookHandler[];
  documentChange?: HvyPluginHookHandler | HvyPluginHookHandler[];
}

export interface HvyPluginAttachmentForkContext {
  block: VisualBlock;
  document: VisualDocument;
  sourceAttachments: ReadonlyMap<string, DocumentAttachment>;
  writeAttachment(id: string, meta: JsonObject, bytes: Uint8Array): void;
}

export interface HvyPluginAttachmentsCapability {
  // Returns tail attachment IDs owned by this plugin block (for clipboard copy).
  collectBlockAttachmentIds?(block: VisualBlock, document: VisualDocument): string[];
  // Forks/remaps per-block attachments and pluginConfig when a cloned block is
  // pasted into a document, so pasted instances do not share mutable data.
  // Returns source attachment IDs that were forked so the host does not also
  // install the un-forked originals.
  forkBlockAttachments?(ctx: HvyPluginAttachmentForkContext): string[] | void;
}

export interface HvyPlugin {
  // Stable namespace-qualified identifier serialized as block.schema.plugin.
  id: string;
  // Optional author-defined collision guard. It is an opaque string of at most
  // 64 characters and remains stable if the plugin id changes.
  uuid?: string;
  // Exact semantic version of this implementation.
  version: string;
  // HVY host plugin API version required by this implementation.
  hvyApiVersion: string;
  // Human-readable name shown in the plugin selector.
  displayName: string;
  // Minimum inline size required by this plugin's editor. When less space is
  // available, the host offers the editor in its scrollable component modal.
  // Accepts CSS length units (for example, "24rem" or "420px").
  minimumEditorWidth?: string;
  // Width this plugin's editor modal opens at, for editors that are intrinsically
  // sized rather than fill-width. Defaults to the host's full modal width.
  // Accepts CSS length units (for example, "18rem" or "320px").
  preferredEditorWidth?: string;
  // Reader component factories are viewport-mounted by default; editor
  // components mount immediately. Plugins whose reader lifecycle must begin
  // offscreen may opt into immediate mounting, while large visual components
  // may provide a better reserved-height estimate.
  mount?: {
    strategy?: 'viewport' | 'immediate';
    placeholderHeight?: string;
  };
  // Advanced components are shown and added only while the advanced editor is
  // on. Basic editing surfaces hide their blocks, and the add-component picker
  // lists them disabled with an "Advanced" badge. Hidden blocks still run their
  // document hooks.
  advancedComponent?: boolean;
  // Conditional registrations expose metadata without loading executable
  // plugin code. The host calls load only after per-file authorization.
  authorization?: 'required';
  load?: () => Promise<HvyPlugin>;
  // Optional capability list for renderable plugin components.
  components?: HvyPluginComponentDefinition[];
  // Optional output generators used by authoring UI such as reusable template forms.
  outputGenerators?: HvyOutputGenerator[];
  // Compatibility/default component factory invoked once per mount. The host
  // caches the returned instance per (sectionKey, blockId) and reuses it across
  // re-renders.
  create?: HvyPluginFactory;
  // Optional document lifecycle hooks. Handlers are ordered by per-handler
  // priority, then by the host plugin list order.
  hooks?: HvyPluginHooks;
  // Optional PDF/static rendering capability for PHVY and PDF export. The host
  // invokes this at export time and replaces the plugin block with the returned
  // PDF-compatible HVY blocks in the export clone.
  pdf?: HvyPluginPdfCapability;
  // Optional undo/redo handlers for steps recorded through ctx.history.record.
  history?: HvyPluginHistoryCapability;
  // Optional per-block attachment hooks for editor copy/paste isolation.
  attachments?: HvyPluginAttachmentsCapability;
  // Optional searchable description of what the plugin renders for this block.
  // Agent-facing consumers label it as rendered output so it is not confused
  // with literal serialized HVY text.
  visualDescription?: HvyPluginVisualDescriptionCapability;
  // Optional callable API for document scripting. Sandboxed scripts require
  // the plugin declaration to include the "scripting" permission. Authorized
  // power scripts may call APIs from any installed plugin.
  scripting?: HvyPluginScriptingCapability;
  // Optional guidance included in the AI document outline for plugin blocks.
  // Keep this short and action-oriented; it helps the document-edit loop know
  // which serialized fields to patch when users report plugin-rendered errors.
  aiHint?: string | ((block: VisualBlock) => string);
  // Optional longer help. This is exposed through AI tools on demand instead of
  // being included in every prompt.
  aiHelp?: string | ((block?: VisualBlock) => string);
  // Optional read-only documentation file exposed by CLI virtual plugin
  // component directories. The file itself should live next to the plugin
  // implementation so plugin docs are easy to find and update.
  documentation?: {
    filename: string;
    text: string;
  };
}

// Host integrations created before plugin version negotiation may omit these
// fields. Registration normalizes them to the legacy compatibility defaults;
// package manifests and loaded package implementations remain strict.
export type HvyPluginInput = Omit<HvyPlugin, 'version' | 'hvyApiVersion'> &
  Partial<Pick<HvyPlugin, 'version' | 'hvyApiVersion'>>;

/** @deprecated Use HvyPlugin. */
export type HvyPluginRegistration = HvyPluginInput;
