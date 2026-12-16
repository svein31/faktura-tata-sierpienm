// The same document mark as in the header, sized for native launchers.
import sharp from "sharp";
import { writeFileSync } from "node:fs";
function icon(size, foreground = false) {
  const svg =
    '<svg width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">' +
    (foreground ? "" : '<rect width="100" height="100" fill="#453ac6"/>') +
    '<g transform="' +
    (foreground ? "translate(16 16) scale(.68)" : "scale(1)") +
    '"><path stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none" d="M29 79V21H56L71 36V79Z M55 21V37H71 M39 49H60 M39 61H55"/><circle fill="#38E6BB" cx="71" cy="79" r="10"/></g></svg>';
  const source = sharp(Buffer.from(svg));
  return (foreground ? source : source.removeAlpha()).png();
}
await icon(1024).toFile("ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png");
const res = "android/app/src/main/res/";
writeFileSync(
  res + "values/ic_launcher_background.xml",
  '<resources><color name="ic_launcher_background">#453AC6</color></resources>',
);
for (const [folder, n] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
  const base = res + "mipmap-" + folder + "/ic_launcher";
  for (const suffix of [".png", "_round.png"]) await icon(48 * n).toFile(base + suffix);
  await icon(108 * n, true).toFile(base + "_foreground.png");
}
