# Versioning and releases

## Where the version lives

The version is in `package.json`, and nowhere else. The server reads it at startup and shows it:

- under the date in the page header
- in the startup log line (`Dashboard v1.2.0 listening on …`)
- in `/api/health` and `/api/state`

Images built by CI also carry the commit they were built from (`revision`). It's shown in the log line, in the API, and when you hover over the version in the header. That's how you can tell `edge` builds apart, since they share the version of the last release.

## Version policy

The project uses [semantic versioning](https://semver.org/): `MAJOR.MINOR.PATCH`. For this project, what counts as each one is:

| Bump | When | Examples |
|---|---|---|
| Major (`2.0.0`) | Something that worked stops working until you change your setup. | Renaming or removing an environment variable. Changing a volume's container path, or the default port. Removing or renaming a field in `/api/state`. Raising the minimum Node.js version. |
| Minor (`1.3.0`) | New things that don't need any changes from you. | A new integration. New figures on a card. New optional variables. New fields in `/api/state`. |
| Patch (`1.2.1`) | Fixes. | A card showing the wrong number. Handling a changed API response. Wording and layout fixes. |

Changes in how a card looks are minor or patch, not major, unless they remove something people rely on.

Prereleases such as `1.3.0-rc.1` are for trying out larger changes. They get their own image tag but never move `latest`, `1` or `1.3`.

## Image tags

Every image is published to both `ghcr.io/angrybrit/homelab-dashboard` and `angrybrit/homelab-dashboard` on Docker Hub, with the same tags.

| Event | Tags published |
|---|---|
| Push a tag `v1.2.3` | `1.2.3`, `1.2`, `1`, `latest`, `sha-<commit>` |
| Push a tag `v1.3.0-rc.1` | `1.3.0-rc.1`, `sha-<commit>` |
| Push to `main` | `edge`, `sha-<commit>` |
| Pull request | Built to check it works, but not published |

`latest` only moves when there's a release, so people on `latest` get tested releases rather than every commit to `main`.

Releases also copy `README.md` to the Docker Hub overview page, with relative links turned into links to GitHub.

### Docker Hub access

Publishing to Docker Hub needs a repository secret called `DOCKERHUB_TOKEN`. Create a personal access token on Docker Hub under **Account settings → Personal access tokens**, with **Read, Write, Delete** access. Delete access is what lets the workflow update the overview page. Then add it on GitHub under **Settings → Secrets and variables → Actions**, or run `gh secret set DOCKERHUB_TOKEN` and paste it in. The Docker Hub account name is set in the workflow's `DOCKERHUB_USERNAME`.

Without the secret, the workflow still publishes to GitHub and skips Docker Hub.

## The changelog

[CHANGELOG.md](../CHANGELOG.md) follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Whenever you make a change people will notice, add a line under **Unreleased**, in one of these groups:

- **Added** for new features
- **Changed** for changes to existing behaviour
- **Deprecated** for things that will be removed in a future major version
- **Removed** for things removed in this version
- **Fixed** for bug fixes
- **Security** for vulnerabilities

Write each line for someone running the dashboard, not for someone reading the code. For a breaking change, say what they need to do, for example: *`QBIT_USER` is now `QBIT_USERNAME`. Rename it in your template or `.env`.*

## Cut a release

1. Make sure `main` is up to date and the *Unreleased* section of `CHANGELOG.md` lists everything in the release.
2. Pick the bump from the [policy](#version-policy) and preview it:

   ```bash
   npm run release -- minor --dry-run
   ```

3. Run it for real:

   ```bash
   npm run release -- minor          # or patch, major, or an exact version such as 1.3.0-rc.1
   ```

   The script checks your working tree is clean, then:
   - moves the *Unreleased* notes under a new `## [1.3.0] - <today>` heading
   - updates the comparison links at the bottom of the changelog
   - sets the version in `package.json`
   - commits both files as *Release v1.3.0* and creates an annotated tag `v1.3.0`

4. Push the commit and the tag together:

   ```bash
   git push origin main --follow-tags
   ```

GitHub Actions then:

1. checks the tag matches `package.json` and that `CHANGELOG.md` has a section for it, and stops if not
2. builds the image and publishes the tags listed above
3. creates a GitHub release named after the tag, using that version's changelog section as its notes

To undo a release before you've pushed it, delete the tag and the commit with `git tag -d v1.3.0` and `git reset --hard HEAD~1`. After pushing, don't move or reuse a tag. Release a new patch version instead.

## The first release

`1.0.0` is already in `package.json` and `CHANGELOG.md`, so the first release only needs a tag:

```bash
git tag -a v1.0.0 -m v1.0.0
git push origin v1.0.0
```

From then on, use `npm run release`.
