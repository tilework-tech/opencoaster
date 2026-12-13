import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

function publicFiles(directory: string, prefix = ''): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const relativePath = `${prefix}${entry.name}`;
    if (!entry.isDirectory()) return [relativePath];
    if (prefix === SPRITE_PREFIX && entry.name !== 'atlas' && entry.name !== 'ui-icons') return [];
    return publicFiles(resolve(directory, entry.name), `${relativePath}/`);
  });
}

const SPRITE_PREFIX = 'sprites/';

function runtimeFiles(publicDirectory: string): string[] {
  return publicFiles(publicDirectory).filter(
    (file) =>
      !file.startsWith(SPRITE_PREFIX) ||
      file === 'sprites/manifest.json' ||
      file.startsWith('sprites/atlas/') ||
      file.startsWith('sprites/ui-icons/'),
  );
}

/** Art can change without changes to the JavaScript or the manifest's frame rectangles. */
export function spriteRelease(publicDirectory: string): string {
  const hash = createHash('sha256');
  for (const file of runtimeFiles(publicDirectory)
    .filter((path) => path.startsWith(SPRITE_PREFIX))
    .sort()) {
    hash
      .update(file)
      .update('\0')
      .update(
        createHash('sha256')
          .update(readFileSync(resolve(publicDirectory, file)))
          .digest(),
      );
  }
  return hash.digest('hex').slice(0, 20);
}

/** Maps source public files to their published paths, omitting atlas packer inputs. */
export function publishedPublicFiles(publicDirectory: string, release = ''): [string, string][] {
  return runtimeFiles(publicDirectory).map((file) => [
    file,
    release && file.startsWith(SPRITE_PREFIX)
      ? `${SPRITE_PREFIX}${release}/${file.slice(SPRITE_PREFIX.length)}`
      : file,
  ]);
}

/** The service worker's precache list, relative to the worker script so it works at any base. */
export function precacheUrls(
  bundleFiles: string[],
  publicDirectory: string,
  release = '',
): string[] {
  const publicUrls = publishedPublicFiles(publicDirectory, release)
    .map(([, output]) => output)
    .filter((output) => output !== 'CNAME');
  return [...bundleFiles, 'index.html', 'trailer/index.html', './', ...publicUrls];
}
