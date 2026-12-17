// Fixed allowlist. No test documents, environment files, private keys or server code in the archive.
const fs = require("node:fs");
const path = require("node:path");
require("./register-ts.cjs");
const { zipFiles } = require("../src/lib/zip.ts");
const dir = path.resolve(__dirname, "../integrations/ezus");
const { version } = require("../integrations/ezus/manifest.json");
if (version !== "0.2.0") throw Error("Sprawdź numer wersji w podglądzie eZUS");
const names = [
  "INSTRUKCJA.txt",
  "manifest.json",
  "popup.css",
  "popup.html",
  "popup.js",
  "read.js",
  "receiver.js",
  "source.js",
  "worker.js",
];
const bundle = zipFiles(names.map((name) => ({ name, data: fs.readFileSync(path.join(dir, name)) })));
fs.writeFileSync(path.resolve(__dirname, "../public/FakturaProsto-eZUS-" + version + ".zip"), bundle);
