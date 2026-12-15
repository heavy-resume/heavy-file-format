import './css-editor.css';

import { closeIcon, settingsIcon } from '../../../icons';
import { escapeAttr, escapeHtml } from '../../../utils';
import {
  clearCssVisualCategory,
  getCssVisualCategoryCounts,
  parseCssVisualState,
  resolveHexColorForPicker,
  updateCssVisualProperty,
  type CssVisualCategory,
  type CssVisualProperty,
  type CssVisualState,
} from './css-editor-model';
import { renderSpacingBoxModel } from './spacing-box-model';

export type CssVisualEditorContext = 'default' | 'grid' | 'grid-cell';

export interface CssFieldWithVisualEditorOptions {
  label: string;
  value: string;
  textareaId?: string;
  textareaRows?: number;
  textareaPlaceholder?: string;
  textareaAttributes?: Record<string, string>;
  ariaLabelPrefix?: string;
  context?: CssVisualEditorContext;
}

interface PresetOption {
  label: string;
  value: string;
  swatch?: string;
}

const CATEGORIES: ReadonlyArray<{ id: CssVisualCategory; label: string }> = [
  { id: 'spacing', label: 'Spacing' },
  { id: 'layout', label: 'Layout' },
  { id: 'colors', label: 'Colors' },
  { id: 'border', label: 'Border' },
  { id: 'typography', label: 'Type' },
];

const VERTICAL_ALIGN_PRESETS: readonly PresetOption[] = [
  { label: 'Top', value: 'start' },
  { label: 'Middle', value: 'center' },
  { label: 'Bottom', value: 'end' },
  { label: 'Stretch', value: 'stretch' },
];

const HORIZONTAL_ALIGN_PRESETS: readonly PresetOption[] = [
  { label: 'Left', value: 'start' },
  { label: 'Center', value: 'center' },
  { label: 'Right', value: 'end' },
  { label: 'Stretch', value: 'stretch' },
];

const GAP_PRESETS: readonly PresetOption[] = [
  { label: 'None', value: '0' },
  { label: 'Tight', value: '0.4rem' },
  { label: 'Normal', value: '0.75rem' },
  { label: 'Roomy', value: '1.25rem' },
];

const DISPLAY_PRESETS: readonly PresetOption[] = [
  { label: 'Block', value: 'block' },
  { label: 'Flex', value: 'flex' },
  { label: 'Grid', value: 'grid' },
  { label: 'Inline', value: 'inline-block' },
  { label: 'None', value: 'none' },
];

const TEXT_ALIGN_PRESETS: readonly PresetOption[] = [
  { label: 'Left', value: 'left' },
  { label: 'Center', value: 'center' },
  { label: 'Right', value: 'right' },
  { label: 'Justify', value: 'justify' },
];

const BACKGROUND_TOKEN_PRESETS: readonly PresetOption[] = [
  { label: 'Surface', value: 'var(--hvy-surface)', swatch: 'var(--hvy-surface)' },
  { label: 'Surface Alt', value: 'var(--hvy-surface-alt)', swatch: 'var(--hvy-surface-alt)' },
  { label: 'Tint', value: 'var(--hvy-surface-tint)', swatch: 'var(--hvy-surface-tint)' },
  { label: 'Highlight', value: 'var(--hvy-highlight-1)', swatch: 'var(--hvy-highlight-1)' },
  { label: 'Clear', value: 'transparent', swatch: 'transparent' },
];

const TEXT_COLOR_TOKEN_PRESETS: readonly PresetOption[] = [
  { label: 'Text', value: 'var(--hvy-text)', swatch: 'var(--hvy-text)' },
  { label: 'Muted', value: 'var(--hvy-text-muted)', swatch: 'var(--hvy-text-muted)' },
  { label: 'Accent', value: 'var(--hvy-accent-1)', swatch: 'var(--hvy-accent-1)' },
  { label: 'On Accent', value: 'var(--hvy-accent-1-text)', swatch: 'var(--hvy-accent-1-text)' },
];

const OPACITY_PRESETS: readonly PresetOption[] = [
  { label: '100%', value: '1' },
  { label: '85%', value: '0.85' },
  { label: '60%', value: '0.6' },
  { label: '35%', value: '0.35' },
];

const BORDER_STYLE_PRESETS: readonly PresetOption[] = [
  { label: 'Solid', value: 'solid' },
  { label: 'Dashed', value: 'dashed' },
  { label: 'Dotted', value: 'dotted' },
  { label: 'None', value: 'none' },
];

const BORDER_COLOR_TOKEN_PRESETS: readonly PresetOption[] = [
  { label: 'Border', value: 'var(--hvy-border)', swatch: 'var(--hvy-border)' },
  { label: 'Strong', value: 'var(--hvy-border-alt)', swatch: 'var(--hvy-border-alt)' },
  { label: 'Accent', value: 'var(--hvy-accent-1)', swatch: 'var(--hvy-accent-1)' },
];

const SHADOW_PRESETS: readonly PresetOption[] = [
  { label: 'None', value: 'none' },
  { label: 'Subtle', value: '0 2px 8px var(--hvy-shadow)' },
  { label: 'Medium', value: '0 6px 18px var(--hvy-shadow-md)' },
  { label: 'Large', value: '0 12px 28px var(--hvy-shadow-lg)' },
];

const BORDER_WIDTH_PRESETS: readonly PresetOption[] = [
  { label: 'Thin', value: '1px' },
  { label: 'Medium', value: '2px' },
  { label: 'Thick', value: '4px' },
];

const BORDER_RADIUS_PRESETS: readonly PresetOption[] = [
  { label: 'Sharp', value: '0' },
  { label: 'Soft', value: '6px' },
  { label: 'Rounded', value: '12px' },
  { label: 'Pill', value: '999px' },
];

const FONT_SIZE_PRESETS: readonly PresetOption[] = [
  { label: 'Small', value: '0.85rem' },
  { label: 'Normal', value: '1rem' },
  { label: 'Large', value: '1.15rem' },
  { label: 'XL', value: '1.35rem' },
];

const LINE_HEIGHT_PRESETS: readonly PresetOption[] = [
  { label: 'Tight', value: '1.25' },
  { label: 'Normal', value: '1.5' },
  { label: 'Relaxed', value: '1.75' },
];

const FONT_WEIGHT_PRESETS: readonly PresetOption[] = [
  { label: 'Normal', value: '400' },
  { label: 'Medium', value: '500' },
  { label: 'Semibold', value: '600' },
  { label: 'Bold', value: '700' },
];

interface ActiveCssVisualModal {
  modal: HTMLElement;
  placeholder: HTMLElement;
  returnFocus: HTMLElement | null;
}

const boundRoots = new WeakSet<HTMLElement>();
const activeModals = new WeakMap<HTMLElement, ActiveCssVisualModal>();

export function renderCssFieldWithVisualEditor(options: CssFieldWithVisualEditorOptions): string {
  const visualState = parseCssVisualState(options.value);
  const counts = getCssVisualCategoryCounts(visualState);
  const textareaAttrs = [
    options.textareaId ? `id="${escapeAttr(options.textareaId)}"` : '',
    options.textareaRows ? `rows="${String(options.textareaRows)}"` : '',
    options.textareaPlaceholder ? `placeholder="${escapeAttr(options.textareaPlaceholder)}"` : '',
    ...Object.entries(options.textareaAttributes ?? {}).map(([name, val]) => `${name}="${escapeAttr(val)}"`),
    'spellcheck="false"',
    'data-css-editor-textarea="true"',
  ].filter(Boolean).join(' ');

  const prefix = options.ariaLabelPrefix?.trim() || 'CSS';
  const labelFor = options.textareaId ? ` for="${escapeAttr(options.textareaId)}"` : '';
  const context: CssVisualEditorContext = options.context ?? 'default';
  const defaultCategory: CssVisualCategory = context === 'grid-cell' ? 'layout' : 'spacing';
  const hasAdvancedLayoutValues = Boolean(
    visualState.display || visualState.width || visualState['max-width'] || visualState['min-height']
  );

  return `<div class="hvy-css-field" data-hvy-css-editor="true" data-active-category="${defaultCategory}" data-css-editor-title="${escapeAttr(`${prefix} CSS`)}">
    <div class="hvy-css-field-head">
      <label class="hvy-css-field-label"${labelFor}>${escapeHtml(options.label)}</label>
    </div>
    <div class="hvy-css-field-textarea-wrap">
      <textarea class="hvy-css-field-textarea" ${textareaAttrs}>${escapeHtml(options.value)}</textarea>
      <button
        type="button"
        class="ghost hvy-css-editor-trigger"
        data-css-editor-action="toggle"
        aria-expanded="false"
        aria-label="Edit ${escapeAttr(prefix)} CSS properties"
        title="Visual CSS editor"
      >${settingsIcon()}<span>Edit</span></button>
    </div>
    <div class="hvy-css-visual-editor" data-css-editor-panel="true" hidden>
      <div class="hvy-css-visual-editor-head">
        <div class="hvy-css-visual-editor-tabs" role="tablist" aria-label="${escapeAttr(`${prefix} CSS property categories`)}">
          ${CATEGORIES.map((category) => {
            const isDefault = category.id === defaultCategory;
            return `
            <button
              type="button"
              role="tab"
              class="hvy-css-visual-tab${isDefault ? ' is-active' : ''}${counts[category.id] > 0 ? ' has-values' : ''}"
              data-css-editor-action="tab"
              data-css-editor-category="${category.id}"
              aria-selected="${isDefault ? 'true' : 'false'}"
            >
              <span>${category.label}</span>
              <span class="hvy-css-visual-tab-dot" aria-hidden="true"></span>
            </button>
          `;
          }).join('')}
        </div>
        <div class="hvy-css-visual-editor-head-actions">
          <button
            type="button"
            class="ghost hvy-css-visual-clear-btn"
            data-css-editor-action="clear-category"
            title="Clear properties in this tab"
          >Clear</button>
          <button
            type="button"
            class="ghost hvy-css-visual-close-btn"
            data-css-editor-action="close"
            aria-label="Close visual CSS editor"
            title="Close"
          >${closeIcon()}</button>
        </div>
      </div>
      <div class="hvy-css-visual-editor-body">
        <div class="hvy-css-visual-pane" data-css-editor-pane="spacing"${defaultCategory === 'spacing' ? '' : ' hidden'}>
          ${renderSpacingBoxModel({
            ariaLabel: `${prefix} box model spacing`,
            values: visualState,
            inputAttributes: (property) => ({
              'data-css-editor-prop': property,
            }),
          })}
        </div>
        <div class="hvy-css-visual-pane" data-css-editor-pane="layout"${defaultCategory === 'layout' ? '' : ' hidden'}>
          ${context === 'grid-cell'
            ? `${renderPresetRow('Vertical Position', 'align-self', VERTICAL_ALIGN_PRESETS, visualState['align-self'])}
               ${renderPresetRow('Horizontal Position', 'justify-self', HORIZONTAL_ALIGN_PRESETS, visualState['justify-self'])}`
            : renderPresetRow(context === 'grid' ? 'Row Vertical Align' : 'Vertical Align', 'align-items', VERTICAL_ALIGN_PRESETS, visualState['align-items'])
          }
          ${renderPresetRow('Text Alignment', 'text-align', TEXT_ALIGN_PRESETS, visualState['text-align'])}
          ${context === 'grid'
            ? `<div class="hvy-css-control-grid">
                ${renderInputWithPresets('Vertical Gap', 'row-gap', visualState['row-gap'], '0.5rem', GAP_PRESETS)}
                ${renderInputWithPresets('Horizontal Gap', 'column-gap', visualState['column-gap'], '0.9rem', GAP_PRESETS)}
              </div>`
            : context === 'grid-cell'
              ? ''
              : renderInputWithPresets('Space Between Items', 'gap', visualState.gap, '0.75rem', GAP_PRESETS)
          }
          <details class="hvy-css-advanced-group"${hasAdvancedLayoutValues ? ' open' : ''}>
            <summary>Advanced sizing &amp; display</summary>
            <div class="hvy-css-advanced-group-body">
              ${renderPresetRow('Display', 'display', DISPLAY_PRESETS, visualState.display)}
              <div class="hvy-css-control-grid">
                ${renderTextControl('Width', 'width', visualState.width, '100%')}
                ${renderTextControl('Max Width', 'max-width', visualState['max-width'], '42rem')}
                ${renderTextControl('Min Height', 'min-height', visualState['min-height'], 'auto')}
                ${context === 'grid-cell' ? renderTextControl('Gap', 'gap', visualState.gap, '0.75rem') : ''}
              </div>
            </div>
          </details>
        </div>
        <div class="hvy-css-visual-pane" data-css-editor-pane="colors" hidden>
          ${renderColorControl('Background', 'background-color', visualState['background-color'], 'var(--hvy-surface-alt)', BACKGROUND_TOKEN_PRESETS)}
          ${renderColorControl('Text Color', 'color', visualState.color, 'var(--hvy-text)', TEXT_COLOR_TOKEN_PRESETS)}
          ${renderInputWithPresets('Opacity', 'opacity', visualState.opacity, '1', OPACITY_PRESETS)}
        </div>
        <div class="hvy-css-visual-pane" data-css-editor-pane="border" hidden>
          ${renderPresetRow('Border Style', 'border-style', BORDER_STYLE_PRESETS, visualState['border-style'])}
          ${renderInputWithPresets('Thickness', 'border-width', visualState['border-width'], '1px', BORDER_WIDTH_PRESETS)}
          ${renderInputWithPresets('Corner Rounding', 'border-radius', visualState['border-radius'], '8px', BORDER_RADIUS_PRESETS)}
          ${renderColorControl('Border Color', 'border-color', visualState['border-color'], 'var(--hvy-border)', BORDER_COLOR_TOKEN_PRESETS)}
          ${renderPresetRow('Shadow', 'box-shadow', SHADOW_PRESETS, visualState['box-shadow'])}
        </div>
        <div class="hvy-css-visual-pane" data-css-editor-pane="typography" hidden>
          ${renderInputWithPresets('Text Size', 'font-size', visualState['font-size'], '0.95rem', FONT_SIZE_PRESETS)}
          ${renderInputWithPresets('Line Spacing', 'line-height', visualState['line-height'], '1.5', LINE_HEIGHT_PRESETS)}
          ${renderPresetRow('Weight', 'font-weight', FONT_WEIGHT_PRESETS, visualState['font-weight'])}
        </div>
      </div>
    </div>
  </div>`;
}

export function bindCssVisualEditor(root: HTMLElement): void {
  if (boundRoots.has(root)) {
    return;
  }
  boundRoots.add(root);

  root.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) {
      return;
    }
    const actionBtn = target.closest<HTMLElement>('[data-css-editor-action]');
    if (!actionBtn) {
      return;
    }
    const container = actionBtn.closest<HTMLElement>('[data-hvy-css-editor="true"]');
    if (!container) {
      return;
    }
    const action = actionBtn.dataset.cssEditorAction;
    if (action === 'toggle') {
      event.stopPropagation();
      const panel = container.querySelector<HTMLElement>('[data-css-editor-panel="true"]');
      if (!panel) return;
      setPanelOpen(container, panel.hidden, root);
      return;
    }
    if (action === 'close') {
      event.stopPropagation();
      setPanelOpen(container, false, root);
      return;
    }
    if (action === 'tab') {
      event.stopPropagation();
      const category = actionBtn.dataset.cssEditorCategory as CssVisualCategory | undefined;
      if (!category) return;
      setActiveCategory(container, category);
      return;
    }
    if (action === 'preset') {
      event.stopPropagation();
      const prop = actionBtn.dataset.cssEditorProp as CssVisualProperty | undefined;
      const presetValue = actionBtn.dataset.cssEditorValue ?? '';
      if (!prop) return;
      applyPresetValue(container, prop, presetValue);
      return;
    }
    if (action === 'clear-category') {
      event.stopPropagation();
      const category = (container.dataset.activeCategory as CssVisualCategory | undefined) ?? 'spacing';
      const textarea = getTextarea(container);
      if (!textarea) return;
      const nextCss = clearCssVisualCategory(textarea.value, category);
      commitCssToTextarea(container, textarea, nextCss);
    }
  });

  root.addEventListener('input', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) {
      return;
    }
    const container = target.closest<HTMLElement>('[data-hvy-css-editor="true"]');
    if (!container) {
      return;
    }

    if (target instanceof HTMLTextAreaElement && target.dataset.cssEditorTextarea === 'true') {
      syncVisualControlsFromCss(container, target.value);
      return;
    }

    if (target instanceof HTMLInputElement && target.dataset.cssEditorProp) {
      const property = target.dataset.cssEditorProp as CssVisualProperty;
      const textarea = getTextarea(container);
      if (!textarea) return;
      const nextCss = updateCssVisualProperty(textarea.value, property, target.value);
      commitCssToTextarea(container, textarea, nextCss, target);
      return;
    }

    if (target instanceof HTMLInputElement && target.dataset.cssEditorColorPicker) {
      const property = target.dataset.cssEditorColorPicker as CssVisualProperty;
      const textarea = getTextarea(container);
      if (!textarea) return;
      const nextCss = updateCssVisualProperty(textarea.value, property, target.value);
      commitCssToTextarea(container, textarea, nextCss, target);
    }
  });
}

function setPanelOpen(container: HTMLElement, open: boolean, root?: HTMLElement): void {
  const panel = container.querySelector<HTMLElement>('[data-css-editor-panel="true"]');
  const trigger = container.querySelector<HTMLButtonElement>('[data-css-editor-action="toggle"]');
  const textarea = getTextarea(container);
  if (!panel || !trigger) {
    return;
  }
  if (open) {
    if (!activeModals.has(container) && !container.closest('.modal-panel')) {
      openCssVisualEditorModal(container, trigger, root);
    }
    panel.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    trigger.classList.add('is-open');
    if (textarea) {
      syncVisualControlsFromCss(container, textarea.value);
    }
    return;
  }

  panel.hidden = true;
  trigger.setAttribute('aria-expanded', 'false');
  trigger.classList.remove('is-open');
  closeCssVisualEditorModal(container);
}

function openCssVisualEditorModal(container: HTMLElement, trigger: HTMLElement, root?: HTMLElement): void {
  const host = container.closest<HTMLElement>('.editor-shell, .viewer-shell, .document-meta-pane') ?? root ?? container.ownerDocument.body;
  const parent = container.parentElement;
  if (!parent) {
    return;
  }
  const title = container.dataset.cssEditorTitle?.trim() || 'Edit CSS';
  const placeholder = container.ownerDocument.createElement('span');
  placeholder.hidden = true;
  placeholder.dataset.cssEditorModalPlaceholder = 'true';
  parent.insertBefore(placeholder, container);

  const modal = container.ownerDocument.createElement('div');
  modal.className = 'modal-root hvy-css-visual-modal-root';
  modal.dataset.cssVisualModal = 'true';

  const overlay = container.ownerDocument.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.dataset.cssEditorModalClose = 'true';

  const dialog = container.ownerDocument.createElement('section');
  dialog.className = 'modal-panel hvy-css-visual-modal';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-label', title);

  const head = container.ownerDocument.createElement('div');
  head.className = 'modal-head hvy-css-visual-modal-head';
  const heading = container.ownerDocument.createElement('strong');
  heading.textContent = title;
  const closeButton = container.ownerDocument.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'ghost remove-x';
  closeButton.dataset.cssEditorModalClose = 'true';
  closeButton.setAttribute('aria-label', `Close ${title}`);
  closeButton.innerHTML = closeIcon();
  head.append(heading, closeButton);

  dialog.append(head, container);
  modal.append(overlay, dialog);

  modal.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('[data-css-editor-modal-close="true"]')) {
      event.stopPropagation();
      setPanelOpen(container, false, root);
    }
  });
  modal.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    setPanelOpen(container, false, root);
  });

  activeModals.set(container, { modal, placeholder, returnFocus: trigger });
  host.append(modal);
}

function closeCssVisualEditorModal(container: HTMLElement): void {
  const active = activeModals.get(container);
  if (!active) {
    return;
  }
  activeModals.delete(container);
  if (active.placeholder.isConnected) {
    active.placeholder.replaceWith(container);
  }
  active.modal.remove();
  if (active.returnFocus?.isConnected) {
    active.returnFocus.focus({ preventScroll: true });
  }
}

function setActiveCategory(container: HTMLElement, category: CssVisualCategory): void {
  container.dataset.activeCategory = category;
  container.querySelectorAll<HTMLButtonElement>('[data-css-editor-action="tab"]').forEach((tab) => {
    const isActive = tab.dataset.cssEditorCategory === category;
    tab.classList.toggle('is-active', isActive);
    tab.setAttribute('aria-selected', isActive ? 'true' : 'false');
  });
  container.querySelectorAll<HTMLElement>('[data-css-editor-pane]').forEach((pane) => {
    pane.hidden = pane.dataset.cssEditorPane !== category;
  });
}

function applyPresetValue(container: HTMLElement, prop: CssVisualProperty, presetValue: string): void {
  const textarea = getTextarea(container);
  if (!textarea) {
    return;
  }
  const currentState = parseCssVisualState(textarea.value);
  const currentValue = currentState[prop].trim();
  const isSame = currentValue.toLowerCase() === presetValue.trim().toLowerCase();
  let nextCss = updateCssVisualProperty(textarea.value, prop, isSame ? '' : presetValue);

  if (
    prop === 'border-style'
    && !isSame
    && presetValue !== 'none'
    && !currentState['border-width']
    && !currentState['border-color']
  ) {
    nextCss = updateCssVisualProperty(nextCss, 'border-width', '1px');
    nextCss = updateCssVisualProperty(nextCss, 'border-color', 'var(--hvy-border)');
  }

  commitCssToTextarea(container, textarea, nextCss);
}

function commitCssToTextarea(
  container: HTMLElement,
  textarea: HTMLTextAreaElement,
  nextCss: string,
  activeControl?: HTMLElement
): void {
  if (textarea.value !== nextCss) {
    textarea.value = nextCss;
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  }
  syncVisualControlsFromCss(container, nextCss, activeControl);
}

function syncVisualControlsFromCss(
  container: HTMLElement,
  css: string,
  activeControl?: HTMLElement
): void {
  const visualState = parseCssVisualState(css);
  const counts = getCssVisualCategoryCounts(visualState);

  container.querySelectorAll<HTMLInputElement>('input[data-css-editor-prop]').forEach((input) => {
    if (input === activeControl || input === document.activeElement) {
      return;
    }
    const property = input.dataset.cssEditorProp as CssVisualProperty | undefined;
    if (!property) return;
    const nextValue = visualState[property] ?? '';
    if (input.value !== nextValue) {
      input.value = nextValue;
    }
  });

  container.querySelectorAll<HTMLInputElement>('input[data-css-editor-color-picker]').forEach((picker) => {
    if (picker === activeControl || picker === document.activeElement) {
      return;
    }
    const property = picker.dataset.cssEditorColorPicker as CssVisualProperty | undefined;
    if (!property) return;
    const hex = resolveHexColorForPicker(visualState[property] ?? '', container);
    if (picker.value.toLowerCase() !== hex.toLowerCase()) {
      picker.value = hex;
    }
  });

  container.querySelectorAll<HTMLButtonElement>('[data-css-editor-action="preset"]').forEach((button) => {
    const property = button.dataset.cssEditorProp as CssVisualProperty | undefined;
    if (!property) return;
    const value = (button.dataset.cssEditorValue ?? '').trim().toLowerCase();
    const active = visualState[property].trim().toLowerCase() === value && value.length > 0;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  container.querySelectorAll<HTMLButtonElement>('[data-css-editor-action="tab"]').forEach((tab) => {
    const category = tab.dataset.cssEditorCategory as CssVisualCategory | undefined;
    if (!category) return;
    tab.classList.toggle('has-values', counts[category] > 0);
  });
}

function getTextarea(container: HTMLElement): HTMLTextAreaElement | null {
  return container.querySelector<HTMLTextAreaElement>('textarea[data-css-editor-textarea="true"]');
}

function renderInputWithPresets(
  label: string,
  property: CssVisualProperty,
  value: string,
  placeholder: string,
  presets: readonly PresetOption[]
): string {
  return `<div class="hvy-css-control-row">
    ${renderTextControl(label, property, value, placeholder)}
    <div class="hvy-css-preset-strip" aria-label="${escapeAttr(`${label} presets`)}">
      ${renderPresetButtons(property, presets, value)}
    </div>
  </div>`;
}

function renderTextControl(
  label: string,
  property: CssVisualProperty,
  value: string,
  placeholder: string
): string {
  return `<label class="hvy-css-control">
    <span>${escapeHtml(label)}</span>
    <input
      type="text"
      data-css-editor-prop="${escapeAttr(property)}"
      value="${escapeAttr(value)}"
      placeholder="${escapeAttr(placeholder)}"
      spellcheck="false"
    />
  </label>`;
}

function renderColorControl(
  label: string,
  property: CssVisualProperty,
  value: string,
  placeholder: string,
  tokenPresets: readonly PresetOption[]
): string {
  const pickerHex = resolveHexColorForPicker(value);
  return `<div class="hvy-css-color-control">
    <span class="hvy-css-control-label">${escapeHtml(label)}</span>
    <div class="hvy-css-color-input-row">
      <input
        type="color"
        class="hvy-css-color-swatch"
        data-css-editor-color-picker="${escapeAttr(property)}"
        value="${escapeAttr(pickerHex)}"
        aria-label="${escapeAttr(`${label} color picker`)}"
      />
      <input
        type="text"
        class="hvy-css-color-text"
        data-css-editor-prop="${escapeAttr(property)}"
        value="${escapeAttr(value)}"
        placeholder="${escapeAttr(placeholder)}"
        aria-label="${escapeAttr(label)}"
        spellcheck="false"
      />
    </div>
    <div class="hvy-css-preset-strip">
      ${renderPresetButtons(property, tokenPresets, value)}
    </div>
  </div>`;
}

function renderPresetRow(
  label: string,
  property: CssVisualProperty,
  presets: readonly PresetOption[],
  currentValue: string
): string {
  return `<div class="hvy-css-preset-group">
    <span class="hvy-css-control-label">${escapeHtml(label)}</span>
    <div class="hvy-css-preset-strip">
      ${renderPresetButtons(property, presets, currentValue)}
    </div>
  </div>`;
}

function renderPresetButtons(
  property: CssVisualProperty,
  presets: readonly PresetOption[],
  currentValue: string
): string {
  const normalizedCurrent = currentValue.trim().toLowerCase();
  return presets.map((preset) => {
    const active = normalizedCurrent === preset.value.trim().toLowerCase();
    const swatch = preset.swatch
      ? `<span class="hvy-css-preset-swatch" style="background: ${escapeAttr(preset.swatch)};" aria-hidden="true"></span>`
      : '';
    return `<button
      type="button"
      class="hvy-css-preset-chip${active ? ' is-active' : ''}"
      data-css-editor-action="preset"
      data-css-editor-prop="${escapeAttr(property)}"
      data-css-editor-value="${escapeAttr(preset.value)}"
      aria-pressed="${active ? 'true' : 'false'}"
    >${swatch}<span>${escapeHtml(preset.label)}</span></button>`;
  }).join('');
}

export type { CssVisualCategory, CssVisualProperty, CssVisualState };
