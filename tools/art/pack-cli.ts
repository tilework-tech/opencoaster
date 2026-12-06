import { resolve } from 'node:path';
import { packSprites } from './pack';
import { bakeRideThumbnails } from './ride-thumbs';

const spriteDirectory = resolve('public/sprites');
const manifest = await packSprites(spriteDirectory, spriteDirectory);
await bakeRideThumbnails(spriteDirectory, manifest);
