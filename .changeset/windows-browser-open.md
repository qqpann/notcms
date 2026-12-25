---
"notcms": patch
---

`notcms login` no longer opens the browser through `cmd /c start` on Windows, so characters such as `&` or `%` in the login URL cannot be interpreted as shell commands.
