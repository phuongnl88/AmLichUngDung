(function (root) {
  "use strict";

  var DATA_FILE = "user-data.json";
  var TMP_FILE = "user-data.tmp.json";
  var IDB_NAME = "AmLichUngDungDB";
  var IDB_STORE = "kv";
  var IDB_KEY = "user-data";
  var LEGACY_STEP2_KEY = "amlich_step2_place_v1";

  var writeChain = Promise.resolve();

  function isNative() {
    var cap = root.Capacitor;
    return !!(cap && cap.isNativePlatform && cap.isNativePlatform());
  }

  function getFs() {
    var cap = root.Capacitor;
    return cap && cap.Plugins ? cap.Plugins.Filesystem : null;
  }

  function getShare() {
    var cap = root.Capacitor;
    return cap && cap.Plugins ? cap.Plugins.Share : null;
  }

  function defaultData() {
    return {
      version: 1,
      quotes: [],
      hidden: [],
      onlyMine: false,
      settings: {
        zone: "auto",
        lon: null,
        solar: false,
        morning: { on: true, time: "04:30" },
        remind: { time: "20:00", mung1: true, ram: true, chay: "off" },
        weather: { on: true, place: "zone", lat: null, lon: null },
        theme: "auto"
      }
    };
  }

  function normalizeUserData(raw) {
    var def = defaultData();
    if (!raw || typeof raw !== "object") return def;

    var quotes = [];
    if (Array.isArray(raw.quotes)) {
      for (var i = 0; i < raw.quotes.length; i++) {
        var q = raw.quotes[i];
        if (!q || typeof q !== "object") continue;
        var text = String(q.text == null ? "" : q.text).trim();
        if (!text) continue;
        quotes.push({
          id: typeof q.id === "string" && q.id ? q.id : "u-" + Date.now() + "-" + i,
          text: text,
          author: String(q.author == null ? "" : q.author).trim(),
          source: String(q.source == null ? "" : q.source).trim(),
          createdAt: typeof q.createdAt === "number" && isFinite(q.createdAt) ? q.createdAt : Date.now()
        });
      }
    }

    var hiddenSet = {};
    var hidden = [];
    if (Array.isArray(raw.hidden)) {
      for (var h = 0; h < raw.hidden.length; h++) {
        var hid = String(raw.hidden[h] || "").trim();
        if (hid && !hiddenSet[hid]) {
          hiddenSet[hid] = true;
          hidden.push(hid);
        }
      }
    }

    var rs = raw.settings && typeof raw.settings === "object" ? raw.settings : {};
    var morning = rs.morning && typeof rs.morning === "object" ? rs.morning : {};
    var remind = rs.remind && typeof rs.remind === "object" ? rs.remind : {};
    var weather = rs.weather && typeof rs.weather === "object" ? rs.weather : {};

    var chayVal = remind.chay === "luc" || remind.chay === "thap" ? remind.chay : "off";
    var themeVal = rs.theme === "light" || rs.theme === "dark" ? rs.theme : "auto";

    return {
      version: 1,
      quotes: quotes,
      hidden: hidden,
      onlyMine: !!raw.onlyMine,
      settings: {
        zone: typeof rs.zone === "string" && rs.zone ? rs.zone : "auto",
        lon: typeof rs.lon === "number" && isFinite(rs.lon) ? rs.lon : null,
        solar: !!rs.solar,
        morning: {
          on: morning.on !== false,
          time: typeof morning.time === "string" && /^\d{2}:\d{2}$/.test(morning.time) ? morning.time : "04:30"
        },
        remind: {
          time: typeof remind.time === "string" && /^\d{2}:\d{2}$/.test(remind.time) ? remind.time : "20:00",
          mung1: remind.mung1 !== false,
          ram: remind.ram !== false,
          chay: chayVal
        },
        weather: {
          on: weather.on !== false,
          place: typeof weather.place === "string" && weather.place ? weather.place : "zone",
          lat: typeof weather.lat === "number" && isFinite(weather.lat) ? weather.lat : null,
          lon: typeof weather.lon === "number" && isFinite(weather.lon) ? weather.lon : null
        },
        theme: themeVal
      }
    };
  }

  /* ===================== IndexedDB (máy tính / web) ===================== */
  function openIdb() {
    return new Promise(function (resolve, reject) {
      if (typeof indexedDB === "undefined") {
        reject(new Error("IndexedDB không khả dụng"));
        return;
      }
      var req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error("Không mở được IndexedDB")); };
    });
  }

  function idbGet(key) {
    return openIdb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(IDB_STORE, "readonly");
        var req = tx.objectStore(IDB_STORE).get(key);
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
        tx.oncomplete = function () { db.close(); };
      });
    });
  }

  function idbSet(key, val) {
    return openIdb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).put(val, key);
        tx.oncomplete = function () { db.close(); resolve(); };
        tx.onerror = function () { db.close(); reject(tx.error); };
      });
    });
  }

  /* ===================== Đọc / Ghi user-data.json ===================== */
  function readNativeUserData() {
    var fs = getFs();
    if (!fs) return Promise.resolve(null);
    return fs.readFile({ path: DATA_FILE, directory: "DATA", encoding: "utf8" })
      .then(function (res) {
        if (!res || !res.data) return null;
        return JSON.parse(res.data);
      })
      .catch(function () {
        return null;
      });
  }

  function writeNativeUserData(jsonStr) {
    var fs = getFs();
    if (!fs) return Promise.resolve();
    // Ghi ra file tạm rồi đổi tên để tránh hỏng dữ liệu khi mất điện giữa chừng
    return fs.writeFile({
      path: TMP_FILE,
      data: jsonStr,
      directory: "DATA",
      encoding: "utf8"
    }).then(function () {
      return fs.rename({
        from: TMP_FILE,
        to: DATA_FILE,
        directory: "DATA"
      });
    });
  }

  function migrateLegacyStep2(data) {
    try {
      var raw = localStorage.getItem(LEGACY_STEP2_KEY);
      if (!raw) return false;
      var old = JSON.parse(raw);
      var A = root.AmLich;
      if (old.zoneMode === "preset" && A && typeof old.presetIdx === "number" && A.PRESETS[old.presetIdx]) {
        data.settings.zone = "preset:" + A.PRESETS[old.presetIdx][1];
      } else if (old.zoneMode === "iana" && typeof old.ianaZone === "string" && old.ianaZone) {
        data.settings.zone = old.ianaZone;
      } else {
        data.settings.zone = "auto";
      }
      data.settings.lon = typeof old.customLon === "number" && isFinite(old.customLon) ? old.customLon : null;
      data.settings.solar = !!old.solar;
      localStorage.removeItem(LEGACY_STEP2_KEY);
      return true;
    } catch (e) {
      return false;
    }
  }

  function loadUserData() {
    var loader = isNative()
      ? readNativeUserData()
      : idbGet(IDB_KEY).catch(function () {
          try {
            var s = localStorage.getItem(IDB_KEY);
            return s ? JSON.parse(s) : null;
          } catch (e) {
            return null;
          }
        });

    return loader.then(function (raw) {
      var existed = raw !== null && raw !== undefined;
      var data = normalizeUserData(raw);
      if (!existed) {
        var migrated = migrateLegacyStep2(data);
        if (migrated) {
          return saveUserData(data).then(function () { return data; });
        }
      }
      return data;
    });
  }

  function saveUserData(data) {
    var clean = normalizeUserData(data);
    var jsonStr = JSON.stringify(clean, null, 2);

    writeChain = writeChain.then(function () {
      if (isNative()) {
        return writeNativeUserData(jsonStr);
      }
      return idbSet(IDB_KEY, clean).catch(function () {
        try {
          localStorage.setItem(IDB_KEY, jsonStr);
        } catch (e) {}
      });
    });

    return writeChain.then(function () { return clean; });
  }

  /* ===================== Đọc kho câu có sẵn ===================== */
  function loadBuiltinQuotes() {
    return fetch("data/quotes.json")
      .then(function (res) {
        if (!res.ok) return [];
        return res.json();
      })
      .then(function (list) {
        if (!Array.isArray(list)) return [];
        return list.filter(function (q) {
          return q && typeof q.id === "string" && typeof q.text === "string" && q.text.trim();
        }).map(function (q) {
          return {
            id: q.id,
            text: q.text.trim(),
            author: String(q.author == null ? "" : q.author).trim()
          };
        });
      })
      .catch(function () {
        return [];
      });
  }

  /* ===================== Chia sẻ & Sao lưu / Khôi phục ===================== */
  function formatQuoteForShare(quote) {
    if (!quote) return "";
    return quote.author ? quote.text + "\n— " + quote.author : quote.text;
  }

  function copyTextToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        resolve();
      } catch (e) {
        reject(e);
      }
    });
  }

  function shareQuote(quote) {
    var text = formatQuoteForShare(quote);
    if (!text) return Promise.resolve({ mode: "empty" });

    var sharePlugin = getShare();
    if (isNative() && sharePlugin) {
      return sharePlugin.share({
        text: text,
        dialogTitle: "Chia sẻ lời hay"
      }).then(function () {
        return { mode: "shared" };
      });
    }

    if (navigator.share) {
      return navigator.share({ text: text }).then(function () {
        return { mode: "shared" };
      }).catch(function (err) {
        if (err && err.name === "AbortError") return { mode: "cancelled" };
        return copyTextToClipboard(text).then(function () { return { mode: "copied" }; });
      });
    }

    return copyTextToClipboard(text).then(function () {
      return { mode: "copied" };
    });
  }

  function exportBackup(userData, dateSd) {
    var A = root.AmLich;
    var yyyy = dateSd[2];
    var mm = A ? A.pad(dateSd[1]) : String(dateSd[1]);
    var dd = A ? A.pad(dateSd[0]) : String(dateSd[0]);
    var filename = "amlich-saoluu-" + yyyy + "-" + mm + "-" + dd + ".json";
    var jsonStr = JSON.stringify(normalizeUserData(userData), null, 2);

    var fs = getFs();
    var sharePlugin = getShare();

    if (isNative() && fs && sharePlugin) {
      return fs.writeFile({
        path: filename,
        data: jsonStr,
        directory: "CACHE",
        encoding: "utf8"
      }).then(function () {
        return fs.getUri({ path: filename, directory: "CACHE" });
      }).then(function (uriRes) {
        return sharePlugin.share({
          title: filename,
          text: "Bản sao lưu Âm lịch ứng dụng (" + dd + "/" + mm + "/" + yyyy + ")",
          files: [uriRes.uri],
          dialogTitle: "Lưu file sao lưu"
        }).catch(function () {
          return sharePlugin.share({
            title: filename,
            url: uriRes.uri,
            dialogTitle: "Lưu file sao lưu"
          });
        });
      }).then(function () {
        return { mode: "shared", filename: filename };
      });
    }

    // Máy tính / trình duyệt: tải file JSON về máy
    var blob = new Blob([jsonStr], { type: "application/json;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    return Promise.resolve({ mode: "downloaded", filename: filename });
  }

  function parseAndValidateBackup(jsonText) {
    var obj;
    try {
      obj = JSON.parse(jsonText);
    } catch (e) {
      return { ok: false, error: "File không phải định dạng JSON hợp lệ." };
    }
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
      return { ok: false, error: "File sao lưu không đúng cấu trúc của Âm lịch ứng dụng." };
    }
    if (!Array.isArray(obj.quotes) || !Array.isArray(obj.hidden)) {
      return { ok: false, error: "File sao lưu thiếu danh sách câu hoặc danh sách câu ẩn." };
    }
    for (var i = 0; i < obj.quotes.length; i++) {
      var q = obj.quotes[i];
      if (!q || typeof q !== "object" || typeof q.text !== "string") {
        return { ok: false, error: "Có mục câu nói bị sai định dạng trong file sao lưu." };
      }
    }
    return { ok: true, data: obj };
  }

  function mergeBackup(currentData, builtinQuotes, backupObj) {
    var existing = new Set();
    var i;
    for (i = 0; i < builtinQuotes.length; i++) {
      existing.add(builtinQuotes[i].text.trim());
    }
    for (i = 0; i < currentData.quotes.length; i++) {
      existing.add(currentData.quotes[i].text.trim());
    }

    var usedIds = new Set();
    for (i = 0; i < currentData.quotes.length; i++) {
      usedIds.add(currentData.quotes[i].id);
    }

    var added = 0;
    var duplicates = 0;
    var now = Date.now();
    var newQuotes = currentData.quotes.slice();

    for (i = 0; i < backupObj.quotes.length; i++) {
      var q = backupObj.quotes[i];
      var text = String(q.text || "").trim();
      if (!text) continue;
      if (existing.has(text)) {
        duplicates++;
        continue;
      }
      existing.add(text);
      var id = typeof q.id === "string" && q.id && !usedIds.has(q.id)
        ? q.id
        : "u-" + (now + i) + "-" + Math.floor(Math.random() * 1000);
      usedIds.add(id);

      newQuotes.push({
        id: id,
        text: text,
        author: String(q.author == null ? "" : q.author).trim(),
        source: String(q.source == null ? "" : q.source).trim(),
        createdAt: typeof q.createdAt === "number" && isFinite(q.createdAt) ? q.createdAt : now
      });
      added++;
    }

    var builtinIds = new Set();
    for (i = 0; i < builtinQuotes.length; i++) builtinIds.add(builtinQuotes[i].id);

    var hiddenSet = new Set(currentData.hidden);
    var hiddenAdded = 0;
    for (i = 0; i < backupObj.hidden.length; i++) {
      var hid = String(backupObj.hidden[i] || "").trim();
      if (hid && !hiddenSet.has(hid) && (builtinIds.size === 0 || builtinIds.has(hid))) {
        hiddenSet.add(hid);
        hiddenAdded++;
      }
    }

    var merged = normalizeUserData({
      version: 1,
      quotes: newQuotes,
      hidden: Array.from(hiddenSet),
      onlyMine: currentData.onlyMine,
      settings: currentData.settings
    });

    return {
      data: merged,
      added: added,
      duplicates: duplicates,
      hiddenAdded: hiddenAdded
    };
  }

  root.AmLichStorage = {
    defaultData: defaultData,
    normalizeUserData: normalizeUserData,
    loadUserData: loadUserData,
    saveUserData: saveUserData,
    loadBuiltinQuotes: loadBuiltinQuotes,
    formatQuoteForShare: formatQuoteForShare,
    shareQuote: shareQuote,
    exportBackup: exportBackup,
    parseAndValidateBackup: parseAndValidateBackup,
    mergeBackup: mergeBackup
  };
})(window);
