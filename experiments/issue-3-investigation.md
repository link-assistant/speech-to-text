# Issue #3: skipped npm release

## Requirements and evidence

| Requirement                                                            | Implementation                                                                                                                    | Verification                                                                                                                   |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Trigger a release with a changeset                                     | `.changeset/repair-first-npm-release.md` requests a patch release                                                                 | `node scripts/validate-changeset.mjs` accepts exactly one changeset                                                            |
| Recover an unpublished version after versioning consumed its changeset | Both publishing steps run without depending on version-step outputs; the publisher reads package name/version from `package.json` | `npm run test:release` checks both workflows and executes the CLI against a mocked npm registry with no `.changeset` directory |
| Bootstrap the first publish with a granular npm credential             | Both jobs pass `NPM_TOKEN` as `NODE_AUTH_TOKEN`; missing credentials produce an actionable error                                  | Offline bootstrap-token and missing-token tests; live credential-free invocation fails with the documented instructions        |
| Switch to trusted publishing after bootstrap                           | Node 22, npm 11, existing `id-token: write`, and maintainer commands in `docs/releases.md`                                        | Offline existing-package/no-token case; live npm configuration remains blocked by missing npm access                           |
| Remove the bootstrap secret/token after configuring trust              | Maintainer instructions include deleting the repository secret and revoking the npm token                                         | Pending the first publish; no token or secret exists in this environment                                                       |

## Reproduction

On the original `main` revision, `.changeset` has no pending changesets and
`package.json` declares version 0.2.0. The automatic release skips versioning, then
skips publishing because neither version-step output is set. Both the publishing
script and the manual-changeset generator also contain the placeholder name
`my-package`.

On December 4, 2026, `npm view @link-assistant/speech-to-text --json` returned
`E404`. `gh secret list --repo link-assistant/speech-to-text` returned no secrets,
`NPM_TOKEN` and `NODE_AUTH_TOKEN` were absent, and `npm whoami` returned
`ENEEDAUTH`. Running the repaired publisher without a credential fails before any
publish attempt and explains how to set up the bootstrap secret.

The historical successful run 25760669762 reports success through the GitHub API,
but its downloadable logs have expired (`HTTP 410`), so its exact publishing
behavior cannot be reconstructed from logs.

## Regression verification

The workflow regression cases can be run against the original workflow:

```bash
git show origin/main:.github/workflows/release.yml > /tmp/speech-release-before.yml
RELEASE_WORKFLOW_FILE=/tmp/speech-release-before.yml npm run test:release
```

The two workflow cases fail against that revision because publishing depends on
missing version outputs. They pass against the repaired workflow. The suite also
covers bootstrap credentials, token-free publishing of an existing package,
already-published versions, registry errors, failed publishing, false-success
publishing, and the real CLI entry point. npm is mocked; tests never publish.

Run the release regressions with `npm run test:release`. The existing cross-runtime
library tests remain under `tests/`, and CI runs the release regressions in the
Linux lint job.

## Unfinished external requirements

The package cannot be published, configured for trusted publishing, or verified
as installable until an npm scope maintainer supplies the first-publish credential.
Documentation and passing offline tests do not complete those requirements. Keep
PR #4 unmerged until the release prerequisite is available; follow
`docs/releases.md` to complete and verify the first publish and revoke the token.
