# Heavy File Format (HVY) v0.1 Draft

Status: Draft proposal  
Last updated: 2026-06-11

## 1. Overview

Heavy (`.hvy`) is a Markdown-compatible document format for interactive and structured content ingestion by humans and AI systems.

Design goals:
- Keep plain Markdown valid as HVY with zero changes.
- Add structure for atomic thoughts, nesting, and metadata.
- Support CSS and web rendering in safe/offline-first clients.
- Support template documents that can be filled in via `.thvy` files.
- Support PDF template documents via `.phvy` files.
- Support extensibility via plugins.
- Support whole-document and component-level encryption without changing the reusable component model.

## 2. File Types

- `.hvy`: Concrete content document.
- `.thvy`: Template document. Identical to `.hvy` except for extension and media type.
- `.phvy`: PDF template document. Uses HVY syntax with PDF-safe authoring constraints.

Rule: Any valid `.md` file is valid `.hvy`.

## 2.1 Encryption

HVY supports Fernet encryption for whole documents and individual components. Fernet keys are supplied by the host/client and are identified in HVY metadata by a UUID string. HVY files MUST NOT serialize raw encryption keys.

### Whole-document encryption

A whole-document encrypted HVY file is an encrypted envelope rather than ordinary HVY text. The envelope metadata MUST identify:
- `hvy_encryption`: `1`
- `algorithm`: `"fernet"`
- `keyId`: the UUID for the Fernet key

The envelope payload is one Fernet token whose plaintext is the complete standard HVY byte stream, including the textual body, tail preamble, and binary tail attachment bytes. Clients that decrypt an encrypted document SHOULD cache the decrypted document for the mount/session and MUST NOT re-decrypt the envelope during ordinary rendering, editing, or component encryption operations.

### Encrypted components

Individual components use the native `encrypted` component directive:

```markdown
<!--hvy:encrypted {"keyId":"00000000-0000-4000-8000-000000000000"}-->
```

`hvy:encrypted` is a built-in HVY component, not a plugin. Its only serialized directive attribute is `keyId`. The encrypted payload is stored in a tail attachment with id `encrypted:<keyId>`. The attachment payload is a Fernet token whose plaintext is exactly one serialized HVY component fragment.

When a renderer has the key for an encrypted component, it SHOULD decrypt the attachment once and render the decrypted component through the normal reusable HVY component renderer. When the key is missing, viewer and document AI mode MUST NOT render the component. Editor advanced surfaces MAY show an opaque locked placeholder containing the key UUID and attachment id. Editors MUST preserve the encrypted directive and tail bytes when the key is missing.

Authoring tools that encrypt a component MUST generate a fresh UUID and Fernet key unless the host explicitly provides them. The tool MUST return or report both the UUID and key to the host so the host can persist a UUID-to-key mapping. Encrypting a component MUST NOT cause a whole-document encrypted envelope to be re-decrypted.

Changing an encrypted component's key MUST generate a fresh UUID and Fernet key, re-encrypt the component payload under that key, remove the previous encrypted attachment, and report that the previous key mapping can be discarded. Removing component encryption MUST restore the decrypted component in place, remove its encrypted attachment, and report that its key mapping can be discarded. An authoring tool MUST NOT offer either operation when it cannot decrypt the component payload.

## 3. Compatibility Model

### 3.1 Markdown compatibility

If HVY-specific directives are absent, parse as Markdown only. `_I'm in italics_` is the preferred syntax for italics. An opening single underscore MAY immediately follow a letter or number so authors can begin italics within a word, as in `Someth_ing there_`; the closing underscore must occur at a normal emphasis boundary. This intraword-opening behavior is an HVY Markdown extension and MUST NOT reinterpret ordinary embedded-underscore identifiers such as `snake_case_value`. Authoring clients SHOULD use standard `*text*` emphasis when an italic run directly touches unformatted letters or numbers and underscore delimiters would become ambiguous, such as multiple formatted fragments within one word.
HVY text also supports `___underlined___` as a constrained inline underline extension. The underline marker uses three underscores so language names such as `C++` remain plain text.
Use `~~text~~` for strikethrough. The document setting `typography.recolorStrikethrough` defaults to `false`: the line MUST use the struck text’s color. When `true`, renderers MUST use the active theme’s `--hvy-strikethrough-color` for both the struck text and its line (see §5.12). This setting applies even when the viewer selects a local palette instead of document colors. Authoring clients MUST preserve this syntax when serializing strikethrough text from a rich editor.
Text components preserve standard Markdown unordered and ordered list syntax. Authoring tools MAY expose separate controls for unordered (`-`) and ordered (`1.`) lists. Readers SHOULD render nested ordered lists with alphabetic markers at the second level and may use roman or other conventional markers for deeper levels.

Blank lines inside text components are meaningful Markdown paragraph separators. The normal paragraph gap is configured by `typography.paragraphSpacing` and defaults to `0.45rem`.

A single physical newline inside an ordinary Markdown paragraph is a soft wrap and MUST have the logical plain-text value of one space when rendered, searched, or copied as plain text. Readers MUST preserve meaningful Markdown line boundaries, including blank-line paragraph separators, explicit hard breaks, block structures such as list items and headings, and line breaks inside code blocks.

Markdown links inside text components MAY point to `http:`, `https:`, `mailto:`, internal fragment (`#id`) targets, named document attachments (`@attachment:<encoded-name>`), or host-gated HVY workspace paths. Workspace paths MUST start with `./`, `../`, or `/` and MAY include a fragment target such as `./other.hvy#section-id`. A leading `/` is relative to the host-defined HVY workspace root; it is not a host filesystem root. Readers MUST NOT fetch, resolve, authorize, or traverse workspace paths on their own. Embedded hosts MAY explicitly enable workspace links and handle them through the host link observer. When workspace links are not enabled, readers SHOULD render them as disabled/non-navigable links. Empty link targets SHOULD be treated as plain text by authoring tools rather than serialized as links.

Named document attachment targets begin with the exact ASCII prefix
`@attachment:` followed by the attachment's UTF-8 name encoded with URI
component percent encoding. For example:

```markdown
[Employee handbook](@attachment:Employee%20Handbook)
```

The decoded name identifies an author-visible tail attachment whose metadata
contains `role: "user-file"` and the same `name`; the opaque tail attachment
`id` is not an authoring identifier and MUST NOT be exposed in link creation
UI. Attachment names MUST be non-empty after trimming. Names are unique within
a document under comparison of their trimmed Unicode strings after NFKC
normalization and default Unicode lowercase conversion. Writers MUST preserve
the chosen display spelling in `name`. An invalid percent escape, empty decoded
name, missing match, or multiple matching attachments makes the link
unresolved. Readers MUST NOT navigate to the literal `@attachment:` target;
they SHOULD render unresolved attachment links as disabled and SHOULD identify
the missing attachment to authors.

Activating a resolved attachment link requests a preview when the client has a
safe viewer for the declared media type and otherwise requests a download.
Clients SHOULD offer download even when preview is available. Preview support
is a client or host capability, not a document instruction. In particular,
clients MAY open `application/pdf` attachments in a browser or desktop PDF
viewer without creating a document component. Temporary, host, `blob:`,
`file:`, and desktop-protocol URLs MUST NOT replace the authored
`@attachment:` target in serialized document content.

Markdown image syntax inside text components is valid source text but MUST NOT render as an image. Authoring tools SHOULD omit pasted non-text media from text components. Use dedicated `image` or `carousel` components for offline image assets stored in HVY tail attachments.

When an authoring client imports a `.md` or `.markdown` file and converts it into an editable `.hvy` document, it SHOULD coerce Markdown into reusable HVY structure rather than a single opaque text blob:
- ATX headings define section boundaries. Each heading starts a section at the document root, with the original heading retained as a text component. Markdown before the first heading goes into an "Imported Markdown" section.
- Consecutive prose, list, blockquote, fenced or indented code, thematic-break, and raw HTML Markdown blocks become `text` components that preserve the source Markdown.
- GitHub-Flavored Markdown table blocks become `table` components, using the header row for `tableColumns` and body rows for `tableRows`.
- Imported Markdown documents SHOULD save as `.hvy` after conversion. The original Markdown source remains valid HVY by compatibility, but the editable imported representation is a richer client-authored HVY document.

### 3.2 Unusual Markdown

Nonstandard Markdown rendering behavior is ignored.

### 3.3 Unknown HVY directives

Unknown `hvy:*` metadata keys MUST be preserved and ignored (forward compatibility).

## 4. File Structure
The HVY format can be thought of like Markdown with extra features. At the top
is document metadata surrounded with `---`

Comments are denoted with `<!--  -->`
Directives are comments that lead with `hvy` and followed with a JSON payload.

Leading whitespace sets nesting (see §5.11)

```
---
Document metadata as yaml
---
<!--hvy {"id":"identifier"}-->
#! Section name
  # Section wording
  Blah blah blah
  - a list
  - another list
  <!--hvy:container {"css":"... styling css ...","lock":true}-->
  # A Title
  ## A Subtitle
    <!--hvy:container {...}-->
      ### Smaller text (still markdown here)
      Heres some text just like in markdown
    <!--hvy:component-list {"componentListType":"xref-card"}>
    <!--hvy:xref-card>
      Label
      Sublabel
      destination-id
    <!--hvy:xref-card>
      Another Label
      Another Sublabel
      a-different-destination-id
    # Implied switch to text due to drop in indentation
```

## 4. Document Structure

When viewed, the HVY segments the information into the atomic sections and the default behavior is to display them in the order that they are encountered in the file. There is, built in, a main pane and a sidebar pane. The typical behavior is that the sidebar is a tab on the side of the viewer that expands to be revealed. Cross-references can be navigated through cards, which cause things to be scrolled into view.

Everything is contained as either a section or component, and a section is essentially just a container component. There is a set of built in components native to the format, as well as component definitions used for templating, and finally plugin components.

A section groups a document’s related content. Sections exist only at the document root and contain components. Use containers with their own IDs to group related components within a section.

Component templates are defined as yaml in the document metadata.

### 4.1 Atomic Section

Each section contains:
- `id` (string, optional; autogenerated if absent)
- `title` (string, optional)
- `content_markdown` (string)
- `meta` (object)

Notes:
- `title` is derived from the `#!` section title line, if present, otherwise defaults to the `id` value.
- When `id` is absent, authoring tools SHOULD generate a stable slug from the section title. If that slug is already used in the document, append a numeric suffix such as `-2`. This generated ID is the section's public document ID, not an editor-internal key.
- Use `title` for navigation, editing, outline views, or linking.
- `#!` lines are never rendered as Markdown content.

## 5. Syntax

HVY defines metadata channels that remain Markdown-safe.

### 5.1 Document metadata (YAML front matter)

Top-of-file YAML front matter is optional and maps to `document.meta`.

```markdown
---
hvy_version: 0.1
title: Example
description: A short summary for document previews.
tags: [guide, onboarding]
---
```

Document identity metadata includes:
- `title`: optional string naming the document.
- `description`: optional string summarizing the document for metadata surfaces such as hosted link previews.
- `tags`: optional comma-separated string or string array for document-level classification.

Application metadata may be stored in the optional `metadata` object. HVY core does not interpret its keys or values. Applications SHOULD use a stable namespace they control as the first-level key when the metadata may be shared with other applications.

`metadata` has a fixed, non-recursive shape: its values MAY be YAML scalars or objects whose values are YAML scalars. Arrays and objects nested inside those child objects are not supported. Readers and authoring tools MUST preserve valid `metadata` values unchanged and MUST reject metadata that exceeds this two-object-level limit.

```yaml
metadata:
  com.example.records:
    record_id: abc123
    revision: 7
```

Presentation keys in document metadata include:
- `sidebar_label`: optional string. Use it as the label for the sidebar toggle control. Defaults to a client-defined fallback (e.g. `☰`) if absent.
- `reader_max_width`: optional CSS width value applied to the main reader document column, for example `60rem` or `72ch`.
- `sidebar_max_width`: optional CSS width value limiting the editor and viewer sidebar. Defaults to `40rem`.
- `database_table_max_column_width`: optional positive CSS length limiting interactive database-table column resizing and auto-fit. It accepts `px`, `rem`, `em`, or `ch` units and defaults to `40rem`.
- `typography`: optional object for document-wide typography. `typography.recolorStrikethrough` is an optional boolean (default `false`) enabling the active theme’s color for both struck text and its line. `typography.paragraphSpacing` is an optional non-negative CSS length used between Markdown paragraphs and paragraph-flow text components. It defaults to `0.45rem`.
- `responsive_breakpoints`: optional object mapping surface breakpoint names to simple CSS length tokens. Responsive inline CSS variants use these names. The defaults are `sm: 40rem`, `md: 48rem`, `lg: 64rem`, `xl: 80rem`, and `2xl: 96rem`. Authors MAY override these values or add names. Breakpoint names MUST start with a letter and contain only ASCII letters, digits, and hyphens; values MUST be simple CSS length tokens.
- `pdf_page`: optional object for `.phvy` PDF page defaults. See PDF template documents.
- `section_defaults`: optional object for authoring defaults applied when creating new manual sections. `section_defaults.css` is the default inline section CSS. `section_defaults.contained` is an optional boolean that controls whether newly created manual sections default to contained; it defaults to `true`.

AI-facing document metadata includes:
- `ai-context`: optional string with general document organization and preservation guidance for AI-assisted authoring tools.
- `ai-import-guidance`: optional string with import-specific guidance for mapping source facts to existing body sections, section templates, component template records, and cross references. Importers MAY include this guidance in planning and execution prompts; readers that do not use AI SHOULD preserve and ignore it.
- `importPreplan`: optional ordered list for AI import batching. Each entry is either a section target id string or a list of section target id strings. When present, importers SHOULD use it as the authoritative initial section import order instead of asking AI to discover the initial section list. A target id resolves first to an existing body section `id`, then to `section_defs[*].key`, then to `section_defs[*].template.id`. Sections marked `excludeFromImport` MUST NOT resolve as import targets. Importers MAY group targets from one list into a single source-information extraction call and SHOULD preserve and ignore invalid targets they cannot resolve. Readers that do not use AI SHOULD preserve and ignore it.

Responsive rendering SHOULD be based on the rendered document container's inline size, not only the browser viewport. Renderers that support responsive behavior SHOULD establish a named CSS query container around the document surface, for example:

```css
.hvy-surface {
  container: hvy-surface / inline-size;
}
```

This lets the same responsive rules work when a document is rendered inside a smaller editor pane, iframe, embedded frame, or preview surface. Width presets in authoring tools are editor/client state and MUST NOT be serialized into the `.hvy` file.

### 5.2 Section boundaries

Top-level sections are defined by `<!--hvy: {...}-->` directives.

Sections cannot contain other sections. Nested content is represented by container components or other components that own child components.

A section directive may be followed by a `#!` title line. The `!` suffix distinguishes section titles from standard ATX headings; `#!` lines are consumed by the parser and not rendered as Markdown content. A standalone `#!` title line starts a section without metadata. Heading depth does not create section nesting.

If no `#!` line follows the directive, the section title defaults to the `id` value from the directive.

Standard ATX headings (`#` through `######`) are plain Markdown content and do not define section boundaries.

### 5.3 Section metadata directives

Top-level section with title:
```markdown
<!--hvy: {"id":"topic-1","tags":["intro"],"style":"card"}-->
#! Topic Title
```

Without title (id is used as the section name):
```markdown
<!--hvy: {"id":"topic-1","tags":["intro"]}-->
```

Rules:
- The directive MUST be on a single line.
- The payload MUST be valid JSON object.
- `#!` lines are consumed by the parser and not rendered.
- If no `#!` follows the directive, the section title defaults to `id`.
- `id` is optional. Authoring clients MAY generate transient section ids for editing controls, navigation, and runtime anchors, but MUST NOT serialize generated ids back into section metadata when the author did not provide an id.
- If multiple directives precede the same `#!` line, they are merged (last key wins).

### 5.4 Document-level directives

Document directives can appear anywhere as standalone comments:

```markdown
<!--hvy:doc {"audience":"mixed","lang":"en"}-->
```

This merges into `document.meta`.

### 5.5 CSS blocks

CSS blocks are declared with fenced code blocks using language `css`.

```markdown
~~~css
:root { --brand: #1f7a8c; }
article { max-width: 72ch; }
~~~
```

Optional CSS metadata directive (must appear immediately above CSS fence):

```markdown
<!--hvy:css {"id":"theme-base","scope":"document"}-->
``` 

`scope` values:
- `document` (default)
- `section:<section-id>`

### 5.6 Block metadata in `meta.blocks`

Section metadata optionally includes a `blocks` array describing per-block rendering metadata for authoring tools and implementations.

Common block metadata fields include:
- `id`
- `component`
- `editorOnly`
- `lock`
- `align`
- `slot`
- `sortKeys`
- `groupKeys`
- `tags`
- `description`
- `hideIfYes`
- `visibleScript`
- `placeholder`
- `fillIn`
- `css`

`id` is an optional author-provided stable identifier for linking, virtual filesystem paths, and reusable component references. Authoring clients MAY generate transient block ids for editing controls or CLI addressing, but MUST NOT serialize generated ids back into block metadata when the author did not provide an id.
`css` is an optional inline CSS style string applied to the block's principal rendered element. Authoring tools expose this for layout and presentation adjustments such as collapsing spacing between adjacent blocks. Implementations MAY add bookkeeping or interaction wrappers around a component, but those wrappers MUST NOT intercept `css` when doing so would change the meaning of a declaration. In particular, grid block `css` applies to the element that establishes the grid layout, image block `css` applies to the rendered image, and container block `css` lays out the container's child blocks: declarations that arrange children, such as `display: flex` or `gap`, apply to the element holding the child blocks, while box declarations such as `border` and `margin` apply to the container as a whole.
Inline `css` strings are declaration-only values equivalent to an HTML `style` attribute. They MUST NOT contain selectors, `@media`, `@container`, or other at-rules. A declaration MAY use a surface-responsive prefix before its property: `md:order: 2;` applies `order: 2` when the outer HVY surface is at least the `md` breakpoint, while `max-md:order: 2;` applies it below `md`. Unprefixed declarations apply at every surface size. Renderers MUST evaluate these variants against the named `hvy-surface` query container, not the browser viewport or an HVY `container` component. Responsive selectors or rules that cannot be expressed as declarations belong in fenced HVY CSS blocks.
`hideIfYes` is an optional string on any block. Viewer-oriented renderers MUST hide the block when the trimmed, case-insensitive value is `yes`. Empty, missing, or any other value means the block is visible unless another visibility rule hides it. Editor surfaces and document AI editing mode MUST still render the block. Template authors SHOULD use this for template-time conditional hiding, for example `hideIfYes: "{% description | isempty %}"`.
`visibleScript` is an optional Brython/Python function body on any block. Renderers that support scripting SHOULD run it with the same document component API used by button scripts and show the block only when the return value is truthy. Empty or missing `visibleScript` means the block is visible. This is intended for reusable template affordances whose visibility depends on nearby fill-ins or document state.
`editorOnly` is an optional boolean on sections and blocks. When true, the section or block exists in editor surfaces and document AI editing mode, but MUST NOT be rendered in the viewer, viewer navigation/sidebar, or viewer-oriented reader views/search results. Use it for authoring controls such as generation buttons that should not become part of the finished document.
`lock` is an optional boolean. Use it to prevent structural additions inside that block, such as nested child blocks or table-column changes.
`placeholder` is an optional string. Display it as plain hint text when the block's content is empty, helping template authors communicate intent to document authors. It applies to text-based blocks and grid item blocks. It is not parsed as Markdown or HVY content.
`fillIn` is an optional boolean for text blocks. When true, authoring tools SHOULD treat each `<!-- value -->` or `<!-- value {"placeholder":"Label"} -->` marker in the text body as an editable fill-in region in basic editing modes. Text outside the markers is scaffold text and SHOULD NOT be edited by constrained/basic editors. Fill-in placeholder labels belong on the value marker, not on the block-level `placeholder` field; the block-level field remains reserved for whole-block empty-content hints. When all markers are filled or removed and no value marker remains, tools SHOULD treat the block like regular text again.
`componentListItemLabel` is an optional human-readable singular label for items added to a `component-list`, such as `"skill"`, `"resume item"`, or `"tool / tech"`. Authoring tools SHOULD use it in add/edit prompts. When a `component-list` is configured with a non-default `componentListComponent`, authoring tools SHOULD write `componentListItemLabel` with the intended item label instead of relying on reader inference. If omitted, tools SHOULD derive a readable fallback from `componentListComponent` by converting separators to spaces and MAY drop generic suffixes such as `record`, `entry`, or `card` from machine-style component names such as `skill-record` or `tool-tech-xref-card`.
`sortKeys` is an optional object on any block. Keys are human-readable sort names and MAY contain spaces. Values MUST be strings or finite numbers. Component-list views use these values for sorting without changing source document order.
`derivedSortKeyNames` is an optional string array on component-list item blocks. It records which item `sortKeys` were materialized from source-backed sort values rather than manually authored metadata. Authoring tools use it to clear stale source-backed sort values when their source annotations or plugin declarations are removed or moved elsewhere. Reader-oriented renderers MAY ignore it and MUST continue to sort from `sortKeys`.
`groupKeys` is an optional object on any block. Keys are human-readable grouping names and MAY contain spaces. Values MUST be strings. Component-list views use these values to create reader-only grouped displays.
`derivedGroupKeyNames` is an optional string array on component-list item blocks. Like `derivedSortKeyNames`, it tracks materialized source-backed keys so authoring tools can remove stale entries without removing manually authored `groupKeys`.

Visible text inside a component-list item MAY be marked as the source for an item `sortKeys` entry using a paired sort-value annotation:

```markdown
<!--hvy:sort-value {"key":"Strength"}-->Strong<!--/hvy:sort-value-->
```

The annotation payload MUST contain `key`, naming a sort value definition on the nearest reusable component definition that owns the component-list item. Authoring tools resolve the annotation against that reusable component's `sortValueDefs` entry and write the resolved value back to the owning component-list item's `sortKeys`, marking that key in `derivedSortKeyNames`. Reader-oriented renderers MUST render only the annotation body text and MUST NOT depend on scripts or annotation parsing for sorting; they use the resolved `sortKeys`.

Sort-value annotations may appear in text components and table cells, including inside nested containers, grids, and expandable panes. Plugin components MAY declare local source-backed sort values using `pluginSortValues`, an object whose keys name sort value definitions on the owning component-list item and whose values MUST be strings or finite numbers. Authoring tools resolve plugin-declared sort values using the same `sortValueDefs` rules as visible annotations. If a key cannot be resolved, a value cannot be coerced, or an enum label is not one of the defined options, authoring tools SHOULD preserve the source marker or plugin declaration and leave manually authored key values unchanged. If a previously source-backed key no longer has a valid source inside the item, authoring tools SHOULD remove that key from `sortKeys` and `derivedSortKeyNames`.

Grouping supports the same source-backed mechanism with a paired group-value annotation:

```markdown
<!--hvy:group-value {"key":"Fake Category"}-->Fake Blue<!--/hvy:group-value-->
```

The annotation's `key` MUST name a `groupValueDefs` entry on the reusable component definition of the owning component-list item. Authoring tools resolve its body text, write the string result to that item's `groupKeys`, and record the name in `derivedGroupKeyNames`. Text and table cells inside nested containers, grids, and expandable panes MAY contain these annotations. Plugin blocks MAY expose `pluginGroupValues`, an object mapping the same definition names to strings. For enum definitions, plugin strings may be either configured labels or stored values; an exact stored-value match takes precedence.

Sort and group key namespaces are independent: the same name MAY exist in both. Sources inside a nested component-list belong to its own item, never to an outer list item. Authors SHOULD provide one source per key per item. For repeated sources, the last annotated source in child order wins; plugin declarations are then applied in child order and take precedence over annotations. Authoring tools SHOULD recompute affected keys when source text, plugin declarations, definitions, or source placement changes, including edits through tools. Invalid or missing sources MUST remain editable; preserve manual keys, but remove previously derived keys that no longer have a valid source or definition. Removing the annotation removes the binding, not its visible text.

Readers MUST render only annotation body text and group using materialized `groupKeys`; scripts or annotation parsing MUST NOT be required to group a saved document. Source-backed grouping is opt-in: ordinary `groupKeys` remain manually authored metadata unless tracked in `derivedGroupKeyNames`.

Section metadata also includes optional presentation keys such as:
- `expanded`
- `highlight`
- `priority`
- `startOnNewPage`
- `lock`
- `editorOnly`
- `contained`
- `hideIfUnmodified`
- `excludeFromImport`
- `protectFromImport`
- `css`
- `location`
- `templateKey`

`css` is an optional inline CSS style string applied to the rendered section wrapper.
Inline section `css` follows the same declaration-only rule as block `css`. Use CSS blocks for media queries, container queries, selectors, and other stylesheet-level constructs.
`priority` is an optional boolean for sections that should remain prominent in reader-oriented ordering. Readers SHOULD keep priority sections before non-priority sections when applying search/filter ordering or other relevance-based reordering. `priority` does not imply `highlight`; use `highlight` for visual emphasis.
`lock` is an optional boolean. Use it to prevent adding new blocks inside that section.
`editorOnly` follows the same visibility rule as block `editorOnly`.
`contained` is an optional boolean. When `true` (default, unless overridden by `document.meta.section_defaults.contained` for newly created manual sections), render the section as the normal bordered card/container and allow collapse/expand UI. When `false`, render the section edge-to-edge without the section border/background wrapper and without the section expander/collapser.
`hideIfUnmodified` is an optional boolean for template-authored scaffold sections. When `true`, viewer-oriented renderers MUST hide the entire section subtree, including sidebar/navigation entries, search results, and reader-view targets. Editor surfaces and document AI editing mode MUST still render the section so users and agents can change it. Authoring tools SHOULD remove this flag from the section and any flagged ancestor section when structured editing changes that section subtree.
`excludeFromImport` is an optional boolean for sections or section templates that AI import tools MUST ignore when selecting import targets. It does not affect normal editor, AI editing, or viewer rendering.
`protectFromImport` is an optional boolean for body sections that AI import tools MUST NOT modify during import. Protected sections remain normal editor, AI editing, and viewer content, but import planners and executors MUST NOT use them or their descendant sections as existing body-section replacement targets. Import tools MAY still create unrelated new sections and MAY instantiate reusable section templates. If both `excludeFromImport` and `protectFromImport` are present, `excludeFromImport` controls target discovery.
Readers MUST also accept the legacy spellings `exclude_from_import` and `protect_from_import` as equivalent to `excludeFromImport` and `protectFromImport` on sections and section templates. Writers MUST write only the camelCase names.
`location` is an optional string. Use it to route a section to a named layout zone in the viewer. Defined values are `"main"` (default) and `"sidebar"`. Unknown values SHOULD be treated as `"main"`.
`templateKey` is optional authoring metadata identifying the section template definition that created the section. Authoring tools SHOULD use it to decide whether non-repeatable section template definitions have already been used.

### 5.7 Block directives

Authoring tools emit block-scoped metadata comments directly in section content:

```markdown
<!--hvy:text {"css":"margin: 0.5rem 0;"}-->
> Design the format like a document, not a form.
```

The directive name after `hvy:` can be a component name. In that form, `component` is implied by the directive name. For compatibility, tools also support the legacy `hvy:block` directive with an explicit `component` field.

Block content indentation is structural and MUST NOT be interpreted as Markdown code. Renderers MUST render code from fenced Markdown code blocks using triple backticks (or standard Markdown fences) inside text content.

`hvy:encrypted` is the native encrypted-component directive. It uses the same block directive position as any other component, but its decrypted payload is stored in the HVY tail as described in §2.1 and MUST NOT be serialized as nested visible block content.

#### Persistent inline answers

Text components MAY contain persistent answer markers. These markers represent
document state rather than form submission fields: changing an answer MUST
update the text source so ordinary HVY serialization, saving, reopening, and
sharing preserve the selected state. No plugin or script is required.

`[ ]` and `[x]` represent an unselected and selected independent checkbox.
`( )` and `(x)` represent an unselected and selected radio option. Every radio
option belongs to exactly one mutually exclusive group, which MUST contain no
more than one selected marker.

```markdown
<!--hvy:text {"id":"survey-answers"}-->
[x] Send me a copy

- ( ) Email
- (x) Phone
- ( ) Mail
```

Marker `x` values are case-insensitive when reading; authors SHOULD use
lowercase `x` when writing. Text following a marker is its visible label.
Readers MUST preserve unrecognized lines and MUST NOT treat inline answers as
`hvy.form` fields. Non-interactive outputs, including print and PDF-oriented
rendering, SHOULD display the controls in their persisted state.

##### Radio groups

A radio group is either *named* or *implicit*.

The `<!--hvy:radio-group NAME-->` directive names the group that every following
radio option joins. It applies from its position onward in document order and
continues past the end of its own text component into subsequent components,
until another `radio-group` directive changes it. `<!--hvy:radio-group-->`, with
no name, ends the active named group and returns following radio options to
implicit grouping. A named group therefore MAY span any number of text
components, and a single component MAY contain several groups.

```markdown
<!--hvy:text {"id":"preferred-contact"}-->
<!--hvy:radio-group contact-->
( ) Email
( ) Phone

<!--hvy:text {"id":"fallback-contact"}-->
(x) Postal mail
<!--hvy:radio-group-->
```

Here all three options form the single `contact` group even though they live in
two components, and exactly one of them is selected.

Where no named group is active, consecutive radio-option lines within one text
component form an implicit group; a line that is not a radio option ends it.
Implicit groups never span components. Group names are document-scoped: two
`radio-group` directives with the same name refer to the same group no matter
where they appear.

`radio-group` directives are structural. Renderers MUST NOT display them as
text, and MUST preserve them through serialization.

Selecting a radio option MUST clear every other marker in its group, including
markers stored in other components, and MUST write those cleared values back to
the text source of each component that owns them.

### 5.7.1 Inline responsive annotations

Text content MAY include paired HVY comment annotations for explicit responsive hints:

```markdown
<!--hvy:alt {"compact":"Tools & Tech"}-->Tools & Technologies<!--/hvy:alt-->
<!--hvy:nowrap-->Tools & Technologies<!--/hvy:nowrap-->
```

`alt` marks a full phrase and an explicit compact replacement for constrained layouts. The payload MUST be a JSON object with string field `compact`. Renderers that support responsive text SHOULD display the full phrase in unconstrained containers and the `compact` value in constrained containers. The reference implementation treats tablet-or-narrower document containers as constrained.

`nowrap` marks a phrase that SHOULD stay on one line when the renderer supports it. Renderers MAY shrink, clip, or ellipsize the phrase according to their own CSS defaults.

These annotations are semantic hints, not raw HTML. Renderers SHOULD convert them into implementation-specific inline elements and MUST NOT leak the marker comments into visible output.

Text content MAY also contain a parent-provided placeholder marker:

```markdown
<!-- placeholder expandable-chevron -->
```

The placeholder name MUST begin with an ASCII letter and contain only ASCII letters, digits, `_`, or `-`. A containing component defines which named placeholders are available to its descendant text components and supplies their rendered meaning. Authoring clients SHOULD expose controls only for placeholders provided by the nearest applicable parent context. Unknown placeholders MUST remain source-preserving in editors and MUST NOT produce visible reader content. This generic mechanism allows parent components to contribute contextual inline values without adding parent-specific behavior to the text component.

An expandable provides the `expandable-chevron` placeholder to text components in its stub, including text nested through layout components. It renders as a right-pointing chevron while the expandable is closed and a down-pointing chevron while it is open. The expanded-content pane does not inherit this placeholder from that expandable. A nested expandable establishes its own stub/content placeholder context.

An expandable provides the `expandable-close` placeholder to text components in its content pane, including text nested through layout components. It renders as a close control that closes that expandable. The stub pane does not inherit this placeholder.

`expandablePresentation` selects how an expandable reveals its content. The value MUST be `"inline"` (the default) or `"modal"`; readers MUST treat any other value as `"inline"`. With `"inline"`, content expands in the document layout. With `"modal"`, the stub stays in the layout and activating it opens the content pane in an overlay above the document:

- The overlay MUST be dismissible by activating outside its content and MUST provide a close control within it.
- `expandableExpanded` MUST NOT open the overlay when a document loads.
- Navigating to a target inside the content pane, such as following a link or moving to a search result, SHOULD open the overlay, and navigating to a target outside it SHOULD close the overlay.
- Reader operations that reveal many expandables at once, such as filtering a document, MAY expand the content inline instead.
- Surfaces that cannot present an overlay, such as print output or authoring surfaces, SHOULD render the expandable as `"inline"`.

The content pane MAY carry a `title`, a plain-text string naming the content. When a reader presents the content pane as an overlay, it SHOULD show the title in a non-scrolling header alongside the overlay's close control and SHOULD use it as the overlay's accessible name. Readers MUST NOT render the title when the content is presented inline. Unlike `description`, which is authoring and AI guidance, the title is reader-visible content.

Expandable blocks can be emitted with specialized directives so their stub and expanded content remain normal Markdown blocks:

```markdown
<!--hvy:expandable {"css":"margin: 0.5rem 0;","expandableAlwaysShowStub":true,"expandableExpanded":false}-->

 <!--hvy:expandable:stub {}-->

  <!--hvy:text {"css":"margin-bottom: 0;"}-->
   ## Summary

 <!--hvy:expandable:content {}-->

  <!--hvy:text {"css":"margin: 0;"}-->
   - Expanded detail
```

Grid blocks can be emitted with specialized directives so grid item content remains normal block content:

```markdown
<!--hvy:grid {"css":"margin: 0.5rem 0; gap: 0.75rem;","gridColumns":2,"gridStackWidth":"50rem"}-->

 <!--hvy:grid:0 {"id":"skills"}-->

  <!--hvy:component-list {"componentListComponent":"text"}-->

 <!--hvy:grid:1 {"id":"tools-technologies"}-->

  <!--hvy:component-list {"componentListComponent":"text"}-->
```

Grid item `id` metadata is optional. Authoring clients MAY generate transient item ids for editing controls, but MUST NOT serialize generated ids back into inline `gridItems` or `hvy:grid:N` metadata when the author did not provide an id.

Grid slot directives MAY include `id` and `css`. Slot `css` applies to the rendered grid cell wrapper, while child-block `css` applies to the child component wrapper. This distinction allows cell layout declarations such as `max-md:order: 1;` to reorder cells based on the outer HVY surface width. Use the child block's `css` or `align` metadata for alignment inside a grid cell.

Readers SHOULD trim top and bottom margins on direct grid cell child blocks so grid gaps, rather than nested component edge margins, control spacing between cells.

`gridStackWidth` is an optional string controlling when the grid switches to a single-column stack in responsive renderers. It defaults to `50rem`. It MUST be either `"never"` or a simple CSS length token such as `"30rem"`, `"640px"`, or `"42em"`. `"never"` disables automatic stacking. This field controls only the final stack-to-one-column behavior; authors who need multi-step layouts such as three columns to two columns to one column SHOULD use fenced `hvy:css` container-query rules.

Readers SHOULD use `gridColumns` to generate an equal-width default grid template such as `repeat(2, minmax(0, 1fr))`. This generated declaration is a default, not an override: an explicit `grid-template-columns` declaration in the grid block's `css` MUST take precedence at widths where the grid is not stacked. Automatic stacking controlled by `gridStackWidth` still takes precedence below its threshold unless the value is `"never"`.

For example, a fixed `10rem` left track and a right track that consumes the remaining width is authored as:

```markdown
<!--hvy:grid {"css":"grid-template-columns: 10rem minmax(0, 1fr);","gridColumns":2,"gridStackWidth":"never"}-->

 <!--hvy:grid:0 {"id":"left"}-->
  Left content

 <!--hvy:grid:1 {"id":"right"}-->
  Right content
```

When a `component-list` grid item has plain Markdown content before its first `hvy:component-list:N` directive, that content is implicitly treated as the first block in the list. This allows a text header to appear above list items without a wrapping directive:

```markdown
<!--hvy:grid:0 {"id":"skills"}-->
 <!--hvy:component-list {"componentListComponent":"xref-card"}-->
  ## Skills
  <!--hvy:component-list:0 {}-->
   <!--hvy:text {"css":"margin: 0 0 0.35rem;"}-->
```

Here `## Skills` becomes `componentListBlocks[0]` (an implicit text block) and the `component-list:0` item becomes `componentListBlocks[1]`.

For numbered component-list slots, the numeric suffix controls display order. Readers and editors MUST sort `hvy:component-list:N` children by `N` ascending, using file order only to break ties when multiple items use the same `N`.

Container children are emitted directly under the container directive:

```markdown
<!--hvy:container {"containerTitle":"Important Stuff"}-->

 <!--hvy:text {}-->
  I'm text inside a container.

 <!--hvy:text {}-->
  I'm another child of the same container.
```

Component-list display defaults are optional reader defaults over the same source child list:

```markdown
<!--hvy:component-list {"componentListComponent":"xref-card","componentListDefaultSortKey":"Job Match","componentListDefaultSortDirection":"desc","componentListDefaultGroupKey":"Category","componentListGroupsExpanded":true,"componentListGroupCollapsedPreviewRem":5}-->
 <!--hvy:component-list:0 {}>
  <!--hvy:xref-card {"xrefTitle":"Postgres","xrefTarget":"skill-postgres","sortKeys":{"Job Match":92},"groupKeys":{"Category":"Database"}}-->
```

`componentListDefaultSortKey` names the item-owned `sortKeys` key readers SHOULD sort by when no runtime reader override is supplied. Blank or omitted means `None`, so items render in source order. `componentListDefaultSortDirection` is `"asc"` or `"desc"` and defaults to `"asc"`. `componentListDefaultGroupKey` names the item-owned `groupKeys` key readers SHOULD group by; blank or omitted means `None`. `componentListGroupsExpanded` controls whether grouped virtual containers are expanded by default and defaults to `false`. `componentListGroupCollapsedPreviewRem` controls grouped virtual container preview height in `rem` units and defaults to `5`.

When sorting is active, child blocks that have the selected sort key render before child blocks that do not. Keyed children are sorted by the selected direction; missing-key children keep source order after keyed children. Ties keep source order. If grouping is active, readers SHOULD create virtual container components for each group value. If grouping is active without sorting, group containers SHOULD be ordered alphabetically by group value. These virtual containers are reader-only and MUST NOT be serialized into `componentListBlocks`, slot directives, or child order files. Group containers use `componentListGroupsExpanded` as their default state and reveal or compact their members when activated. Reader UI MAY offer runtime sort, direction, and group selections derived from child item keys without rewriting the document.

Cross-reference cards can be emitted as a block directive with all card data in metadata and no raw HTML body:

```markdown
<!--hvy:xref-card {"xrefTitle":"Heavy Stack","xrefDetail":"05/2024 - present","xrefTarget":"project-heavy-stack"}-->
```

Cross-reference card requirements:
- `xrefTitle` is REQUIRED.
- `xrefDetail` is optional supporting text. An explicit empty string suppresses supporting text; readers MUST NOT replace an empty value with detail from the referenced target.
- `xrefTarget` is RECOMMENDED. It MUST be either a local target id (`section-id`), an internal fragment target (`#section-id`), or a host-gated HVY workspace path beginning with `./`, `../`, or `/` and optionally followed by a fragment target. URL/scheme targets such as `http:`, `https:`, `mailto:`, and `file:` are not valid `xrefTarget` values. If omitted, implementations SHOULD preserve the card, treat it as disabled/non-navigable, and surface a warning to authors.
- Workspace-path xrefs are not filesystem paths. A leading `/` is relative to the host-defined HVY workspace root, not the host filesystem root. The reference implementation MUST NOT fetch, resolve, authorize, or traverse workspace-path xrefs; embedded hosts MAY explicitly enable cross-document links and handle enabled xrefs through the host link observer.
- `xrefTargetTagFilter` is optional authoring metadata. When present, editors SHOULD filter target pickers to sections or components tagged with at least one listed tag. The value uses the same comma-separated tag syntax as `tags`; it does not affect rendering or link resolution.

Reusable cross-reference card components can carry target picker filters:

```yaml
component_defs:
  - name: skill-xref-card
    baseType: xref-card
    schema:
      xrefTargetTagFilter: skill
```

Image blocks reference a binary attachment stored in the document tail:

```markdown
<!--hvy:image {"imageFile":"hero.png","imageAlt":"Cover photo","caption":{"text":"Product overview","schema":{"kind":"text","component":"text","align":"center"}}}-->
```

Image block fields:
- `imageFile`: REQUIRED string naming the attached file. The bytes are stored as a tail attachment with `id` `image:<imageFile>` (see §7.6). Filenames are unique per document; writing an image with an existing filename overwrites the prior bytes.
- `imageAlt`: optional alternate text for the rendered image.
- `caption`: optional text caption payload shaped as `{"text": string, "schema": text component schema}`. Caption text uses the same Markdown and styling behavior as a text component, including the text schema's inline `css`. Authoring tools SHOULD default caption schemas to centered text. Renderers SHOULD display caption text smaller than ordinary body text when the caption schema does not specify a `font-size`.
- `allowDocumentImageReuse`: optional boolean controlling authoring UI. It
  defaults to `true`. When `false`, editors MUST omit controls that browse or
  select image attachments used elsewhere in the document while preserving
  direct upload, camera capture, and the component's current image.

Common web image media types SHOULD be supported, including `image/png`, `image/jpeg`, `image/gif`, `image/webp`, `image/svg+xml`, `image/avif`, and `image/bmp`. Clients MUST treat tail bytes as untrusted (see §8) and SHOULD render the image inline when the attachment is present, or surface a warning when it is missing.

Carousel blocks are an image component variant that display multiple attached
images in an auto-scrolling sequence:

```markdown
<!--hvy:carousel {"carouselDurationMs":3000,"carouselPauseOnHover":true,"carouselShowControls":true,"carouselShowIndicators":true,"carouselImages":[{"imageFile":"slide-a.png","imageAlt":"Slide A","caption":"First slide"},{"imageFile":"slide-b.png","caption":"Second slide"}]}-->
```

Carousel block fields:
- `carouselImages`: ordered array. Each entry MUST include `imageFile`, a
  filename whose bytes are stored in the tail attachment `image:<imageFile>`.
- Each carousel image entry MAY include `imageAlt` and `caption` strings.
- `allowDocumentImageReuse` has the same authoring behavior and `true` default
  as on image blocks. When `false`, users can still upload or capture new
  carousel images but cannot browse the document-wide attachment picker.
- `carouselDurationMs` is optional and defaults to `3000`. Clients SHOULD clamp
  very small or very large values to preserve usability.
- `carouselPauseOnHover`, `carouselShowControls`,
  `carouselShowIndicators`, and `carouselShowFrame` are optional booleans and
  default to `true`. When `carouselShowFrame` is `false`, clients SHOULD keep
  the carousel frame layout and behavior but hide its visible background and
  border treatment.
- Clients SHOULD only start automatic movement once the carousel is visible.
- Missing image attachments SHOULD be rendered as an inline missing-asset
  warning while preserving the carousel configuration on save.
- Document-wide attachment pickers SHOULD initially show and fetch no more than
  two rows of thumbnails. When more attachments exist, editors SHOULD provide
  an explicit expansion control and defer fetching the additional thumbnails
  until it is expanded.

Rules:
- The directive MUST be on a single line.
- The payload MUST be valid JSON object.
- The directive applies to the immediately following content block.
- `hvy:expandable` starts an expandable block. Its payload is the expandable block schema, with `component:"expandable"` implied.
- `hvy:expandable:stub` and `hvy:expandable:content` are slot markers. Their payload may be empty or include only pane metadata: `css` and `description` on either slot, and `title` on `hvy:expandable:content`.
- The child block for an expandable slot is declared one indentation level deeper as its own directive.
- Multiple `hvy:expandable:stub` or `hvy:expandable:content` directives can be used for a single expandable block.
- Each `expandable` block MUST include at least one content child. The stub slot MAY be empty when the expandable is intended to use its content as the collapsed preview. Missing content is malformed.
- `hvy:grid` starts a grid block. Its payload is the grid block schema, with `component:"grid"` implied.
- `hvy:grid:N` and `hvy:component-list:N` are slot markers. Their payload contains slot metadata only; the actual child block is declared one indentation level deeper as its own directive.
- For `hvy:grid:N`, `N` determines the item's placement order. Readers and editors SHOULD tile items across `gridColumns` in slot order, wrapping to the next row as needed.
- For `hvy:component-list:N`, `N` is an ordering key rather than just an identifier. Lower numbers render first; file order breaks ties.
- `hvy:container` starts a container block. Its child blocks are declared directly under the container; there is no `hvy:container:N` slot directive.
- Slot markers MUST NOT carry `component` or `type`. Documents that use the old slot-carried child-component form are malformed.
- Plain Markdown content that appears after a `hvy:grid:N`, standalone `hvy:component-list`, or `hvy:container` directive and before the first child directive is implicitly treated as the first block in that grid item, list, or container.
- If both `meta.blocks[n]` and a block directive describe the same logical block, `meta.blocks[n]` wins.
- Tables are non-interactive. If authors want reveal/hide behavior or supporting narrative detail, they SHOULD wrap the table in an `expandable` rather than attaching row-level interaction metadata.

### 5.8 Recursive block shape

Block metadata is component-specific. A block schema is selected by the block's component directive name, or by `schema.component` when using the generic `hvy:block` directive. Custom components use their `component_defs[].baseType` as the schema shape while preserving the custom component name for round-tripping.

All block schemas MAY include common document fields:
- `id`
- `editorOnly`
- `lock`
- `align`
- `slot`
- `css`
- `sortKeys`
- `groupKeys`
- `tags`
- `description`
- `visibleScript`
- `placeholder`
- `fillIn`
- `xrefTitle`
- `xrefDetail`

Component-owned fields are:
- `text`: `showCopy`
- `code`: `codeLanguage`
- `container`: `containerTitle`, `containerExpanded`, `containerCollapsedPreviewRem`, `noSave`, `containerBlocks`
- `component-list`: `componentListComponent`, `componentListItemLabel`, `componentListBlocks`, `componentListDefaultSortKey`, `componentListDefaultSortDirection`, `componentListDefaultGroupKey`, `componentListGroupsExpanded`, `componentListGroupCollapsedPreviewRem`
- `grid`: `gridColumns`, `gridStackWidth`, `gridItems`
- `plugin`: `plugin`, `pluginConfig`
- `xref-card`: `xrefTarget`, `xrefTargetTagFilter`
- `expandable`: `expandableAlwaysShowStub`, `expandableExpanded`, `expandablePresentation`, `expandableStubCss`, `expandableStubDescription`, `expandableStubBlocks`, `expandableContentCss`, `expandableContentDescription`, `expandableContentTitle`, `expandableContentBlocks`
- `table`: `tableColumns`, `tableColumnProperties`, `tableShowHeader`, `tableRows`
- `image`: `imageFile`, `imageAlt`, `caption`, `allowDocumentImageReuse`
- `carousel`: `carouselImages`, `allowDocumentImageReuse`, `carouselDurationMs`, `carouselPauseOnHover`, `carouselShowControls`, `carouselShowIndicators`, `carouselShowFrame`
- `button`: `buttonLabel`, `buttonAction`, `buttonVisibleScript`, `buttonSourceScript`, `buttonPrompt`, `buttonTargetScript`, `buttonInputCharLimit`, `buttonOutputCharLimit`, `buttonPositionTargetId`, `buttonCss`
- `location-marker`: `locationMarkerName`

Fields from other component schemas MUST NOT be emitted. Readers SHOULD ignore fields that do not belong to the selected schema shape.

Nested block arrays such as `containerBlocks` use a recursive block object shape:

Container blocks MAY be collapsible in readers. `containerExpanded` stores the default expanded state and defaults to `true`. `containerCollapsedPreviewRem` stores the collapsed preview height in `rem` units and defaults to `3`. `containerTitle` is an optional label shown by readers as the collapse/expand control. Collapsed containers SHOULD render a non-editing preview of their first visible content up to the configured height.

`noSave` is an optional boolean on container blocks and defaults to `false`. When `true`, the container's children are runtime content, typically written by a script or plugin from an external source, and are not part of the saved document. Writers MUST serialize a `noSave` container as an empty container: the directive and its own fields are emitted, but no child blocks or `containerBlocks`. Readers MUST still parse and render any children present in the source. Hosts that compare a document against its saved state (for example to show an unsaved indicator or compute a diff) MUST NOT treat changes inside a `noSave` container as document changes.

```json
{
  "text": "Nested block text",
  "schema": {
    "component": "text",
    "css": "margin: 0.5rem 0;"
  }
}
```

When a nested block places a custom (non-builtin) component, a shorthand form can be used instead:

```yaml
- component: my-custom-component
```

This is equivalent to `{ schema: { component: "my-custom-component" } }`. The full template for the component is defined in `component_defs` and applied at instantiation time; no other fields need to appear at the usage site.

`expandableStubBlocks` and `expandableContentBlocks` are container objects, not flat arrays. Each has the shape:

```yaml
expandableStubBlocks:
  description: "Collapsed summary row"
  children:        # array of recursive block objects
    - text: ""
      schema:
        component: text
        css: "margin: 0;"
```

The `children` array uses the same recursive block object shape as other nested block arrays.

An expandable with empty `expandableStubBlocks.children` and populated `expandableContentBlocks.children` uses the content pane as its collapsed preview. Readers SHOULD omit the empty stub pane entirely, render a non-editing clipped preview of the first visible content while collapsed, and expand/collapse when the expandable is activated. This differs from a collapsed container preview: activating an expandable toggles it open and closed, while container preview activation opens the container.

The built-in `table` component is static document data represented in memory by `tableColumns` and `tableRows`. Use a dynamic data-backed plugin such as `hvy.db-table` when rows should come from a backend query.

For static tables, `tableColumns` is a JSON/YAML array of strings:

```yaml
tableColumns: ["Column A", "Column B"]
```

Each in-memory `tableRows` entry contains only:

```yaml
- cells: ["Cell A", "Cell B"]
```

`tableColumnProperties` is an optional sparse object keyed by the exact authored
string in `tableColumns`. It controls column presentation without changing the
searchable column labels or row values:

```yaml
tableColumnProperties:
  Column A:
    width: 12rem
    wrap: true
  Column B:
    width: 8rem
    align: right
```

Each entry MAY contain `width`, `wrap`, `truncate`, `align`, and `headerAlign`. `width` is a
CSS width string or `"auto"`; absent or `"auto"` means the column participates
in automatic layout. When every column is automatic, columns divide the table
width equally. When authored widths use more space than the rendered table
surface provides, HTML renderers MUST keep the overflow inside a horizontally
scrollable table frame rather than widening the document surface. `wrap`
defaults to `false`. `truncate` defaults to `true` and controls whether
non-wrapped reader cells use overflow ellipsis; wrapping takes precedence over
truncation. Editors MUST expose complete header and cell text while it is being
edited, regardless of this reader presentation setting. `align` defaults to `"left"` for body cells and
`headerAlign` defaults to `"center"`; alignment values MUST be `"left"`,
`"center"`, or `"right"`.

Property keys match the exact stored column string, including Markdown or HVY
inline annotations. Renderers MUST NOT use rendered text, aliases, or fuzzy
matching. Duplicate column strings share one property entry. Authoring tools
SHOULD move a property entry when its uniquely named column is renamed and
SHOULD remove an entry when its last matching column is removed.

Authoring tools SHOULD keep this map sparse: properties equal to their implicit
defaults, empty entries, and an empty `tableColumnProperties` object SHOULD be
omitted when serializing. Search, descriptions, embeddings, and other content
indexes MUST NOT treat property keys or values as document content.

In inline HVY, `tableColumns` remains in the component directive and is the authoritative column definition. Static row values SHOULD be serialized in the component body as a GitHub-Flavored Markdown table:

```markdown
<!--hvy:table {"tableColumns":["Column A","Column B"],"tableShowHeader":true}-->
| Column A | Column B |
| --- | --- |
| Value A1 | Value B1 |
| Value A2 | Value B2 |
```

The GFM header row exists so the body remains a valid Markdown table, but it does not define or override `tableColumns`. `tableShowHeader` controls whether an HVY renderer displays the authoritative inline columns; it does not remove the structural GFM header from the file. Only GFM body rows after the delimiter provide `tableRows` values.

For compatibility, readers MUST continue to accept a `tableRows` array in the inline component directive. Presence of inline `tableRows`, including an explicitly empty array, takes precedence over GFM body values. When inline `tableRows` is absent, readers MUST derive row values from the GFM body. Authoring tools SHOULD emit the GFM body form and omit inline `tableRows` when saving a static table.

HVY table bodies use a reversible GFM cell encoding so stored Markdown, responsive annotations, and line breaks survive round trips. Writers MUST apply these replacements in order:

- `&` becomes `&amp;`.
- `|` becomes `&#124;`.
- carriage return, line feed, and tab become `&#13;`, `&#10;`, and `&#9;` respectively.
- Leading and trailing ASCII spaces become `&#32;` per space so GFM trimming does not discard them.

Readers reverse those canonical entities after separating GFM cells. Markdown punctuation and backslashes otherwise remain authored cell content. Readers MUST use a GFM-aware table parser rather than splitting rows directly on `|`.

Search, descriptions, embeddings, and other content indexes MUST operate on the decoded `tableColumns` and `tableRows` values. They MUST NOT index the GFM header, delimiter, encoded entities, or other table-body serialization scaffolding as generic block text.

Static tables do not have intrinsic row expansion, row click behavior, or row-attached detail blocks in HVY v0.1. Use an enclosing `expandable` when the table should reveal additional information.

For inline HVY serialization, stub-pane and content-pane CSS/description/title metadata belong on the slot markers themselves:

```markdown
<!--hvy:expandable {"css":"margin: 0.5rem 0;"}-->

 <!--hvy:expandable:stub {"css":"padding: 0.5rem;","description":"Collapsed summary row"}-->

  <!--hvy:text {}-->
   Stub content

 <!--hvy:expandable:content {"css":"padding: 0.5rem;","description":"Detailed body","title":"Fake detail title"}-->

  <!--hvy:text {}-->
   Expanded content
```

In the in-memory/schema form used by `component_defs`, these pane-level styles and descriptions are stored as `expandableStubCss`, `expandableContentCss`, `expandableStubDescription`, `expandableContentDescription`, and `expandableContentTitle`. The expandable block's own `css` and `description` still apply to the outer expandable component wrapper.

Serialized block objects SHOULD contain document data only. Editor-only UI state, such as whether a schema editor is open for a block, MUST NOT be emitted.

Location-marker blocks name insertion points in component templates for derived plugin output:

```markdown
<!--hvy:location-marker {"locationMarkerName":"primary-actions"}-->
```

`locationMarkerName` SHOULD be a non-empty string and is matched exactly. A template MAY repeat a name when the same plugin-supplied component should appear in multiple places. Authoring tools SHOULD show location markers while editing so their names and positions are apparent. Readers MUST render an unresolved location marker as no visible output. Location markers do not create plugin regions or nested plugin serialization; they remain ordinary blocks in the template definition, and any substitution occurs only in a plugin's derived materialized clone.

Preserve and round-trip these fields. When emitting new documents, prefer `hvy:expandable:stub` and `hvy:expandable:content` inline directives over `expandableStubBlocks`/`expandableContentBlocks`; the container object form is used in `component_defs` schemas where inline directives are not applicable.

### 5.9 Component template definitions

Document metadata optionally includes `component_defs`, an array of component template definitions for authoring tools.

Example:

```yaml
component_defs:
  - name: callout
    baseType: container
    tags: ui, emphasis
    description: Framed callout container
    schema:
      css: "margin: 0.5rem 0;"
      containerTitle: Callout
      containerBlocks: []
```

Notes:
- `schema` is optional.
- `text` is an optional string containing the root component's default body text. It defaults to an empty string and MAY contain template value tokens. It is copied when creating an instance, alongside `schema`. Nested components continue to store their body text in their nested block `text` fields. Alternate component flavors MAY supply their own `text`; an omitted flavor `text` means an empty root body.
- When `schema` is present, use it as the default schema when creating a block with that component template.
- The `component` field MUST NOT appear inside `schema`; the component type is already captured by `baseType`.
- A component definition name can be used anywhere a block `component` value is accepted, including block directives, nested block schemas, and `componentListComponent`.
- When a nested block array (e.g. `containerBlocks`, `expandableContentBlocks`) places a custom component, the shorthand form `{ component: name }` SHOULD be used instead of the full `{ schema: { component: name, ... } }` form. The component's template provides all other properties at instantiation time. When preserving a concrete nested component with its own IDs, text, styling, or other edited fields, use the full block form; serializers MUST NOT replace that block with shorthand if doing so would discard its authored values.
- Implementations SHOULD render custom components according to `baseType` and preserve the custom component name for editing and round-tripping.
- Component template definitions MAY include `sortValueDefs`, keyed by human-readable sort key. Each definition has `type` (`"text"`, `"number"`, `"date"`, `"datetime"`, or `"enum"`). `text` writes trimmed visible text. `number` parses trimmed visible text as a finite number. `date` requires an explicit `format` of `"YYYY-MM-DD"`, `"MM/DD/YYYY"`, or `"DD/MM/YYYY"`; implementations MUST parse that format exactly, MUST reject impossible calendar dates, and MUST write the timezone-free canonical `YYYY-MM-DD` value to `sortKeys`. Date formats MUST use a four-digit year and implementations MUST NOT infer field order from locale. `datetime` parses visible text with an explicit timezone (`Z`, a numeric offset such as `-07:00`, a `GMT-7` style offset, an IANA timezone such as `America/Los_Angeles`, or a short timezone abbreviation such as `PDT` when the runtime can resolve it to a single UTC offset for that date) and writes the equivalent UTC ISO-8601 timestamp string to `sortKeys`. `enum` requires `options`, an ordered list of `{label, value}` objects where `label` is the visible canonical text and `value` is a string or finite number written to `sortKeys`.
- Component template definitions MAY also include `groupValueDefs`, keyed by human-readable group key. A group definition has `type: "text"` or `type: "enum"`. Text writes trimmed visible text to `groupKeys`. Enum requires `options`, an ordered list of `{label, value}` objects with non-empty string labels and string values; matching is against the trimmed visible label. Numeric, date, and datetime definitions are not group definitions. For example, `groupValueDefs: {"Fake Category": {type: text}}` binds the group annotation above to the `Fake Category` key.

For both sort and group definitions, authoring UIs SHOULD expose the shared key name separately from its per-item value. A selection action should identify the target explicitly, such as `Sort: [key name]` or `Group: [key name]`, and SHOULD allow creating a named definition and binding the selection without first visiting component settings. Existing manual `sortKeys`/`groupKeys` do not themselves define automatic sources; a definition and annotation using the same key make the selected text its source. Definitions are shared by the reusable component type, while annotations identify each item's source. Renaming a key through an authoring UI SHOULD update its source annotations, plugin declarations, materialized keys, tracking names, and list defaults together. Enum group values use the same constrained themed picker as enum sort values.

Authoring tools SHOULD visibly identify source-backed sort values that fail coercion. An active component with invalid source-backed sort values SHOULD remain open when completion is requested, focus the first invalid source, and explain the expected type or configured date format. Readers and parsers MUST still open documents containing invalid source values; the invalid annotation remains source text and any manually authored `sortKeys` value is preserved as described above.

Example sort-value enum on a reusable component:

```yaml
component_defs:
  - name: skill-record
    baseType: expandable
    sortValueDefs:
      Strength:
        type: enum
        options:
          - label: Expert
            value: 100
          - label: Strong
            value: 80
          - label: Familiar
            value: 50
      Name:
        type: text
```

For enum-backed values, authoring UIs SHOULD present a constrained themed picker using the reusable component's options. Selecting an option updates the visible annotation body and the owning component-list item's resolved key. Raw/advanced editors MAY expose the annotation text directly.

Component templates MAY include value tokens in any string field. Tokens use Markdown-safe text and are replaced only when an authoring tool creates a component instance from the component template definition:

```text
{% organization %}
{% role | text %}
{% description | block %}
{% description | isempty %}
{% project-link %}
```

Authoring clients SHOULD provide a visual template-definition surface using the normal component and section editors. A new component template SHOULD begin as an empty section-like canvas that accepts exactly one component; that component determines `baseType`. A new section template uses the same construction model but accepts multiple components. When no alternate flavors exist, the builder SHOULD offer an Add Flavor action. Once flavors exist, it SHOULD provide a dedicated flavor manager that selects flavors by name, previews the selection, and opens a separate flavor-creation step. The main template uses the component-template name and alternate names remain unique. In the template surface, clients MAY let authors select existing text and convert it to a named template token, reuse an existing variable, configure whether it accepts single-line `text` or multiline `block` values, and configure its label and output generator. Component metadata SHOULD use the ordinary component metadata editor. Template definitions remain part of the document header and therefore remain editable through the document's ordinary raw source editor; the dedicated template builder need not duplicate that editor.

Template value notes:
- `{% name %}` is equivalent to `{% name | text %}`.
- `text` values are single-line values; `block` values may contain multiple lines.
- When a multiline value is substituted on a Markdown line beginning with a `^name^` text line style marker, subsequent plain paragraphs in that value MUST inherit the same marker unless they supply an explicit marker. Soft-wrapped lines remain one paragraph. This substitution MUST preserve structural Markdown such as lists, tables, and code blocks, and MUST NOT propagate literal markers from code blocks or escaped markers. The inherited style applies only within the substituted value, not to following template content.
- `isempty` resolves to `yes` when the value is empty or whitespace-only, and `no` otherwise. It does not change the variable's text/block validation type.
- Variable names MUST be identifier-like strings: letters, numbers, underscores, and hyphens, starting with a letter or underscore.
- Repeated variables use the same value; conflicting types for the same variable are invalid.
- `templateVariables.<name>.type` MAY declare `text`, `block`, or `url`. When present, this metadata takes precedence over the inline text/block type; otherwise inline declarations determine the type. The `url` type is declared in metadata, not as an inline filter. Flavor variable metadata overrides individual fields of the corresponding base variable; omitted fields retain their base values.
- URL values use the same link-input normalization as the text editor: trim surrounding whitespace, prefix email addresses with `mailto:`, and prefix recognized bare web domains with `https://`. Other destinations, including relative paths and fragment targets, remain allowed; `url` does not require an absolute HTTP URL. URL values are single-line strings. Normalization MUST occur before substitution in component and section instances, including plugin and CLI creation.
- When substituted in Markdown text bodies, URL values MUST use the same destination serialization as text-editor links: percent-encode whitespace and backslash-escape `<`, `>`, `(`, and `)`. Schema fields and non-Markdown bodies receive the normalized destination without Markdown escaping. Existing percent encoding MUST NOT be encoded again. Empty URL values remain empty and MUST NOT become text fill-in markers inside link destinations.

```yaml
templateVariables:
  fake_link:
    label: Fake link
    type: url
# In the template's text block:
# text: "[Fake link]({% fake_link %})"
```

- Blank values are allowed. Replacing a token with a blank value does not remove or change separate schema fields such as `placeholder`.
- Value tokens belong to template definitions, not to instances. Whenever an instance is materialized from a component or section template definition, every token in it MUST be replaced: tokens the author supplied a value for take that value, and every other token — including tokens reached through fields the instance omits and therefore inherits from the definition — MUST resolve as a blank value. Readers MUST apply this when loading a document, so an instance that omits a token-valued field such as `xrefDetail` resolves to blank (or to a text fill-in where blank text bodies produce one) instead of exposing the literal `{% name %}` text.
- Authoring tools that accept explicit template values SHOULD require the provided keys to exactly match the expected variable names.
- Component template definitions and section template definitions MAY include `templateVariables`, keyed by variable name. Each variable config MAY include `label`, a human-readable field label for authoring UIs. When `label` is omitted, authoring tools SHOULD derive one by converting snake_case or kebab-case separators to spaces and title-casing the result.
- A template variable config MAY include `generator`, a plugin-qualified output generator key such as `hvy.resume.skill-description`. Authoring tools MAY expose this as a field-level generation action. Generator requests MUST include only template variables that the author has provided with non-empty values; missing or empty variables MUST be omitted. If the installed generator declares required variables, authoring tools SHOULD disable the action until all required variables are non-empty.
- A template variable config MAY include `generatorLabel`, overriding the visible action label for that variable. If omitted, authoring tools SHOULD use the installed generator's label or a generic label such as `Generate`.

Component template definitions MAY include `flavors`, an array of alternate schemas for the same component template name. Each flavor has:
- `name`: stable flavor identifier.
- `description`: optional authoring and AI guidance describing when to use the flavor.
- `schema`: optional schema with the same shape and rules as the component template's main `schema`.
- `templateVariables`: optional variable labels/generators for tokens in that flavor. If omitted, authoring tools MAY reuse the parent component template's variable config.

When a component-list uses a component template with flavors, AI import tools SHOULD choose the best flavor before filling template values for each generated list item. If no flavors are defined, authoring tools use the main component template as usual.

### 5.10 Section template definitions

Document metadata optionally includes `section_defs`, an array of section template definitions for authoring tools.

Example:

```yaml
section_defs:
  - name: faq-section
    key: faq
    repeatable: false
    templateVariables:
      section_title:
        label: Section title
    template:
      id: faq
      title: "{% section_title %}"
      contained: true
      expanded: true
      highlight: false
      css: ""
      blocks:
        - text: "## {% section_title %}"
          schema:
            component: text
            css: "margin: 0.5rem 0;"
```

Notes:
- `key` is an optional stable template identity. When omitted, `name` is the template identity.
- `repeatable` is optional and defaults to `false`. Authoring tools SHOULD hide a non-repeatable section template when the document already contains a section whose `templateKey` matches the definition's `key` or `name`.
- Sections created from section template definitions SHOULD set `templateKey` to the definition's `key` or `name`. Manually created blank sections SHOULD omit `templateKey`.
- `template` stores a full section subtree, including its component tree.
- `templateVariables` follows the rules in section 5.9 and applies to tokens anywhere in the section template subtree, including section fields, block text, and nested block schema fields.
- Clone a `section_defs[*].template` when inserting a new section.
- Section templates preserve section-level presentation fields such as `contained`, `expanded`, `highlight`, `priority`, `css`, `location`, and `hideIfUnmodified`.
- Section template definitions MAY include `flavors`, an array of alternate section templates. Each flavor has `name`, optional `description`, optional `templateVariables`, and `template`. AI import tools SHOULD choose the best section flavor before filling template values. If no flavors are defined, authoring tools use the main section template as usual.
- Implementations SHOULD assign fresh section keys, block IDs, and custom IDs when instantiating a section template.

### 5.11 Indentation

Leading whitespace determines nesting depth. Each level of nesting adds one space. This is semantic: a directive or content line at indent level N is a child of the nearest enclosing directive at indent level N-1. A decrease in indentation closes open blocks, exactly as Python uses indentation to delimit scopes.

Parsers MUST use the leading whitespace count of a directive line to determine which open frames to close before processing that directive. When a directive at indent N is encountered, all open frames at indent >= N are closed first. Content lines (non-directive) inherit the indent of their enclosing block.

Block directives such as `<!--hvy:expandable ...-->`, `<!--hvy:container ...-->`, `<!--hvy:grid ...-->`, and their slot directives do not use closing tags. Full-line structural closing comments such as `<!--/hvy:expandable-->` are not part of HVY and parsers SHOULD discard them. Inline annotations that define their own paired syntax, such as `<!--hvy:alt ...-->...<!--/hvy:alt-->` and `<!--hvy:nowrap-->...<!--/hvy:nowrap-->`, are the exception and remain inline text annotations.

| Element | Indent |
|---|---|
| Top-level section directive (`<!--hvy: ...-->`) and `#!` title | 0 spaces |
| Direct block directives inside a section | 1 space |
| Content text of direct blocks | 2 spaces |
| Sub-directives (`expandable:stub`, `expandable:content`, `grid:N`, `component-list:N`) inside a direct block | 2 spaces |
| Content text / nested directives inside a sub-directive | 3 spaces |
| Each additional level of nesting | +1 space per level |

Example:

```
<!--hvy: {"id":"example","lock":true}-->
#! Example

 <!--hvy:expandable {"expandableAlwaysShowStub":true}-->

  <!--hvy:expandable:stub {}-->

   <!--hvy:text {}-->
    ## Stub heading

  <!--hvy:expandable:content {}-->

   <!--hvy:component-list {"componentListComponent":"text"}-->

    <!--hvy:component-list:0 {}-->

     <!--hvy:text {}-->
      First item

    <!--hvy:component-list:1 {}-->

     <!--hvy:text {}-->
      Second item
```

### 5.12 Color theme

Color themes are implemented intrinsically by the viewer application. A `.hvy` or `.thvy` file MAY declare theme colors in document front matter under the `theme` key. When absent, the viewer supplies its own light- and dark-mode defaults.

A theme exposes CSS custom properties that document and component CSS refer to with `var(...)`. This keeps color choices centralized and makes light/dark variants a data change rather than a content change.

Theme variables describe shared document roles. Plugins MUST NOT add plugin-specific global theme variables such as `--hvy-<plugin>-text` or `--hvy-<plugin>-series-1` for their internal rendering. A plugin SHOULD derive its colors from existing shared roles such as text, surface, border, accent, status, highlight, and link variables, or expose plugin-local styling through `pluginConfig` / plugin content when that styling is part of the plugin contract.

#### Naming

Each entry under `theme.colors` is a CSS custom property name mapped directly to a value. The key **is** the CSS variable name — no transformation is applied:

| YAML key              | CSS variable           |
|-----------------------|------------------------|
| `--hvy-bg`    | `--hvy-bg`     |
| `--hvy-text-alt`      | `--hvy-text-alt`       |
| `--hvy-accent-1`      | `--hvy-accent-1`       |
| `--hvy-my-custom`     | `--hvy-my-custom`      |

The viewer sets each key verbatim on the document root (`root.style.setProperty(key, value)`). Authors may use any CSS custom property name; the `--hvy-` prefix is conventional but not enforced.

#### Conventional palette

Viewers SHOULD ship built-in defaults for the following conventional names so documents that omit them still render correctly, and should provide both a light and a dark default set:

| Variable | Affects |
| --- | --- |
| `--hvy-bg` | Page background |
| `--hvy-bg-alt` | Page background gradient end |
| `--hvy-surface` | Panel and card backgrounds |
| `--hvy-surface-alt` | Inset and secondary panel backgrounds |
| `--hvy-surface-tint` | Subtle panel tinting |
| `--hvy-text` | Primary text |
| `--hvy-text-alt` | Secondary text |
| `--hvy-text-muted` | Muted helper text |
| `--hvy-strikethrough-color` | Struck text and line color when `typography.recolorStrikethrough` is enabled; themes SHOULD choose a contrasting color, such as red |
| `--hvy-link-color` | Inline link text |
| `--hvy-accent-1` | Primary accent fill |
| `--hvy-accent-1-alt` | Primary accent border |
| `--hvy-accent-1-text` | Text on primary accent |
| `--hvy-accent-2` | Secondary accent fill |
| `--hvy-accent-2-alt` | Secondary accent border |
| `--hvy-button-bg` | Primary button background |
| `--hvy-button-text` | Primary button text |
| `--hvy-highlight-1` | Soft content highlight |
| `--hvy-highlight-2` | Strong content highlight |
| `--hvy-border` | Default panel border |
| `--hvy-border-alt` | Emphasized border |
| `--hvy-border-input` | Form field and table border |
| `--hvy-border-translucent` | Floating toolbar border |
| `--hvy-ghost-border` | Muted dashed border for editor ghost inputs |
| `--hvy-xref-card-bg` | Cross-reference card background |
| `--hvy-xref-card-hover-bg` | Cross-reference card hover background |
| `--hvy-table-header` | Table header background |
| `--hvy-table-row-bg-1` | Odd table row background |
| `--hvy-table-row-bg-2` | Even table row background |
| `--hvy-icon-muted` | Muted icon color |
| `--hvy-shadow` | Small shadow color |
| `--hvy-shadow-md` | Medium shadow color |
| `--hvy-shadow-lg` | Large shadow color |
| `--hvy-overlay` | Modal and sidebar backdrop |
| `--hvy-danger` | Danger action and error text |
| `--hvy-warning` | Warning accent |
| `--hvy-warning-bg` | Warning background |
| `--hvy-warning-border` | Warning border |
| `--hvy-warning-text` | Warning text |
| `--hvy-success` | Success text |
| `--hvy-success-bg` | Success background |
| `--hvy-success-border` | Success border |

Alternates (`*-alt`) are intended as fallbacks for cases where the base color would clash with its surroundings.

#### Front matter shape

```yaml
theme:
  colors:
    --hvy-bg: "#ffffff"
    --hvy-text: "#1f2a37"
    --hvy-text-alt: "#4b5563"
    --hvy-accent-1: "#1f7a8c"
    --hvy-accent-1-alt: "#a7d3db"
    --hvy-border: "#d2dde6"
    --hvy-xref-card-bg: "#f3f5f8"
    --hvy-table-header: "#e5e7eb"
    --hvy-table-row-bg-1: "#ffffff"
    --hvy-table-row-bg-2: "#f9fafb"
    --hvy-my-overlay: "rgba(0, 0, 0, 0.04)"
```

Rules:
- All keys under `colors` are optional. Missing keys fall back to the viewer's built-in defaults.
- Values MUST be valid CSS color expressions (`#rrggbb`, `#rrggbbaa`, `rgb(...)`, `rgba(...)`, `hsl(...)`, named colors, etc.). Semi-transparent values are permitted.
- The viewer applies these variables to the document root (typically `:root` or the document container) before any CSS blocks or inline component CSS is evaluated, so `var(--hvy-bg)` and similar expressions resolve everywhere.
- When the viewer exposes a UI for editing theme colors, edits MUST be persisted back into `document.meta.theme.colors` so they round-trip through save.

### 5.13 Document-level component defaults

A `.hvy` or `.thvy` file MAY declare default presentation values for named components in front matter under `component_defaults`.

This is intended for document-wide presentation adjustments that should apply consistently without repeating the same inline `css` on every block instance.

#### Front matter shape

```yaml
component_defaults:
  xref-card:
    css: "padding: 0.5rem;"
```

Rules:
- Each key under `component_defaults` is a component name such as `xref-card`.
- `css` is an optional inline CSS style string applied to the rendered root element of that component type.
- Explicit block-level `css` remains valid and MAY be combined with or override document-level defaults in a viewer-specific way.
- Unknown component names or unsupported default fields MUST be ignored.

### 5.14 Document-level section defaults

A `.hvy` or `.thvy` file MAY declare default presentation values for sections in front matter under `section_defaults`.

This is intended for document-wide section wrapper styling and authoring defaults without repeating the same metadata on every section.

#### Front matter shape

```yaml
section_defaults:
  css: "margin: 0.5rem 0;"
  contained: true
```

Rules:
- `css` is an optional inline CSS style string applied to each rendered section wrapper.
- `contained` is an optional boolean used by authoring tools as the default `contained` value for newly created manual sections. It defaults to `true`.
- Explicit section-level `css` remains valid and MAY be combined with or override document-level defaults in a viewer-specific way.
- Explicit section-level `contained` remains valid and overrides the document-level default for that section.
- Unknown fields under `section_defaults` MUST be ignored.

### 5.15 Document-level text line styles

A `.hvy` or `.thvy` file MAY declare named text line styles in front matter under `text_line_styles`. Text line styles are source-visible markers for styling individual Markdown lines inside `text` components without splitting the content into multiple HVY components.

#### Front matter shape

```yaml
text_line_styles:
  role:
    label: Role heading
    css: "margin: 0.5rem 0 0.1rem; font-weight: 700;"
  detail:
    label: Detail line
    css: "margin: 0 0 0.4rem; padding-left: 1.5rem;"
```

#### Marker syntax

```markdown
^role^ #### Foo
^detail^ moo cow
```

Rules:
- A marker has the form `^name^` at the start of a Markdown line. `name` MUST contain only ASCII letters, digits, `_`, or `-`.
- The marker is source-only. Renderers that support `text_line_styles` MUST remove the marker from visible output and apply the referenced style to that rendered line.
- A marked plain-text paragraph MAY be soft-wrapped across multiple physical source lines. Plain continuation lines following a marker are part of the same styled logical line and SHOULD be rendered with that marker's style.
- A blank line, another marker, or a structural Markdown line such as a heading, list item, blockquote, table row, fenced code block, thematic break, or HVY directive ends the styled logical line.
- `\^name^` escapes the marker and renders literal text.
- Markers inside fenced code blocks MUST remain literal.
- Unknown style names SHOULD render the line content normally. Authoring tools SHOULD show an editor warning so authors can catch typos.
- `css` is an optional inline CSS declaration string and MUST be sanitized using the same rules as other document-supplied inline CSS.
- Text line styles do not create HVY components, sections, component defaults, or component-level CSS. Component-level `css` continues to persist independently.

### 5.16 Document-level heading styles

A `.hvy` or `.thvy` file MAY declare presentation values for standard Markdown headings in front matter under `heading_styles`.

This styles visible ATX headings (`#` through `######`) inside `text` components. It does not style HVY section titles from `#!` lines, because those lines are section metadata and are not rendered as Markdown content.

#### Front matter shape

```yaml
heading_styles:
  h2:
    label: Heading 2
    css: "margin: 1.5rem 0 0.2rem; font-weight: 700; line-height: 1.15;"
    afterContentMarginTop: "1.5rem"
  h3:
    label: Heading 3
    css: "margin: 1rem 0 0.2rem; font-weight: 700; line-height: 1.15;"
    afterContentMarginTop: "1rem"
```

Rules:
- Keys under `heading_styles` are `h1` through `h4`.
- `css` is an optional inline CSS declaration string applied to that rendered heading level and MUST be sanitized using the same rules as other document-supplied inline CSS.
- `afterContentMarginTop` is an optional CSS length or expression used as the top margin when that heading follows prose, a list, blockquote, or code block in the same text component.
- Renderers SHOULD remove the top margin from the first visible heading in a text block or styled text-line wrapper so a heading at the start of a section aligns with the section content.
- Renderers SHOULD remove the bottom margin from the last visible heading in a text block or styled text-line wrapper so a heading at the bottom of a component does not add trailing space.
- Unknown heading style fields MUST be ignored.

## 6. Template & Schema (`.thvy`)

A `.thvy` file is a `.hvy` file. The distinction is the `.thvy` extension or `text/thvy` media type.

Template sections that contain scaffold content but should not appear in a finished viewer until changed MAY set `hideIfUnmodified: true` in section metadata. Viewer-oriented surfaces hide a flagged section, its descendants, sidebar/navigation entries, search results, and reader-view targets while the flag is present. If a user, agent, or structured authoring tool edits that section, any descendant block, the tool SHOULD remove `hideIfUnmodified` from the edited section and its containing section. After the flag is removed and saved, the section renders normally.

This is not an emptiness test. A section can contain headers, placeholder rows, tables, or list scaffolds and still be hidden while the flag remains. Editor and AI modes always show flagged sections. Raw source editors MAY leave or remove the flag directly; no baseline comparison is required.

### 6.1 Template metadata

Front matter MUST contain:
- `hvy_version`

`schema` is optional. When present, it describes expected placeholder fields.

Minimal example:

```yaml
---
hvy_version: 0.1
---
```

### 6.2 PDF template documents (`.phvy`)

A `.phvy` file is a HVY-family document intended for PDF template authoring and export. Authoring clients SHOULD indicate when the current document is a PDF document and SHOULD prevent creation of components that cannot render to PDF.

PDF-template authoring supports these component base types:
- `text`
- `container`
- `component-list`
- `grid`
- `image`
- `table` when static table support is enabled

Custom component templates are allowed only when their resolved `baseType` is one of the supported PDF component base types. `.phvy` documents MUST NOT contain sidebar sections. Authoring clients SHOULD disable sidebar creation and sidebar movement controls for `.phvy` documents and SHOULD NOT render a viewer/sidebar surface for them. Existing incompatible components or sidebar sections remain visible for correction in authoring surfaces, but PDF export MUST reject the document rather than hiding or replacing them.

PDF export renderers SHOULD map PDF-safe text component inline `css` declarations and document `heading_styles.*.css` declarations onto equivalent PDF text properties when a direct equivalent exists. At minimum, `text-align: left|center|right` maps to PDF text alignment, `font-size` maps to PDF text size, unitless `line-height` maps to PDF line height, `font-weight: bold` or numeric weights of `600` and above map to bold PDF text, `color` maps to PDF text color, and simple `background` / `background-color` color values map to PDF text fill/background color. Exporters SHOULD also map section and block `margin` / `margin-*` declarations to PDF node margins, including margins inherited through `section_defaults.css`. PDF renderers MAY honor negative margins for explicit print bleed effects; authors SHOULD use them sparingly and verify exported output.

For `.phvy` flow boxes, PDF export renderers SHOULD map a small PDF-safe box CSS subset on sections, containers, and other block wrappers when the backend can preserve text flow. At minimum, simple `background` / `background-color`, `color`, `padding` / `padding-*`, `border-width`, `border-color`, and simple `border` declarations SHOULD map to a flowing PDF box that grows with its content. Supported CSS length units in this PDF-safe subset SHOULD include `pt`, `px`, `rem`, `em`, `in`, `cm`, and `mm`; padding and border widths MUST NOT be negative. CSS custom properties MAY be resolved through the document theme when the resolved value is a PDF-safe color.

`.phvy` documents MAY declare `pdf_page` in front matter:

```yaml
pdf_page:
  size: LETTER
  margins: [0.75in, 0.75in, 0.75in, 0.75in]
  debug: false
```

- `size` is optional and defaults to `LETTER`. Renderers SHOULD support `LETTER`, `A4`, `LEGAL`, `TABLOID`, and `LEDGER`; renderers MAY also accept `{width, height}` point objects.
- `margins` is optional and defaults to `[0.75in, 0.75in, 0.75in, 0.75in]`. It MAY be a single length for all sides, `[horizontal, vertical]`, or `[left, top, right, bottom]`. Supported units are `in`, `cm`, `mm`, and `pt`.
- `debug` is optional and defaults to `false`. Authoring clients MAY use it to show page and printable-area bounds in PHVY preview surfaces. Exporters SHOULD render diagnostic page and printable-area bounds into generated PDFs when `debug` is `true`; authors SHOULD disable it for final PDFs.
- Explicit PDF export strategy defaults override `pdf_page` for that export operation.

`.phvy` sections MAY set `startOnNewPage: true` in section metadata. PDF export renderers MUST begin such a section at the top of a new page when other rendered content precedes it on the current page. A section that already begins at the top of a page MUST NOT produce an empty page. Readers and non-PDF documents ignore `startOnNewPage`.

With optional schema:

```yaml
---
hvy_version: 0.1
schema:
  type: object
  properties:
    lesson_title: { type: string }
    target_audience: { type: string }
  required: [lesson_title]
---
```

### 6.2 Placeholders

Placeholders use mustache-like syntax:
- `{{field_name}}`
- `{{nested.field}}`

Rules:
- Unknown placeholders SHOULD be reported by authoring tools.
- Missing required fields MUST be surfaced as validation errors.
- Escaped literal form: `\{{not_a_placeholder}}`.

### 6.3 Schema dialect

`schema` uses a JSON-Schema-like subset:
- `type`: `object|string|number|integer|boolean|array`
- `properties`
- `required`
- `enum`
- `items`
- `description`
- `default`

## 7. Plugin Declaration Model

HVY does not execute scripts inline. Extensions are declared as metadata and resolved by the client.

### 7.1 Plugin declaration

Declare plugins in front matter under `plugins`:

```yaml
plugins:
  - id: com.example.timeline
    uuid: example-timeline-primary
    versionRange: ^1.2.0
```

Required fields:

- `id`: stable namespace-qualified identifier used by plugin blocks and scripting
  APIs. Built-in HVY plugins use the `hvy.*` namespace; third-party plugins
  SHOULD use a namespace they control.

Optional fields:

- `uuid`: optional collision guard. When present, it MUST be a non-empty opaque
  string of at most 64 Unicode characters. Its format is author-defined; it
  does not need to use the standard UUID textual format. Authors SHOULD choose
  a globally unique value and keep it unchanged across versions and ID changes.
  Hosts MUST compare UUID strings exactly without case folding or normalization.
  Reserved `hvy.*` built-ins SHOULD omit `uuid`.

Recommended fields:

- `versionRange`: versions of the plugin that the document accepts. It MAY be
  an exact semantic version or a semantic-version range such as `^1.2.0`,
  `~1.2.0`, or `>=1.2.0 <2.0.0`. When omitted, the declaration accepts any
  installed version with the matching `id`, optional `uuid`, and `hvyApiVersion`.
  Built-in `hvy.*` plugin declarations SHOULD omit `versionRange` so documents
  remain compatible with host-provided built-in versions.
- `permissions` (declared capabilities)

Plugin package locations, registries, archive digests, signatures, and other
installation records are host concerns and MUST NOT be stored as plugin
acquisition instructions in an HVY document. The readable `id` is the
document-facing reference. An optional `uuid` helps verify that a package
found under that ID is the intended plugin; a UUID match does not by itself
authenticate the publisher.

The `hvy.*` namespace is reserved for HVY-owned built-in plugins. Its ID is
the complete document identity, so a built-in declaration needs neither
`source` nor `uuid`:

```yaml
plugins:
  - id: hvy.form
```

Readers MUST also accept a document that uses a reserved `hvy.*` built-in
plugin without declaring it in front matter. This omission is supported for
compatibility with built-in plugin blocks written before declarations were
maintained consistently. When serializing such a document, writers MUST add
the current ID-only declaration for every used, undeclared built-in plugin.
Third-party plugin blocks still require an explicit declaration.

Readers MUST accept the legacy built-in declaration shape where the built-in
name was stored in `id`, with or without a `builtin://` source:

```yaml
plugins:
  - id: hvy.form
```

Readers ignore the legacy `source`, and writers SHOULD emit the current ID-only
form.

The standardized `scripting` permission allows sandboxed `hvy.scripting`
blocks to call the installed plugin's scripting API. A plugin declaration does
not install code or grant access by itself: the host MUST also have installed
that plugin implementation. Clients MUST deny sandboxed calls when either the
installed scripting capability or this document permission is absent.

### 7.2 Plugin package format

A distributable HVY plugin SHOULD be stored as a single `.hvy.plugin` file.
The file is a ZIP archive with media type `application/vnd.hvy.plugin+zip`.
Changing the extension does not change the archive format.

The archive root MUST contain `hvy-plugin.json` and the entry module named by
that manifest. A conventional package is:

```text
timeline.hvy.plugin
├── hvy-plugin.json
├── plugin.py
├── helpers.py
├── plugin.css
├── documentation.txt
└── assets/
    └── timeline-marker.svg
```

`hvy-plugin.json` is UTF-8 JSON. Its standardized fields are:

```json
{
  "formatVersion": "0.2",
  "id": "com.example.timeline",
  "uuid": "example-timeline-primary",
  "version": "1.2.0",
  "displayName": "Timeline",
  "entry": "plugin.py",
  "styles": ["plugin.css"],
  "documentation": "documentation.txt",
  "permissions": [],
  "pythonImports": ["re"],
  "authorization": "required",
  "hvyApiVersion": "0.1"
}
```

Required fields:

- `formatVersion`: version of this package envelope.
- `id`: stable namespace-qualified plugin identifier.
- `version`: plugin package version.
- `displayName`: human-readable name.
- `entry`: archive-relative path to a JavaScript ESM or Python/Brython entry
  module. Format `0.1` packages support JavaScript entries only. Format `0.2`
  packages support JavaScript and Python entries.
- `hvyApiVersion`: HVY host plugin API version required by the package.

Optional fields:

- `uuid`: author-defined collision guard using the same non-empty,
  64-character maximum string format as document declarations.
- `styles`: array of archive-relative CSS file paths loaded in order.
- `documentation`: archive-relative path to a UTF-8 documentation file.
- `permissions`: array of capabilities requested by the installed package.
- `pythonImports`: for a format `0.2` Python entry, an array of optional Python
  standard-library modules requested from the host's local Brython bundle. The
  reference host supports `random`, `re`, and `datetime`.
- `authorization`: when set to `"required"`, hosts MUST show the plugin as
  blocked for each file until the user or host explicitly allows it. Hosts MUST
  be able to inspect this field without importing or executing the entry module.

All manifest paths MUST be relative, use `/` separators, remain inside the
archive root after normalization, and identify regular files. Package readers
MUST reject absolute paths, `..` traversal, duplicate normalized paths, links,
and entries that exceed their configured compressed or expanded size limits.
Readers SHOULD impose limits on the total file count, expanded byte count, and
compression ratio.

The entry module MUST be self-contained: it MUST NOT depend on an npm install,
network-fetched code, or modules outside the package and the host-provided
runtime. A JavaScript entry MUST default-export either one plugin object
conforming to the host's `HvyPlugin` contract or a factory that returns that
object. Its factory receives the parsed manifest and a `resourceUrl(path)`
function for archive-relative resources.

A Python entry MUST export a top-level `plugin` value. That value is either a
mapping conforming to the same `HvyPlugin` fields or a callable returning that
mapping. A callable receives a context mapping with `manifest` and
`resource_url`. Python package files are mounted under a unique internal module
namespace; package modules MUST use relative imports for sibling modules. A
host MUST make its bundled Brython `browser` and `sys` modules available. It
MUST load requested `pythonImports` and their dependency closure only from its
local bundle and MUST NOT fetch Python dependencies from the network.

Python values crossing into the host MUST be normalized recursively: `None`
becomes JavaScript `null`, mappings become plain JavaScript objects, and
sequences become arrays. Callable values MUST remain JavaScript-callable, and
values they return later MUST pass through the same normalization. JavaScript
plugin and host code MUST NOT need to unpack Brython runtime representations.
Structured JavaScript arguments MAY become Python containers or JavaScript
proxies. In either direction and at any depth, JavaScript `null` and
`undefined` MUST read as Python `None`, and Python `None` MUST become
JavaScript `null`. Supported Python coroutine results MUST become Promises for host
capabilities that permit asynchronous results. A host MUST remove
package-specific virtual modules and resource URLs when the loaded package is
disposed. Package Python executes with the same authority as installed
JavaScript plugin code; package installation and per-document plugin
authorization are the trust boundaries, not `pythonImports`.

Authors SHOULD bundle JavaScript dependencies into the entry module. Package
CSS MAY use relative `url(...)` references; loaders MUST resolve them against
the CSS file's archive path without granting filesystem access.

The exported plugin object's `id`, optional `uuid`, `version`, `displayName`, and
`hvyApiVersion` MUST exactly match the manifest. This check applies regardless
of whether a host obtained the module from a ZIP package, built-in registry,
database, network service, or another source. ZIP decoding is an optional
source adapter and MUST NOT be required by the core plugin resolver.

The manifest `id`, optional `uuid`, and `version` MUST match the corresponding installed
plugin record. A host resolving a document declaration MUST first find
installed packages by `id`, reject packages whose declared `uuid` differs, and select
the highest installed version satisfying `versionRange`. If no compatible
package is installed, the plugin is unavailable. If lookup by `id` fails but
an installed package has the declared `uuid`, the host MAY report that the plugin
was renamed and offer an explicit document migration; it MUST NOT silently
rewrite the document.

If multiple installed plugins claim the same `id` with different UUIDs, the
declaration `uuid` disambiguates them. When a declaration omits `uuid`, a host
MUST NOT choose between different UUIDs sharing an ID; it MUST treat that ID as
ambiguous and unavailable until the document selects a UUID.

Archive digests and publisher signatures belong to the host's installation
record. A host MUST verify them when its installation policy requires it, but
they are not part of the normal HVY plugin declaration.

Opening a document MUST NOT automatically install or execute a referenced
package. Installation is a separate, explicit host or user decision. Before
installation, a host MUST display or otherwise make available the package
ID, UUID when present, version, installation origin, requested permissions, and
verification status. Package
permissions describe what installed code may request; document permissions
remain a separate per-document authorization and cannot expand the installed
package's grants.

For a package with `authorization: "required"`, installation does not authorize
execution. The host MUST defer importing its entry module, applying its styles,
running its hooks, and creating its components until that plugin is allowed for
the current file. Before authorization, plugin blocks remain visible as blocked
placeholders with an allow action unless the host policy hides them. Acceptance
is keyed by the file and the installed plugin's `id`, optional `uuid`, and exact
`version`; authorizing one version MUST NOT silently authorize a different
version. Embedded hosts MAY persist this decision through acceptance callbacks.

Hosts MUST treat package modules, styles, and assets as untrusted. Loading CSS
MUST NOT allow a plugin to escape the plugin/host styling boundary, and plugins
MUST use the shared HVY theme roles rather than defining their own global color
scheme. Publisher signatures MAY be added by a future package-format version;
an archive digest provides byte identity but does not establish publisher
identity or publisher authenticity.

Built-in and directly supplied host plugin objects remain valid. A host MAY
also export them as `.hvy.plugin` packages, but documents MUST NOT require
built-in plugins to have an on-disk package.

For compatibility with host integrations created before plugin version
metadata existed, hosts MUST accept directly supplied plugin objects that omit
`version` and/or `hvyApiVersion`. They are normalized to version `0.0.0` and the
host's current plugin API version. This compatibility applies only to direct
host registrations; `.hvy.plugin` manifests and their exported implementations
remain strict. A normalized `0.0.0` plugin does not satisfy a document range
that requires a later version. Documents without `versionRange` may use it.

### 7.3 Plugin metadata at section level

Sections can request plugin behavior with metadata:

```markdown
<!--hvy: {"plugin":"com.example.timeline","pluginConfig":{"start":"2026-01-01"}}-->
#! Launch Timeline
```

### 7.4 Plugin block component

Use the `plugin` block when a document embeds a client-resolved plugin instance in normal content flow:

```markdown
<!--hvy:plugin {"plugin":"hvy.db-table","pluginConfig":{"source":"with-file","table":"work_items"}}-->
```

Plugin block fields:
- `plugin`: REQUIRED plugin identifier matching a declaration's `id`, except
  that readers accept an undeclared reserved `hvy.*` built-in as described in
  the built-in compatibility rule above
- `pluginConfig`: optional object interpreted only by that plugin

HVY core only standardizes the envelope. The meaning of `pluginConfig` is plugin-specific.

The `plugin` block additionally has a free-form text body. Like `pluginConfig`,
the text body is plugin-specific: clients MUST preserve it verbatim across
read/write cycles and MUST NOT attempt to interpret it as Markdown or HVY
content. Plugins are free to use the text body as a query string, a label
formatter, a templated expression, or any other plugin-defined payload, and
MAY use both `pluginConfig` and the text body together (for example,
structured numeric configuration in `pluginConfig` plus a templated label
string in the text body).

### 7.5 Plugin installation and selection

A plugin is referred to by its stable namespace-qualified ID and verified by
its optional author-defined UUID. It is
resolved by the host that embeds an HVY reader/editor, not by the document
itself. Hosts install zero or more plugin implementations at startup; the
reference reader/editor exposes this as a host-supplied list of plugin objects.
Each plugin object is a host-installed capability bundle. It MAY provide:

- the plugin `id` matching the value used in `block.plugin`;
- the optional plugin `uuid` matching the front-matter declaration;
- the exact plugin `version` and supported `hvyApiVersion`;
- a human-readable display name (used by editors to populate the plugin
  selector for new `plugin` blocks);
- one or more renderable component factories that produce plugin instances bound to specific blocks;
- one or more output generators that produce text directly or produce prompts for a host LLM/chat client;
- a visual-description capability that synchronously describes user-visible
  rendered output for search indexing and agent-facing CLI display;
- a PDF/static render capability that resolves a plugin block to ordinary
  PDF-compatible HVY blocks for export.
- a scripting API capability whose named methods can be called through
  `doc.plugins.call(pluginName, method, args)`.

Plugin scripting method arguments MUST be an object and results SHOULD be
structured-clone-compatible values. Argument values MAY include callbacks at
plugin-defined nested paths. The scripting bridge MUST preserve those callable
values while retaining normal JSON normalization for all ordinary values. A
plugin controls when and how often it invokes a callback, and callback return
values MUST be returned to the plugin. Values entering or leaving a Brython
callback MUST use the same recursive host normalization as Python package
capabilities, so a JavaScript plugin receives ordinary JavaScript values rather
than Brython runtime representations. The same `null` / `undefined` / `None`
mapping applies to every value the scripting API hands a script, including
database rows, plugin results, parsed JSON and callback arguments, so
`value is None` holds and writing the value back stores a null rather than a
textual representation.
Scripting API calls MUST reject an argument whose type the parameter does not
accept with an error that names the parameter, rather than converting it to
text. Values a script received from the API, such as database rows and plugin
results, MUST be accepted wherever their shape is.

Delayed callbacks from sandboxed scripts MUST resume inside the originating
scripting runtime with its step and cycle guards, flush resulting document
mutations, and surface exceptions through the originating script UI. Every
`doc.db` call, including one made from a delayed callback, MUST act on the
document's current attached database: it MUST see rows written since the script
started by other components, scripts, or undo and redo, and its writes MUST NOT
replace those rows with an earlier copy of the database. A transaction a script
opens with `doc.db.execute("BEGIN")` MUST span later `doc.db.execute` calls
until the script commits or rolls it back, and its changes MUST NOT be persisted
before it commits. Because sandboxed runs and callbacks are synchronous, a
transaction a sandboxed script leaves open when its run or callback ends MUST
be committed if the run or callback completed without error and rolled back if
it raised one. A power script's open transaction MUST be rolled back when the
program stops. A host
MUST ignore a retained callback after its document is replaced or its mount is
destroyed. A synchronously returning plugin method MAY schedule such callbacks;
this does not make the method asynchronous. Sandboxed `hvy.scripting` calls
MUST otherwise be synchronous and require the plugin declaration's `scripting`
permission.
Asynchronous methods, including host-approved network calls, MUST reject from
the sandboxed runtime and MAY be awaited by an explicitly authorized
`hvy.power-scripting` block. Power-script authorization is the applicable trust
boundary because power scripts already have unrestricted page and network
access; installed plugin APIs do not weaken that boundary.

The built-in `hvy.scripting` feature version for callback-preserving plugin
arguments is `0.2`, stored in the scripting block's `pluginConfig.version`.
Clients implementing `0.2` MUST continue to execute `0.1` scripting blocks;
those blocks simply did not declare the callback-preserving transport.

The reference sandbox's checked `random` library exposes `random()`,
`shuffle(items)`, `choice(sequence)`, `randrange(start, stop=None, step=1)`,
`randint(a, b)`, `uniform(a, b)`, `sample(population, k)`, and
`choices(population, weights=None, cum_weights=None, k=1)`. It is a constrained
shim rather than Brython's full standard-library module; state-management,
cryptographic, byte-generation, and specialized distribution APIs are not
exposed.

Sandboxed scripting runtimes MAY expose component handles through document
tools such as `doc.tool.get_components(...)` and
`doc.tool.get_updated_components(...)`, and MAY return the same handles from
component-creation or child-append operations. A current component handle MUST
provide `handle.expand()`. Calling it requests that the handled component be
expanded in the reader after the current script run. The client MUST also
expand the component's containing expandable blocks, collapsible containers,
and section as necessary to make it visible. Calling `expand()` on a removed
component handle MUST be a no-op.

`handle.expand()` is transient reader UI state. It MUST NOT change authored
fields such as `expandableExpanded`, `containerExpanded`, or section
`expanded`; MUST NOT mark the document dirty or emit a document-content change;
and MUST NOT affect serialized HVY output. Reloading the document therefore
restores its authored default expansion state. Expansion alone MUST NOT scroll
the reader, move focus, or highlight the component.

Sandboxed scripting runtimes SHOULD expose a `session` global holding ephemeral
state for the open document. A session begins when a document is opened and
ends when a different document is loaded in its place. Every script run in the
document during that time, including delayed callbacks, sees the same session.
`session` provides:

- `session.state`: a mapping that persists across script runs for the session.
  It MUST accept only JSON values (`None`, booleans, finite numbers, strings,
  lists, and string-keyed mappings, at any depth) and MUST reject any other
  value with an error naming the key, storing nothing. A value read from it is
  a copy; changing that copy does not change the stored value until it is
  assigned back.
- `session.id`: a read-only string identifying the session, random per session.
- `session.start_time`: a read-only aware `datetime` in the viewer's local zone
  for when the session began. It requires the checked `datetime` library.
- `session.timezone`: the viewer's IANA time zone name.
- `session.locale`: the viewer's BCP 47 language tag.

Hosts that expose a plugin API SHOULD give plugins access to the same session
state, with the same JSON-only and copy-on-read rules.

Session state is not document content. Changing it MUST NOT mark the document
dirty, emit a document-content change, create or amend an undo history entry,
or affect serialized HVY output, and undo and redo MUST NOT restore or clear
it.

Scripting runtimes SHOULD expose `doc.disable_undo()` and `doc.enable_undo()`
to control document-level undo tracking. Calling `doc.disable_undo()` when
already disabled, or `doc.enable_undo()` when already enabled, MUST be a no-op.
While document-level undo is disabled, document, database, attachment, and
plugin changes are one-directional: the client MUST NOT record document undo
entries or database/attachment checkpoints, document-level undo and redo MUST
be no-ops, and native browser undo inside text inputs MUST remain unaffected.
Re-enabling undo with `doc.enable_undo()` resumes document-level undo tracking
from the current document state without allowing undo past the disabled period.

A visual-description capability receives the current plugin block and document
and returns optional plain text describing rendered output that is not otherwise
represented by ordinary HVY block text. Hosts MAY index this text and expose it
through read-only CLI document displays. Hosts MUST label or delimit it as
rendered output rather than serialized document content when presenting it to
an AI agent. The returned description is derived, MUST NOT be serialized into
the HVY document, and MUST NOT be presented as an editable block field. The
reference CLI exposes a non-empty description as the read-only
`plugin.visual-description.txt` file in that plugin component's virtual directory and
includes it in `hvy search` indexing and `hvy preview` output.

An output generator has a globally unique plugin-qualified key, an optional
human-readable label, optional required template variable names, and a generate
function. The generate function receives the current document, component name,
target template variable, insertion target, and only the currently provided
non-empty template variable values. It returns a response object with:

- `answer`: optional direct text output;
- `prompt`: optional prompt text for the host LLM/chat client;
- `responseInstructions`: optional instructions for interpreting the prompt response;
- `inputCharLimit`: optional maximum prompt length;
- `outputCharLimit`: optional maximum generated text length.

If `prompt` is present, the host SHOULD submit it through its configured
LLM/chat path. If both `prompt` and `answer` are present, `answer` is a fallback
used only when the LLM request fails or returns no text. If only `answer` is
present, the host SHOULD insert that text directly. If neither path produces
text, the authoring UI SHOULD show an error and preserve the user's existing
field value.

A PDF/static render capability is invoked by the host at PDF export time before
PDF component validation and layout. It receives the plugin block, document
header, attachments API, and current document context, and returns zero or more
ordinary HVY blocks. Returned blocks MUST use components that are valid in the
target PDF document, such as `text`, `container`, `grid`, `table`, or `image`.
The capability MAY perform asynchronous work, including host-approved API calls,
and MAY write static attachments before returning image or carousel blocks that
reference those attachments. For example, a plugin can fetch or generate a QR
code, store it as an image attachment, and return an `image` block. Hosts SHOULD
replace only the export clone with these static blocks; the authored plugin
block and plugin-owned configuration/text MUST remain unchanged. If a `.phvy`
plugin block has no installed PDF/static render capability, authoring clients
SHOULD keep the plugin visible in pickers but disabled, and PDF export MUST
reject the unresolved plugin block rather than silently hiding it.

Plugins MUST own the rendered DOM for their block. Hosts MUST treat the
returned element as opaque and MUST NOT mutate its children, except to remove
it on unmount. Plugins MUST be framework-agnostic: a plugin written in plain
JavaScript, in another language compiled to JavaScript, or in a different UI
framework MUST be usable so long as it returns a DOM element.

Plugins SHOULD style themselves using the document's standard CSS theme
variables. This is convention, not requirement.

When rendering a plugin for editing, hosts SHOULD pass an editor context object
to the plugin. The editor context MUST include:

- `mode`: `"view"` or `"edit"`.
- `detailLevel`: a number indicating how much editing UI the host is asking the
  plugin to show.

The plugin context MAY also expose document component-template helpers. Such helpers list `component_defs`, inspect variables and named location markers, clone and fill a selected main template or flavor, render the derived component through the ordinary HVY reader, and mount the host's normal template-value form. A plugin MAY supply a component keyed by `locationMarkerName`; materialization replaces each matching marker in the derived tree with a fresh clone of that component, including markers nested in containers, grids, component lists, and expandable panes. Missing substitutions remain unresolved and therefore render no visible output. The source template and plugin-supplied component MUST NOT be mutated. Plugins remain responsible for persisting their selected template, flavor, values, and any configuration needed to recreate location substitutions in `pluginConfig` or their text body. A materialized template used this way is derived plugin output: it MUST NOT be inserted into or serialized as a nested document tree and is not automatically searchable document content. Plugins SHOULD use their visual-description capability when that derived output needs search or agent visibility.

The conventional `detailLevel` meanings are:

- `0`: hidden, compact, or out-of-the-way plugin UI. This is reserved for
  minimized or low-presence editing displays.
- `1`: basic editing UI. Plugins SHOULD show normal user-facing controls here.
- `2`: advanced editing UI. Plugins SHOULD show configuration, wiring, scripts,
  ids, host-action settings, and other expert controls here.

Hosts and plugins SHOULD rely only on levels `0`, `1`, and `2` for now. Other
numbers are reserved; plugins receiving an unknown level SHOULD fall back to the
nearest supported behavior.

When a `plugin` component block has no `plugin` value, editors MUST present a
selector populated from the host's installed plugins and MUST NOT render any
plugin instance until the user picks one. When the document declares a
`plugin` id that the host does not have installed, the editor SHOULD still
preserve the block (including `pluginConfig` and text body) on save, and
SHOULD render a placeholder indicating the plugin is unavailable.

### 7.6 Tail payload envelope

`.hvy` files MAY append one or more opaque binary attachments after the Markdown/HVY text body. Attachments are intended for plugin-owned payloads (such as an embedded database) and for component-owned binary assets (such as image files referenced by `image` components).

Tail format:
1. The textual document body ends with one or more consecutive single-line tail directives, each describing one attachment:

```markdown
<!--hvy:tail {"id":"db","plugin":"hvy.db-table","mediaType":"application/vnd.sqlite3","encoding":"gzip","length":1234}-->
<!--hvy:tail {"id":"image:hero.png","mediaType":"image/png","length":5678}-->
```

2. The next line MUST be the exact ASCII sentinel:

```text
--HVY-TAIL--
```

3. All remaining bytes after the trailing newline of that sentinel are the concatenated attachment payloads, laid out in the order the directives appear. Each attachment's byte slice has length `length` from its directive.

Tail directive fields:
- `id`: REQUIRED stable identifier unique within the document. Conventional ids include `db` for the database plugin payload, `image:<filename>` for image component attachments, and `model-3d:<filename>` for 3D model plugin attachments.
- `mediaType`: RECOMMENDED IANA media type of the decoded payload.
- `role`: optional string describing the attachment's document role. The value
  `user-file` identifies an author-managed file that MAY be selected by a
  named attachment link. Plugin data, encryption payloads, embedding indexes,
  and other implementation attachments MUST NOT use `user-file`.
- `name`: REQUIRED non-empty author-visible name when `role` is `user-file`.
  The name participates in the document-wide uniqueness and link resolution
  rules in §3.1. It is independent of `id` and `filename`; renaming it MUST NOT
  move or replace the stored bytes.
- `filename`: REQUIRED non-empty suggested download filename when `role` is
  `user-file`. Clients MUST treat it as untrusted display metadata and MUST NOT
  interpret it as a filesystem path.
- `pixelWidth` and `pixelHeight`: REQUIRED positive integer intrinsic pixel dimensions for image attachments. Writers MUST include both fields so readers can reserve the image's aspect ratio before retrieving or decoding its bytes.
- `length`: REQUIRED non-negative integer byte count for that attachment's slice. When omitted on the last directive, the slice consumes all remaining tail bytes.
- `encoding`: optional. When `"gzip"`, the attachment bytes are gzip-compressed and clients MUST decompress before handing them to the consumer.
- `plugin`: optional. Names the plugin that owns the attachment.

Rules:
- Tail payloads are NOT part of Markdown parsing.
- Tail payloads are valid for `.hvy`, `.thvy`, and `.phvy`. A `.thvy` template
  may carry the same database, image, plugin, and other attachment data as an
  `.hvy` document; the template extension is an authoring convention, not a
  reduced storage format. A `.phvy` document uses the same tail for image and
  plugin attachments that its PDF-compatible components reference.
- Duplicate `id` values are not permitted; if a writer adds an attachment whose `id` already exists, the previous entry is overwritten.
- User-file attachment names MUST be unique according to §3.1. Replacing a
  user file SHOULD preserve its `id` and `name` while updating its `filename`,
  `mediaType`, bytes, and other byte-derived metadata. Renaming a user file in
  an authoring client MUST update all of that document's `@attachment:` link
  targets as one edit.
- Authoring clients SHOULD manage user files in a document metadata surface.
  A user file dropped on a general document editing surface MUST NOT be stored
  invisibly: the client MUST ask for confirmation, show the proposed name, and
  make no document or attachment-store mutation if the user cancels. After a
  confirmed addition, the client SHOULD reveal the new file in its attachment
  manager. A file uploaded while creating a link SHOULD be selected for that
  link immediately.
- Clients that do not recognize an attachment's declared plugin or media type SHOULD preserve the bytes and pass them through on save, but MAY render the corresponding component as unsupported.

Embedding retrieval caches MAY be stored as derived tail attachments with ids
beginning `embedding-index:` and media type
`application/vnd.hvy.embedding-index`. These attachments are optional cache
data for clients that rank document chunks with embedding vectors. The payload
SHOULD use a binary layout with a small header identifying cache schema version,
metadata length, vector count, and vector dimensions; compact metadata SHOULD
identify the embedding model, optional dimensions, stable chunk/content hashes,
and chunk descriptors needed to route a match back to document content. Chunk
descriptors SHOULD include the chunk id, text, text hash, target kind, section
key, optional block id, target id, optional target ref/path, display labels, and
document order. Vector data SHOULD be stored as contiguous little-endian float32
values. Clients MUST treat embedding-index attachments as stale unless the model
profile and chunk hashes match the current document-derived retrieval records.
Deleting an embedding-index attachment MUST NOT change the document's authored
content or meaning. Template files (`.thvy`) MAY use these derived tail
attachments under the same rules as `.hvy` documents.

### 7.7 DB table plugin contract

The standardized database-table contract is `hvy.db-table`. The built-in
relationship-aware implementation is plugin version `0.2.0`.

Declaration example:

```yaml
plugins:
  - id: hvy.db-table
```

Block example:

```markdown
<!--hvy:plugin {"plugin":"hvy.db-table","pluginConfig":{"source":"with-file","table":"work_items"}}-->
 SELECT company, url, status
 FROM work_items
 WHERE status != 'Rejected'
```

Relationship-aware block example:

```markdown
<!--hvy:plugin {"plugin":"hvy.db-table","pluginConfig":{"source":"with-file","table":"contacts","columns":{"id":{"visibility":"compact","width":"5rem"},"relationship_id":{"label":"Organization","width":"16rem","foreignDisplayColumn":"organization"}}}}-->
```

The plugin block text is an optional read-only `SELECT` or `WITH` query. Empty
query text selects directly from `pluginConfig.table`; non-empty query text is
read-only. The absence of `columns` is valid and selects the default
presentation. `queryDynamicWindow` has no meaning and MUST be ignored.

- `pluginConfig.source` MUST be a non-empty data-source adapter id. The built-in
  attached SQLite adapter id is `"with-file"`. Clients MUST report an unavailable
  configured source rather than silently substituting another source.
- `pluginConfig.queryLimit` is the single page-size setting for direct table,
  view, and query results. It defaults to 50 rows. Clients MUST clamp authored
  values to the inclusive range 1 through 1000. Clients MUST NOT impose a separate
  implicit result cap or render-window limit.
- A data-source adapter MUST apply the page size and offset at the source. It
  MUST NOT retrieve an unbounded result into the client and then slice it. An
  adapter MAY retrieve one additional bounded row to determine whether another
  page exists.
- Clients MUST preserve the authored query text as the inner result definition.
  Source pagination MAY wrap it in a dialect-appropriate outer query. An
  authored `LIMIT` or `OFFSET` therefore defines the result subset, while the
  configured page size and current page offset apply outside that subset.
- Pagination MUST NOT require an exact total-row count. Sources MAY provide one,
  but clients SHOULD support previous/next navigation using only whether another
  page exists so remote sources need not evaluate an expensive `COUNT(*)`.

- `pluginConfig.columns` MAY be an object keyed by database or query-result
  column name. Each entry MAY contain `label`, `visibility`, `width`, `wrap`,
  and `foreignDisplayColumn`.
- `visibility` MUST be `"visible"`, `"compact"`, or `"hidden"`. Hidden columns
  are presentation-only: clients MUST NOT drop the database column or its data,
  and SHOULD omit hidden cells from rendered DOM. Compact columns remain
  visible with a narrow default width.
- `width` MAY be `"auto"` or a non-negative CSS length using `px`, `rem`, `em`,
  `ch`, or `%`. Clients MUST reject or ignore other values rather than placing
  arbitrary text into a style declaration.
- `label` changes the rendered heading without renaming the database column.
  `wrap: true` requests wrapped cell content; absent or false values use the
  client's compact overflow behavior.
- For a direct base-table column participating in a simple single-column
  SQLite foreign key, `foreignDisplayColumn` selects a column from the
  referenced table. Clients MUST store the foreign-key value while rendering
  and editing the selected referenced display value. Nullable relationships
  SHOULD include an empty option. Composite foreign keys are not defined by
  this version.
- Clients MUST enable SQLite foreign-key enforcement on every writable database
  connection used by the plugin.
- A single `INTEGER PRIMARY KEY` is a generated surrogate key for
  presentation and SHOULD default to compact visibility. Other primary-key
  shapes MUST NOT be assumed to be generated. Authored visibility settings
  override this presentation default.
- "Add Row" MUST create only local draft state. A client MUST NOT insert a
  database row until required values are complete and the user commits the
  draft. The committed row SHOULD use one parameterized `INSERT`, omitting
  unset columns that have defaults. Draft typing MUST preserve focus and MUST
  NOT request a full application rerender.
- A required user-supplied column with no default MUST remain available during
  row creation. Clients SHOULD prevent authors from hiding such a column in an
  editable direct-table presentation.
- Column presentation is scoped to the plugin block. Multiple database-table blocks MAY
  present the same backing table with different labels, visibility, widths,
  wrapping, and foreign display columns.
- When an editable client deletes a column from a directly targeted SQLite
  view, it MUST leave the source tables unchanged and rebuild the view with a
  projection containing the remaining view columns. Query-result columns from
  non-empty plugin block text remain read-only and MUST NOT be treated as view
  schema columns.
- Editable clients SHOULD allow authors to resize visible columns by dragging a
  heading edge and auto-fit a column to its rendered heading and data by double
  clicking that edge. Resized widths are stored in the block's column
  presentation. Clients MUST clamp interactive and auto-fit widths to
  `database_table_max_column_width`, which defaults to `40rem` when absent or
  invalid.
- Clients that support companion-table row-attached HVY fragments SHOULD
  preserve and expose those fragments. Deleting a database row through the
  client SHOULD also delete its
  companion fragment.
- Editable clients SHOULD present database and plugin-configuration changes
  from one user command as one atomic undo step. Ordinary reversible writes
  SHOULD use logical inverse operations. Destructive schema changes and writes
  with trigger-defined side effects SHOULD use a complete SQLite checkpoint.
  Checkpoints are client history artifacts, MUST NOT be serialized into the HVY
  attachment tail, and SHOULD be created before the corresponding command runs.
  A client using asynchronous checkpoint storage SHOULD serialize database
  commands and undo/redo navigation through one FIFO queue.

### 7.8 Form plugin contract

The built-in form plugin is `hvy.form`. A form is a plugin component, not
a native HVY container. HVY stores the plugin block and a plugin-owned YAML text
body; individual inputs are not separate HVY components.

Declaration example:

```yaml
plugins:
  - id: hvy.form
```

Block example:

```markdown
<!--hvy:plugin {"plugin":"hvy.form","pluginConfig":{"version":"0.1","initialScript":"populate_food","submitScript":"submit_order","submitLabel":"Save order"}}-->
fields:
  - label: Food
    type: select
    options:
      - label: Apple
        value: apple
      - label: Soup
        value: soup
    triggers:
      change: populate_food
  - label: Notes
    type: textarea
scripts:
  populate_food: |
    if doc.form.get_value("Food") == "soup":
        doc.form.set_value("Notes", "Bring a spoon.")
  submit_order: |
    doc.header.set("last_order", doc.form.get_values())
```

Plugin-specific rules:
- `pluginConfig.version` is optional and defaults to `"0.1"`.
- Form-level behavior is stored in `pluginConfig`. `pluginConfig.initialScript`,
  `pluginConfig.changeScript`, and `pluginConfig.submitScript` reference named
  scripts from the form body.
  `pluginConfig.submitLabel` customizes the visible submit button text and
  defaults to `"Submit"`. `pluginConfig.showSubmit` defaults to `true`; when
  `false`, clients MUST omit the visible submit button while preserving the form
  and any non-submit triggers.
  `pluginConfig.submitDisabled` defaults to `false`; when `true`, clients MUST
  render the submit button disabled and MUST NOT run the submit action.
  `pluginConfig.submitDisabledReason` is optional plain text; while the submit
  button is disabled by `submitDisabled` and the reason is non-empty, clients
  SHOULD render it beneath the button inside the submit/action wrapper.
- Form-level presentation MAY be stored in `pluginConfig.formCss`,
  `pluginConfig.actionsCss`, and `pluginConfig.submitCss`. These optional inline
  CSS strings apply to the rendered `<form>`, submit/action wrapper, and submit
  button respectively. Clients MUST sanitize each value like other
  document-supplied inline CSS. These are general-purpose style controls; the
  form contract does not define a grid-specific layout API.
- `pluginConfig.submitAction` is optional and defaults to `"script"`. Supported
  values are `"script"` and `"ai-generate"`. For `"script"`, submitting the form
  runs `pluginConfig.submitScript`. For `"ai-generate"`, submitting the form
  calls the host-managed chat model, then runs `pluginConfig.submitScript` to
  apply the returned text.
- For `submitAction: "ai-generate"`, `pluginConfig.submitSourceScript` MAY
  reference a named script that returns the model input text. If omitted, clients
  SHOULD use the current form values as structured input. `pluginConfig.submitPrompt`
  is the user prompt sent with that source text. `pluginConfig.submitInputCharLimit`
  and `pluginConfig.submitOutputCharLimit` are optional positive integers used to
  bound model input and output. During the submit target script,
  `response` contains the generated text and `source` contains the model input
  text.
- The plugin block text MUST be interpreted as YAML owned by the form plugin.
- Top-level YAML keys are `fields` and `scripts`.
- `fields` is an ordered list. Each field supports `label`, `type`,
  `value`, `placeholder`, `required`, `disabled`, `rows`, `min`, `max`, `step`,
  `options`, `triggers`, and `meta`.
- Field `disabled` defaults to `false`. When `true`, clients MUST render the
  field so the user can see that its value cannot be changed, and MUST NOT
  accept user edits to it. A disabled field's value remains part of the form:
  it is returned by `doc.form` helpers and included in the submit action.
  `required` has no effect while a field is disabled. `disabled` has no effect
  on `hidden` fields.
- Field `label` is both the visible label and the script key used with
  `doc.form` helpers.
- Field `meta` is plugin-owned field metadata. `meta.css` is an optional
  inline CSS style string applied to that rendered field wrapper and MUST be
  sanitized like other document-supplied CSS.
- Supported `type` values are `text`, `textarea`, `number`, `range`, `select`,
  `checkbox`, `radio`, `date`, `email`, `tel`, `url`, `password`, `hidden`, and
  `photo`. General-purpose file inputs are not part of the standard form plugin
  contract.
- A `photo` field accepts a single image. Its live value is `null` until an
  image is selected, then is an object containing `attachmentId`, `imageFile`,
  and `mediaType`. `attachmentId` MUST equal `image:<imageFile>`. The image is
  stored as a normal HVY tail attachment before field triggers or the form's
  `submitScript` run, so those scripts can assign `imageFile` directly to an
  image component without handling raw bytes or base64 data.
- Photo field `meta.accept` MAY be a MIME-type string, a comma-separated MIME
  string, or an array of MIME strings. `meta.maxBytes`, `meta.maxWidth`, and
  `meta.maxHeight` MAY be positive integers. `maxBytes` constrains the selected
  source file. `maxWidth` and `maxHeight` constrain the stored raster image and
  MUST preserve its aspect ratio without enlarging smaller images. When neither
  dimension is set, clients SHOULD use the document or host image attachment
  limits. A required photo field MUST prevent submission until its attachment
  has been stored successfully.
- `rows` applies to `textarea` fields. When present, it MUST be a positive
  integer and controls the initial rendered textarea height in text rows.
- A `range` field selects one number with a slider and SHOULD display its current
  value beside the control. `min`, `max`, and `step` apply to `range` fields and
  default to `0`, `100`, and `1`. `min` and `max` MUST be finite numbers, and `step`
  MUST be a finite number greater than zero; clients MUST use the default in place
  of an invalid value.
- A `range` field's `value` is its optional numeric default. Clients MUST resolve
  its effective value, including values assigned with `doc.form.set_value`, as
  follows: when `max` is not greater than `min`, the result is `min`. Otherwise a
  missing or non-numeric value becomes the midpoint of `min` and `max`, the value is
  clamped to that interval, and it is rounded to the nearest `min + n * step`, with
  ties rounding up. A result above `max` moves down one step. `doc.form` exposes the
  result as a decimal string. `placeholder` and `required` have no effect on `range`
  fields because they always hold a value.
- `options` applies to `select` and `radio`. Each option MAY be a string or an
  object with `label` and optional `value`; when `value` is omitted, clients MUST
  use `label` as the value.
- `scripts` is a map from script name to Python/Brython source.
  `pluginConfig.initialScript`, `pluginConfig.changeScript`,
  `pluginConfig.submitSourceScript`, `pluginConfig.submitScript`, and field
  trigger values reference keys in this map.
- Form scripts follow the viewer-script rule of the sandboxed scripting
  contract (section 7.14): clients MUST execute them only in the `viewer` view
  and document AI mode, and MUST NOT execute them in the editor, including
  editor previews of the form.
- `pluginConfig.initialScript` runs once for the form component during the
  current in-memory document lifecycle, the first time the form is shown in a
  view that executes form scripts. DOM remounts, reader refreshes,
  database-driven rerenders, and view changes MUST NOT cause it to run again.
  Loading a new document or creating a new form component starts a new
  lifecycle.
- `pluginConfig.changeScript` MAY reference a named script that runs after a
  database-backed document change. Clients MUST coalesce refreshes and run the
  script once per form component and database revision rather than once per DOM
  mount. The script can use `doc.db.get_updated_tables(table_name="...")` to
  avoid querying unrelated tables.
- `pluginConfig.scriptLibraries` MAY list scripting libraries the client should
  make available to every form script before execution. Supported values are
  client-defined; this reference client supports `"random"`, `"re"`, and `"datetime"`. Import statements
  for unchecked libraries MUST remain blocked by the scripting sandbox.
  The checked `"random"` library has the same constrained API as the reference
  `hvy.scripting` sandbox described in section 7.5.
  The reference client's checked `"datetime"` library exposes the timezone-naive
  `datetime` and `timedelta` classes for construction, ISO and numeric-format
  parsing/formatting, arithmetic, comparisons, `weekday()`, and `isocalendar()`.
- `pluginConfig.scriptStepBudget` MAY set a positive integer step budget for
  each form script run. Clients SHOULD default to 100000 steps.
- Field `triggers` MAY define `input`, `change`, and `blur` script references.
  Clients SHOULD debounce `input` trigger execution.
- Viewer clients MUST render an HTML `<form>`, prevent native navigation on
  submit, gather current field values, and run the configured submit action.
  Networked model generation is implied only when `pluginConfig.submitAction` is
  `"ai-generate"` and the host provides a chat client or proxy.
- Form scripts run through the installed scripting runtime. During form script
  execution, `doc.form` exposes `get_value(label)`, `set_value(label, value)`,
  `get_values()`, `set_options(label, options)`, `get_options(label)`,
  `set_error(label, message)`, `clear_error(label)`,
  `set_field_disabled(label, disabled)`, `get_field_disabled(label)`,
  `set_submit_disabled(disabled, reason)`, and `get_submit_disabled()`.
  `set_field_disabled` overrides that field's `disabled` value for the current
  form lifecycle. The override is not serialized and is discarded when the
  document's `disabled` value for that field changes.
  `set_submit_disabled` overrides `submitDisabled` and `submitDisabledReason`
  for the current form lifecycle; `reason` is optional and is cleared when
  `disabled` is false. The override is not serialized and is discarded when the
  document's `submitDisabled` or `submitDisabledReason` values change.
- `doc.db.get_tables()` returns handles for the current attached SQLite tables.
  `doc.db.get_updated_tables(table_name="")` returns handles for tables changed
  since the preceding document-change script lifecycle; each handle exposes
  `name` and `removed`. On initial load it returns an empty list. When the
  client knows the database changed but cannot attribute every affected table,
  it MUST conservatively return all matching current tables.
- Scripts MAY use `doc.time.now_iso()`, `doc.time.now_local()`,
  `doc.time.now_unix_ms()`, and `doc.time.today_iso()` for current client time.
  `now_iso()` returns an ISO 8601 timestamp, `now_local()` returns a
  human-readable date/time with the client's local timezone label,
  `now_unix_ms()` returns milliseconds since the Unix epoch, and `today_iso()`
  returns the client-local date as `YYYY-MM-DD`.
- Dynamic dropdown/radio options SHOULD be set by scripts using
  `doc.form.set_options(...)` rather than by schema-level database source
  declarations.

### 7.9 Graph plugin contract

The built-in graph plugin is `hvy.graph`. Graph attributes live in
`pluginConfig`; chart data lives in the plugin text body as CSV.

Declaration example:

```yaml
plugins:
  - id: hvy.graph
```

Block example:

```markdown
<!--hvy:plugin {"plugin":"hvy.graph","pluginConfig":{"type":"bar","title":"Example","xAxisLabel":"Label","yAxisLabel":"Value","yAxisMin":0,"yAxisMax":25,"legend":true}}-->
Label,Value
Example A,10
Example B,20
```

Plugin-specific rules:
- `pluginConfig.type` is optional and defaults to `"bar"`. Supported values are
  `"bar"`, `"line"`, `"pie"`, `"doughnut"`, `"scatter"`, `"bubble"`,
  `"radar"`, and `"polarArea"`.
- `pluginConfig.title`, `pluginConfig.xAxisLabel`, and
  `pluginConfig.yAxisLabel` are optional strings.
- `pluginConfig.legend` is optional and defaults to `true`.
- `pluginConfig.seriesLayout` is optional and defaults to `"grouped"`. It
  applies to `"bar"` and `"line"` charts and is ignored by other types.
  Supported values:
  - `"grouped"`: each series is drawn independently; bars for the same label
    sit side by side.
  - `"stacked"`: series values for the same label are stacked on top of each
    other.
  - `"overlapped"`: bars for the same label share one position and overlap,
    with later columns drawn over earlier ones. For line charts this is
    equivalent to `"grouped"`.
- `pluginConfig.barWidth` is an optional number from `0.05` to `1` (default
  `0.8`) giving the share of each label's slot covered by its bars. It applies
  only to `"bar"` charts. Out-of-range values MUST be clamped.
- `pluginConfig.barGap` is an optional number from `0` to `0.9` (default `0.1`)
  giving the share of each grouped bar's slot left empty between neighboring
  bars of the same label. It applies only to `"bar"` charts with a `"grouped"`
  series layout. Out-of-range values MUST be clamped.
- `pluginConfig.yAxisMin` and `pluginConfig.yAxisMax` are optional numbers that
  fix the lower and upper bounds of the value axis. For `"bar"`, `"line"`,
  `"scatter"`, and `"bubble"` charts this is the y axis. For `"radar"` and
  `"polarArea"` charts it is the radial scale, measured from the center
  outward. `"pie"` and `"doughnut"` charts have no value axis and MUST ignore
  them.
- `pluginConfig.xAxisMin` and `pluginConfig.xAxisMax` are optional numbers that
  fix the lower and upper bounds of the x axis. They apply only to `"scatter"`
  and `"bubble"` charts, whose x values are numeric; other chart types MUST
  ignore them.
- An omitted axis bound MUST be fitted to the data. Either bound of a pair MAY
  be given without the other. When both bounds of a pair are given and the
  minimum is not less than the maximum, renderers MUST ignore both bounds of
  that pair. Data outside the bounds SHOULD be clipped to the plot area.
- The plugin text body MUST be interpreted as CSV with the first row as column
  headers.
- Graph renderers MUST use existing shared theme color variables for chart text,
  grid lines, outlines, and series colors. The graph plugin MUST NOT define
  graph-specific document theme color variables.
- For `"bar"`, `"line"`, and `"radar"` charts, the first CSV column is labels
  and all following columns are numeric datasets.
- For `"pie"`, `"doughnut"`, and `"polarArea"` charts, the first CSV column is
  labels and the first numeric data column is used.
- `"scatter"` charts use numeric `x` and `y` columns. `"bubble"` charts use
  numeric `x`, `y`, and `r` columns.
- Invalid CSV or non-numeric chart values SHOULD render an inline plugin error
  while preserving the original plugin text body.

### 7.10 Diagram plugin contract

The built-in diagram plugin is `hvy.diagram`. Diagram source lives in the
plugin text body as Mermaid text. `pluginConfig.syntax` is optional and defaults
to `"mermaid"`.

Declaration example:

```yaml
plugins:
  - id: hvy.diagram
```

Block example:

```markdown
<!--hvy:plugin {"plugin":"hvy.diagram","pluginConfig":{"syntax":"mermaid"}}-->
flowchart TD
  start[Start] --> review{Review}
  review -->|Approved| ship[Ship]
  review -->|Needs work| edit[Edit]
  edit --> review
```

Plugin-specific rules:
- The plugin text body MUST be interpreted as Mermaid source.
- `pluginConfig.syntax` MAY be omitted. When present, clients MUST treat
  `"mermaid"` as Mermaid source. Other syntax values are reserved.
- Invalid Mermaid source SHOULD render an inline plugin error while preserving
  the original plugin text body.
- Renderers MUST sanitize the generated SVG/HTML before inserting it into the
  document.

### 7.11 QR code plugin contract

The built-in QR code plugin is `hvy.qr-code`. The encoded QR payload lives in
the plugin text body. QR caption and visual style live in `pluginConfig`.
Rendered size and alignment SHOULD use the standard block `css` field, matching
image component sizing conventions.

Declaration example:

```yaml
plugins:
  - id: hvy.qr-code
```

Block example:

```markdown
<!--hvy:plugin {"plugin":"hvy.qr-code","pluginConfig":{"caption":{"text":"Scan code","schema":{"kind":"text","component":"text","align":"center"}},"foregroundColor":"#111827","backgroundColor":"#ffffff","dotsType":"square","cornersSquareType":"square","cornersDotType":"square"}}-->
https://example.invalid/qr-code
```

Plugin-specific rules:
- The plugin text body MUST be interpreted as the QR code payload string.
- `pluginConfig.caption` is an optional text caption payload rendered below the QR code. It has the same shape and centered default as image `caption`.
- Renderers SHOULD use the highest QR error correction level that can encode the
  current payload, trying `"H"`, then `"Q"`, then `"M"`, then `"L"`.
- `pluginConfig.foregroundColor` and `pluginConfig.backgroundColor` are
  optional `#rrggbb` color strings.
- `pluginConfig.dotsType` is optional and defaults to `"square"`. Supported
  values are `"square"`, `"dots"`, `"rounded"`, `"classy"`,
  `"classy-rounded"`, and `"extra-rounded"`.
- `pluginConfig.cornersSquareType` is optional and defaults to
  `"square"`. Supported values are `"square"`, `"dot"`,
  `"extra-rounded"`, `"dots"`, `"rounded"`, `"classy"`, and
  `"classy-rounded"`.
- `pluginConfig.cornersDotType` is optional and defaults to `"square"`. Supported
  values are `"square"`, `"dot"`, `"dots"`, `"rounded"`, `"classy"`,
  `"classy-rounded"`, and `"extra-rounded"`.
- PHVY/PDF export renderers SHOULD resolve QR code plugin blocks to ordinary
  `image` blocks backed by SVG image attachments. The authored plugin block
  MUST remain unchanged.

### 7.12 Video plugin contract

The built-in video plugin is `hvy.video`. It embeds a remote video by URL. Video
bytes are not stored as HVY tail attachments.

```markdown
---
hvy_version: 1.0
plugins:
  - id: hvy.video
---

<!--hvy:plugin {"plugin":"hvy.video","pluginConfig":{"url":"https://www.youtube.com/watch?v=iuPWDMY0Li4","title":"Example video"}}-->
```

Normative configuration:
- `pluginConfig.url`: REQUIRED HTTPS URL for a supported provider video. Clients
  MUST normalize accepted URLs to a canonical provider page URL with
  behavior-changing query parameters removed.
- `pluginConfig.title`: optional accessible title for the embedded iframe.

Supported providers for version 0.1 are YouTube, Vimeo, and Wistia. Clients MUST
reject unsupported providers, non-HTTPS URLs, and provider URLs that do not
identify a single video. Clients MUST construct the iframe/embed URL from the
normalized provider/id and HVY configuration, not from arbitrary URL query
parameters. Video embeds MUST NOT autoplay, and clients MUST NOT honor URL
parameters that would enable autoplay or otherwise override plugin
configuration. When remote network access is disabled by host policy, clients
SHOULD preserve the plugin block and render an inline placeholder instead of
loading the iframe. Clients MAY also render an external-open placeholder when a
provider is known not to support playback in the current embedded browser
runtime, such as a desktop webview.

### 7.13 Canvas plugin contract

The built-in canvas plugin is `hvy.canvas`. It renders a responsive drawing
surface that can be pre-drawn in an editor and, when explicitly enabled, drawn
on in a viewer.

```markdown
---
hvy_version: 1.0
plugins:
  - id: hvy.canvas
---

<!--hvy:plugin {"id":"sketch","plugin":"hvy.canvas","pluginConfig":{"width":800,"height":450,"viewerDrawing":false,"strokeWidth":4,"drawing":"canvas-sketch"}}-->
Sketching surface. Vector artwork is stored in the HVY tail attachment.
```

An example drawing attachment payload with a box, a curved arrow, and a label:

```json
{
  "version": 2,
  "layers": [
    {
      "id": "layer-1",
      "name": "Layer 1",
      "visible": true,
      "locked": false,
      "items": [
        { "kind": "shape", "id": "shape-a", "shape": "rect", "from": { "x": 80, "y": 140 }, "to": { "x": 280, "y": 260 }, "color": "#1f2937", "width": 4 },
        { "kind": "shape", "id": "shape-b", "shape": "line", "from": { "x": 280, "y": 200 }, "to": { "x": 520, "y": 200 }, "control": { "x": 400, "y": 40 }, "color": "#1f2937", "width": 4, "endHead": "arrow" },
        { "kind": "text", "id": "text-a", "text": "Placeholder", "at": { "x": 180, "y": 200 }, "size": 24, "color": "#1f2937", "font": "sans-serif" }
      ]
    }
  ]
}
```

Normative configuration and data:

- `pluginConfig.width` and `pluginConfig.height` are optional positive integer
  logical dimensions of the drawing area. Clients SHOULD default to `800` by
  `450`. One logical unit is one CSS pixel when the drawing is shown at 100%,
  so stroke widths and font sizes read like document pixels at that scale.
  Clients MAY show the drawing scaled (for example fitted to the document
  width) or let authors zoom and pan it.
- `pluginConfig.gridSize` is an optional non-negative number: the spacing, in
  logical units, of a grid authoring clients MAY draw behind the drawing while
  editing. `0` means no grid. It is not part of the drawing or its export.
- `pluginConfig.viewerDrawing` is an optional boolean that defaults to `false`.
  When false, viewer surfaces MUST NOT modify the authored drawing through
  pointer interaction. Editor surfaces MAY always pre-draw. In `.phvy`
  documents, clients MUST treat `viewerDrawing` as `false` regardless of the
  stored value, and authoring clients SHOULD show the setting as fixed.
- `pluginConfig.strokeColor` is an optional CSS color. When absent, clients
  SHOULD derive the brush color from the shared document text theme role.
- `pluginConfig.strokeWidth` is an optional positive number in logical canvas
  units and SHOULD default to `4`.
- `pluginConfig.drawing` is a string naming the canvas's drawing, unique among
  the canvases in the document. Drawing data MUST be stored in the tail
  attachment named `canvas:<drawing>` with media type
  `application/vnd.hvy.canvas+json`; it does not depend on the component's
  `id`, so renaming the component keeps its drawing. Authoring clients SHOULD
  generate a name when inserting a canvas. A canvas without `drawing` has an
  empty drawing; a client storing drawing data for it MUST first assign a
  unique name in `pluginConfig.drawing`.
- The plugin text body SHOULD contain only a concise human/AI-facing
  description.
- The attachment payload MUST be interpreted as a JSON object with `version:
  2` and a `layers` array, ordered bottom to top. Each layer has a unique
  string `id`, a `name`, a `visible` boolean, a `locked` boolean, and an
  `items` array replayed in order. Clients MUST NOT render items of layers
  whose `visible` is `false`, including in exported images, and MUST NOT
  modify a locked layer through pointer interaction. A payload with no valid
  layers is equivalent to one empty, visible, unlocked layer.
- A layer MAY have a `filter` object applied to the layer's rendered pixels
  (after its items are drawn, before it is composited): if `invert` is `true`,
  color channels are inverted; then, if `multiply` (`{r, g, b, a}` with `r`,
  `g`, `b` from 0 to 255 and `a` from 0 to 1) is present, each color channel
  is multiplied by its value / 255 and the layer's alpha by `a`. Filters apply
  in exported images too.
- Each item has a `kind`:
  - `brush`: an optional `id` string, `points` (one or more `{x, y}` logical
    coordinates), `color`, positive `width`, and optional `dash`. Drawn as a
    path with round caps and joins; a single point is a dot.
  - `fill`: `color` and optional `cutouts`, an array of `{width, points}`
    objects with a positive `width` and one or more `{x, y}` points. A fill
    covers the whole canvas; each cutout removes that fill's paint within
    `width / 2` of its polyline, with round caps and joins, and does not
    affect any other item.
  - `shape`: a unique string `id`, `shape` (`rect`, `ellipse`, or `line`),
    `from` and `to` points, `color`, positive `width`, and optional `dash`.
    `rect` and `ellipse` are outlined within the box spanned by `from` and
    `to`. A `line` runs from `from` to `to`; an optional `control` point makes
    it a quadratic curve. A `line` MAY set `startHead` and/or `endHead` to mark
    that end: `arrow` draws an open chevron arrowhead oriented along the
    line's direction at that end; `round` draws a filled dot centered on the
    end point. End markers are drawn solid regardless of `dash`; an absent
    value is a plain end.
    A `rect` or `ellipse` MAY set `rotation`, in degrees clockwise around
    the center of its box; it is ignored on a `line`.
  - `text`: a unique string `id`, non-empty `text` (lines separated by
    `\n`), `at` (the block's anchor), positive font `size` in
    logical units, `color`, and `font` (a CSS font family). An optional
    `sizes` array of `{start, end, size}` objects gives characters
    `[start, end)` of `text` (UTF-16 offsets) their own positive font `size`;
    ranges are sorted, MUST NOT overlap, and override the item `size`. Each
    line is as tall as its largest size times the line height, its pieces share
    one baseline, and the block is centered vertically on `at`. An optional
    `align` of `left`, `center` (the default), or `right` lines up each line's
    left end, center, or right end on `at`, so `at` is the middle of the
    block's left edge, its center, or the middle of its right edge. An
    optional `rotation` turns the block, in degrees clockwise around `at`.
- `dash` is `solid` (the default), `dashed`, or `dotted`.
- `rotation` is a finite number of degrees; absent means `0`. Clients SHOULD
  write it within `(-180, 180]` and omit it when it is `0`. Hit testing,
  erasing, and outline geometry of a rotated item use its rotated shape.
- Item `id` values identify items for selection and editing and MUST be unique
  within the drawing.
- Clients MUST preserve valid drawing data across responsive resizing and MUST
  ignore unknown item kinds.
- Erasing is not stored as its own item and only affects one layer. An eraser
  with logical width `w` sweeping a path MUST remove the portion of each
  `brush` item whose centerline lies within `w / 2` plus that item's own half
  width of the sweep, replacing it with its remaining runs as separate `brush`
  items in the same position. Items reduced to nothing are removed. When a
  `brush` item with an `id` splits, clients SHOULD keep that `id` on one piece
  and give the others new unique ids. A `shape`
  the sweep touches is first replaced by `brush` items tracing its outline (or
  line) and arrowheads with its `color`, `width`, and `dash`, which are then
  cut the same way. A `text` item whose (rotated) block the sweep touches is removed.
  Each `fill` item instead gains the eraser path as a cutout of width `w`;
  clients MAY extend the fill's last cutout when the eraser path continues
  from its final point with the same width.
- The plugin surface SHOULD expose a script API for retrieving and replacing
  drawing data, adding items, erasing along a path, clearing, undoing,
  redrawing, and exporting the rendered bitmap. Script-driven mutations MUST update the drawing attachment.
- Clients SHOULD emit lifecycle/change/render notifications so other installed
  scripts can discover the surface and draw non-persistent overlays. Document
  content itself MUST NOT be executed as script.
- PHVY/PDF export renderers SHOULD resolve canvas plugin blocks to ordinary
  `image` blocks backed by a rasterized PNG image attachment of the replayed
  drawing at the configured aspect ratio, carrying over the block `css`. An
  empty or missing drawing SHOULD export as a blank image of the configured
  size. Script overlays are not part of the exported image. The authored plugin
  block and drawing attachment MUST remain unchanged.

### 7.14 Sandboxed scripting plugin contract

The built-in sandboxed scripting plugin is `hvy.scripting`. The plugin text body
is the script source, and `pluginConfig.version` declares its requested
scripting API version (see section 7.5).

```markdown
<!--hvy:plugin {"id":"example-viewer-script","plugin":"hvy.scripting","pluginConfig":{"version":"0.2"}}-->
print("runs while the document is viewed")

<!--hvy:plugin {"id":"example-editor-script","editorOnly":true,"plugin":"hvy.scripting","pluginConfig":{"version":"0.2"}}-->
print("runs while the document is edited")
```

A scripting block has one of two roles, selected by the block's `editorOnly`
flag. The role decides which document views execute it:

- **Viewer scripts** (`editorOnly` absent or false) are the document's
  execution mode. They make the document behave as a finished document, for
  example by computing derived content on load or reacting to database changes.
  Clients MUST execute viewer scripts in viewing surfaces: the `viewer` view and
  document AI mode. They MUST NOT execute them in the editor.
- **Editor scripts** (`editorOnly: true`) assist with building the document,
  for example by guiding a user who is filling in a starting template. Clients
  MUST execute editor scripts in editing surfaces: the editor and document AI
  mode. They MUST NOT execute them in the `viewer` view.

Document AI mode is both a viewing and an editing surface. It shows the
document as viewed while allowing corrections, so it executes both roles.

In whichever views run a script, clients SHOULD run it when the document loads,
when the view is entered, and after document changes. Clients SHOULD coalesce
repeated runs for an unchanged document, view, and database revision.

Every sandboxed script run receives a `run_context` global describing that run.
`run_context.invoke_reason` is a string naming what prompted a scripting block
to run, so the script can return early when the run does not affect it:

- `load`: the document was just loaded.
- `edit`: a user edited the document.
- `ai-edit`: an AI edit changed the document.
- `script-edit`: a script changed the document.
- `unknown`: the client did not attribute the run, including when a view is
  entered.

Clients MAY report additional values. Because the first run in a view is not
guaranteed to report `load`, a script SHOULD return early only for specific
reasons it can skip, not for every reason other than `load`. In form and button
scripts, `run_context.invoke_reason` is `None`.

### 7.15 Power scripting plugin contract

The built-in power scripting plugin is `hvy.power-scripting`. It contains
unrestricted JavaScript for interactive, performance-sensitive behavior that
cannot be expressed by the sandboxed `hvy.scripting` runtime.

```markdown
<!--hvy:plugin {"id":"trusted-program","plugin":"hvy.power-scripting","pluginConfig":{"version":"0.1"}}-->
const canvas = await doc.canvas.wait("drawing");
doc.animation.start((_time, _delta) => canvas.redraw());
```

Power scripts have a deliberately different trust and lifecycle model:

- A power script MUST execute only in the document `viewer` view. It MUST NOT
  execute in editor or AI views.
- A client MUST default to requiring explicit viewer authorization before
  executing a power script. The authorization UI MUST warn that the script is
  unrestricted JavaScript with page, browser API, and document-data access.
- The viewer MUST be able to hide the power-script prompt without executing the
  script.
- An embedding host MAY mark the mounted document trusted and enable power
  scripts programmatically, or disable/hide them without offering execution.
  Trust is host/session state and MUST NOT be inferred from document metadata.
- The plugin text body is JavaScript source and `pluginConfig.version` declares
  its requested power-scripting API version.
- The script receives `doc`, which includes the core scripting document APIs
  and MAY include installed plugin APIs. The reference canvas integration
  provides `doc.canvas.get(id)` and asynchronous `doc.canvas.wait(id)`.
- The runtime SHOULD provide managed animation, event-listener, and cleanup
  helpers. It MUST run registered cleanup callbacks and stop managed animation
  frames when the block reruns, unmounts, or leaves Viewer mode.
- The runtime SHOULD provide document-surface dialog helpers for alerts,
  confirmations, and text prompts. These dialogs SHOULD render inside the
  mounted/emulated HVY surface and MUST NOT require support for blocking browser
  `alert`, `confirm`, or `prompt` dialogs.
- A power script that uses the document database MAY keep `doc.db` available
  for the lifetime of the mounted program. Every read and write MUST act on the
  current attached database with the same persistence behavior as `doc.db` in
  basic scripting, so event listeners, animation frames, and other callbacks
  never operate on a copy taken when the program started.
- Power scripts MAY request that the current document be saved after a
  meaningful mutation. Embedded hosts SHOULD be able to handle the request with
  their own persistence callback and serialize the current document, including
  tail attachments. The request itself MUST NOT prompt or download. A client
  MAY provide a generic save callback that persists immediately when it has a
  writable destination and asks the viewer before falling back to a download.

Because power scripts are unrestricted, the sandbox guarantees of
`hvy.scripting` do not apply. Merely opening or editing a document MUST NOT be
treated as authorization to run them.

Clients MAY persist a viewer's acceptance outside the document. Persisted
acceptance SHOULD be keyed to a collision-resistant digest of the ordered
identities and source of all power scripts so that adding, removing, renaming,
reordering, or editing trusted code requires a new approval.

### 7.16 3D model plugin contract

The built-in 3D model plugin is `hvy.model-3d`. It renders an interactive 3D
model whose bytes are stored as an HVY tail attachment, so documents containing
a 3D model remain self-contained and render offline.

```markdown
---
hvy_version: 1.0
plugins:
  - id: hvy.model-3d
---

<!--hvy:plugin {"id":"bracket","plugin":"hvy.model-3d","pluginConfig":{"modelFile":"bracket.stl","mediaType":"model/stl","title":"Mounting bracket","height":360,"showGrid":true,"autoRotate":false,"wireframe":false,"allowDownload":true}}-->
3D model. Geometry is stored in the HVY tail attachment.
```

Normative configuration and data:

- `pluginConfig.modelFile` is a REQUIRED string naming the attached model file.
  The bytes MUST be stored in the tail attachment with `id`
  `model-3d:<modelFile>` (see §7.6). When `modelFile` is absent, names an
  unsupported extension, or has no matching attachment, clients MUST NOT render
  a model and SHOULD surface the missing or unsupported file to authors.
- `pluginConfig.mediaType` is an optional advisory media type recorded for the
  attachment. Model media types are weakly standardized, so the `modelFile`
  extension is authoritative for format selection.
- `pluginConfig.title` is an optional accessible name for the viewer surface.
- `pluginConfig.height` is an optional positive integer viewer height in CSS
  pixels. Clients SHOULD default to `360` and SHOULD clamp to `160`-`1200`.
- `pluginConfig.showGrid`, `pluginConfig.autoRotate`, and
  `pluginConfig.wireframe` are optional booleans defaulting to `true`, `false`,
  and `false`. Grid and background colors MUST be derived from the active
  document theme roles rather than stored in plugin configuration.
- `pluginConfig.allowDownload` is an optional boolean defaulting to `true`.
  When true, clients SHOULD offer a control that saves the attached model bytes
  under `modelFile`.
- The plugin text body SHOULD contain only a concise human/AI-facing
  description. Model geometry MUST NOT be authored as plugin text.

Format support for version 0.1 is the set of formats parseable without a
WebAssembly decoder: `.glb`, `.gltf`, `.obj`, `.stl`, `.ply`, `.fbx`, `.dae`,
`.3mf`, `.amf`, `.vtk`, `.vtp`, `.pcd`, and `.xyz`. Clients MUST report an
error rather than render partial geometry for formats they cannot fully parse,
including Draco-compressed glTF and KTX2-textured glTF.

Model files are untrusted content under §8. Clients MUST NOT fetch, resolve, or
traverse external resource URLs referenced by a model, including relative
texture and buffer paths, because doing so would let an attached file drive
outbound requests from the reader. Clients MUST instead render the model
without those resources and SHOULD report how many were withheld.

Textures carried inside the model file MUST still render. This covers `data:`
URIs and images packed into a glTF/GLB buffer view. A client that hands such an
image to its loader through an in-memory handle, such as an object URL it
created itself, MUST treat that handle as inline rather than external; refusing
it would silently strip textures from self-contained `.glb` files. Such handles
cannot reach the network, so permitting them does not weaken the rule above.
Formats whose textures live in sidecar files, including `.obj` with a companion
`.mtl` and `.dae` referencing external images, therefore render untextured.

Clients SHOULD enforce an upper bound on accepted model bytes
because model parsing is computationally unbounded, and SHOULD release GPU
resources when the component is removed.

## 8. Security & Runtime Constraints

Client assumptions from product requirements:
- Offline-first by default.
- Network access is disabled unless user explicitly enables it.
- No script execution except installed plugins.

Normative behavior:
- Renderers MUST NOT execute JavaScript from document content.
- Renderers MUST escape raw HTML in Markdown content. Rich visual structures SHOULD be represented with HVY components and metadata rather than inline HTML.
- Remote resource fetches MUST be gated behind user network permission.
- Plugin installation MUST show `id` and `source` before trust is granted.
- Clients MUST treat tail payload bytes as untrusted input and only hand them to the declared plugin after normal trust checks.
- Renderers MUST sanitize document-supplied CSS (inline `css` fields, fenced `~~~css` blocks, `hvy:css` directives, `theme.colors` values, `component_defaults.*.css`, `section_defaults.css`, `text_line_styles.*.css`, `heading_styles.*.css`, and section/block `css`) so it cannot trigger network fetches unless the user has explicitly enabled external CSS resources. Specifically, renderers MUST drop or neutralize `url(...)`, `image-set(...)`, `src(...)`, `src:` declarations, and the at-rules `@import`, `@font-face`, `@namespace`, and `@property`. Sanitization MUST decode CSS character escapes (e.g. `u\72l(...)` and `\55RL(...)`) before pattern matching so obfuscated forms are also blocked.

## 9. Parsing Rules (Normative)

1. Read the file as bytes.
2. If the byte stream contains one or more consecutive `hvy:tail` directives immediately followed by `--HVY-TAIL--`, split the file into text bytes before the directives and opaque tail bytes after the sentinel. Each tail directive's `length` field controls how many bytes belong to that attachment, in declaration order. Otherwise treat the whole file as text bytes.
3. Decode the text bytes as UTF-8 text.
4. Parse YAML front matter if present at file start.
5. Parse Markdown into block structure. `<!--hvy: {...}-->` directives define sections at the document root. An optional `#!` line immediately following sets the section title; it is consumed and not rendered. Standard ATX headings are plain content.
6. Attach `<!--hvy:doc ...-->`, `<!--hvy:css ...-->`, block component directives such as `<!--hvy:text ...-->`, legacy `<!--hvy:block ...-->`, and `<!--hvy:expandable...-->` directives per placement rules.
7. Extract CSS fenced blocks (language `css`) and optional preceding `hvy:css` metadata.
8. Build the flat section list and the nested component trees within each section.
9. Validate template rules when extension is `.thvy`: require `hvy_version`.

## 10. Validation

Document is valid HVY if:
- It is parseable Markdown text.
- Any `hvy:*` JSON directive is syntactically valid JSON.
- If `hvy:tail` directives are present, they form a consecutive block immediately preceding `--HVY-TAIL--`, and only appear in `.hvy`, `.thvy`, or `.phvy`.

Additional validity for `.thvy`:
- If `schema` is present, it is valid against the supported subset.

Additional validity for `.phvy`:
- All rendered component base types MUST be PDF-compatible: `text`, `container`, `grid`, `image`, or static `table`.
- Sections MUST NOT use `location: sidebar`.

## 11. Recommended MIME and Media Types

Proposed (experimental):
- `text/hvy` for `.hvy`
- `text/thvy` for `.thvy`
- `text/phvy` for `.phvy`

## 12. Future Work

- Canonical schema dialect identifier.
- Plugin package signature standard.
- Deterministic section ID generation profile.
- Static export profile for archive-safe rendering.
