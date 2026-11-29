(function (root) {
  "use strict";

  function yieldFrame() {
    return new Promise(function (resolve) {
      setTimeout(resolve, 0);
    });
  }

  function decodeXmlEntities(str) {
    return String(str).replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, function (m, code) {
      if (code === "amp") return "&";
      if (code === "lt") return "<";
      if (code === "gt") return ">";
      if (code === "quot") return '"';
      if (code === "apos") return "'";
      if (code[0] === "#") {
        var num = code[1] === "x" || code[1] === "X"
          ? parseInt(code.slice(2), 16)
          : parseInt(code.slice(1), 10);
        return isFinite(num) ? String.fromCodePoint(num) : m;
      }
      return m;
    });
  }

  // Đọc word/document.xml đồng nhất với scripts/build-quotes.js:
  // mỗi w:p là một dòng, w:br là xuống dòng trong câu, bỏ qua w:del
  function extractDocxParagraphs(xmlText) {
    var paras = [];
    var tokenRe = /<(\/?)([\w:-]+)([^>]*)>|([^<]+)/g;
    var pDepth = 0;
    var delDepth = 0;
    var fallbackDepth = 0;
    var inText = false;
    var buf = "";
    var match;

    while ((match = tokenRe.exec(xmlText)) !== null) {
      if (match[4] !== undefined) {
        if (pDepth > 0 && delDepth === 0 && fallbackDepth === 0 && inText) {
          buf += decodeXmlEntities(match[4]);
        }
        continue;
      }

      var isClose = match[1] === "/";
      var tag = match[2];
      var attrs = match[3] || "";
      var isSelfClose = !isClose && /\/\s*$/.test(attrs);

      if (tag === "w:del") {
        if (isClose) {
          if (delDepth > 0) delDepth--;
        } else if (!isSelfClose) {
          delDepth++;
        }
        continue;
      }

      if (tag === "mc:Fallback") {
        if (isClose) {
          if (fallbackDepth > 0) fallbackDepth--;
        } else if (!isSelfClose) {
          fallbackDepth++;
        }
        continue;
      }

      if (delDepth > 0 || fallbackDepth > 0) continue;

      if (tag === "w:p") {
        if (isClose) {
          if (pDepth > 0) {
            pDepth--;
            if (pDepth === 0) {
              paras.push(buf);
              buf = "";
              inText = false;
            }
          }
        } else if (isSelfClose) {
          if (pDepth === 0) paras.push("");
        } else {
          if (pDepth === 0) buf = "";
          pDepth++;
        }
      } else if (pDepth > 0) {
        if (tag === "w:t") {
          if (isClose) inText = false;
          else if (!isSelfClose) inText = true;
        } else if ((tag === "w:br" || tag === "w:cr") && !isClose) {
          buf += "\n";
        } else if (tag === "w:tab" && !isClose) {
          buf += "\t";
        }
      }
    }

    return paras;
  }

  function readDocxLines(file) {
    if (!root.JSZip) {
      return Promise.reject(new Error("Thiếu thư viện JSZip để đọc file .docx."));
    }
    return file.arrayBuffer().then(function (buf) {
      return root.JSZip.loadAsync(buf);
    }).then(function (zip) {
      var entry = zip.file("word/document.xml");
      if (!entry) {
        throw new Error("File .docx không hợp lệ (thiếu word/document.xml).");
      }
      return entry.async("string");
    }).then(function (xmlText) {
      return yieldFrame().then(function () {
        return extractDocxParagraphs(xmlText);
      });
    });
  }

  function readTxtLines(file) {
    return file.text().then(function (text) {
      var clean = text.replace(/^\uFEFF/, "");
      return clean.split(/\r?\n/);
    });
  }

  // Xử lý tách tác giả và lọc trùng theo từng lô để file 5.000 câu không treo máy
  function processPassagesChunked(passages, existingSet) {
    var A = root.AmLich;
    var items = [];
    var duplicates = 0;
    var seenInFile = new Set();
    var idx = 0;
    var CHUNK = 500;

    return new Promise(function (resolve) {
      function nextChunk() {
        var end = Math.min(idx + CHUNK, passages.length);
        for (; idx < end; idx++) {
          var parsed = A.splitAuthor(passages[idx]);
          var text = String(parsed.text || "").trim();
          var author = String(parsed.author || "").trim();
          if (!text) continue;

          if (existingSet.has(text) || seenInFile.has(text)) {
            duplicates++;
            continue;
          }
          seenInFile.add(text);
          items.push({ text: text, author: author });
        }

        if (idx < passages.length) {
          setTimeout(nextChunk, 0);
        } else {
          resolve({ items: items, duplicates: duplicates });
        }
      }
      nextChunk();
    });
  }

  function parseFileForImport(file, builtinQuotes, userQuotes) {
    var A = root.AmLich;
    if (!file) {
      return Promise.reject(new Error("Chưa chọn file nào."));
    }

    var lower = String(file.name || "").toLowerCase();
    if (lower.endsWith(".doc")) {
      return Promise.reject(new Error("Hãy mở bằng Word và lưu thành .docx"));
    }
    if (!lower.endsWith(".docx") && !lower.endsWith(".txt")) {
      return Promise.reject(new Error("Chỉ nhận file .docx hoặc .txt (UTF-8)."));
    }

    var existingSet = new Set();
    var i;
    for (i = 0; i < builtinQuotes.length; i++) {
      existingSet.add(String(builtinQuotes[i].text || "").trim());
    }
    for (i = 0; i < userQuotes.length; i++) {
      existingSet.add(String(userQuotes[i].text || "").trim());
    }

    var reader = lower.endsWith(".docx") ? readDocxLines(file) : readTxtLines(file);

    return reader.then(function (lines) {
      var nonEmptyCount = 0;
      for (var k = 0; k < lines.length; k++) {
        if (String(lines[k]).replace(/\u00a0/g, " ").trim()) nonEmptyCount++;
      }

      var mode = "blank";
      var switchedToPara = false;
      var passages = A.splitPassages(lines, "blank");

      if (nonEmptyCount > 1 && passages.length <= 1) {
        mode = "para";
        switchedToPara = true;
        passages = A.splitPassages(lines, "para");
      }

      return yieldFrame().then(function () {
        return processPassagesChunked(passages, existingSet).then(function (res) {
          return {
            filename: file.name,
            mode: mode,
            switchedToPara: switchedToPara,
            totalFound: passages.length,
            duplicates: res.duplicates,
            items: res.items
          };
        });
      });
    });
  }

  root.AmLichImport = {
    parseFileForImport: parseFileForImport
  };
})(window);
