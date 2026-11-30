---
"notcms": patch
---

Share one internal API request helper between the SDK client and the CLI. The API host is now read from `NOTCMS_API_HOST` when a request is made instead of when the module loads, a trailing slash on `NOTCMS_API_HOST` no longer produces a double slash, and the CLI encodes the workspace ID in the schema URL like the SDK does.
