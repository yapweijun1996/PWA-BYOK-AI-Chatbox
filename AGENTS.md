Read [CONTEXT.md](CONTEXT.md) first.

# AGENTS.md

## Locked design decisions (owner rule, 2026-12-15)

- Do NOT make major layout or design changes unless the user explicitly asked for them in this task. Major = docking or squeezing the page, reserving page space, navigation structure, widget form factor (floating vs docked vs full screen), adding or removing major sections.
- A bug fix changes only what the bug needs. Do not add new layout behaviour on the side.
- Anything the user already decided is locked. Read docs/decisions/ui-locked.md if it exists, and the project memory, before any UI change. Changing a locked item needs the user approval first: stop and ask, do not code it.
- Known locked example: the website chat on desktop is a floating bottom-right window (no side panel, no page squeeze).
