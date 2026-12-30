---
"notcms": minor
---

Queries now return a `NotCMSError` when the API answers with an error status. It extends `Error`, keeps the same message, and adds `status`, `statusText` and `body` (the parsed JSON body, or the text). The client also accepts an `onError` option: pass `null` to turn off the built-in `console.error` logging, or a function to send errors to your own logger. The default logging is unchanged.
