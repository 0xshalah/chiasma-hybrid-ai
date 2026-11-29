const fs = require("node:fs");
const path = require("node:path");

const root = __dirname;
const dist = path.join(root, "dist");

fs.mkdirSync(dist, { recursive: true });

// Copy manifest.json
fs.copyFileSync(path.join(root, "manifest.json"), path.join(dist, "manifest.json"));

// Copy icons
const srcIcons = path.join(root, "icons");
const dstIcons = path.join(dist, "icons");
if (fs.existsSync(srcIcons)) {
  fs.mkdirSync(dstIcons, { recursive: true });
  for (const file of fs.readdirSync(srcIcons)) {
    fs.copyFileSync(path.join(srcIcons, file), path.join(dstIcons, file));
  }
}

// Move nested sidepanel HTML to dist/sidepanel.html and fix relative asset paths
const nestedHtml = path.join(dist, "src", "sidepanel", "index.html");
const targetHtml = path.join(dist, "sidepanel.html");
if (fs.existsSync(nestedHtml)) {
  let html = fs.readFileSync(nestedHtml, "utf8");
  html = html.replace(/(\.\.\/)+/g, "./");
  fs.writeFileSync(targetHtml, html, "utf8");
  fs.rmSync(path.join(dist, "src"), { recursive: true, force: true });
}

console.log("[post-build] Packaged dist/manifest.json, dist/icons, dist/sidepanel.html");
