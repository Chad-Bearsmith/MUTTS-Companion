import icon180 from './icons/author-180.png';
import icon192 from './icons/author-192.png';
import icon512 from './icons/author-512.png';

const appName = 'MUTTS Editor';
const manifestPath = '/mutts-editor.webmanifest';

export const installHead = `
<link rel="manifest" href="${manifestPath}">
<link rel="icon" type="image/png" sizes="192x192" href="/icons/author-192.png">
<link rel="apple-touch-icon" sizes="180x180" href="/icons/author-180.png">
<meta name="application-name" content="${appName}">
<meta name="apple-mobile-web-app-title" content="${appName}">
<meta name="apple-mobile-web-app-capable" content="yes">`;

const manifest = JSON.stringify({
  id: '/',
  name: appName,
  short_name: appName,
  start_url: '/',
  scope: '/',
  display: 'standalone',
  theme_color: '#552935',
  background_color: '#552935',
  icons: [192, 512].flatMap(size => ['any', 'maskable'].map(purpose => ({
    src: `/icons/author-${size}.png`, sizes: `${size}x${size}`, type: 'image/png', purpose,
  }))),
});

const installManifest = { body: manifest, type: 'application/manifest+json' };
const assets = new Map([
  [manifestPath, installManifest],
  ['/manifest.webmanifest', installManifest],
  ...[[180, icon180], [192, icon192], [512, icon512]].map(([size, body]) =>
    [`/icons/author-${size}.png`, { body, type: 'image/png' }]),
]);

export function mobileAsset(path, method) {
  const asset = assets.get(path);
  if (!asset) return;
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  return new Response(method === 'HEAD' ? null : asset.body, { headers: {
    'Content-Type': asset.type, 'Cache-Control': asset === installManifest ? 'no-cache' : 'public, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
  } });
}
