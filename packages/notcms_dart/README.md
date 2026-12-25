# NotCMS for Dart and Flutter

[NotCMS](https://www.notcms.com) turns Notion databases into a CMS. This
package reads them from Dart and Flutter: list pages, filter and sort them, and
get each page's content as Markdown.

It offers the same queries as the
[TypeScript SDK](https://www.npmjs.com/package/notcms) (`list`, `getFirst`,
`get`) and a `pull` command that generates typed property classes from your
databases.

> This package is a preview and is not on pub.dev yet. Install it from Git as
> shown below.

## Install

```yaml
# pubspec.yaml
dependencies:
  notcms:
    git:
      url: https://github.com/qqpann/notcms.git
      path: packages/notcms_dart
```

It needs Dart 3.7 or later (Flutter 3.29 or later) and runs on every platform,
including the web.

## Credentials

Create a secret under **Workspace Secrets** in the
[dashboard](https://dash.notcms.com/). You need the secret key and the
workspace ID.

**A secret key can read every database registered in the workspace, including
pages you have not published.** Anything compiled into an app that users
install can be extracted from it, and `--dart-define` values are compiled in.
Before you ship the key in a mobile, desktop or web app, check that:

- every database registered in that workspace is meant to be public, and
- one rate limit shared by all of your users is enough (600 requests per 60
  seconds per key).

Otherwise call NotCMS from your own server (for example a Dart server or a
Cloud Function) and have the app call that server.

## Generate a typed client

Put the credentials in `.env` or `.env.local` (and keep that file out of Git),
or set them as environment variables:

```env
NOTCMS_SECRET_KEY=your-secret-key
NOTCMS_WORKSPACE_ID=your-workspace-id
```

Then run:

```sh
dart run notcms pull
```

This writes `lib/notcms/schema.dart` with a `NotCMS` class that has one member
per database and one typed getter per property. Run it again when you add a
database or change properties in Notion. In CI, `dart run notcms pull --check`
exits with 1 when the file is out of date. Use `--output <PATH>` for another
location.

```dart
import 'notcms/schema.dart';

final nc = NotCMS(
  secretKey: const String.fromEnvironment('NOTCMS_SECRET_KEY'),
  workspaceId: const String.fromEnvironment('NOTCMS_WORKSPACE_ID'),
);

final result = await nc.blog.list(
  where: {'published': true},
  sort: const NotCMSSort.desc('released_at'),
);
for (final post in result.dataOrThrow) {
  print('${post.title} ${post.properties.slug}');
}
```

Both arguments default to the `--dart-define` values of the same names, so
`NotCMS()` works when you build with
`--dart-define=NOTCMS_SECRET_KEY=... --dart-define=NOTCMS_WORKSPACE_ID=...`.

Dart identifiers are ASCII, so a database or property whose name has no ASCII
letters or digits (for example a Japanese name) gets no generated member. The
generated file has a comment showing how to read it by name:
`client.database('...')` and `properties.raw.string('タイトル')`.

| Property type | Getter type |
| --- | --- |
| checkbox | `bool?` |
| number | `num?` |
| title, rich_text, select, status, url, email, phone_number, unique_id, created_by, last_edited_by | `String?` |
| date, created_time, last_edited_time | `String?` (use `raw.dateTime(name)` for a `DateTime`) |
| multi_select, files, people, relation | `List<String>?` |
| formula | `Object?` (String, num or bool) |
| rollup | `Object?` (num, String or a list of strings) |

## Use it without generated code

```dart
import 'package:notcms/notcms.dart';

final client = NotCMSClient(secretKey: '...', workspaceId: '...');
final blog = client.database('your-database-id');

final result = await blog.list();
for (final post in result.dataOrThrow) {
  print(post.properties.string('slug'));
  print(post.properties.boolean('published'));
  print(post.properties.stringList('tags'));
}
```

The database ID is the `id` shown for the database in the generated schema of
either SDK.

## Queries

```dart
// Pages without content.
await nc.blog.list();

// Pages with Markdown content, in one request.
await nc.blog.list(includeContent: true);

// The first matching page with content; the data is null when none match.
await nc.blog.getFirst(where: {'slug': 'hello-world', 'published': true});

// One page by its ID, with content.
await nc.blog.get('page-id');

// Up to 100 pages by ID, for example the pages of a relation.
await nc.writers.list(where: {'id': {'in': post.properties.writers ?? []}});
```

`where` takes the same conditions as the TypeScript SDK, combined with AND. A
`DateTime` is sent as a UTC timestamp.

| Condition | Property types |
| --- | --- |
| A value, `{'equals': v}`, `{'not_equals': v}` | checkbox, number, strings, formula |
| `{'is_empty': true}`, `{'is_not_empty': true}` | All types |
| `{'contains': v}` | multi_select |
| `{'before': d}`, `{'after': d}`, `{'on_or_before': d}`, `{'on_or_after': d}` | date, created_time, last_edited_time |

See [List Items](https://docs.notcms.com/en/usage/list) for how empty values,
dates and sorting behave. The API checks property names and conditions and
answers with HTTP 400 for an invalid one.

`content` is the Markdown written in Notion, including raw HTML and any URL.
Sanitize it if you render it as HTML.

## Errors

Queries do not throw for network, HTTP or decoding errors. They return a
`NotCMSResult`, which is a `NotCMSSuccess` or a `NotCMSFailure`:

```dart
final result = await nc.blog.list();
switch (result) {
  case NotCMSSuccess(data: final posts):
    print(posts.length);
  case NotCMSFailure(:final error, :final statusCode, :final retryAfter):
    if (statusCode == 429 || statusCode == 503) {
      // Try again after retryAfter.
    }
    print(error.message);
}
```

`result.dataOrThrow` returns the data or throws the `NotCMSException`. The SDK
does not retry. See
[Errors and Rate Limits](https://docs.notcms.com/en/usage/errors-and-rate-limits)
for the limits.

## Differences from the TypeScript SDK

- Results are a `NotCMSResult` instead of a `[data, error, response]` tuple.
- `where` and `sort` are checked by the API at run time, not by the compiler.
- select, status and multi_select values are `String`; the generated getter's
  doc comment lists the options.
- The CLI has `pull` only. There is no `init` or browser `login`; copy the
  credentials from the dashboard.
- `list` also accepts `limit`.
