import { describe, expect, it } from 'vitest';
import {
  clearCssVisualCategory,
  getCssVisualCategoryCounts,
  parseCssVisualState,
  resolveHexColorForPicker,
  updateCssVisualProperty,
} from '../src/editor/components/css-editor/css-editor-model';

describe('css visual editor model', () => {
  it('expected result: parses spacing, border, background, layout, and typography declarations', () => {
    const css = [
      'margin: 0.5rem 1rem;',
      'padding: 0.75rem;',
      'display: flex;',
      'gap: 0.5rem;',
      'background: var(--hvy-surface-alt);',
      'color: #223344;',
      'border: 2px dashed var(--hvy-border);',
      'border-radius: 10px;',
      'font-size: 0.95rem;',
      'font-weight: 600;',
    ].join(' ');

    const parsed = parseCssVisualState(css);

    expect(parsed['margin-top']).toBe('0.5rem');
    expect(parsed['margin-right']).toBe('1rem');
    expect(parsed['margin-bottom']).toBe('0.5rem');
    expect(parsed['margin-left']).toBe('1rem');
    expect(parsed['padding-top']).toBe('0.75rem');
    expect(parsed['padding-left']).toBe('0.75rem');
    expect(parsed.display).toBe('flex');
    expect(parsed.gap).toBe('0.5rem');
    expect(parsed['background-color']).toBe('var(--hvy-surface-alt)');
    expect(parsed.color).toBe('#223344');
    expect(parsed['border-width']).toBe('2px');
    expect(parsed['border-style']).toBe('dashed');
    expect(parsed['border-color']).toBe('var(--hvy-border)');
    expect(parsed['border-radius']).toBe('10px');
    expect(parsed['font-size']).toBe('0.95rem');
    expect(parsed['font-weight']).toBe('600');
  });

  it('expected result: updates spacing and collapses shorthands while preserving unmanaged and responsive declarations', () => {
    const before = 'letter-spacing: 0.04em; md:padding: 2rem; margin: 1rem;';

    const afterSingleSide = updateCssVisualProperty(before, 'margin-bottom', '2rem');
    expect(afterSingleSide).toBe('letter-spacing: 0.04em; md:padding: 2rem; margin: 1rem 1rem 2rem;');

    const afterMatchingSides = updateCssVisualProperty(afterSingleSide, 'margin-top', '2rem');
    expect(afterMatchingSides).toBe('letter-spacing: 0.04em; md:padding: 2rem; margin: 2rem 1rem;');

    const afterAddingPadding = updateCssVisualProperty(afterMatchingSides, 'padding-top', '0.5rem');
    expect(afterAddingPadding).toBe('letter-spacing: 0.04em; md:padding: 2rem; margin: 2rem 1rem; padding-top: 0.5rem;');
  });

  it('expected result: updates border declarations cleanly across partial and complete values', () => {
    let css = '';
    css = updateCssVisualProperty(css, 'border-width', '1px');
    expect(css).toBe('border-width: 1px;');

    css = updateCssVisualProperty(css, 'border-style', 'solid');
    css = updateCssVisualProperty(css, 'border-color', 'var(--hvy-border)');
    expect(css).toBe('border: 1px solid var(--hvy-border);');

    css = updateCssVisualProperty(css, 'border-width', '');
    expect(css).toBe('border-style: solid; border-color: var(--hvy-border);');

    css = updateCssVisualProperty('border: 1px solid #333;', 'border-width', '');
    css = updateCssVisualProperty(css, 'border-color', '');
    css = updateCssVisualProperty(css, 'border-style', 'none');
    expect(css).toBe('border: none;');
  });

  it('expected result: preserves complex background shorthand while replacing simple background color', () => {
    const simpleUpdated = updateCssVisualProperty('background: #ffffff; color: #111111;', 'background-color', 'var(--hvy-surface)');
    expect(simpleUpdated).toBe('background-color: var(--hvy-surface); color: #111111;');

    const gradientBefore = 'background: linear-gradient(90deg, #111, #222);';
    expect(parseCssVisualState(gradientBefore)['background-color']).toBe('');
    const gradientAfter = updateCssVisualProperty(gradientBefore, 'background-color', '#ffffff');
    expect(gradientAfter).toBe('background: linear-gradient(90deg, #111, #222); background-color: #ffffff;');
  });

  it('expected result: clears only the selected category and reports active category counts', () => {
    const before = 'margin: 1rem; padding-top: 0.5rem; color: #112233; transform: scale(1.01);';
    const counts = getCssVisualCategoryCounts(parseCssVisualState(before));
    expect(counts).toEqual({
      spacing: 5,
      layout: 0,
      colors: 1,
      border: 0,
      typography: 0,
    });

    const afterClearSpacing = clearCssVisualCategory(before, 'spacing');
    expect(afterClearSpacing).toBe('color: #112233; transform: scale(1.01);');
  });

  it('expected result: parses and updates alignment properties in the layout category', () => {
    const before = 'align-items: center; align-self: end; justify-self: start;';
    const parsed = parseCssVisualState(before);
    expect(parsed['align-items']).toBe('center');
    expect(parsed['align-self']).toBe('end');
    expect(parsed['justify-self']).toBe('start');
    expect(getCssVisualCategoryCounts(parsed).layout).toBe(3);

    const updated = updateCssVisualProperty(before, 'align-self', 'center');
    expect(updated).toBe('align-items: center; align-self: center; justify-self: start;');
    expect(clearCssVisualCategory(updated, 'layout')).toBe('');
  });

  it('expected result: parses and collapses vertical and horizontal gap declarations', () => {
    const parsedShorthand = parseCssVisualState('gap: 0.5rem 0.9rem;');
    expect(parsedShorthand['row-gap']).toBe('0.5rem');
    expect(parsedShorthand['column-gap']).toBe('0.9rem');

    const singleAxis = updateCssVisualProperty('', 'row-gap', '0.4rem');
    expect(singleAxis).toBe('row-gap: 0.4rem;');

    const bothDifferent = updateCssVisualProperty(singleAxis, 'column-gap', '1.25rem');
    expect(bothDifferent).toBe('row-gap: 0.4rem; column-gap: 1.25rem;');

    const bothEqual = updateCssVisualProperty(bothDifferent, 'row-gap', '1.25rem');
    expect(bothEqual).toBe('gap: 1.25rem;');
  });

  it('expected result: resolves hex and rgb colors for native color pickers', () => {
    expect(resolveHexColorForPicker('#abc')).toBe('#aabbcc');
    expect(resolveHexColorForPicker('#123456')).toBe('#123456');
    expect(resolveHexColorForPicker('rgb(255, 16, 0)')).toBe('#ff1000');
    expect(resolveHexColorForPicker('invalid')).toBe('#000000');
  });
});
