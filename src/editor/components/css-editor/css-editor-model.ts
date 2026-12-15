import { sanitizeInlineCss } from '../../../css-sanitizer';

export type CssVisualCategory = 'spacing' | 'layout' | 'colors' | 'border' | 'typography';

export type CssVisualProperty =
  | 'margin-top'
  | 'margin-right'
  | 'margin-bottom'
  | 'margin-left'
  | 'padding-top'
  | 'padding-right'
  | 'padding-bottom'
  | 'padding-left'
  | 'display'
  | 'align-items'
  | 'align-self'
  | 'justify-self'
  | 'text-align'
  | 'width'
  | 'max-width'
  | 'min-height'
  | 'gap'
  | 'row-gap'
  | 'column-gap'
  | 'background-color'
  | 'color'
  | 'opacity'
  | 'border-width'
  | 'border-style'
  | 'border-color'
  | 'border-radius'
  | 'box-shadow'
  | 'font-size'
  | 'font-weight'
  | 'line-height';

export interface CssVisualState {
  'margin-top': string;
  'margin-right': string;
  'margin-bottom': string;
  'margin-left': string;
  'padding-top': string;
  'padding-right': string;
  'padding-bottom': string;
  'padding-left': string;
  display: string;
  'align-items': string;
  'align-self': string;
  'justify-self': string;
  'text-align': string;
  width: string;
  'max-width': string;
  'min-height': string;
  gap: string;
  'row-gap': string;
  'column-gap': string;
  'background-color': string;
  color: string;
  opacity: string;
  'border-width': string;
  'border-style': string;
  'border-color': string;
  'border-radius': string;
  'box-shadow': string;
  'font-size': string;
  'font-weight': string;
  'line-height': string;
}

interface ParsedDeclaration {
  raw: string;
  property: string;
  value: string;
  isResponsive: boolean;
}

const RESPONSIVE_PREFIX_PATTERN = /^(?:max-)?(?:sm|md|lg|xl|2xl|[a-z][a-z0-9-]*)\s*:\s*(?:--[a-z0-9_-]+|[a-z-][a-z0-9-]*)\s*:/i;
const BORDER_STYLE_KEYWORDS = new Set([
  'none',
  'hidden',
  'dotted',
  'dashed',
  'solid',
  'double',
  'groove',
  'ridge',
  'inset',
  'outset',
]);
const BORDER_WIDTH_KEYWORDS = new Set(['thin', 'medium', 'thick']);
const CSS_LENGTH_TOKEN = /^(?:0|(?:\d+|\d*\.\d+)(?:px|rem|em|ch|vw|vh|vmin|vmax|cqw|cqi|%|pt|cm|mm|in))$/i;

const SPACING_PROPERTIES: ReadonlySet<string> = new Set([
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
]);

const BORDER_PROPERTIES: ReadonlySet<string> = new Set([
  'border-width',
  'border-style',
  'border-color',
]);

const GAP_PROPERTIES: ReadonlySet<string> = new Set([
  'row-gap',
  'column-gap',
]);

const DIRECT_PROPERTIES: ReadonlySet<CssVisualProperty> = new Set([
  'display',
  'align-items',
  'align-self',
  'justify-self',
  'text-align',
  'width',
  'max-width',
  'min-height',
  'gap',
  'background-color',
  'color',
  'opacity',
  'border-radius',
  'box-shadow',
  'font-size',
  'font-weight',
  'line-height',
]);

export const CSS_VISUAL_CATEGORY_PROPERTIES: Record<CssVisualCategory, readonly CssVisualProperty[]> = {
  spacing: [
    'margin-top',
    'margin-right',
    'margin-bottom',
    'margin-left',
    'padding-top',
    'padding-right',
    'padding-bottom',
    'padding-left',
  ],
  layout: ['display', 'align-items', 'align-self', 'justify-self', 'text-align', 'width', 'max-width', 'min-height', 'gap', 'row-gap', 'column-gap'],
  colors: ['background-color', 'color', 'opacity'],
  border: ['border-width', 'border-style', 'border-color', 'border-radius', 'box-shadow'],
  typography: ['font-size', 'font-weight', 'line-height'],
};

export function createEmptyCssVisualState(): CssVisualState {
  return {
    'margin-top': '',
    'margin-right': '',
    'margin-bottom': '',
    'margin-left': '',
    'padding-top': '',
    'padding-right': '',
    'padding-bottom': '',
    'padding-left': '',
    display: '',
    'align-items': '',
    'align-self': '',
    'justify-self': '',
    'text-align': '',
    width: '',
    'max-width': '',
    'min-height': '',
    gap: '',
    'row-gap': '',
    'column-gap': '',
    'background-color': '',
    color: '',
    opacity: '',
    'border-width': '',
    'border-style': '',
    'border-color': '',
    'border-radius': '',
    'box-shadow': '',
    'font-size': '',
    'font-weight': '',
    'line-height': '',
  };
}

export function parseCssVisualState(css: string): CssVisualState {
  const result = createEmptyCssVisualState();
  const declarations = parseInlineCssDeclarations(sanitizeInlineCss(css));
  for (const decl of declarations) {
    if (decl.isResponsive) {
      continue;
    }
    const { property, value } = decl;
    if (property === 'margin' || property === 'padding') {
      const [top, right, bottom, left] = expandBoxValue(value);
      result[`${property}-top`] = top;
      result[`${property}-right`] = right;
      result[`${property}-bottom`] = bottom;
      result[`${property}-left`] = left;
    } else if (SPACING_PROPERTIES.has(property)) {
      result[property as keyof CssVisualState] = value;
    } else if (property === 'border') {
      const parsedBorder = parseBorderShorthand(value);
      result['border-width'] = parsedBorder.width;
      result['border-style'] = parsedBorder.style;
      result['border-color'] = parsedBorder.color;
    } else if (BORDER_PROPERTIES.has(property)) {
      result[property as keyof CssVisualState] = value;
    } else if (property === 'gap') {
      result.gap = value;
      const tokens = splitCssTokens(value);
      if (tokens.length === 1) {
        result['row-gap'] = tokens[0] ?? '';
        result['column-gap'] = tokens[0] ?? '';
      } else if (tokens.length >= 2) {
        result['row-gap'] = tokens[0] ?? '';
        result['column-gap'] = tokens[1] ?? '';
      }
    } else if (GAP_PROPERTIES.has(property)) {
      result[property as keyof CssVisualState] = value;
    } else if (property === 'background' && isSimpleColorValue(value)) {
      result['background-color'] = value;
    } else if (DIRECT_PROPERTIES.has(property as CssVisualProperty)) {
      result[property as CssVisualProperty] = value;
    }
  }
  return result;
}

export function updateCssVisualProperty(
  css: string,
  property: CssVisualProperty,
  rawValue: string
): string {
  const value = rawValue.trim();
  const sanitized = sanitizeInlineCss(css);
  const declarations = parseInlineCssDeclarations(sanitized);

  if (SPACING_PROPERTIES.has(property)) {
    const family = property.startsWith('margin-') ? 'margin' : 'padding';
    const current = parseCssVisualState(sanitized);
    current[property] = value;
    const sides: [string, string, string, string] = [
      current[`${family}-top`],
      current[`${family}-right`],
      current[`${family}-bottom`],
      current[`${family}-left`],
    ];
    const replacement = buildSpacingDeclarations(family, sides);
    return serializeDeclarations(replaceDeclarationGroup(
      declarations,
      (decl) => !decl.isResponsive && (decl.property === family || decl.property.startsWith(`${family}-`)),
      replacement
    ));
  }

  if (BORDER_PROPERTIES.has(property)) {
    const current = parseCssVisualState(sanitized);
    current[property] = value;
    const replacement = buildBorderDeclarations(
      current['border-width'],
      current['border-style'],
      current['border-color']
    );
    return serializeDeclarations(replaceDeclarationGroup(
      declarations,
      (decl) => !decl.isResponsive && (decl.property === 'border' || BORDER_PROPERTIES.has(decl.property)),
      replacement
    ));
  }

  if (property === 'gap') {
    const replacement = value ? [{ property: 'gap', value }] : [];
    return serializeDeclarations(replaceDeclarationGroup(
      declarations,
      (decl) => !decl.isResponsive && (decl.property === 'gap' || GAP_PROPERTIES.has(decl.property)),
      replacement
    ));
  }

  if (GAP_PROPERTIES.has(property)) {
    const current = parseCssVisualState(sanitized);
    current[property] = value;
    const rowGap = current['row-gap'].trim();
    const colGap = current['column-gap'].trim();
    const replacement = rowGap && colGap && rowGap === colGap
      ? [{ property: 'gap', value: rowGap }]
      : [
          ...(rowGap ? [{ property: 'row-gap', value: rowGap }] : []),
          ...(colGap ? [{ property: 'column-gap', value: colGap }] : []),
        ];
    return serializeDeclarations(replaceDeclarationGroup(
      declarations,
      (decl) => !decl.isResponsive && (decl.property === 'gap' || GAP_PROPERTIES.has(decl.property)),
      replacement
    ));
  }

  if (property === 'background-color') {
    const replacement = value ? [{ property: 'background-color', value }] : [];
    return serializeDeclarations(replaceDeclarationGroup(
      declarations,
      (decl) => !decl.isResponsive && (
        decl.property === 'background-color'
        || (decl.property === 'background' && isSimpleColorValue(decl.value))
      ),
      replacement
    ));
  }

  const replacement = value ? [{ property, value }] : [];
  return serializeDeclarations(replaceDeclarationGroup(
    declarations,
    (decl) => !decl.isResponsive && decl.property === property,
    replacement
  ));
}

export function clearCssVisualCategory(css: string, category: CssVisualCategory): string {
  let next = css;
  for (const property of CSS_VISUAL_CATEGORY_PROPERTIES[category]) {
    next = updateCssVisualProperty(next, property, '');
  }
  return next;
}

export function getCssVisualCategoryCounts(visualState: CssVisualState): Record<CssVisualCategory, number> {
  return {
    spacing: countNonEmpty(visualState, CSS_VISUAL_CATEGORY_PROPERTIES.spacing),
    layout: countNonEmpty(visualState, CSS_VISUAL_CATEGORY_PROPERTIES.layout),
    colors: countNonEmpty(visualState, CSS_VISUAL_CATEGORY_PROPERTIES.colors),
    border: countNonEmpty(visualState, CSS_VISUAL_CATEGORY_PROPERTIES.border),
    typography: countNonEmpty(visualState, CSS_VISUAL_CATEGORY_PROPERTIES.typography),
  };
}

export function resolveHexColorForPicker(value: string, referenceElement?: HTMLElement | null): string {
  const trimmed = value.trim();
  const directHex = normalizeHexColor(trimmed);
  if (directHex) {
    return directHex;
  }
  const varMatch = trimmed.match(/^var\(\s*(--[a-z0-9_-]+)\s*(?:,\s*([^)]+))?\)$/i);
  if (varMatch && referenceElement && typeof getComputedStyle === 'function') {
    const computed = getComputedStyle(referenceElement).getPropertyValue(varMatch[1] ?? '').trim();
    const fromVar = normalizeHexColor(computed) ?? rgbStringToHex(computed);
    if (fromVar) {
      return fromVar;
    }
    if (varMatch[2]) {
      const fromFallback = normalizeHexColor(varMatch[2].trim()) ?? rgbStringToHex(varMatch[2].trim());
      if (fromFallback) {
        return fromFallback;
      }
    }
  }
  return rgbStringToHex(trimmed) ?? '#000000';
}

function countNonEmpty(visualState: CssVisualState, properties: readonly CssVisualProperty[]): number {
  let count = 0;
  for (const property of properties) {
    if (visualState[property].trim().length > 0) {
      count += 1;
    }
  }
  return count;
}

function parseInlineCssDeclarations(css: string): ParsedDeclaration[] {
  return css
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .map((part): ParsedDeclaration | null => {
      if (RESPONSIVE_PREFIX_PATTERN.test(part)) {
        return { raw: part, property: '', value: '', isResponsive: true };
      }
      const separator = part.indexOf(':');
      if (separator === -1) {
        return null;
      }
      const property = part.slice(0, separator).trim().toLowerCase();
      const value = part.slice(separator + 1).trim();
      if (!property || !value) {
        return null;
      }
      return { raw: `${property}: ${value}`, property, value, isResponsive: false };
    })
    .filter((declaration): declaration is ParsedDeclaration => Boolean(declaration));
}

function replaceDeclarationGroup(
  declarations: ParsedDeclaration[],
  matches: (declaration: ParsedDeclaration) => boolean,
  replacement: Array<{ property: string; value: string }>
): ParsedDeclaration[] {
  const firstMatchIndex = declarations.findIndex(matches);
  const kept = declarations.filter((declaration) => !matches(declaration));
  const nextEntries: ParsedDeclaration[] = replacement.map(({ property, value }) => ({
    raw: `${property}: ${value}`,
    property,
    value,
    isResponsive: false,
  }));
  if (nextEntries.length === 0) {
    return kept;
  }
  if (firstMatchIndex === -1) {
    return [...kept, ...nextEntries];
  }
  const insertIndex = Math.min(firstMatchIndex, kept.length);
  return [...kept.slice(0, insertIndex), ...nextEntries, ...kept.slice(insertIndex)];
}

function serializeDeclarations(declarations: ParsedDeclaration[]): string {
  const joined = declarations.map((declaration) => `${declaration.raw};`).join(' ');
  return sanitizeInlineCss(joined).trim();
}

function buildSpacingDeclarations(
  family: 'margin' | 'padding',
  [top, right, bottom, left]: [string, string, string, string]
): Array<{ property: string; value: string }> {
  const entries: Array<[string, string]> = [
    [`${family}-top`, top],
    [`${family}-right`, right],
    [`${family}-bottom`, bottom],
    [`${family}-left`, left],
  ];
  const nonEmpty = entries.filter(([, value]) => value.length > 0);
  if (nonEmpty.length === 0) {
    return [];
  }
  if (top && right && bottom && left) {
    if (top === right && right === bottom && bottom === left) {
      return [{ property: family, value: top }];
    }
    if (top === bottom && right === left) {
      return [{ property: family, value: `${top} ${right}` }];
    }
    if (right === left) {
      return [{ property: family, value: `${top} ${right} ${bottom}` }];
    }
    return [{ property: family, value: `${top} ${right} ${bottom} ${left}` }];
  }
  return nonEmpty.map(([property, value]) => ({ property, value }));
}

function buildBorderDeclarations(
  width: string,
  style: string,
  color: string
): Array<{ property: string; value: string }> {
  if (style.toLowerCase() === 'none' && !width && !color) {
    return [{ property: 'border', value: 'none' }];
  }
  if (width && style && color) {
    return [{ property: 'border', value: `${width} ${style} ${color}` }];
  }
  const entries: Array<{ property: string; value: string }> = [];
  if (width) entries.push({ property: 'border-width', value: width });
  if (style) entries.push({ property: 'border-style', value: style });
  if (color) entries.push({ property: 'border-color', value: color });
  return entries;
}

function parseBorderShorthand(value: string): { width: string; style: string; color: string } {
  const tokens = splitCssTokens(value);
  let width = '';
  let style = '';
  const colorTokens: string[] = [];
  for (const token of tokens) {
    const lower = token.toLowerCase();
    if (!style && BORDER_STYLE_KEYWORDS.has(lower)) {
      style = lower;
    } else if (!width && (CSS_LENGTH_TOKEN.test(token) || BORDER_WIDTH_KEYWORDS.has(lower))) {
      width = token;
    } else {
      colorTokens.push(token);
    }
  }
  return {
    width,
    style,
    color: colorTokens.join(' '),
  };
}

function splitCssTokens(value: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let depth = 0;
  for (let index = 0; index < value.length; index += 1) {
    const ch = value[index] ?? '';
    if (ch === '(') {
      depth += 1;
      current += ch;
    } else if (ch === ')') {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if (/\s/.test(ch) && depth === 0) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

function isSimpleColorValue(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) {
    return false;
  }
  if (/\b(?:gradient|url|image-set|repeat|no-repeat|cover|contain)\b/i.test(trimmed)) {
    return false;
  }
  const tokens = splitCssTokens(trimmed);
  if (tokens.length !== 1) {
    return false;
  }
  return /^(?:#[0-9a-f]{3,8}|(?:rgb|rgba|hsl|hsla|oklch|oklab|color-mix|var)\(.*\)|transparent|currentcolor|[a-z]+)$/i.test(trimmed);
}

function expandBoxValue(value: string): [string, string, string, string] {
  const parts = splitCssTokens(value);
  const top = parts[0] ?? '';
  const right = parts[1] ?? top;
  const bottom = parts[2] ?? top;
  const left = parts[3] ?? right;
  return [top, right, bottom, left];
}

function normalizeHexColor(value: string): string | null {
  const trimmed = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  const shortMatch = trimmed.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i);
  if (shortMatch) {
    return `#${shortMatch[1]}${shortMatch[1]}${shortMatch[2]}${shortMatch[2]}${shortMatch[3]}${shortMatch[3]}`.toLowerCase();
  }
  return null;
}

function rgbStringToHex(value: string): string | null {
  const match = value.trim().match(/^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})(?:[\s,/]+[\d.%]+)?\s*\)$/i);
  if (!match) {
    return null;
  }
  const channels = [match[1], match[2], match[3]].map((part) => {
    const num = Math.max(0, Math.min(255, Number.parseInt(part ?? '0', 10)));
    return num.toString(16).padStart(2, '0');
  });
  return `#${channels.join('')}`;
}
