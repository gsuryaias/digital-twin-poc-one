# APTRANSCO Digital Twin

A Vite, React, and Cesium digital twin interface for the Ramakuppam substation.

## Local Development

```sh
npm install
npm run dev
```

## GitHub Pages Deployment

This repository includes a GitHub Actions workflow at `.github/workflows/deploy.yml`.

1. Push the repository to GitHub.
2. In GitHub, open `Settings > Pages`.
3. Set `Source` to `GitHub Actions`.
4. Push to `main`, or run the `Deploy to GitHub Pages` workflow manually.

The workflow builds with `VITE_BASE_PATH` set to the repository name, so project Pages URLs like `https://USER.github.io/REPO/` load app and Cesium assets correctly.
