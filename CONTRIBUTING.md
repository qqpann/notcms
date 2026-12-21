# Contribution Guide

## Local development

Use Node 26.13.0 and pnpm 12.18.0.

```sh
pnpm install

# rebuild the SDK and bundled CLI while you code
pnpm dev

# run the SDK, Sync Action and script tests
pnpm test
```

Make sure to check and test before submitting a PR.

```sh
pnpm check
pnpm typecheck
pnpm test
```

`pnpm test` runs the SDK unit tests, the sync Action tests, and every
`scripts/*.test.mjs` test. It builds the SDK first, because some script tests
check the built package. To run only the script tests, run `pnpm test:scripts`
after `pnpm build`. CI runs the same command, so a new `scripts/*.test.mjs` file
is picked up without any other change.

`packages/notcms-kit` is the deprecated standalone CLI. The CLI now ships in
`notcms` (`npx notcms <command>`), so new work belongs in `packages/notcms`.

### Dart package

`packages/notcms_dart` is the Dart and Flutter SDK. It is not part of the pnpm
workspace and has no changeset; its version is in `pubspec.yaml` and
`CHANGELOG.md`. Use Dart 3.7 or later.

```sh
cd packages/notcms_dart
dart pub get
dart format .
dart analyze --fatal-infos
dart test
```

After changing the generator, run `dart run tool/update_fixture.dart` and
review the diff of `test/fixtures/schema.g.dart`. Keep its queries in step
with `packages/notcms/src/client.ts`.

## Changesets (Version Management)

This project uses [Changesets](https://github.com/changesets/changesets) for version management and changelog generation.

**Changes to the published SDK or bundled CLI must include a changeset.** Workflow-only, documentation-only and private Action changes use their own validation/release process. The CLI bundles the packages it imports from the SDK's `devDependencies` (such as `commander` and `@inquirer/prompts`) into `dist/cli.cjs`, so updating one of them changes the published package and needs a patch changeset too.

`scripts/changesets-version.test.mjs` runs `changeset version` on a fixture with this repository's `.changeset/config.json`. If it fails after a Changesets upgrade or a config change, the Version Packages PR would fail the same way.

### TypeScript toolchain

Run `pnpm typecheck` to check all workspaces with TypeScript 7.0.2. The SDK,
Sync Action and blog scripts explicitly invoke the workspace-root compiler;
`notcms-kit` also uses TypeScript 7.

The SDK, Sync Action and blog retain TypeScript 6.0.3 as a build dependency.
The documentation checker, tsup declaration bundler, ncc and Next.js use its
JavaScript compiler API, which TypeScript 7 does not provide. Keep these local
pins until those tools support the native compiler. Their build-time checks
remain enabled in addition to TypeScript 7 typechecking. Running a bare `tsc`
inside those packages uses the compatibility compiler; use the package's
`typecheck` script for TypeScript 7.

### How to add a changeset

1. After making your changes, run:

   ```bash
   pnpm changeset
   ```

2. Select the packages being changed (use spacebar to select, enter to confirm)

3. Choose the version bump type:
   - `patch` - Bug fixes, minor improvements
   - `minor` - New features (backwards compatible)
   - `major` - Breaking changes

4. Write a brief description of your changes (this will appear in the CHANGELOG)

5. Commit the generated changeset file along with your changes:

   ```bash
   git add .changeset/
   git commit -m "chore: add changeset"
   ```

### Release Process

When changes with changesets are merged to `main`:

1. A "Version Packages" PR is automatically created
2. This PR updates versions and CHANGELOGs
3. After merge, packages are staged; an owner must approve npm publication as described in [staged publishing](./maintainers/npm-staged-publishing.md).


## Documentation

- Start with the concept or decision the reader needs to understand.
- Show the smallest example that explains that point. Omit unrelated setup and page boilerplate.
- Introduce the common case before alternatives and edge cases. Link to setup guides and references instead of repeating them.
- Keep runnable applications in `examples/` and verify those source files. Do not couple their tests to prose or section order.
- Use bullets for independent changes in PR descriptions and changesets. Add a short code example when an API change affects how users write code.
- Write documentation in English by default. Add Japanese alongside English only when explicitly requested, keeping the meaning and API examples aligned. Preserve existing translated files and explicitly multilingual deliverables in their intended language.

For structure, see Drizzle's [schema](https://orm.drizzle.team/docs/sql-schema-declaration),
[select](https://orm.drizzle.team/docs/select), and [migrations](https://orm.drizzle.team/docs/migrations) guides.

### Publishing and checking documentation

The public site at `https://docs.notcms.com` is built by Mintlify from this
repository's `main` branch, with `docs` as the configured subdirectory.
`docs/docs.json` owns navigation and site settings; `docs/en/` and `docs/ja/`
own the public prose. Mintlify serves every Markdown file under `docs/`, even
when it is not in the navigation, so maintainer notes belong in `maintainers/`;
`check:docs` rejects Markdown outside the language directories. The private
NotCMSApp repository owns the marketing site's links, not these pages. A documentation PR merged here can publish
independently of an npm release. Do not describe an unreleased API as available;
state the first published version when introducing a new feature.

Before opening a PR that changes the public documentation, run:

```sh
pnpm test:docs
pnpm check:docs
```

`check:docs` checks page/navigation links and site configuration assets against local files, English sources for translated pages,
and selected code examples against the SDK source. Put the invisible MDX comment
`{/* docs-check */}` immediately before a self-contained `ts` or `typescript`
fence to include it. Core guides must retain at least one checked example.
Examples may import `./notcms/schema`; the checker supplies the illustrative
schema from `scripts/docs-schema.ts`. Add real properties to that fixture only
when the guide explains them. Other imports must resolve normally; do not stub
SDK methods or weaken types to pass the check. Examples are compiled, never run.

Use `https://www.notcms.com` for marketing-site links. The checker rejects the
bare `notcms.com` host in public MDX and site configuration, including logo and
navigation URLs. As of 2026-10-14, Vercel returns `DEPLOYMENT_NOT_FOUND` for the root domain;
its DNS/redirect setup is managed separately from Mintlify and this repository.

This check does not validate external websites, fragments, Markdown rendering,
framework-specific route behavior, or every unmarked code fence. Keep complete
applications in `examples/` and run their checks when changing them. In the
Mintlify PR preview, confirm navigation and code blocks in each affected language. After
merging, confirm the deployment in Mintlify Activity and open the published
pages. An HTTP 200 alone does not prove that the latest content was deployed.
