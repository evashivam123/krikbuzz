# Krikbuzz frontend

The frontend is a React, Vite, and TypeScript application. For full-stack setup, backend configuration, API endpoints, architecture, and feature status, see the [project README](../README.md) and [architecture guide](../ARCHITECTURE.md).

## Local development

```sh
npm install
npm run dev
```

The frontend defaults to `http://localhost:3000` for its API. Set `NEXT_PUBLIC_API_URL` to override it and optionally set `NEXT_PUBLIC_WS_URL` to override the WebSocket host. These variables are supported by the Vite config's `envPrefix`.

## Checks

```sh
npm run typecheck
npm run lint
npm run build
```
