# Pythia Workspace Path Registry

Path zones for this workspace. Format:
- `## Zone-Name` — H2 section header = zone key
- `- path/or/glob` — plain path entry
- `- path/or/glob  source: other/path` — generated-cache entry with source annotation
- `- path/or/glob  command: script/from/repo-root [args]` — Post-commands: basename globs only; post.js also requires isPythiaSyncMarkdownRelPath (`.pythia/**/*.md` excluding runtime, config, backups, README). Edited-file appended as final arg; stderr warn-only (hook exit 0).

Any line that does not start with `- ` inside a zone section is ignored.
A zone section ends at the next `## ` header or EOF.

## Edit source

- skills/
- assets/instructions.md

## Generated cache

- .claude/skills  source: skills/
- .agents/skills  source: skills/
- .cursor/skills  source: skills/
- CLAUDE.md  source: assets/instructions.md
- AGENTS.md  source: assets/instructions.md

## Protected

- .pythia/workflows/**
- .pythia/config/settings.md
- .pythia/config/paths.md
- .pythia/README.md

## Runtime

- .pythia/runtime/**
- .pythia/backups/**

## Workflow docs

- .pythia/workflows/*.plan.md  checker: links.js, plan-version-log.js, plan-numbering.js, cross-refs.js, plans-index.js, inputs-fresh.js, structure.js, artifact-metadata.js, refs-owned.js
- .pythia/workflows/*.review.md  checker: role-boundary.js, links.js, inputs-fresh.js, structure.js, artifact-metadata.js, refs-owned.js
- .pythia/workflows/*.implementation.md  checker: role-boundary.js, links.js, inputs-fresh.js, structure.js, artifact-metadata.js, refs-owned.js
- .pythia/workflows/*.audit.md  checker: role-boundary.js, links.js, inputs-fresh.js, structure.js, artifact-metadata.js, refs-owned.js
- .pythia/workflows/*.context.md  checker: links.js, inputs-fresh.js, artifact-metadata.js, refs-owned.js
- .pythia/workflows/*feat-*.md  checker: links.js, inputs-fresh.js, artifact-metadata.js, refs-owned.js
- .pythia/workflows/*.retro.md  checker: links.js, inputs-fresh.js, artifact-metadata.js, refs-owned.js
- .pythia/scopes/**/*.develop.md  checker: develop-artifact.js, refs-owned.js
- .pythia/scopes/**/*.code-review.md  checker: review-artifact.js, refs-owned.js

## Post-commands

- *.md  command: .pythia/runtime/inputs.js sync

## Scripts

- tools/bin/inputs.js
- tools/checks/
- tools/hooks/
