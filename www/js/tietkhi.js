(function (root) {
  "use strict";

  var DR = Math.PI / 180;
  var DELTA_T_DAYS = 69.2 / 86400; // Xap xi Delta T cho giai doan hien dai (giay -> ngay)
  var YEAR_CACHE = {};

  // 24 Tiet khi trong 1 nam duong lich (theo thu tu tu thang 1 den thang 12)
  // major = true: Tu Lap (Lap Xuan, Lap Ha, Lap Thu, Lap Dong), Tu Phan-Chi (Xuan Phan, Ha Chi, Thu Phan, Dong Chi) & Thanh Minh
  var SOLAR_TERMS = [
    { id: 0,  name: "Tiểu Hàn",    deg: 285, m: 1,  d: 5,  major: false },
    { id: 1,  name: "Đại Hàn",     deg: 300, m: 1,  d: 20, major: false },
    { id: 2,  name: "Lập Xuân",    deg: 315, m: 2,  d: 4,  major: true  },
    { id: 3,  name: "Vũ Thủy",     deg: 330, m: 2,  d: 19, major: false },
    { id: 4,  name: "Kinh Trập",   deg: 345, m: 3,  d: 6,  major: false },
    { id: 5,  name: "Xuân Phân",   deg: 0,   m: 3,  d: 21, major: true  },
    { id: 6,  name: "Thanh Minh",  deg: 15,  m: 4,  d: 5,  major: true  },
    { id: 7,  name: "Cốc Vũ",      deg: 30,  m: 4,  d: 20, major: false },
    { id: 8,  name: "Lập Hạ",      deg: 45,  m: 5,  d: 5,  major: true  },
    { id: 9,  name: "Tiểu Mãn",    deg: 60,  m: 5,  d: 21, major: false },
    { id: 10, name: "Mang Chủng",  deg: 75,  m: 6,  d: 6,  major: false },
    { id: 11, name: "Hạ Chí",      deg: 90,  m: 6,  d: 21, major: true  },
    { id: 12, name: "Tiểu Thử",    deg: 105, m: 7,  d: 7,  major: false },
    { id: 13, name: "Đại Thử",     deg: 120, m: 7,  d: 23, major: false },
    { id: 14, name: "Lập Thu",     deg: 135, m: 8,  d: 7,  major: true  },
    { id: 15, name: "Xử Thử",      deg: 150, m: 8,  d: 23, major: false },
    { id: 16, name: "Bạch Lộ",     deg: 165, m: 9,  d: 8,  major: false },
    { id: 17, name: "Thu Phân",    deg: 180, m: 9,  d: 23, major: true  },
    { id: 18, name: "Hàn Lộ",      deg: 195, m: 10, d: 8,  major: false },
    { id: 19, name: "Sương Giáng", deg: 210, m: 10, d: 23, major: false },
    { id: 20, name: "Lập Đông",    deg: 225, m: 11, d: 7,  major: true  },
    { id: 21, name: "Tiểu Tuyết",  deg: 240, m: 11, d: 22, major: false },
    { id: 22, name: "Đại Tuyết",   deg: 255, m: 12, d: 7,  major: false },
    { id: 23, name: "Đông Chí",    deg: 270, m: 12, d: 22, major: true  }
  ];

  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }

  // Kinh do hoang dao bieu kien cua Mat Troi (do) theo Jean Meeus
  function sunLongitudeDeg(jdTT) {
    var T = (jdTT - 2451545.0) / 36525.0;
    var T2 = T * T;
    var M = 357.52911 + 35999.05029 * T - 0.0001537 * T2;
    var L0 = 280.46646 + 36000.76983 * T + 0.0003032 * T2;
    var DL =
      (1.914602 - 0.004817 * T - 0.000014 * T2) * Math.sin(DR * M) +
      (0.019993 - 0.000101 * T) * Math.sin(DR * 2 * M) +
      0.000289 * Math.sin(DR * 3 * M);
    var L = L0 + DL;
    var omega = 125.04 - 1934.136 * T;
    L = L - 0.00569 - 0.00478 * Math.sin(DR * omega);
    L = L % 360;
    if (L < 0) L += 360;
    return L;
  }

  function angleDiff(a, b) {
    var d = (a - b + 180) % 360;
    if (d < 0) d += 360;
    return d - 180;
  }

  function findSolarTermUtcMs(year, targetDeg, approxMonth, approxDay) {
    var guessMs = Date.UTC(year, approxMonth - 1, approxDay, 12, 0, 0, 0);
    var jd = guessMs / 86400000 + 2440587.5;
    for (var i = 0; i < 8; i++) {
      var lon = sunLongitudeDeg(jd + DELTA_T_DAYS);
      var diff = angleDiff(lon, targetDeg);
      if (Math.abs(diff) < 1e-6) break;
      jd -= diff / 0.98564736;
    }
    return (jd - 2440587.5) * 86400000;
  }

  function gregorianToJd(dd, mm, yy) {
    var a = Math.floor((14 - mm) / 12);
    var y = yy + 4800 - a;
    var m = mm + 12 * a - 3;
    return (
      dd +
      Math.floor((153 * m + 2) / 5) +
      365 * y +
      Math.floor(y / 4) -
      Math.floor(y / 100) +
      Math.floor(y / 400) -
      32045
    );
  }

  function utcMsToLocalParts(utcMs, zone) {
    var A = root.AmLich;
    var offHours = A && typeof A.offsetHours === "function" ? A.offsetHours(zone, utcMs) : 7;
    var localDate = new Date(utcMs + offHours * 3600000);
    var yy = localDate.getUTCFullYear();
    var mm = localDate.getUTCMonth() + 1;
    var dd = localDate.getUTCDate();
    var hh = localDate.getUTCHours();
    var mi = localDate.getUTCMinutes();
    var jd = gregorianToJd(dd, mm, yy);
    return {
      sd: [dd, mm, yy],
      jd: jd,
      hour: hh,
      minute: mi,
      timeText: pad2(hh) + ":" + pad2(mi)
    };
  }

  function getYearTerms(year, zone) {
    var cacheKey = String(year) + "|" + String(zone || "Asia/Ho_Chi_Minh");
    if (YEAR_CACHE[cacheKey]) return YEAR_CACHE[cacheKey];

    var list = [];
    for (var i = 0; i < SOLAR_TERMS.length; i++) {
      var t = SOLAR_TERMS[i];
      var utcMs = findSolarTermUtcMs(year, t.deg, t.m, t.d);
      var loc = utcMsToLocalParts(utcMs, zone);
      list.push({
        id: t.id,
        name: t.name,
        deg: t.deg,
        major: t.major,
        utcMs: utcMs,
        jd: loc.jd,
        sd: loc.sd,
        hour: loc.hour,
        minute: loc.minute,
        timeText: loc.timeText
      });
    }

    // Gioi han bo nho cache
    var keys = Object.keys(YEAR_CACHE);
    if (keys.length > 24) {
      delete YEAR_CACHE[keys[0]];
    }
    YEAR_CACHE[cacheKey] = list;
    return list;
  }

  function getTermOnJd(jd, zone) {
    var A = root.AmLich;
    if (!A || typeof A.jdToDate !== "function") return null;
    var sd = A.jdToDate(jd);
    var year = sd[2];
    var yearsToCheck = [year];
    if (sd[1] === 1 && sd[0] <= 2) yearsToCheck.push(year - 1);
    if (sd[1] === 12 && sd[0] >= 30) yearsToCheck.push(year + 1);

    for (var y = 0; y < yearsToCheck.length; y++) {
      var terms = getYearTerms(yearsToCheck[y], zone);
      for (var i = 0; i < terms.length; i++) {
        if (terms[i].jd === jd) return terms[i];
      }
    }
    return null;
  }

  root.AmLichTietKhi = {
    SOLAR_TERMS: SOLAR_TERMS,
    getYearTerms: getYearTerms,
    getTermOnJd: getTermOnJd
  };
})(window);
