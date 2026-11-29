"use strict";

const fs = require("fs");
const path = require("path");
const sharp = require("sharp");

const rootDir = path.resolve(__dirname, "..");

/* ===================== 1. Chép font OFL offline ===================== */
function copyOfflineFonts() {
  const fontsDir = path.join(rootDir, "www", "fonts");
  const cssOutPath = path.join(rootDir, "www", "css", "fonts.css");
  fs.mkdirSync(fontsDir, { recursive: true });
  fs.mkdirSync(path.dirname(cssOutPath), { recursive: true });

  const packages = [
    { pkg: "@fontsource/be-vietnam-pro", weights: ["400", "600", "700"] },
    { pkg: "@fontsource/noto-serif", weights: ["400", "600", "700"] }
  ];

  const cssBlocks = [
    "/* Font offline (giấy phép OFL): Be Vietnam Pro và Noto Serif */"
  ];
  let copiedCount = 0;

  for (const item of packages) {
    const pkgDir = path.join(rootDir, "node_modules", item.pkg);
    if (!fs.existsSync(pkgDir)) {
      throw new Error("Thiếu gói " + item.pkg + ". Hãy chạy lệnh cài tạm trước.");
    }

    for (const w of item.weights) {
      const cssFile = path.join(pkgDir, w + ".css");
      if (!fs.existsSync(cssFile)) continue;
      const css = fs.readFileSync(cssFile, "utf8");
      const matches = css.match(/@font-face\s*\{[\s\S]*?\}/g) || [];

      for (const block of matches) {
        const urlMatch = block.match(/url\(\.?\/?files\/([^)'"]+\.woff2)\)/);
        if (!urlMatch) continue;
        const fileName = urlMatch[1];
        if (!/-(vietnamese|latin)-\d+-normal\.woff2$/.test(fileName)) continue;

        const srcPath = path.join(pkgDir, "files", fileName);
        const dstPath = path.join(fontsDir, fileName);
        if (!fs.existsSync(srcPath)) continue;

        fs.copyFileSync(srcPath, dstPath);
        copiedCount++;

        const cleaned = block.replace(
          /src\s*:[\s\S]*?;/,
          "src: url('../fonts/" + fileName + "') format('woff2');"
        );
        cssBlocks.push(cleaned);
      }
    }
  }

  fs.writeFileSync(cssOutPath, cssBlocks.join("\n\n") + "\n", "utf8");
  console.log("Đã chép " + copiedCount + " file font (.woff2) vào www/fonts/ và tạo www/css/fonts.css");
}

/* ===================== 2. Tạo biểu tượng & màn hình khởi động ===================== */
function makeMoonGraphicSvg(size, opts) {
  const cx = size / 2;
  const cy = size / 2;
  const r = size * opts.moonRadiusRatio;
  const cutCx = cx + r * 0.34;
  const cutCy = cy - r * 0.22;
  const cutR = r * 0.86;

  const bg = opts.transparent
    ? ""
    : `<defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0.85" y2="1">
          <stop offset="0%" stop-color="${opts.bgStart}" />
          <stop offset="100%" stop-color="${opts.bgEnd}" />
        </linearGradient>
      </defs>
      <rect width="${size}" height="${size}" fill="url(#sky)" />`;

  const star1X = cx + r * 0.72, star1Y = cy - r * 0.68, star1R = r * 0.08;
  const star2X = cx + r * 0.96, star2Y = cy - r * 0.25, star2R = r * 0.05;
  const star3X = cx - r * 0.78, star3Y = cy + r * 0.65, star3R = r * 0.045;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    ${bg}
    <defs>
      <mask id="crescent">
        <rect width="${size}" height="${size}" fill="white" />
        <circle cx="${cutCx.toFixed(1)}" cy="${cutCy.toFixed(1)}" r="${cutR.toFixed(1)}" fill="black" />
      </mask>
    </defs>
    <circle cx="${cx}" cy="${cy}" r="${r.toFixed(1)}" fill="#f7d97e" mask="url(#crescent)" />
    <circle cx="${star1X.toFixed(1)}" cy="${star1Y.toFixed(1)}" r="${star1R.toFixed(1)}" fill="#fef3c7" opacity="0.95" />
    <circle cx="${star2X.toFixed(1)}" cy="${star2Y.toFixed(1)}" r="${star2R.toFixed(1)}" fill="#fef3c7" opacity="0.75" />
    <circle cx="${star3X.toFixed(1)}" cy="${star3Y.toFixed(1)}" r="${star3R.toFixed(1)}" fill="#fef3c7" opacity="0.6" />
  </svg>`;
}

function makeBgOnlySvg(size, bgStart, bgEnd) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0.85" y2="1">
        <stop offset="0%" stop-color="${bgStart}" />
        <stop offset="100%" stop-color="${bgEnd}" />
      </linearGradient>
    </defs>
    <rect width="${size}" height="${size}" fill="url(#sky)" />
  </svg>`;
}

async function generateIconsAndSplashes() {
  const assetsDir = path.join(rootDir, "assets");
  const webIconsDir = path.join(rootDir, "www", "icons");
  fs.mkdirSync(assetsDir, { recursive: true });
  fs.mkdirSync(webIconsDir, { recursive: true });

  const iconOnlySvg = makeMoonGraphicSvg(1024, {
    transparent: false,
    bgStart: "#0c1b3a",
    bgEnd: "#1c3a6e",
    moonRadiusRatio: 0.28
  });

  const iconFgSvg = makeMoonGraphicSvg(1024, {
    transparent: true,
    moonRadiusRatio: 0.21
  });

  const iconBgSvg = makeBgOnlySvg(1024, "#0c1b3a", "#1c3a6e");

  const splashLightSvg = makeMoonGraphicSvg(2732, {
    transparent: false,
    bgStart: "#0c1b3a",
    bgEnd: "#1c3a6e",
    moonRadiusRatio: 0.11
  });

  const splashDarkSvg = makeMoonGraphicSvg(2732, {
    transparent: false,
    bgStart: "#081226",
    bgEnd: "#152b54",
    moonRadiusRatio: 0.11
  });

  await sharp(Buffer.from(iconOnlySvg)).png().toFile(path.join(assetsDir, "icon-only.png"));
  await sharp(Buffer.from(iconFgSvg)).png().toFile(path.join(assetsDir, "icon-foreground.png"));
  await sharp(Buffer.from(iconBgSvg)).png().toFile(path.join(assetsDir, "icon-background.png"));
  await sharp(Buffer.from(splashLightSvg)).png().toFile(path.join(assetsDir, "splash.png"));
  await sharp(Buffer.from(splashDarkSvg)).png().toFile(path.join(assetsDir, "splash-dark.png"));

  // Biểu tượng 192px và 512px cho bản web & PWA (Bước 7)
  await sharp(Buffer.from(iconOnlySvg)).resize(192, 192).png().toFile(path.join(webIconsDir, "icon-192.png"));
  await sharp(Buffer.from(iconOnlySvg)).resize(512, 512).png().toFile(path.join(webIconsDir, "icon-512.png"));

  console.log("Đã tạo ảnh biểu tượng và màn hình khởi động trong assets/ và www/icons/");
}

async function main() {
  copyOfflineFonts();
  await generateIconsAndSplashes();
  console.log("Hoàn tất chuẩn bị font và hình ảnh Bước 6.");
}

main().catch(function (err) {
  console.error("Lỗi Bước 6:", err);
  process.exit(1);
});
