/* Stands in for the picture check in tests: the colour of the first pixel says what is "seen". */
import sharp from 'sharp';

const SEEN = { 'ff0000': 'child', 'ff00ff': 'explicit', '000000': 'violent', '00ff00': 'empty' };
export async function inspect(img) {
  const { data, info } = await sharp(img).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const hex = Buffer.from(data.subarray(0, 3)).toString('hex');
  if (SEEN[hex]) return { refuse: SEEN[hex], scores: {} };
  if (hex === '00ffff') throw new Error('model clip: HTTP 503');
  return { png: await sharp(img).ensureAlpha().png().toBuffer(), width: info.width, height: info.height, fullBody: info.height > info.width * 1.2, humanoid: hex !== '0000ff', scores: {} };
}
export const colours = async () => ({ skin: '#d9a27a', hair: '#3a2414', top: '#2e6fb7', pants: '#3b3f4a', shoes: '#7a3b1c', hat: 'none', beard: 'none', mustache: 'none', glasses: 'none', build: 'normal', hatColor: '#2e6fb7' });
