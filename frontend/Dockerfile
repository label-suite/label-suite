# syntax=docker/dockerfile:1

# Frontend image. The build context is the repository root, not frontend/: the
# production build reads pnpm-lock.yaml, pnpm-workspace.yaml and the token
# source in design/system/tokens/, all of which sit outside frontend/
# (system-design component list, this file's row; frontend-skeleton design D8).
# Two stages, so the served image carries only the static output - no Node, no
# node_modules, no Playwright (system-design D6).

# --- builder: install the locked workspace dependencies and build dist/ -------
FROM node:26-alpine@sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5 AS builder

# CI keeps pnpm from prompting or watching files during the build.
ENV CI=true

WORKDIR /src

# Every workspace package's manifest has to be in place before the install: with
# one missing, the lockfile's importers no longer match the workspace and
# --frozen-lockfile fails instead of installing (system-design component list).
# pnpm-workspace.yaml lists frontend and e2e, so that is root + two.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY frontend/package.json ./frontend/
COPY e2e/package.json ./e2e/

# pnpm reads patch paths relative to the workspace root during the frozen install.
COPY patches ./patches

# Node 26 no longer bundles a package-manager shim, so pnpm is installed globally
# with the npm that ships in the base image. The version is read from the
# packageManager field, so package.json stays the only place that names it. This
# global install of a build tool is the one npm use in the repository, and it
# never touches the lockfile.
RUN npm install -g "pnpm@$(node -p "require('./package.json').packageManager.split('@')[1]")"

# --frozen-lockfile fails instead of rewriting pnpm-lock.yaml. `frontend...`
# resolves to the frontend package plus its workspace dependencies, so e2e's
# @playwright/test is never downloaded into this stage.
RUN pnpm install --frozen-lockfile --filter frontend...

# The extract-tokens Vite plugin resolves the token source in design/system/tokens/
# relative to frontend/build/, so the repository layout is reproduced here;
# without it the build fails loudly (frontend-skeleton design D8).
COPY design/system/tokens ./design/system/tokens
COPY frontend ./frontend

# Empty by default: this image's own nginx serves the API from the same origin,
# so the browser calls relative paths and readApiConfig accepts the empty value
# (system-design D6). Declared after the copies above so overriding it does not
# invalidate the install layer.
# The Content-Security-Policy in frontend/nginx.conf allows API calls to the
# same origin only (connect-src 'self'). Setting a cross-origin URL here means
# adding that origin to connect-src, and to the expected value in
# scripts/check-security-headers.sh, in the same change; otherwise the browser
# blocks every API call (#568 system-design D7).
ARG VITE_API_BASE_URL=""
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL

RUN pnpm --filter frontend build

# --- runtime: nginx serves the build output and is the only public entrypoint -
FROM nginx:alpine@sha256:7fc0fb4af7bf006aeb31aea88069976060f8f0a0a86b667126742cc17f4e31ae AS runtime

# One server block, dropped into the include directory the base image already
# scans; it replaces the image's own default.conf.
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf

COPY --from=builder /src/frontend/dist /usr/share/nginx/html

EXPOSE 80

# The base image's entrypoint and CMD are kept as they are: it renders
# /etc/nginx/templates and then runs nginx in the foreground.
