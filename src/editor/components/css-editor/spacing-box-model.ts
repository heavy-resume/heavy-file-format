import { escapeAttr } from '../../../utils';

export type SpacingBoxProperty =
  | 'margin-top'
  | 'margin-right'
  | 'margin-bottom'
  | 'margin-left'
  | 'padding-top'
  | 'padding-right'
  | 'padding-bottom'
  | 'padding-left';

export interface SpacingBoxModelOptions {
  ariaLabel: string;
  values: Partial<Record<SpacingBoxProperty, string>>;
  inputAttributes: (property: SpacingBoxProperty, shortLabel: string) => Record<string, string>;
  inputAriaLabel?: (property: SpacingBoxProperty, shortLabel: string) => string;
}

export function renderSpacingBoxModel(options: SpacingBoxModelOptions): string {
  const renderSpacingInput = (property: SpacingBoxProperty, shortLabel: string): string => {
    const attrs = Object.entries(options.inputAttributes(property, shortLabel))
      .map(([name, value]) => `${name}="${escapeAttr(value)}"`)
      .join(' ');
    const ariaLabel = options.inputAriaLabel
      ? options.inputAriaLabel(property, shortLabel)
      : `${shortLabel} ${property.startsWith('margin-') ? 'margin' : 'padding'}`;
    return `<label class="paragraph-style-box-field paragraph-style-box-field-${escapeAttr(property)}">
      <span class="${property.startsWith('margin-') ? 'paragraph-style-margin-mobile-label' : 'sr-only'}">${shortLabel}</span>
      <input ${attrs} value="${escapeAttr(options.values[property] ?? '')}" placeholder="0" aria-label="${escapeAttr(ariaLabel)}" />
    </label>`;
  };

  return `<div class="hvy-spacing-box-host"><div class="paragraph-style-box-model" aria-label="${escapeAttr(options.ariaLabel)}">
    <strong class="paragraph-style-box-model-label paragraph-style-box-model-label-margin">Margin</strong>
    ${renderSpacingInput('margin-top', 'Top')}
    ${renderSpacingInput('margin-right', 'Right')}
    ${renderSpacingInput('margin-bottom', 'Bottom')}
    ${renderSpacingInput('margin-left', 'Left')}
    <div class="paragraph-style-padding-box">
      <strong class="paragraph-style-box-model-label paragraph-style-box-model-label-padding">Padding</strong>
      ${renderSpacingInput('padding-top', 'Top')}
      ${renderSpacingInput('padding-right', 'Right')}
      ${renderSpacingInput('padding-bottom', 'Bottom')}
      ${renderSpacingInput('padding-left', 'Left')}
    </div>
  </div></div>`;
}
