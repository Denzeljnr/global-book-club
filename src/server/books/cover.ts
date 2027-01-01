// Turns whatever was uploaded into a small cover in the book's shape. Re-encoding drops all hidden
// photo data (location, camera, dates), and only real JPEG, PNG and WebP pictures get that far.
import { AppError, badRequest } from '../errors';
import { detectImageType } from './detect';
import { MAX_COVER_BYTES } from './limits';

export const COVER_WIDTH = 600;
export const COVER_HEIGHT = 900;
/** Large phone photos are fine; pictures built to exhaust memory are not. */
const MAX_PIXELS = 50_000_000;

export type PreparedCover = { bytes: Uint8Array<ArrayBuffer>; contentType: 'image/webp'; colour: string };

/** Darkens a colour until the shelf's cream lettering is readable on it (at least 4.5:1). */
export function spineColour(r: number, g: number, b: number): string {
  const linear = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  let rgb = [r, g, b];
  // 0.13 is the lightest background that keeps 4.5:1 against #f6efdc.
  while (0.2126 * linear(rgb[0]!) + 0.7152 * linear(rgb[1]!) + 0.0722 * linear(rgb[2]!) > 0.13) {
    rgb = rgb.map((v) => v * 0.93);
  }
  return `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

export async function prepareCover(input: Uint8Array): Promise<PreparedCover> {
  const invalid = () => badRequest('Use a JPG, PNG or WebP picture.');
  if (input.length > MAX_COVER_BYTES) throw new AppError(413, 'Cover pictures can be at most 5 MB.');
  if (!detectImageType(input)) throw invalid();
  try {
    // Loaded only when a cover is made, so that nothing else depends on the image library.
    const { default: sharp } = await import('sharp');
    const source = sharp(input, { limitInputPixels: MAX_PIXELS, failOn: 'error' });
    const meta = await source.metadata();
    if (!['jpeg', 'png', 'webp'].includes(meta.format ?? '')) throw invalid();
    // Turn phone photos the right way up before the note saying how is thrown away.
    const upright = await source.rotate().flatten({ background: '#ffffff' }).toBuffer({ resolveWithObject: true });
    const picture = sharp(upright.data);
    const { dominant } = await picture.clone().stats();
    const shape = upright.info.width / upright.info.height / (COVER_WIDTH / COVER_HEIGHT);
    // Nearly the right shape: trim the edges. Otherwise show all of it on a matching ground.
    const resized = picture.resize(COVER_WIDTH, COVER_HEIGHT, {
      fit: shape > 0.85 && shape < 1.18 ? 'cover' : 'contain',
      background: dominant,
    });
    const bytes = await resized.webp({ quality: 78 }).toBuffer();
    return { bytes: new Uint8Array(bytes), contentType: 'image/webp', colour: spineColour(dominant.r, dominant.g, dominant.b) };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw invalid();
  }
}
