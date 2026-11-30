"use strict";

const fs = require("fs");
const path = require("path");
const sharp = require("sharp");

const rootDir = path.resolve(__dirname, "..");

/* ===================== 1. Giữ / chép font OFL offline ===================== */
function copyOfflineFonts() {
  const fontsDir = path.join(rootDir, "www", "fonts");
  const cssOutPath = path.join(rootDir, "www", "css", "fonts.css");
  const pkgCheck = path.join(rootDir, "node_modules", "@fontsource", "be-vietnam-pro");

  if (!fs.existsSync(pkgCheck)) {
    if (fs.existsSync(cssOutPath) && fs.existsSync(fontsDir)) {
      console.log("Font offline đã có sẵn trong www/fonts/, giữ nguyên.");
      return;
    }
    throw new Error("Thiếu font offline và gói @fontsource. Hãy cài lại gói font trước.");
  }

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
    if (!fs.existsSync(pkgDir)) continue;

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
  console.log("Đã chép " + copiedCount + " file font (.woff2) vào www/fonts/.");
}

/* ===================== 2. Biểu tượng Mặt Trời & Mặt Trăng (Nhật – Nguyệt) ===================== */
function makeSunMoonSvg(size, opts) {
  const cx = size / 2;
  const cy = size / 2;
  const u = size * opts.unitRatio;

  // Trăng lưỡi liềm ôm ở góc dưới trái
  const moonX = cx - 0.14 * u;
  const moonY = cy + 0.12 * u;
  const moonR = 0.72 * u;
  const cutX = moonX + 0.36 * moonR;
  const cutY = moonY - 0.32 * moonR;
  const cutR = 0.84 * moonR;

  // Mặt Trời ấm áp ở góc trên phải
  const sunX = cx + 0.24 * u;
  const sunY = cy - 0.21 * u;
  const sunR = 0.22 * u;
  const rayIn = sunR * 1.32;
  const rayOut = sunR * 1.64;
  const rayWidth = sunR * 0.19;

  const rays = [];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const x1 = sunX + Math.cos(a) * rayIn;
    const y1 = sunY + Math.sin(a) * rayIn;
    const x2 = sunX + Math.cos(a) * rayOut;
    const y2 = sunY + Math.sin(a) * rayOut;
    rays.push(
      `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#fbbf24" stroke-width="${rayWidth.toFixed(1)}" stroke-linecap="round" />`
    );
  }

  const star1X = cx - 0.68 * u, star1Y = cy - 0.56 * u, star1R = 0.045 * u;
  const star2X = cx + 0.64 * u, star2Y = cy + 0.54 * u, star2R = 0.036 * u;

  const bg = opts.transparent
    ? ""
    : `<rect width="${size}" height="${size}" fill="url(#sky)" />`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0.9" y2="1">
        <stop offset="0%" stop-color="${opts.bgStart}" />
        <stop offset="100%" stop-color="${opts.bgEnd}" />
      </linearGradient>
      <linearGradient id="moonGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#fef9c3" />
        <stop offset="100%" stop-color="#f7d97e" />
      </linearGradient>
      <linearGradient id="sunGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#fde047" />
        <stop offset="55%" stop-color="#f59e0b" />
        <stop offset="100%" stop-color="#ea580c" />
      </linearGradient>
      <mask id="crescent">
        <rect width="${size}" height="${size}" fill="white" />
        <circle cx="${cutX.toFixed(1)}" cy="${cutY.toFixed(1)}" r="${cutR.toFixed(1)}" fill="black" />
      </mask>
    </defs>
    ${bg}
    <circle cx="${moonX.toFixed(1)}" cy="${moonY.toFixed(1)}" r="${moonR.toFixed(1)}" fill="url(#moonGrad)" mask="url(#crescent)" />
    <g>${rays.join("")}</g>
    <circle cx="${sunX.toFixed(1)}" cy="${sunY.toFixed(1)}" r="${sunR.toFixed(1)}" fill="url(#sunGrad)" />
    <circle cx="${star1X.toFixed(1)}" cy="${star1Y.toFixed(1)}" r="${star1R.toFixed(1)}" fill="#fef3c7" opacity="0.85" />
    <circle cx="${star2X.toFixed(1)}" cy="${star2Y.toFixed(1)}" r="${star2R.toFixed(1)}" fill="#fef3c7" opacity="0.65" />
  </svg>`;
}

function makeBgOnlySvg(size, bgStart, bgEnd) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0.9" y2="1">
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

  const iconOnlySvg = makeSunMoonSvg(1024, {
    transparent: false,
    bgStart: "#0c1b3a",
    bgEnd: "#1c3a6e",
    unitRatio: 0.38
  });

  // Giữ gọn trong vùng an toàn của biểu tượng thích ứng Android
  const iconFgSvg = makeSunMoonSvg(1024, {
    transparent: true,
    bgStart: "#0c1b3a",
    bgEnd: "#1c3a6e",
    unitRatio: 0.29
  });

  const iconBgSvg = makeBgOnlySvg(1024, "#0c1b3a", "#1c3a6e");

  const splashLightSvg = makeSunMoonSvg(2732, {
    transparent: false,
    bgStart: "#0c1b3a",
    bgEnd: "#1c3a6e",
    unitRatio: 0.14
  });

  const splashDarkSvg = makeSunMoonSvg(2732, {
    transparent: false,
    bgStart: "#081226",
    bgEnd: "#152b54",
    unitRatio: 0.14
  });

  await sharp(Buffer.from(iconOnlySvg)).png().toFile(path.join(assetsDir, "icon-only.png"));
  await sharp(Buffer.from(iconFgSvg)).png().toFile(path.join(assetsDir, "icon-foreground.png"));
  await sharp(Buffer.from(iconBgSvg)).png().toFile(path.join(assetsDir, "icon-background.png"));
  await sharp(Buffer.from(splashLightSvg)).png().toFile(path.join(assetsDir, "splash.png"));
  await sharp(Buffer.from(splashDarkSvg)).png().toFile(path.join(assetsDir, "splash-dark.png"));

  await sharp(Buffer.from(iconOnlySvg)).resize(192, 192).png().toFile(path.join(webIconsDir, "icon-192.png"));
  await sharp(Buffer.from(iconOnlySvg)).resize(512, 512).png().toFile(path.join(webIconsDir, "icon-512.png"));

  console.log("Đã tạo xong bộ biểu tượng Mặt Trời & Mặt Trăng trong assets/ và www/icons/.");
}

async function main() {
  copyOfflineFonts();
  await generateIconsAndSplashes();
  console.log("Hoàn tất cập nhật tài nguyên hình ảnh.");
}

main().catch(function (err) {
  console.error("Lỗi tạo tài nguyên:", err);
  process.exit(1);
});
