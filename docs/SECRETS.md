# Release configuration

| When | Configuration |
| --- | --- |
| First push | Enable GitHub Actions and allow the actions used by the build and artifact workflows. Give the app validation workflows `contents: read` and `packages: write` through their declared permissions, and the bundle workflow `contents: read`. Repository or organization policy must allow these grants. |
| Frontend publication | Set repository secrets `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. These are public build inputs embedded in the browser bundle. Optionally set repository variable `BACKEND_URL` to override the production default. PR builds use disposable public values. |
| Future production release | Keep `FLOWDRAW_PRODUCTION_DEPLOY_ENABLED` unset or false until cutover is authorized. It is a **repository variable** because the job checks it before entering the environment. Create the `production` environment, restrict it to `main`, and require reviewer approval where the GitHub plan supports it. Add environment secrets `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, and `VPS_HOST_FINGERPRINT` only when ready. |

The first push uses the automatic `GITHUB_TOKEN` to publish SHA-tagged images under the repository owner's GHCR namespace. The image packages are `flowdraw-web`, `flowdraw-api`, and `flowdraw-mcp`. `flowdraw-agent` is reserved for a future app. The image's OCI source label identifies the publishing repository. If a same-name GHCR package already exists, confirm its ownership and grant the new repository Actions write access before publishing. The repository slug is independent of the package names.

For private images, give the VPS deployment identity package read permission. Sign in on the VPS with a classic PAT scoped to `read:packages`, using `docker login ghcr.io --password-stdin` under the identity that runs releases. Keep the credential in Docker's credential store or protected Docker config. Public GHCR packages can be pulled anonymously. The Actions token and VPS pull credential are separate identities.

The VPS runtime secrets stay in `/opt/flowdraw/.env`. The release manifest contains only image references. Neither file enters CI artifacts.
