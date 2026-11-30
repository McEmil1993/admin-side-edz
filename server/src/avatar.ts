import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const execute = promisify(execFile);
const normalize = `import sys, warnings
from PIL import Image, ImageOps
Image.MAX_IMAGE_PIXELS = 4000000
warnings.simplefilter('error', Image.DecompressionBombWarning)
with Image.open(sys.argv[1]) as original:
    if original.format not in ('JPEG', 'PNG', 'WEBP'): raise ValueError('Unsupported image')
    original.load()
    rgba = ImageOps.exif_transpose(original).convert('RGBA')
    background = Image.new('RGBA', rgba.size, (255, 255, 255, 255))
    image = Image.alpha_composite(background, rgba).convert('RGB')
    limit = int(sys.argv[2])
    image.thumbnail((limit, limit), Image.Resampling.LANCZOS)
    image.save(sys.stdout.buffer, format='JPEG', quality=85, optimize=True)
`;

export async function normalizeAvatar(bytes: Buffer, storage: string, dimension = 512): Promise<Buffer> {
  const directory = join(storage, 'avatar-staging');
  await mkdir(directory, { recursive: true });
  const path = join(directory, `${randomUUID()}.upload`);
  try {
    await writeFile(path, bytes, { flag: 'wx', mode: 0o600 });
    const result = await execute(process.env.MODEL_PYTHON || 'python', ['-c', normalize, path, String(dimension)],
      { encoding: 'buffer', timeout: 15000, maxBuffer: 1024 * 1024 });
    return result.stdout;
  } finally { await unlink(path).catch(() => {}); }
}
