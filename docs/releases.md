# npm releases

Changes merged to `main` must include one changeset. The release workflow consumes
it, commits the version and lockfile, publishes the public npm package, and creates
a GitHub release. The patch changeset for issue #3 prepares version 0.2.1.

Publishing checks the version in `package.json` against npm even when no changesets
remain. This recovers a release whose version commit succeeded but publish failed.
An existing version is skipped; lookup and publish errors fail the release instead
of reporting success. PR checks never publish or require an npm credential.

## First publish

Trusted publishing must be configured on the npm package. Before the package exists,
a maintainer with access to the `@link-assistant` npm scope must:

1. Create a granular npm token with read/write access to the scope/package and
   **bypass 2FA** enabled. Use a short expiration.
2. Store it as the GitHub Actions repository secret `NPM_TOKEN`. Both release jobs
   expose it as `NODE_AUTH_TOKEN`; never commit it to the repository.
3. Merge the changeset PR. Alternatively, on `main`, run:

   ```bash
   gh workflow run release.yml --repo link-assistant/speech-to-text --ref main \
     -f release_mode=instant -f bump_type=patch
   ```

   The instant mode creates a new version. To retry a failed publish without another
   version bump, rerun the automatic `Release` job after configuring the token.

4. Confirm the workflow's **Publish to npm** step succeeds and verify:

   ```bash
   npm view @link-assistant/speech-to-text version
   ```

5. From an authenticated maintainer machine, configure trusted publishing:

   ```bash
   npm trust github @link-assistant/speech-to-text --file release.yml \
     --repo link-assistant/speech-to-text --allow-publish -y
   ```

6. Delete the `NPM_TOKEN` repository secret and revoke the bootstrap token on npm.
   Subsequent releases use GitHub Actions OIDC (`id-token: write`) from `release.yml`.
   The release jobs use Node 22 and npm 11, satisfying the
   [npm trusted publishing requirements](https://docs.npmjs.com/trusted-publishers/).

If the package is absent and no bootstrap credential exists, the release fails with
instructions to configure `NPM_TOKEN`. Passing PR checks do not prove the initial
package has been published or that the npm trust relationship has been configured.
