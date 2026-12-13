import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vitest/config';
import { precacheUrls, publishedPublicFiles, spriteRelease } from './tools/pwa/precache-urls';

// COOP/COEP make the page cross-origin isolated, which unlocks SharedArrayBuffer and
// high-resolution timers. The current transport (transferable snapshots) does not require
// them, but keeping them on in dev/preview means we notice early if a future dependency breaks
// under isolation, and keeps the SharedArrayBuffer upgrade path open. See docs/ARCHITECTURE.md.
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

const workerSource = readFileSync(resolve('src/pwa/service-worker.js'), 'utf8');

/** Fills in the worker's precache list and the cache name that ties its caches to one build. */
function buildWorker(urls: string[], version: string): string {
  return workerSource
    .replace('self.__PRECACHE_URLS__', JSON.stringify(urls))
    .replace('self.__CACHE_VERSION__', JSON.stringify(version));
}

function pwaPlugin(publicDirectory: string, release: string): Plugin {
  return {
    name: 'opencoaster-pwa',
    configureServer(server) {
      server.middlewares.use('/service-worker.js', (_request, response) => {
        response.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        response.setHeader('Service-Worker-Allowed', '/');
        response.end(buildWorker(['/'], 'dev'));
      });
    },
    generateBundle(_options, bundle) {
      const urls = precacheUrls(
        // Offline installation must also work with the optional analytics module blocked.
        Object.keys(bundle).filter((fileName) => {
          const file = bundle[fileName];
          return (
            fileName !== 'service-worker.js' &&
            !(file.type === 'chunk' && file.facadeModuleId === resolve('src/analytics.ts'))
          );
        }),
        publicDirectory,
        release,
      );
      for (const [file, fileName] of publishedPublicFiles(publicDirectory, release)) {
        this.emitFile({
          type: 'asset',
          fileName,
          source: readFileSync(resolve(publicDirectory, file)),
        });
      }
      this.emitFile({
        type: 'asset',
        fileName: 'service-worker.js',
        source: buildWorker(urls, Date.now().toString(36)),
      });
    },
  };
}

function artCoveragePlugin(): Plugin {
  return {
    name: 'opencoaster-art-coverage',
    configureServer(server) {
      server.middlewares.use('/__art-coverage', (request, response, next) => {
        if (request.method !== 'GET') return next();
        void import('./tools/sprites/coverage')
          .then(({ renderArtCoverageHtml }) => {
            response.setHeader('Content-Type', 'text/html; charset=utf-8');
            response.setHeader('Cache-Control', 'no-store');
            response.end(renderArtCoverageHtml());
          })
          .catch((error: unknown) => {
            response.statusCode = 500;
            response.end(
              error instanceof Error ? error.message : 'Could not build the art coverage report',
            );
          });
      });
    },
  };
}

// Production builds default to a relative base so the same dist/ works at the site root or under a
// path prefix such as GitHub Pages' /opencoaster/. Set OC_BASE to pin an absolute base instead.
export default defineConfig(({ command, mode }) => {
  // Pages publishes a CI-built artifact. All other CI jobs are silent.
  const releaseBuild =
    command === 'build' &&
    mode === 'production' &&
    (!process.env.CI || process.env.GITHUB_WORKFLOW === 'Deploy to GitHub Pages');
  const marketingKey = 'phc_pULmTrwj3nqetonmJEVuwvjNUGMXgqxxHbVnuQNXmjtf';
  const publicDirectory = resolve('public');
  const release = command === 'build' ? spriteRelease(publicDirectory) : '';
  return {
    define: {
      'import.meta.env.VITE_POSTHOG_KEY': JSON.stringify(
        releaseBuild && (process.env.VITE_POSTHOG_KEY ?? marketingKey) === marketingKey
          ? marketingKey
          : '',
      ),
      'import.meta.env.VITE_SPRITE_RELEASE': JSON.stringify(release),
      'import.meta.env.VITE_MULTIPLAYER_BUILD': JSON.stringify(
        command === 'build' ? Date.now().toString(36) : 'dev',
      ),
    },
    base: command === 'build' ? (process.env.OC_BASE ?? './') : '/',
    plugins: [pwaPlugin(publicDirectory, release), artCoveragePlugin()],
    build: {
      target: 'es2022',
      copyPublicDir: false,
      rolldownOptions: { input: ['index.html', 'trailer/index.html'] },
    },
    server: {
      headers: isolationHeaders,
      watch: { ignored: ['**/public/sprites/**'] },
    },
    preview: { headers: isolationHeaders },
    worker: { format: 'es' },
    test: {
      environment: 'node',
      include: [
        'src/**/*.test.ts',
        'bench/**/*.test.ts',
        'tools/art/**/*.test.ts',
        'tools/sprites/**/*.test.ts',
        'tools/pwa/**/*.test.ts',
      ],
    },
  };
});
