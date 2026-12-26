import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const svg = await readFile(path.join(root, "public", "icon.svg"));
const outDir = path.join(root, "public", "icons");
await mkdir(outDir, { recursive: true });

const targets = [
  { file: "icon-192.png", size: 192, maskable: false },
  { file: "icon-512.png", size: 512, maskable: false },
  { file: "icon-maskable-512.png", size: 512, maskable: true },
  { file: "apple-touch-icon.png", size: 180, maskable: false },
];

for (const target of targets) {
  let image = sharp(svg, { density: 384 });
  if (target.maskable) {
    // Maskable icons need their content inside the central safe zone.
    const innerSize = Math.round(target.size * 0.72);
    const inner = await sharp(svg, { density: 384 }).resize(innerSize, innerSize).png().toBuffer();
    image = sharp({
      create: {
        width: target.size,
        height: target.size,
        channels: 4,
        background: { r: 23, g: 63, b: 53, alpha: 1 },
      },
    }).composite([{ input: inner, gravity: "centre" }]);
  } else {
    image = image.resize(target.size, target.size);
  }
  await image.png().toFile(path.join(outDir, target.file));
  console.log(`created public/icons/${target.file}`);
}
