import { Resvg } from '@resvg/resvg-js';
import { createRequire } from 'node:module';
import { posterSvg } from './posterSvg.js';
export { posterSvg };

const resolve = createRequire(import.meta.url).resolve;
const fontFiles = ['500Medium', '700Bold', '900Black'].map((weight) =>
  resolve('@expo-google-fonts/vazirmatn/' + weight + '/Vazirmatn_' + weight + '.ttf'),
);

export function renderPoster(snapshot, index) {
  const svg = posterSvg(snapshot, index);
  return new Resvg(svg, { font: { fontFiles, loadSystemFonts: false, defaultFontFamily: 'Vazirmatn' } })
    .render()
    .asPng();
}
