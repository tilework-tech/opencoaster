/** Production gives each distinct set of sprite bytes its own immutable URL prefix. */
export function spriteAssetBase(): string {
  const release = import.meta.env.VITE_SPRITE_RELEASE;
  return `${import.meta.env.BASE_URL}sprites/${release ? `${release}/` : ''}`;
}
