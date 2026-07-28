import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, cpSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { parseZones, parseEntryBody, unescapeMdPath, zone, generatedCachePaths, protectedPaths, deriveSurfacesAndSubstitutions, loadZones, checkerBasenames, forEachWorkflowChecker } from '../paths.js';

const PKG_PATHS_MD = resolve('assets/base/config/paths.md');
const VSCODE_FORMATTED_MD = resolve('tools/cli/tests/fixtures/paths-md-vscode-formatted.md');

const SAMPLE = `
# Pythia Workspace Path Registry

## Edit source

- skills/
- assets/instructions.md

## Generated cache

- .claude/skills  source: skills/
- .agents/skills  source: skills/
- CLAUDE.md  source: assets/instructions.md
- AGENTS.md  source: assets/instructions.md

## Protected

- .pythia/workflows/**
- .pythia/config/settings.md

## Runtime

- .pythia/runtime/**

## Workflow docs

- *.plan.md  checker: links.js, plan-version-log.js, plan-numbering.js, cross-refs.js, plans-index.js, inputs-fresh.js, structure.js, artifact-metadata.js
- *.review.md  checker: role-boundary.js, links.js, inputs-fresh.js, structure.js, artifact-metadata.js
- *.implementation.md  checker: role-boundary.js, links.js, inputs-fresh.js, structure.js, artifact-metadata.js
- *.audit.md  checker: role-boundary.js, links.js, inputs-fresh.js, structure.js, artifact-metadata.js
- *.context.md  checker: links.js, inputs-fresh.js, artifact-metadata.js
- feat-*.md  checker: links.js, inputs-fresh.js, artifact-metadata.js
- *.retro.md  checker: links.js, inputs-fresh.js, artifact-metadata.js

## Scripts

- tools/inputs.js
- tools/checks/
`;

describe('parseZones', () => {
  it('returns all zone keys', () => {
    const zones = parseZones(SAMPLE);
    expect([...zones.keys()]).toEqual([
      'Edit source',
      'Generated cache',
      'Protected',
      'Runtime',
      'Workflow docs',
      'Scripts',
    ]);
  });

  it('parses plain entries', () => {
    const zones = parseZones(SAMPLE);
    expect(zone(zones, 'Edit source')).toEqual([
      { path: 'skills/' },
      { path: 'assets/instructions.md' },
    ]);
  });

  it('parses entries with source annotation', () => {
    const zones = parseZones(SAMPLE);
    const cached = zone(zones, 'Generated cache');
    expect(cached[0]).toEqual({ path: '.claude/skills', source: 'skills/' });
    expect(cached[2]).toEqual({ path: 'CLAUDE.md', source: 'assets/instructions.md' });
  });

  it('parses entries with checker annotation', () => {
    const zones = parseZones(SAMPLE);
    const docs = zone(zones, 'Workflow docs');
    expect(docs[0]).toEqual({
      path: '*.plan.md',
      checker: 'links.js, plan-version-log.js, plan-numbering.js, cross-refs.js, plans-index.js, inputs-fresh.js, structure.js, artifact-metadata.js',
    });
    expect(docs[1]).toEqual({
      path: '*.review.md',
      checker: 'role-boundary.js, links.js, inputs-fresh.js, structure.js, artifact-metadata.js',
    });
    expect(docs[2]).toEqual({
      path: '*.implementation.md',
      checker: 'role-boundary.js, links.js, inputs-fresh.js, structure.js, artifact-metadata.js',
    });
    expect(docs[3]).toEqual({
      path: '*.audit.md',
      checker: 'role-boundary.js, links.js, inputs-fresh.js, structure.js, artifact-metadata.js',
    });
    expect(docs[4]).toEqual({
      path: '*.context.md',
      checker: 'links.js, inputs-fresh.js, artifact-metadata.js',
    });
    expect(docs[5]).toEqual({ path: 'feat-*.md', checker: 'links.js, inputs-fresh.js, artifact-metadata.js' });
    expect(docs[6]).toEqual({ path: '*.retro.md', checker: 'links.js, inputs-fresh.js, artifact-metadata.js' });
  });

  it('package asset paths.md has workflow doc checker entries', () => {
    const zones = parseZones(readFileSync(PKG_PATHS_MD, 'utf8'));
    const docs = zone(zones, 'Workflow docs');
    expect(docs.map((d) => d.path)).toEqual([
      '.pythia/workflows/*.plan.md',
      '.pythia/workflows/*.review.md',
      '.pythia/workflows/*.implementation.md',
      '.pythia/workflows/*.audit.md',
      '.pythia/workflows/*.context.md',
      '.pythia/workflows/*feat-*.md',
      '.pythia/workflows/*.retro.md',
      '.pythia/scopes/**/*.develop.md',
      '.pythia/scopes/**/*.code-review.md',
    ]);
    expect(docs[1].checker).toContain('role-boundary.js');
    for (const doc of docs) {
      expect(doc.checker).toContain('refs-owned.js');
    }
  });

  it('every generated-cache entry has source', () => {
    const zones = parseZones(SAMPLE);
    const cached = zone(zones, 'Generated cache');
    expect(cached.every((e) => e.source)).toBe(true);
  });

  it('silently skips malformed entries (no - prefix)', () => {
    const zones = parseZones('## Zone\npath/no/dash\n- valid/path\n');
    expect(zone(zones, 'Zone')).toEqual([{ path: 'valid/path' }]);
  });

  it('silently skips zone header typos (not ## prefix)', () => {
    const zones = parseZones('### Not a zone\n- something\n');
    expect(zones.size).toBe(0);
  });

  it('returns empty map for empty content', () => {
    expect(parseZones('').size).toBe(0);
  });

  it('parses VS Code–formatted paths.md (escaped globs, shorthand colon, optional checker)', () => {
    const zones = parseZones(readFileSync(VSCODE_FORMATTED_MD, 'utf8'));
    const docs = zone(zones, 'Workflow docs');
    expect(docs[0]).toEqual({
      path: '*.plan.md',
      checker: 'links.js, plan-version-log.js, plan-numbering.js, cross-refs.js, plans-index.js, inputs-fresh.js, structure.js, artifact-metadata.js',
    });
    expect(docs[1].checker).toContain('role-boundary.js');
    expect(docs[6]).toEqual({ path: '*.retro.md', checker: 'links.js, inputs-fresh.js, artifact-metadata.js' });
    expect(zone(zones, 'Generated cache')[0]).toEqual({ path: '.claude/skills', source: 'skills/' });
    expect(protectedPaths(zones)[0]).toBe('.pythia/workflows/**');
    expect(zone(zones, 'Runtime')[0].path).toBe('.pythia/runtime/**');
  });

  it('parses single-space source: and double-space checker: (legacy)', () => {
    const zones = parseZones(`
## Generated cache
- .claude/skills source: skills/
## Workflow docs
- *.plan.md  checker: structure.js
- *.review.md: role-boundary.js, links.js
`);
    expect(zone(zones, 'Generated cache')[0].source).toBe('skills/');
    expect(zone(zones, 'Workflow docs')[0].checker).toBe('structure.js');
    expect(zone(zones, 'Workflow docs')[1].checker).toContain('role-boundary.js');
  });

  it('plain path entries have no checker or source', () => {
    expect(parseEntryBody('skills/')).toEqual({ path: 'skills/' });
    expect(parseEntryBody('tools/checks/')).toEqual({ path: 'tools/checks/' });
  });

  it('unescapeMdPath normalizes markdown \\* escapes', () => {
    expect(unescapeMdPath('\\*.plan.md')).toBe('*.plan.md');
    expect(unescapeMdPath('.pythia/workflows/\\*\\*')).toBe('.pythia/workflows/**');
    expect(unescapeMdPath('feat-\\*.md')).toBe('feat-*.md');
  });
});

describe('parseEntryBody command:', () => {
  it('parses command: key as a first-class field', () => {
    expect(parseEntryBody('*.plan.md  command: .pythia/runtime/inputs.js sync')).toEqual({
      path: '*.plan.md',
      command: '.pythia/runtime/inputs.js sync',
    });
  });
});

describe('generatedCachePaths', () => {
  it('returns only paths with source annotation', () => {
    const zones = parseZones(SAMPLE);
    expect(generatedCachePaths(zones)).toEqual([
      '.claude/skills',
      '.agents/skills',
      'CLAUDE.md',
      'AGENTS.md',
    ]);
  });
});

describe('protectedPaths', () => {
  it('returns protected zone paths', () => {
    const zones = parseZones(SAMPLE);
    expect(protectedPaths(zones)).toEqual(['.pythia/workflows/**', '.pythia/config/settings.md']);
  });
});

describe('deriveSurfacesAndSubstitutions', () => {
  it('derives all registry skill surfaces including cursor', () => {
    const zones = parseZones(SAMPLE);
    const { surfaces } = deriveSurfacesAndSubstitutions(zones);
    expect(surfaces).toEqual(['.claude/skills', '.agents/skills']);
  });

  it('defaultSurfaces excludes cursor (opt-in)', () => {
    const zones = parseZones(SAMPLE);
    const { defaultSurfaces } = deriveSurfacesAndSubstitutions(zones);
    expect(defaultSurfaces).toEqual(['.claude/skills', '.agents/skills']);
    expect(defaultSurfaces).not.toContain('.cursor/skills');
  });

  it('derives correct substitutions', () => {
    const zones = parseZones(SAMPLE);
    const { substitutions } = deriveSurfacesAndSubstitutions(zones);
    expect(substitutions).toHaveLength(2);
    expect(substitutions[0]).toMatchObject({ file: 'CLAUDE.md', tool: 'Claude Code', skillsPath: '.claude/skills' });
    expect(substitutions[1]).toMatchObject({ file: 'AGENTS.md', tool: 'agent', skillsPath: '.agents/skills' });
  });
});

describe('checkerBasenames', () => {
  it('splits comma list and strips directory prefixes', () => {
    expect(checkerBasenames('links.js, checks/role-boundary.js')).toEqual([
      'links.js',
      'role-boundary.js',
    ]);
  });

  it('returns empty for missing field', () => {
    expect(checkerBasenames(undefined)).toEqual([]);
  });
});

describe('forEachWorkflowChecker', () => {
  it('invokes callback for each workflow doc checker basename', () => {
    const zones = parseZones(SAMPLE);
    const seen = [];
    forEachWorkflowChecker(zones, (base) => seen.push(base));
    expect(seen).toContain('structure.js');
    expect(seen).toContain('artifact-metadata.js');
    expect(seen).toContain('role-boundary.js');
    expect(seen.filter((b) => b === 'links.js').length).toBeGreaterThan(1);
  });
});

describe('loadZones', () => {
  it('falls back to materialized package-paths.md when workspace copy is absent', () => {
    const root = mkdtempSync(join(tmpdir(), 'pythia-loadzones-'));
    try {
      mkdirSync(join(root, '.pythia', 'runtime'), { recursive: true });
      cpSync(PKG_PATHS_MD, join(root, '.pythia', 'runtime', 'package-paths.md'));
      const docs = zone(loadZones(root), 'Workflow docs');
      expect(docs.map((d) => d.path)).toContain('.pythia/workflows/*.context.md');
      expect(docs[0].checker).toContain('structure.js');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
