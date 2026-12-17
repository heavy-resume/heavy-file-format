import { expect, test } from 'vitest';

import { createHvyCliSession, executeHvyCliCommand } from '../src/cli-core/commands';
import { deserializeDocument } from '../src/serialization';

function createTwoSectionCliTestDocument() {
  return deserializeDocument(`---
hvy_version: 0.1
title: CLI Path Operand Test
---

<!--hvy: {"id":"getting-started"}-->
#! Getting Started

<!--hvy:text {"id":"intro"}-->
 Alpha fake intro

<!--hvy: {"id":"reference"}-->
#! Reference

<!--hvy:text {"id":"details"}-->
 Alpha fake details
`, '.hvy');
}

test('hvy preview shows the raw HVY fragment for a section directory', async () => {
  const document = createTwoSectionCliTestDocument();

  const result = await executeHvyCliCommand(document, createHvyCliSession(), 'hvy preview /body/getting-started');

  expect(result.output).toBe([
    'Preview command: hvy preview /body/getting-started',
    'Section preview (raw HVY, first 100 lines):',
    '<!--hvy: {"id":"getting-started","lock":false,"expanded":true,"highlight":false}-->',
    '#! Getting Started',
    '',
    ' <!--hvy:text {"id":"intro"}-->',
    '  Alpha fake intro',
  ].join('\n'));
});

test('missing-path errors never suggest the path that was typed and say when it exists', async () => {
  const document = createTwoSectionCliTestDocument();

  const result = executeHvyCliCommand(document, createHvyCliSession(), 'cd /body/getting-started/intro/text.txt');

  await expect(result).rejects.toThrow([
    'cd: no such directory: /body/getting-started/intro/text.txt',
    '/body/getting-started/intro/text.txt exists, but this command cannot use it (file).',
    'Did you mean?',
  ].join('\n'));
  await expect(result).rejects.not.toThrow(/Did you mean\?\n(?:.*\n)*\s+\/body\/getting-started\/intro\/text\.txt(\n|$)/);
});

test('rg -g filters by file name, by path, and excludes with a leading !', async () => {
  const document = createTwoSectionCliTestDocument();
  const session = createHvyCliSession();

  const byName = await executeHvyCliCommand(document, session, 'rg -l -g "text.txt" "Alpha fake" /body');
  expect(byName.output).toBe([
    '/body/getting-started/intro/text.txt',
    '/body/reference/details/text.txt',
  ].join('\n'));

  const byPath = await executeHvyCliCommand(document, session, 'rg -l --glob "reference/**/*.txt" "Alpha fake" /body');
  expect(byPath.output).toBe('/body/reference/details/text.txt');

  const excluded = await executeHvyCliCommand(document, session, 'rg -l -g "!reference/**" -g "*.txt" "Alpha fake" /body');
  expect(excluded.output).toBe('/body/getting-started/intro/text.txt');
});

test('rg and grep search every path operand', async () => {
  const document = createTwoSectionCliTestDocument();
  const session = createHvyCliSession();
  const expectedFiles = [
    '/body/getting-started/intro/text.txt',
    '/body/reference/details/text.txt',
  ].join('\n');

  const rg = await executeHvyCliCommand(document, session, 'rg -l "Alpha fake" /body/getting-started /body/reference');
  expect(rg.output).toBe(expectedFiles);

  const grep = await executeHvyCliCommand(document, session, 'grep -rl --include "text.txt" "Alpha fake" /body/getting-started /body/reference');
  expect(grep.output).toBe(expectedFiles);
});

test('grep --exclude skips matching files', async () => {
  const document = createTwoSectionCliTestDocument();

  const result = await executeHvyCliCommand(document, createHvyCliSession(), 'grep -rl --exclude "*.txt" "Alpha fake" /body');

  expect(result.output).toBe('');
});

test('ls lists every path operand under its own header', async () => {
  const document = createTwoSectionCliTestDocument();

  const result = await executeHvyCliCommand(document, createHvyCliSession(), 'ls /body/getting-started/intro /body/reference/details/text.txt');

  expect(result.output).toMatch(/^\/body\/getting-started\/intro:\ntype name \[editable\] \| description \| preview\n(?:.*\n)*file text\.txt \[w\]/);
  expect(result.output).toContain('\n\n/body/reference/details/text.txt:\nfile text.txt [w]');
});
