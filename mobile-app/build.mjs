import { build } from "esbuild";
await build({
  entryPoints: ["main.js"],
  outfile: "www/app.js",
  bundle: true,
  minify: true,
  format: "esm",
  target: ["safari16", "chrome110"],
});
