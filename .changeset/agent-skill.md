---
"notcms": minor
---

Add a skill that teaches AI coding agents to use NotCMS: querying content, updating the generated schema, keeping the secret key on the server, and filtering out unpublished pages.

- `npx notcms skills` asks where to add it: `.claude/skills` for Claude Code, or `.agents/skills` for Codex, Cursor, GitHub Copilot and others. `npx notcms skills claude agents` adds it without asking.
- `notcms init` offers it when the project already uses one of these agents. Otherwise it only mentions the command.
- A skill file that differs from the packaged one is never replaced without confirmation.
