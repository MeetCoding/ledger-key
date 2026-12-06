// Builds build/icon.ico (16-256 px, PNG-compressed entries) and build/icon.png from an SVG.
import sharp from '/opt/npm-tools/node_modules/sharp/dist/index.mjs';
import fs from 'fs';
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
<defs><clipPath id="r"><rect x="8" y="8" width="240" height="240" rx="44"/></clipPath></defs>
<g clip-path="url(#r)"><rect x="0" y="0" width="256" height="256" fill="#1e2b4a"/><rect x="0" y="176" width="256" height="80" fill="#2e4170"/></g>
<text x="128" y="150" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-weight="800" font-size="112" fill="#ffd24d">LK</text>
<rect x="56" y="196" width="144" height="10" rx="5" fill="#ffd24d"/><rect x="56" y="218" width="96" height="10" rx="5" fill="#b8c3dd"/>
</svg>`;
const sizes = [16, 24, 32, 48, 64, 128, 256];
const pngs = await Promise.all(sizes.map(s => sharp(Buffer.from(svg)).resize(s, s).png().toBuffer()));
fs.writeFileSync(new URL('./icon.png', import.meta.url), await sharp(Buffer.from(svg)).resize(512, 512).png().toBuffer());
const header = Buffer.alloc(6); header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4);
let offset = 6 + 16 * sizes.length; const dir = [];
sizes.forEach((s, i) => { const e = Buffer.alloc(16); e.writeUInt8(s >= 256 ? 0 : s, 0); e.writeUInt8(s >= 256 ? 0 : s, 1); e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6); e.writeUInt32LE(pngs[i].length, 8); e.writeUInt32LE(offset, 12); offset += pngs[i].length; dir.push(e); });
fs.writeFileSync(new URL('./icon.ico', import.meta.url), Buffer.concat([header, ...dir, ...pngs]));
console.log('icon written');
