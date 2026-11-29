"use strict";

const fs = require("fs");
const path = require("path");
const JSZip = require("jszip");
const AmLich = require("../www/js/lunar-core.js");

const ROOT = path.resolve(__dirname, "..");

function decodeXmlEntities(str) {
  return String(str)
    .replace(/&#x([0-9a-fA-F]+);/g, function (_, hex) {
      return String.fromCodePoint(parseInt(hex, 16));
    })
    .replace(/&#(\d+);/g, function (_, dec) {
      return String.fromCodePoint(parseInt(dec, 10));
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function extractParagraphsFromDocumentXml(xml) {
  const tokenRe = /<([^>]+)>|([^<]+)/g;
  const lines = [];
  const pStack = [];
  let skipDepth = 0;
  let inText = false;
  let match;

  while ((match = tokenRe.exec(xml)) !== null) {
    if (match[1] !== undefined) {
      const rawTag = match[1].trim();
      if (!rawTag || rawTag[0] === "?" || rawTag[0] === "!") continue;

      const isClose = rawTag[0] === "/";
      const isSelfClose = !isClose && rawTag[rawTag.length - 1] === "/";
      const namePart = rawTag.replace(/^\//, "").replace(/\/$/, "").trim().split(/\s/)[0];
      const colonIdx = namePart.indexOf(":");
      const prefix = colonIdx >= 0 ? namePart.slice(0, colonIdx) : "";
      const local = colonIdx >= 0 ? namePart.slice(colonIdx + 1) : namePart;

      if (local === "del" || local === "Fallback") {
        if (!isSelfClose) {
          if (isClose) skipDepth = Math.max(0, skipDepth - 1);
          else skipDepth++;
        }
        continue;
      }

      if (skipDepth > 0) continue;

      const isWordTag = prefix === "w" || prefix === "";
      if (!isWordTag) continue;

      if (local === "p") {
        if (isSelfClose) {
          lines.push("");
        } else if (isClose) {
          if (pStack.length > 0) lines.push(pStack.pop());
          inText = false;
        } else {
          pStack.push("");
        }
      } else if (local === "t") {
        if (!isSelfClose) inText = !isClose;
      } else if ((local === "br" || local === "cr") && !isClose) {
        if (pStack.length > 0) pStack[pStack.length - 1] += "\n";
      } else if (local === "tab" && !isClose) {
        if (pStack.length > 0) pStack[pStack.length - 1] += "\t";
      }
    } else if (match[2] !== undefined) {
      if (skipDepth === 0 && inText && pStack.length > 0) {
        pStack[pStack.length - 1] += decodeXmlEntities(match[2]);
      }
    }
  }

  return lines;
}

function copyJsZipToWww() {
  const src = path.join(ROOT, "node_modules", "jszip", "dist", "jszip.min.js");
  const dest = path.join(ROOT, "www", "js", "jszip.min.js");
  if (!fs.existsSync(src)) {
    throw new Error("Không tìm thấy node_modules/jszip/dist/jszip.min.js. Hãy chạy: npm install --save-dev jszip");
  }
  fs.copyFileSync(src, dest);
  console.log("Đã chép JSZip vào www/js/jszip.min.js");
}

function findInputDocx(argPath) {
  if (argPath) {
    const resolved = path.resolve(ROOT, argPath);
    if (!fs.existsSync(resolved)) {
      throw new Error("Không tìm thấy file Word: " + resolved);
    }
    return resolved;
  }
  const files = fs.readdirSync(ROOT).filter(function (f) {
    return f.toLowerCase().endsWith(".docx") && f.toLowerCase().indexOf("dac ta") === -1;
  });
  if (files.length === 1) {
    return path.join(ROOT, files[0]);
  }
  if (files.length > 1) {
    throw new Error("Có nhiều file .docx ở thư mục gốc (" + files.join(", ") + "). Hãy ghi rõ tên file khi chạy lệnh.");
  }
  throw new Error("Chưa thấy file Word kho câu (.docx) ở thư mục gốc AmLichUngDung.");
}

async function main() {
  copyJsZipToWww();

  const docxPath = findInputDocx(process.argv[2]);
  console.log("Đang đọc file Word:", path.basename(docxPath));

  const buf = fs.readFileSync(docxPath);
  const zip = await JSZip.loadAsync(buf);
  const docEntry = zip.file("word/document.xml");
  if (!docEntry) {
    throw new Error("File .docx không hợp lệ (thiếu word/document.xml).");
  }

  const xml = await docEntry.async("string");
  const lines = extractParagraphsFromDocumentXml(xml);
  const nonEmptyLines = lines.filter(function (s) {
    return String(s).replace(/\u00a0/g, " ").trim().length > 0;
  });

  let mode = "blank";
  let passages = AmLich.splitPassages(lines, "blank");
  if (nonEmptyLines.length > 1 && passages.length <= 1) {
    mode = "para";
    passages = AmLich.splitPassages(lines, "para");
  }

  const quotes = passages.map(function (passage, idx) {
    const parsed = AmLich.splitAuthor(passage);
    return {
      id: "b" + (idx + 1),
      text: parsed.text,
      author: parsed.author
    };
  });

  const dataDir = path.join(ROOT, "www", "data");
  fs.mkdirSync(dataDir, { recursive: true });
  const outPath = path.join(dataDir, "quotes.json");
  fs.writeFileSync(outPath, JSON.stringify(quotes, null, 2) + "\n", "utf8");

  console.log("Chế độ tách đã dùng:", mode === "blank" ? "dòng trống (blank)" : "mỗi dòng một câu (para)");
  console.log("Đã tạo thành công www/data/quotes.json với " + quotes.length + " câu.");
  console.log("3 câu đầu tiên:");
  quotes.slice(0, 3).forEach(function (q) {
    const preview = q.text.replace(/\s+/g, " ").slice(0, 90);
    console.log(" - [" + q.id + "] " + preview + (q.text.length > 90 ? "..." : "") + (q.author ? " — " + q.author : ""));
  });
}

main().catch(function (err) {
  console.error("LỖI:", err.message || err);
  process.exit(1);
});
