import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import "./build.mjs";
const cap = (...args) =>
  execFileSync(process.execPath, ["node_modules/@capacitor/cli/bin/capacitor", ...args], { stdio: "inherit" });
for (const target of ["android", "ios"]) if (!existsSync(target)) cap("add", target);
function insert(path, field, at, value) {
  const content = readFileSync(path, "utf8");
  if (content.includes(field)) return;
  if (!content.includes(at)) throw Error("Verify " + path);
  writeFileSync(path, content.replace(at, value + "\n" + at));
}
insert(
  "ios/App/App/Info.plist",
  "NSCameraUsageDescription",
  "</dict>\n</plist>",
  "<key>NSCameraUsageDescription</key>\n<string>Aparat służy do odczytu kodu ze skrzynki kosztów.</string>",
);
insert(
  "android/app/src/main/AndroidManifest.xml",
  "android.permission.CAMERA",
  "</manifest>",
  '<uses-permission android:name="android.permission.CAMERA" />\n<uses-feature android:name="android.hardware.camera" android:required="false" />',
);
cap("sync");
await import("./icons.mjs");
