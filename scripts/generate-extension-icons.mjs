import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const svg = await readFile(path.join(root, "public", "icon.svg"));
const outDir = path.join(root, "extension", "icons");
await mkdir(outDir, { recursive: true });

const sizes = [16, 32, 48, 128];
for (const size of sizes) {
  const file = `icon${size}.png`;
  await sharp(svg, { density: 384 })
    .resize(size, size)
    .png()
    .toFile(path.join(outDir, file));
  console.log(`created extension/icons/${file}`);
}
