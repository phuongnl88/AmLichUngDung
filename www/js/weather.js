(function (root) {
  "use strict";

  var CACHE_FILE = "weather-cache.json";
  var CACHE_TMP = "weather-cache.json.tmp";
  var IDB_NAME = "AmLichUngDungDB";
  var IDB_STORE = "kv";
  var IDB_KEY = "weather-cache";
  var FALLBACK_LS_KEY = "amlich_weather_cache_v1";

  var REFRESH_INTERVAL_MS = 60 * 60 * 1000;      // 1 giờ
  var STALE_LABEL_MS = 6 * 60 * 60 * 1000;       // 6 giờ
  var NOTIFY_MAX_AGE_MS = 48 * 60 * 60 * 1000;   // 48 giờ
  var FETCH_TIMEOUT_MS = 8000;                   // 8 giây

  var saveQueue = Promise.resolve();

  function isNative() {
    var cap = root.Capacitor;
    return !!(cap && cap.isNativePlatform && cap.isNativePlatform());
  }

  function getPlugin(name) {
    var cap = root.Capacitor;
    return cap && cap.Plugins ? cap.Plugins[name] : null;
  }

  function round2(n) {
    return Math.round(Number(n) * 100) / 100;
  }

  function pad2(n) {
    return (n < 10 ? "0" : "") + n;
  }

  function dateKeyFromSd(sd) {
    return sd[2] + "-" + pad2(sd[1]) + "-" + pad2(sd[0]);
  }

  /* ===================== 1. Đọc / ghi weather-cache.json ===================== */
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

  function isValidCache(obj) {
    return !!(
      obj &&
      typeof obj === "object" &&
      typeof obj.placeKey === "string" &&
      typeof obj.fetchedAt === "number" &&
      isFinite(obj.fetchedAt) &&
      obj.current &&
      Array.isArray(obj.daily) &&
      obj.daily.length > 0
    );
  }

  function loadCache() {
    if (isNative()) {
      var Filesystem = getPlugin("Filesystem");
      if (Filesystem) {
        return Filesystem.readFile({
          path: CACHE_FILE,
          directory: "DATA",
          encoding: "utf8"
        })
          .then(function (res) {
            var parsed = JSON.parse(res.data);
            return isValidCache(parsed) ? parsed : null;
          })
          .catch(function () { return null; });
      }
    }

    return idbGet(IDB_KEY)
      .then(function (val) {
        if (!val) {
          var ls = localStorage.getItem(FALLBACK_LS_KEY);
          val = ls ? JSON.parse(ls) : null;
        } else if (typeof val === "string") {
          val = JSON.parse(val);
        }
        return isValidCache(val) ? val : null;
      })
      .catch(function () {
        try {
          var ls = localStorage.getItem(FALLBACK_LS_KEY);
          if (ls) {
            var parsed = JSON.parse(ls);
            return isValidCache(parsed) ? parsed : null;
          }
        } catch (e) {}
        return null;
      });
  }

  function writeCacheNow(cacheObj) {
    var json = JSON.stringify(cacheObj);
    if (isNative()) {
      var Filesystem = getPlugin("Filesystem");
      if (Filesystem) {
        return Filesystem.writeFile({
          path: CACHE_TMP,
          data: json,
          directory: "DATA",
          encoding: "utf8"
        })
          .then(function () {
            return Filesystem.rename({
              from: CACHE_TMP,
              to: CACHE_FILE,
              directory: "DATA",
              toDirectory: "DATA"
            });
          })
          .catch(function () {
            return Filesystem.writeFile({
              path: CACHE_FILE,
              data: json,
              directory: "DATA",
              encoding: "utf8"
            });
          });
      }
    }

    return idbSet(IDB_KEY, cacheObj).catch(function () {
      try { localStorage.setItem(FALLBACK_LS_KEY, json); } catch (e) {}
    });
  }

  function saveCache(cacheObj) {
    var snapshot = JSON.parse(JSON.stringify(cacheObj));
    saveQueue = saveQueue
      .catch(function () {})
      .then(function () { return writeCacheNow(snapshot); });
    return saveQueue;
  }

  /* ===================== 2. Xác định vị trí & dịch mã thời tiết ===================== */
  // PRESETS trong lunar-core.js: [múi giờ IANA, tên, kinh độ (lon), vĩ độ (lat)]
  function resolvePlace(weatherCfg, activeZone) {
    var A = root.AmLich;
    var presets = A && A.PRESETS ? A.PRESETS : [];
    var place = weatherCfg && weatherCfg.place ? weatherCfg.place : "zone";
    var i, p;

    if (place === "gps") {
      if (
        typeof weatherCfg.lat === "number" && isFinite(weatherCfg.lat) &&
        typeof weatherCfg.lon === "number" && isFinite(weatherCfg.lon)
      ) {
        var lat = round2(weatherCfg.lat);
        var lon = round2(weatherCfg.lon);
        return {
          supported: true,
          key: "gps:" + lat + "," + lon,
          label: "Vị trí hiện tại",
          lat: lat,
          lon: lon
        };
      }
      return { supported: false, reason: "no-gps" };
    }

    if (place.indexOf("preset:") === 0) {
      var targetName = place.slice(7);
      for (i = 0; i < presets.length; i++) {
        p = presets[i];
        if (p[1] === targetName) {
          return {
            supported: true,
            key: "preset:" + p[1],
            label: p[1],
            lat: round2(p[3]),
            lon: round2(p[2])
          };
        }
      }
    }

    // Mặc định ("zone"): thành phố có sẵn đầu tiên cùng múi giờ
    for (i = 0; i < presets.length; i++) {
      p = presets[i];
      if (p[0] === activeZone) {
        return {
          supported: true,
          key: "zone:" + p[1],
          label: p[1],
          lat: round2(p[3]),
          lon: round2(p[2])
        };
      }
    }

    return { supported: false, reason: "unknown-zone", zone: activeZone };
  }

  // Mã thời tiết WMO ra chữ theo đúng bảng trong đặc tả
  function wmoText(code) {
    var c = Number(code);
    if (c === 0) return "trời quang";
    if (c >= 1 && c <= 3) return "ít mây đến nhiều mây";
    if (c === 45 || c === 48) return "sương mù";
    if (c >= 51 && c <= 57) return "mưa phùn";
    if (c >= 61 && c <= 67) return "mưa";
    if (c >= 71 && c <= 77) return "tuyết";
    if (c >= 80 && c <= 82) return "mưa rào";
    if (c === 85 || c === 86) return "mưa tuyết";
    if (c >= 95 && c <= 99) return "dông";
    return "nhiều mây";
  }

  function wmoIcon(code) {
    var c = Number(code);
    if (c === 0) return "☀️";
    if (c >= 1 && c <= 3) return "⛅";
    if (c === 45 || c === 48) return "🌫️";
    if (c >= 51 && c <= 57) return "🌦️";
    if (c >= 61 && c <= 67) return "🌧️";
    if (c >= 71 && c <= 77) return "❄️";
    if (c >= 80 && c <= 82) return "🌦️";
    if (c === 85 || c === 86) return "🌨️";
    if (c >= 95 && c <= 99) return "⛈️";
    return "☁️";
  }

  // Khả năng mưa: < 20% "ít khả năng mưa", 20–49% "có thể mưa", >= 50% "khả năng mưa cao (x%)"
  function rainText(prob) {
    if (prob == null || !isFinite(Number(prob))) return "";
    var p = Math.round(Number(prob));
    if (p < 20) return "ít khả năng mưa";
    if (p < 50) return "có thể mưa";
    return "khả năng mưa cao (" + p + "%)";
  }

  function capFirst(s) {
    if (!s) return "";
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function isOlderThan6h(cache) {
    if (!cache || !cache.fetchedAt) return false;
    return Date.now() - cache.fetchedAt > STALE_LABEL_MS;
  }

  function formatUpdatedTime(fetchedAt, zone) {
    var A = root.AmLich;
    if (!A || !fetchedAt) return "";
    var p = A.partsIn(zone, fetchedAt);
    var nowP = A.partsIn(zone, Date.now());
    var hm = pad2(p.h) + ":" + pad2(p.mi);
    if (p.d === nowP.d && p.m === nowP.m && p.y === nowP.y) return hm;
    return hm + " ngày " + p.d + "/" + p.m;
  }

  /* ===================== 3. Gọi Open-Meteo (timeout 8 giây) ===================== */
  function fetchForecast(place) {
    var lat = round2(place.lat);
    var lon = round2(place.lon);
    var url =
      "https://api.open-meteo.com/v1/forecast" +
      "?latitude=" + encodeURIComponent(lat) +
      "&longitude=" + encodeURIComponent(lon) +
      "&current=temperature_2m,weather_code" +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max" +
      "&timezone=auto&forecast_days=4";

    var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = setTimeout(function () {
      if (controller) controller.abort();
    }, FETCH_TIMEOUT_MS);

    var reqPromise = fetch(url, controller ? { signal: controller.signal } : undefined)
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        if (!data || !data.current || !data.daily || !Array.isArray(data.daily.time)) {
          throw new Error("Dữ liệu thời tiết không hợp lệ");
        }
        var d = data.daily;
        var dailyList = [];
        for (var i = 0; i < d.time.length; i++) {
          dailyList.push({
            date: String(d.time[i]),
            code: d.weather_code ? Number(d.weather_code[i]) : 0,
            max: d.temperature_2m_max && d.temperature_2m_max[i] != null ? Math.round(Number(d.temperature_2m_max[i])) : null,
            min: d.temperature_2m_min && d.temperature_2m_min[i] != null ? Math.round(Number(d.temperature_2m_min[i])) : null,
            rainProb: d.precipitation_probability_max && d.precipitation_probability_max[i] != null
              ? Math.round(Number(d.precipitation_probability_max[i]))
              : null
          });
        }

        return {
          placeKey: place.key,
          placeLabel: place.label,
          lat: lat,
          lon: lon,
          fetchedAt: Date.now(),
          current: {
            temp: data.current.temperature_2m != null ? Math.round(Number(data.current.temperature_2m)) : null,
            code: data.current.weather_code != null ? Number(data.current.weather_code) : 0
          },
          daily: dailyList
        };
      });

    var timeoutPromise = new Promise(function (_, reject) {
      setTimeout(function () { reject(new Error("Quá thời gian chờ 8 giây")); }, FETCH_TIMEOUT_MS + 100);
    });

    return Promise.race([reqPromise, timeoutPromise]).then(
      function (result) {
        clearTimeout(timer);
        return result;
      },
      function (err) {
        clearTimeout(timer);
        throw err;
      }
    );
  }

  function needsRefresh(cache, place, force) {
    if (force) return true;
    if (!cache || !isValidCache(cache)) return true;
    if (cache.placeKey !== place.key) return true;
    return Date.now() - cache.fetchedAt > REFRESH_INTERVAL_MS;
  }

  function refreshIfNeeded(opts) {
    var weatherCfg = opts.weatherCfg;
    var activeZone = opts.zone;
    var isOnline = !!opts.isOnline;
    var currentCache = opts.cache || null;
    var force = !!opts.force;

    // Tắt thời tiết: tuyệt đối không gửi bất kỳ yêu cầu mạng nào
    if (!weatherCfg || !weatherCfg.on) {
      return Promise.resolve({ cache: currentCache, updated: false, place: null });
    }

    var place = resolvePlace(weatherCfg, activeZone);
    if (!place.supported) {
      return Promise.resolve({ cache: currentCache, updated: false, place: place });
    }

    if (!isOnline || !needsRefresh(currentCache, place, force)) {
      return Promise.resolve({ cache: currentCache, updated: false, place: place });
    }

    return fetchForecast(place)
      .then(function (fresh) {
        return saveCache(fresh).then(function () {
          return { cache: fresh, updated: true, place: place };
        });
      })
      .catch(function () {
        // Lỗi mạng/quá 8 giây: giữ im lặng, dùng bản lưu gần nhất nếu cùng vị trí
        return { cache: currentCache, updated: false, place: place };
      });
  }

  /* ===================== 4. Xin vị trí gần đúng khi người dùng bấm ===================== */
  function requestCurrentPosition() {
    if (isNative()) {
      var Geo = getPlugin("Geolocation");
      if (!Geo) {
        return Promise.reject(new Error("Thiết bị không hỗ trợ lấy vị trí."));
      }

      var permStep = typeof Geo.requestPermissions === "function"
        ? Geo.requestPermissions({ permissions: ["coarseLocation"] }).catch(function () {
            return Geo.requestPermissions();
          })
        : Promise.resolve({ coarseLocation: "granted" });

      return permStep
        .then(function (p) {
          var ok = p && (p.coarseLocation === "granted" || p.location === "granted");
          if (!ok) {
            throw new Error("Bạn chưa cấp quyền vị trí gần đúng. Hãy chọn thành phố hoặc cấp quyền trong Cài đặt máy.");
          }
          return Geo.getCurrentPosition({
            enableHighAccuracy: false,
            timeout: 10000,
            maximumAge: 600000
          });
        })
        .then(function (pos) {
          if (!pos || !pos.coords) throw new Error("Không lấy được tọa độ vị trí hiện tại.");
          return {
            lat: round2(pos.coords.latitude),
            lon: round2(pos.coords.longitude)
          };
        });
    }

    return new Promise(function (resolve, reject) {
      if (typeof navigator === "undefined" || !navigator.geolocation) {
        reject(new Error("Trình duyệt không hỗ trợ lấy vị trí hiện tại."));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        function (pos) {
          resolve({
            lat: round2(pos.coords.latitude),
            lon: round2(pos.coords.longitude)
          });
        },
        function () {
          reject(new Error("Không lấy được vị trí hiện tại. Bạn có thể chọn một thành phố có sẵn."));
        },
        { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 }
      );
    });
  }

  /* ===================== 5. Trích dòng thời tiết cho Lời chào & Thông báo ===================== */
  function findDailyEntry(cache, sd) {
    if (!cache || !Array.isArray(cache.daily)) return null;
    var key = dateKeyFromSd(sd);
    for (var i = 0; i < cache.daily.length; i++) {
      if (cache.daily[i].date === key) return cache.daily[i];
    }
    return null;
  }

  // Dòng trong thông báo sáng: "Hà Nội 19–26°C, ít khả năng mưa"
  // Chỉ đưa vào khi bản dự báo của ngày đó được lấy trong vòng 48 giờ trước
  function getNotificationLine(cache, weatherCfg, sd, zone) {
    var A = root.AmLich;
    if (!weatherCfg || !weatherCfg.on) return "";
    var place = resolvePlace(weatherCfg, zone);
    if (!place.supported || !isValidCache(cache) || cache.placeKey !== place.key) return "";

    var entry = findDailyEntry(cache, sd);
    if (!entry || entry.min == null || entry.max == null) return "";

    // Thời điểm mục tiêu của ngày sd theo múi giờ zone (05:00 sáng ngày đó)
    var guess = Date.UTC(sd[2], sd[1] - 1, sd[0], 5, 0, 0, 0);
    var off = A ? A.offsetHours(zone, guess) : 0;
    var targetMs = guess - off * 3600000;

    if (Date.now() - cache.fetchedAt > NOTIFY_MAX_AGE_MS) return "";
    if (targetMs - cache.fetchedAt > NOTIFY_MAX_AGE_MS) return "";

    var rain = rainText(entry.rainProb);
    return cache.placeLabel + " " + entry.min + "–" + entry.max + "°C" + (rain ? ", " + rain : "");
  }

  // Một dòng thời tiết trên thẻ đêm trăng của màn Lời chào
  function getGreetingLine(cache, weatherCfg, todaySd, zone) {
    if (!weatherCfg || !weatherCfg.on) return "";
    var place = resolvePlace(weatherCfg, zone);
    if (!place.supported || !isValidCache(cache) || cache.placeKey !== place.key) return "";

    var today = findDailyEntry(cache, todaySd) || cache.daily[0];
    var parts = [];
    parts.push(wmoIcon(cache.current.code) + " " + cache.placeLabel);
    if (cache.current.temp != null) {
      parts.push(cache.current.temp + "°C (" + wmoText(cache.current.code) + ")");
    }
    if (today && today.min != null && today.max != null) {
      parts.push(today.min + "–" + today.max + "°C");
    }
    if (today) {
      var rain = rainText(today.rainProb);
      if (rain) parts.push(rain);
    }
    if (isOlderThan6h(cache)) {
      parts.push("Cập nhật lúc " + formatUpdatedTime(cache.fetchedAt, zone));
    }
    return parts.join(" · ");
  }

  root.AmLichWeather = {
    loadCache: loadCache,
    resolvePlace: resolvePlace,
    refreshIfNeeded: refreshIfNeeded,
    requestCurrentPosition: requestCurrentPosition,
    wmoText: wmoText,
    wmoIcon: wmoIcon,
    rainText: rainText,
    capFirst: capFirst,
    isOlderThan6h: isOlderThan6h,
    formatUpdatedTime: formatUpdatedTime,
    findDailyEntry: findDailyEntry,
    getNotificationLine: getNotificationLine,
    getGreetingLine: getGreetingLine
  };
})(window);
