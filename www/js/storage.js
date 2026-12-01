(function (root) {
  "use strict";

  var USER_DATA_FILE = "user-data.json";
  var USER_DATA_TMP = "user-data.json.tmp";
  var IDB_NAME = "AmLichUngDungDB";
  var IDB_STORE = "kv";
  var IDB_KEY = "user-data";
  var FALLBACK_LS_KEY = "amlich_user_data_v1";
  var LEGACY_STEP2_KEY = "amlich_step2_place_v1";

  var saveQueue = Promise.resolve();

  function isNative() {
    var cap = root.Capacitor;
    return !!(cap && cap.isNativePlatform && cap.isNativePlatform());
  }

  function getPlugin(name) {
    var cap = root.Capacitor;
    return cap && cap.Plugins ? cap.Plugins[name] : null;
  }

  function defaultUserData() {
    return {
      version: 1,
      quotes: [],
      hidden: [],
      onlyMine: false,
      events: [],
      settings: {
        zone: "auto",
        lon: null,
        solar: false,
        morning: { on: true, time: "04:30" },
        remind: { time: "20:00", mung1: true, ram: true, chay: "off", events: true, holidays: true, buddhist: true, temples: true, tietkhi: "major" },
        theme: "auto"
      }
    };
  }

  function normalizeEvent(ev, idx) {
    if (!ev || typeof ev !== "object") return null;
    var title = typeof ev.title === "string" ? ev.title.trim() : "";
    var day = parseInt(ev.day, 10);
    var month = parseInt(ev.month, 10);
    if (!title || !isFinite(day) || !isFinite(month)) return null;
    if (day < 1 || day > 30 || month < 1 || month > 12) return null;
    return {
      id: typeof ev.id === "string" && ev.id ? ev.id : "e-" + Date.now() + "-" + idx,
      title: title,
      day: day,
      month: month,
      note: typeof ev.note === "string" ? ev.note.trim() : "",
      createdAt: typeof ev.createdAt === "number" && isFinite(ev.createdAt) ? ev.createdAt : Date.now()
    };
  }

  function normalizeUserData(raw) {
    var base = defaultUserData();
    if (!raw || typeof raw !== "object") return base;

    if (Array.isArray(raw.quotes)) {
      base.quotes = raw.quotes
        .filter(function (q) { return q && typeof q.text === "string" && q.text.trim(); })
        .map(function (q, idx) {
          return {
            id: typeof q.id === "string" && q.id ? q.id : "u-" + Date.now() + "-" + idx,
            text: q.text.trim(),
            author: typeof q.author === "string" ? q.author.trim() : "",
            source: typeof q.source === "string" ? q.source.trim() : "",
            createdAt: typeof q.createdAt === "number" && isFinite(q.createdAt) ? q.createdAt : Date.now()
          };
        });
    }

    if (Array.isArray(raw.hidden)) {
      var seenHidden = {};
      base.hidden = raw.hidden.filter(function (id) {
        if (typeof id !== "string" || !id || seenHidden[id]) return false;
        seenHidden[id] = true;
        return true;
      });
    }

    base.onlyMine = !!raw.onlyMine;

    if (Array.isArray(raw.events)) {
      var seenEvIds = {};
      for (var e = 0; e < raw.events.length; e++) {
        var normEv = normalizeEvent(raw.events[e], e);
        if (!normEv) continue;
        if (seenEvIds[normEv.id]) normEv.id = "e-" + Date.now() + "-" + e;
        seenEvIds[normEv.id] = true;
        base.events.push(normEv);
      }
    }

    var s = raw.settings && typeof raw.settings === "object" ? raw.settings : {};
    if (typeof s.zone === "string" && s.zone) base.settings.zone = s.zone;
    if (typeof s.lon === "number" && isFinite(s.lon)) base.settings.lon = s.lon;
    base.settings.solar = !!s.solar;

    if (s.morning && typeof s.morning === "object") {
      base.settings.morning.on = s.morning.on !== false;
      if (typeof s.morning.time === "string" && /^\d{2}:\d{2}$/.test(s.morning.time)) {
        base.settings.morning.time = s.morning.time;
      }
    }

    if (s.remind && typeof s.remind === "object") {
      if (typeof s.remind.time === "string" && /^\d{2}:\d{2}$/.test(s.remind.time)) {
        base.settings.remind.time = s.remind.time;
      }
      base.settings.remind.mung1 = s.remind.mung1 !== false;
      base.settings.remind.ram = s.remind.ram !== false;
      if (s.remind.chay === "off" || s.remind.chay === "luc" || s.remind.chay === "thap") {
        base.settings.remind.chay = s.remind.chay;
      }
      base.settings.remind.events = s.remind.events !== false;
      base.settings.remind.holidays = s.remind.holidays !== false;
      base.settings.remind.buddhist = s.remind.buddhist !== false;
      base.settings.remind.temples = s.remind.temples !== false;
      base.settings.remind.tietkhi = (s.remind.tietkhi === "off" || s.remind.tietkhi === "all" || s.remind.tietkhi === "major") ? s.remind.tietkhi : "major";
    }

    if (s.theme === "auto" || s.theme === "light" || s.theme === "dark") {
      base.settings.theme = s.theme;
    }

    return base;
  }

  /* ===================== IndexedDB cho bản máy tính ===================== */
  function openIDB() {
    return new Promise(function (resolve, reject) {
      if (typeof indexedDB === "undefined") {
        reject(new Error("No IndexedDB"));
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
      req.onerror = function () { reject(req.error || new Error("IDB open failed")); };
    });
  }

  function idbGet(key) {
    return openIDB().then(function (db) {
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
    return openIDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).put(val, key);
        tx.oncomplete = function () { db.close(); resolve(); };
        tx.onerror = function () { db.close(); reject(tx.error); };
      });
    });
  }

  /* ===================== Đọc kho câu có sẵn & dữ liệu người dùng ===================== */
  function loadBuiltinQuotes() {
    return fetch("data/quotes.json")
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (arr) {
        if (!Array.isArray(arr)) return [];
        return arr
          .filter(function (q) { return q && typeof q.text === "string" && q.text.trim(); })
          .map(function (q, idx) {
            return {
              id: typeof q.id === "string" && q.id ? q.id : "b" + (idx + 1),
              text: q.text.trim(),
              author: typeof q.author === "string" ? q.author.trim() : ""
            };
          });
      })
      .catch(function () {
        return [];
      });
  }

  function tryMigrateLegacyStep2(data) {
    try {
      var raw = localStorage.getItem(LEGACY_STEP2_KEY);
      if (!raw) return data;
      var old = JSON.parse(raw);
      var A = root.AmLich;
      if (old.zoneMode === "preset" && A && A.PRESETS && A.PRESETS[old.presetIdx]) {
        data.settings.zone = "preset:" + A.PRESETS[old.presetIdx][1];
      } else if (old.zoneMode === "iana" && old.ianaZone) {
        data.settings.zone = old.ianaZone;
      } else {
        data.settings.zone = "auto";
      }
      if (typeof old.customLon === "number" && isFinite(old.customLon)) {
        data.settings.lon = old.customLon;
      }
      data.settings.solar = !!old.solar;
      localStorage.removeItem(LEGACY_STEP2_KEY);
    } catch (e) {}
    return data;
  }

  function loadUserData() {
    if (isNative()) {
      var Filesystem = getPlugin("Filesystem");
      if (Filesystem) {
        return Filesystem.readFile({
          path: USER_DATA_FILE,
          directory: "DATA",
          encoding: "utf8"
        })
          .then(function (res) {
            return normalizeUserData(JSON.parse(res.data));
          })
          .catch(function () {
            return tryMigrateLegacyStep2(defaultUserData());
          });
      }
    }

    return idbGet(IDB_KEY)
      .then(function (val) {
        if (val) return normalizeUserData(typeof val === "string" ? JSON.parse(val) : val);
        var ls = localStorage.getItem(FALLBACK_LS_KEY);
        if (ls) return normalizeUserData(JSON.parse(ls));
        return tryMigrateLegacyStep2(defaultUserData());
      })
      .catch(function () {
        try {
          var ls = localStorage.getItem(FALLBACK_LS_KEY);
          if (ls) return normalizeUserData(JSON.parse(ls));
        } catch (e) {}
        return tryMigrateLegacyStep2(defaultUserData());
      });
  }

  function writeUserDataNow(data) {
    var normalized = normalizeUserData(data);
    var json = JSON.stringify(normalized);

    if (isNative()) {
      var Filesystem = getPlugin("Filesystem");
      if (Filesystem) {
        return Filesystem.writeFile({
          path: USER_DATA_TMP,
          data: json,
          directory: "DATA",
          encoding: "utf8"
        })
          .then(function () {
            return Filesystem.rename({
              from: USER_DATA_TMP,
              to: USER_DATA_FILE,
              directory: "DATA",
              toDirectory: "DATA"
            });
          })
          .catch(function () {
            return Filesystem.writeFile({
              path: USER_DATA_FILE,
              data: json,
              directory: "DATA",
              encoding: "utf8"
            });
          });
      }
    }

    return idbSet(IDB_KEY, normalized).catch(function () {
      try {
        localStorage.setItem(FALLBACK_LS_KEY, json);
      } catch (e) {}
    });
  }

  function saveUserData(data) {
    var snapshot = JSON.parse(JSON.stringify(data));
    saveQueue = saveQueue
      .catch(function () {})
      .then(function () { return writeUserDataNow(snapshot); });
    return saveQueue;
  }

  /* ===================== Chia sẻ, Sao lưu và Khôi phục ===================== */
  function copyTextFallback(text) {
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
    var text = quote.author ? quote.text + "\n— " + quote.author : quote.text;

    if (isNative()) {
      var Share = getPlugin("Share");
      if (Share) {
        return Share.share({
          title: "Âm lịch ứng dụng",
          text: text
        }).then(function () {
          return { mode: "shared" };
        });
      }
    }

    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      return navigator.share({ text: text })
        .then(function () { return { mode: "shared" }; })
        .catch(function (err) {
          if (err && err.name === "AbortError") return { mode: "cancelled" };
          return copyTextFallback(text).then(function () { return { mode: "copied" }; });
        });
    }

    return copyTextFallback(text).then(function () { return { mode: "copied" }; });
  }

  function pad2(n) {
    return (n < 10 ? "0" : "") + n;
  }

  function exportBackup(userData, sd) {
    var filename = "amlich-saoluu-" + sd[2] + "-" + pad2(sd[1]) + "-" + pad2(sd[0]) + ".json";
    var json = JSON.stringify(normalizeUserData(userData), null, 2);

    if (isNative()) {
      var Filesystem = getPlugin("Filesystem");
      var Share = getPlugin("Share");
      if (Filesystem && Share) {
        return Filesystem.writeFile({
          path: filename,
          data: json,
          directory: "CACHE",
          encoding: "utf8"
        })
          .then(function () {
            return Filesystem.getUri({
              path: filename,
              directory: "CACHE"
            });
          })
          .then(function (uriRes) {
            return Share.share({
              title: "Sao lưu Âm lịch ứng dụng",
              files: [uriRes.uri]
            }).catch(function () {
              return Share.share({
                title: "Sao lưu Âm lịch ứng dụng",
                url: uriRes.uri
              });
            });
          })
          .then(function () {
            return { mode: "shared", filename: filename };
          });
      }
    }

    var blob = new Blob([json], { type: "application/json;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    return Promise.resolve({ mode: "downloaded", filename: filename });
  }

  function parseAndValidateBackup(txt) {
    var parsed;
    try {
      parsed = JSON.parse(String(txt || "").replace(/^\uFEFF/, ""));
    } catch (e) {
      return { ok: false, error: "File không phải định dạng JSON hợp lệ." };
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, error: "File sao lưu không đúng định dạng của Âm lịch ứng dụng." };
    }
    if (!Array.isArray(parsed.quotes) || !Array.isArray(parsed.hidden)) {
      return { ok: false, error: "File sao lưu thiếu dữ liệu kho câu (quotes/hidden)." };
    }

    for (var i = 0; i < parsed.quotes.length; i++) {
      var q = parsed.quotes[i];
      if (!q || typeof q.text !== "string") {
        return { ok: false, error: "Có mục câu nói bị lỗi định dạng trong file sao lưu." };
      }
    }

    return { ok: true, data: parsed };
  }

  function eventDedupKey(ev) {
    return String(ev.title || "").trim().toLowerCase() + "|" + ev.day + "|" + ev.month;
  }

  function mergeBackup(currentData, builtinQuotes, backupData) {
    var next = normalizeUserData(JSON.parse(JSON.stringify(currentData)));
    var existingTexts = new Set();
    var existingIds = new Set();
    var i;

    for (i = 0; i < builtinQuotes.length; i++) {
      existingTexts.add(String(builtinQuotes[i].text || "").trim());
    }
    for (i = 0; i < next.quotes.length; i++) {
      existingTexts.add(String(next.quotes[i].text || "").trim());
      existingIds.add(next.quotes[i].id);
    }

    var added = 0;
    var duplicates = 0;
    var now = Date.now();

    for (i = 0; i < backupData.quotes.length; i++) {
      var item = backupData.quotes[i];
      var text = String(item.text || "").trim();
      if (!text) continue;

      if (existingTexts.has(text)) {
        duplicates++;
        continue;
      }

      var id = typeof item.id === "string" && item.id && !existingIds.has(item.id)
        ? item.id
        : "u-" + now + "-r" + i;

      existingTexts.add(text);
      existingIds.add(id);
      next.quotes.push({
        id: id,
        text: text,
        author: typeof item.author === "string" ? item.author.trim() : "",
        source: typeof item.source === "string" ? item.source.trim() : "",
        createdAt: typeof item.createdAt === "number" && isFinite(item.createdAt) ? item.createdAt : now
      });
      added++;
    }

    var hiddenSet = new Set(next.hidden);
    var hiddenAdded = 0;
    for (i = 0; i < backupData.hidden.length; i++) {
      var hid = backupData.hidden[i];
      if (typeof hid === "string" && hid && !hiddenSet.has(hid)) {
        hiddenSet.add(hid);
        next.hidden.push(hid);
        hiddenAdded++;
      }
    }

    // Gộp danh sách ngày giỗ / sự kiện âm lịch gia đình
    var existingEventKeys = new Set();
    var existingEventIds = new Set();
    for (i = 0; i < next.events.length; i++) {
      existingEventKeys.add(eventDedupKey(next.events[i]));
      existingEventIds.add(next.events[i].id);
    }

    var eventsAdded = 0;
    if (Array.isArray(backupData.events)) {
      for (i = 0; i < backupData.events.length; i++) {
        var normEv = normalizeEvent(backupData.events[i], i);
        if (!normEv) continue;
        var ek = eventDedupKey(normEv);
        if (existingEventKeys.has(ek)) continue;
        if (existingEventIds.has(normEv.id)) normEv.id = "e-" + now + "-r" + i;
        existingEventKeys.add(ek);
        existingEventIds.add(normEv.id);
        next.events.push(normEv);
        eventsAdded++;
      }
    }

    return {
      data: next,
      added: added,
      duplicates: duplicates,
      hiddenAdded: hiddenAdded,
      eventsAdded: eventsAdded
    };
  }

  root.AmLichStorage = {
    defaultUserData: defaultUserData,
    loadBuiltinQuotes: loadBuiltinQuotes,
    loadUserData: loadUserData,
    saveUserData: saveUserData,
    shareQuote: shareQuote,
    exportBackup: exportBackup,
    parseAndValidateBackup: parseAndValidateBackup,
    mergeBackup: mergeBackup
  };
})(window);
