# Contributing to tag-ontology

Thank you for helping with `tag-ontology`, the library and CLI behind the [Tag Ontology Obsidian plugin](https://github.com/tag-ontology/obsidian-tag-ontology) and the [TOW agent skills](https://github.com/tag-ontology/tag-ontology-wiki). By participating, you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

Report bugs and feature requests in [issues](https://github.com/tag-ontology/tag-ontology/issues). Report plugin issues in the plugin's repository.

## Development setup

Requires Node.js 22.18.0 or later (tests use native TypeScript type stripping) and npm 10 or later.

```sh
git clone https://github.com/tag-ontology/tag-ontology.git
cd tag-ontology
npm ci
npm run build
node packages/tag-ontology/dist/cli/main.js check --root /path/to/vault
```

The repository is an npm workspace with two packages:

- `packages/tag-ontology` (`tag-ontology`): the library and CLI. Its source has layers, and imports only go one way: `cli → vault → core`, and `view → core`. `src/core` and `src/view` use no Node, Obsidian or DOM API, so any host can run them. `src/vault` reads files. `src/cli` parses arguments and prints.
- `packages/ui` (`@tag-ontology/ui`): the browser graph views the editors share. It draws the `tag-ontology/view` models and may use the DOM, but no Node, Obsidian or VS Code API.

`npm run lint` enforces the import boundaries, and the type check keeps DOM types out of `tag-ontology`. The root scripts run each check for both packages.

To try a change in the plugin or another project before it is published, link the checkout:

```sh
npm run build
cd ../obsidian-tag-ontology && npm link ../tag-ontology/packages/tag-ontology ../tag-ontology/packages/ui
```

## Checks

Run these before opening a pull request, on the system you have:

```sh
npm run lint            # 0 errors
npm run typecheck
npm test
npm run build
npm run check:package   # inspect and install the actual npm tarballs
```

When the change reads or writes files, or handles paths, also run the file tests on other kinds of disks:

```sh
npm run test:disks
```

It makes the disks for the run and removes them afterwards:

| System | Disks | Needs |
| --- | --- | --- |
| macOS | exFAT, FAT32, case-sensitive APFS | nothing more |
| Windows | exFAT, a network share | an administrator terminal, and the drive letters `X:` and `Y:` free |
| Linux | exFAT | `mkfs.exfat` (`exfatprogs`) and `sudo` |

You don't need all three systems. CI runs every check on Linux with Node 22.18.0 and 24, and the tests of `tag-ontology` with `test:disks` on Windows, Linux and macOS.

## Pull requests

1. Branch from `dev` and target `dev`. `main` holds released versions.
2. Keep each pull request to one change.
3. Write commit messages and pull request titles in [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/).
4. Fill in the [template](.github/PULL_REQUEST_TEMPLATE.md). Under **How I tested it**, check only the commands and systems you ran yourself, and say what is not tested.
5. Add tests that fail without the change, or explain why there are none.
6. A change to a command, a JSON field or an exit code updates [`docs/cli.md`](docs/cli.md), the versioned CLI contract, in the same pull request. Add a line under `## Unreleased` in the changelog of the package you changed: [`tag-ontology`](packages/tag-ontology/CHANGELOG.md) or [`@tag-ontology/ui`](packages/ui/CHANGELOG.md).
7. You are responsible for every line, including any that AI wrote. Review it before you ask others to.

### Before merging

The Linux and Windows jobs have to pass; GitHub enforces it. The macOS job is not enforced, because GitHub sometimes has no macOS machine free and cancels it. Maintainers merge only when the macOS tests passed for the same commit, in CI or with `npm test` and `npm run test:disks` on a Mac. A macOS job that ran and failed always has to be fixed.

Contributions are licensed under the [Apache License 2.0](LICENSE).

## Releasing to npm

Each package is released on its own, by a tag:

| Tag | Publishes |
| --- | --- |
| `tag-ontology-X.Y.Z` | `tag-ontology` from `packages/tag-ontology` |
| `tag-ontology-ui-X.Y.Z` | `@tag-ontology/ui` from `packages/ui` |

`@tag-ontology/ui` depends on an exact `tag-ontology` version, so a release that needs a new core publishes `tag-ontology` first.

### Authentication

Both packages publish through [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) (OIDC). The repository holds no npm token. Each package has a trusted publisher on npmjs.com with these values:

- Publisher: GitHub Actions
- Organization/user: `tag-ontology`
- Repository: `tag-ontology`
- Workflow filename: `publish-package.yml`
- Environment: empty
- Allowed actions: `npm publish`

`repository.url` in each `package.json` must match this repository, and the repository must be public for npm to record provenance. A new or replaced trusted publisher must publish successfully within two days, or it expires.

npm attaches a trusted publisher only to a package that already exists, so a new package's first version is published by hand from a maintainer's account (`npm login`, then `npm publish --workspace=<name> --access public` from the reviewed commit), and the trusted publisher is added afterwards. That first version has no provenance; every later one does.

### Publish a version

1. On a branch from `dev`, run `npm version X.Y.Z --no-git-tag-version --workspace=<name>` for each package to release, update the exact `tag-ontology` version in `packages/ui/package.json` when the core changes, and move each package's `## Unreleased` changelog entries under `## X.Y.Z — YYYY-MM-DD`. Merge it into `dev` after the checks pass.
2. Open a pull request from `dev` into `main` and merge it with a merge commit.
3. Confirm `npm run check:package` passes and inspect `npm publish --workspace=<name> --access public --dry-run`.
4. Tag the merge commit on `main` and push the tag, one per package, `tag-ontology` first:

   ```sh
   git tag tag-ontology-X.Y.Z origin/main
   git push origin tag-ontology-X.Y.Z
   git tag tag-ontology-ui-X.Y.Z origin/main
   git push origin tag-ontology-ui-X.Y.Z
   ```

The [publish workflow](.github/workflows/publish-package.yml) runs the checks on Node 22.18.0 and 24, verifies that the tag matches the package version, rebuilds, and runs `npm publish --workspace=<name> --access public --provenance`.

### Publish a prerelease

1. Follow step 1 above with version `X.Y.Z-next.N` and merge it into `dev`.
2. Do not merge `dev` into `main` (`main` keeps full releases only).
3. Confirm `npm run check:package` passes and inspect `npm publish --workspace=<name> --access public --tag next --dry-run`.
4. Tag the merge commit on `dev` and push the tag:

   ```sh
   git tag tag-ontology-X.Y.Z-next.N origin/dev
   git push origin tag-ontology-X.Y.Z-next.N
   ```

The workflow detects the `-` in `X.Y.Z-next.N` and publishes with `--tag next`. In addition to the checks below, verify `latest` did not change:

```sh
npm view tag-ontology dist-tags --json --prefer-online
```

### Verify the registry result

```sh
npm view tag-ontology@X.Y.Z version _npmUser dist.integrity --json --prefer-online
npm install tag-ontology@X.Y.Z --prefer-online   # in an empty folder
npx --no-install tag-ontology --version
npm audit signatures
```

`--prefer-online` matters right after a release, because the local npm cache may still hold the metadata from before it. `npm audit signatures` should report a verified attestation from this repository's workflow.

If publishing fails, keep the tag at the same reviewed commit, fix the npm configuration and rerun the failed workflow. Never publish a different source under the same version. npm shows the README from the published tarball, so README changes reach the npm page only with the next version.
