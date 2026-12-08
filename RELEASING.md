# Releasing (for maintainers)

This file is not part of the npm package (see `package.json` `"files"`).

## First release (`1.0.0`)

1. Make sure `npm run lint` and `npm test` pass.
2. The version in `package.json` is already `1.0.0`, so do **not** run `npm version`.
3. Commit and push `main` to GitHub (and tag `v1.0.0` if desired, without creating a GitHub Release yet, as the publish workflow would fail before Trusted Publisher is configured).
4. Run the **CI (manual)** workflow manually on GitHub (**Actions** → **CI (manual)** → **Run workflow**) and make sure all jobs are green.
5. Publish the first version **locally** (interactive login and 2FA):

   ```sh
   npm run publish:npm
   ```

6. **Only after** the package exists on npmjs.com, configure **Trusted Publisher** on npmjs.com → package **Settings** → **Trusted Publisher** → GitHub Actions:
   - Owner: `inebhedj`
   - Repository: `ih-earp`
   - Workflow filename: `publish.yml`
   - Environment: *(leave empty)*
   - Enable **allow npm publish** (OIDC).

   Note: Trusted Publisher expires if no publish happens through it within **2 days** of creation, so create it right before the next release.

## Subsequent releases (via GitHub Release + workflow)

1. Start from a clean, up-to-date `main`: `git switch main && git pull`
   Before bumping, update `CHANGELOG.md` with the new version section (breaking changes go under "Check before upgrading").
2. Run `npm run lint` and `npm test`.
3. Bump the version (commits and creates tag `vX.Y.Z`):

   ```sh
   npm version patch -m "NOJIRA: Releasing version %s"   # or: minor / major
   ```

4. Push the commit and the tag: `git push --follow-tags`
5. Create the GitHub Release on the **GitHub website** (**Releases** → **Draft a new release** → choose tag `vX.Y.Z` → paste the `CHANGELOG.md` section → **Publish release**).
6. `.github/workflows/publish.yml` runs `npm ci`, `npm run lint`, `npm test`, verifies the tag matches `package.json`, and publishes to npm automatically with OIDC provenance — no manual `npm publish` needed.

A version cannot be published twice, even after `npm unpublish`: always bump the version first.
