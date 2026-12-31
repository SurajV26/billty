import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const result = await build({
  entryPoints: ['src/main.jsx'],
  bundle: true,
  jsx: 'automatic',
  minify: true,
  legalComments: 'inline',
  write: false,
  outdir: 'embedded',
  target: ['chrome100'],
  loader: { '.woff2': 'dataurl', '.woff': 'dataurl' },
});

const script = result.outputFiles.find(file => file.path.endsWith('.js')).text;
const style = result.outputFiles.find(file => file.path.endsWith('.css')).text;
const icon = (await readFile('src/mark.svg')).toString('base64');
const packages = ['react', 'react-dom', 'scheduler', 'lucide-react', '@fontsource-variable/manrope', '@fontsource/kalam'];
const notices = await Promise.all(packages.map(async name => {
  const license = await readFile('node_modules/' + name + '/LICENSE', 'utf8');
  return name + '\n' + license;
}));
const html = '<!doctype html><html lang="en-IN"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
  '<meta name="theme-color" content="#eff5ff">' +
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; connect-src \'none\'; base-uri \'none\'; form-action \'none\'">' +
  '<link rel="icon" href="data:image/svg+xml;base64,' + icon + '">' +
  '<title>Transport Bilty Maker</title><style>' + style + '</style></head><body><div id="root"></div><script>' +
  script.replace(/<\/script/gi, '<\\/script') + '</script><!--\n' +
  notices.join('\n\n').replaceAll('--', '- -') + '\n--></body></html>';
await mkdir('build/web-assets', { recursive: true });
await Promise.all([
  writeFile('Chrome Preview.html', html),
  writeFile('build/web-assets/index.html', html),
]);
console.log('Built Chrome Preview.html and Android web assets.');
