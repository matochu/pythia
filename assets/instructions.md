# Project Instructions ({tool})

Single source of {tool} instructions for this repository. Skills live in `{skillsPath}`.

## General Rules

- Reply to the user in the language of the user's message. Repo and kernel files are English; that never changes the reply language. Document language is set separately in `.pythia/config/settings.md` (chat vs document language may differ).
- Review provided project docs/resources before decisions and cite file paths.

## Kernel bootstrap

When `.pythia/config/paths.md` defines a **Kernel** zone, read `.pythia/kernel/entry.md` at the start of kernel-governed work (scope/track/workflow resolution). Follow its registry → manifest → cold-resolution chain. Route build/fix/change requests through `/pythia:action` rather than inventing ad-hoc scope or track shapes.

## Trailing Refs — Machine-Owned (Hard Rule)

Trailing `## References`/`## Used by` sections in `.pythia/**/*.md` are machine-owned by `inputs.js sync` — never hand-edit them. Full contract: `.pythia/kernel/meta/artifacts.rule.md` §Write Boundary.
