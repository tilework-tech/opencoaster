# Noridoc: Progressive Web App

Path: @/src/pwa

### Overview

- Registers the browser service worker that supplies the offline app shell.
- In production the worker precaches the app shell, the bundle, and the public assets the game requests at runtime. The trailer page is part of the shell. The optional PostHog client module stays out of the precache so blocking it cannot break installation. The worker caches other same-origin GET responses as the game uses them.
- PWA metadata and icons live in the public web root and are linked from [index.html](../../index.html).
- URLs resolve within the deploy base. The same production build works at the custom domain root and under a subpath such as `/opencoaster/`.

### How it fits into the larger codebase

- The app starts independently of service worker registration. The bootstrap calls `registerPwa` during startup. [App bootstrap](../app/bootstrap/index.ts)
- [vite.config.ts](../../vite.config.ts) serves a development worker (precaching only `/`) and emits a production worker. Production builds default to a relative base (`./`, overridable with `OC_BASE`), and the worker's precache list is relative to the worker script, so the worker's scope is the deploy base.
- The production build publishes the sprite manifest, colour and height atlases, and UI icons together under `sprites/<content hash>/`. The hash covers their paths and bytes. The atlas loader and DOM icons use that prefix from the bundle, and the worker precaches the same paths. [Public asset paths](../../tools/pwa/precache-urls.ts) · [Sprite asset base](../sprite-assets.ts) · [Deployment](../../docs/deploy/README.md)
- The worker caches JavaScript modules, worker chunks, and other same-origin requests used by the client. This allows the simulation worker to start when the app is reopened offline after its assets have been cached.
- The web app remains responsible for simulation state and save persistence; the worker never touches IndexedDB or `localStorage`, so park saves and settings survive worker updates.

### Core Implementation

- [register.ts](register.ts) calls `navigator.serviceWorker.register` when the API exists and reports registration errors through the browser console.
- [service-worker.js](service-worker.js) installs into a cache named for the build. An updated worker waits until the previous worker has no controlled tabs before activation. It then removes older OpenCoaster static caches and claims clients. [Build configuration](../../vite.config.ts)
- Install downloads a few files at a time and reuses valid entries in the current build’s cache. The first failed or invalid response stops the queue. The install attempt fails after the remaining in-flight downloads settle. A complete precache is required before the worker can activate.
- Navigation revalidates the shell on the network and falls back to the current worker’s cached page or scope root on a network failure. Other same-origin GET requests check the current worker’s cache before fetching. Sprite retries use `cache: 'reload'` to bypass both the worker cache and the browser HTTP cache. The worker stores a valid replacement response. Both install and runtime accept PNGs and the sprite manifest only with their expected media types, so a host’s HTML fallback cannot occupy a sprite cache entry.
- [manifest.webmanifest](../../public/manifest.webmanifest) describes standalone launch, orientation, theme colors, and scalable/raster app icons.

### Things to Know

- Offline startup requires one successful online load so the worker can install and cache the shell and requested assets.
- The production build serves packed runtime art. To publish a new runtime sprite asset outside the current paths, add it to the shared publication and precache list. The filter and bounded, resumable downloads keep repeated installs from overwhelming GitHub Pages. [Public asset paths](../../tools/pwa/precache-urls.ts) · [Art preparation](../../tools/art/README.md)
- A returning client can receive fresh HTML while the previous worker still controls it. The fresh bundle requests sprite paths named for its own art content, so they cannot resolve to cached bytes from a different art version. An old tab can keep using its own cache while the new worker waits to activate.
- [returning-visitor.spec.ts](../../smoke/returning-visitor.spec.ts) covers install and repeat visits against the production build (`pnpm smoke:subpath` only): an earlier build's cache is removed, reloads stay controlled, and seeded saves and settings remain intact.
- The PWA layer does not cache or migrate game saves; save slots remain in the save subsystem's IndexedDB or its in-memory fallback.

Created and maintained by Nori.
