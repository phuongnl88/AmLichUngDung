(function () {
  "use strict";

  var A = window.AmLich;
  var S = window.AmLichStorage;
  var I = window.AmLichImport;
  var N = window.AmLichNotify;
  var LACVIET_URL = "[https://congcu.dialylacviet.com/apps/xem-ngay-tot-xau.php](https://congcu.dialylacviet.com/apps/xem-ngay-tot-xau.php)";
  var LAST_GREET_KEY = "amlich_last_greeting_jd";
  var ONBOARD_KEY = "amlich_onboarded_v1";
  var PAGE_SIZE = 30;
  var TRUNCATE_LEN = 240;

  var state = {
    view: "lich",
    zoneMode: "auto",
    presetIdx: 0,
    ianaZone: "Asia/Ho_Chi_Minh",
    customLon: null,
    solar: false,
    deviceZone: "",
    todayJd: 0,
    selectedJd: 0,
    viewYear: 2026,
    viewMonth: 1,
    isOnline: typeof navigator !== "undefined" ? navigator.onLine !== false : true,
    allZones: [],

    builtinQuotes: [],
    userData: null,
    quoteShift: 0,
    quoteFilter: "all",
    quoteSearch: "",
    quotePage: 1,
    expandedQuotes: {},
    pendingImport: null,
    confirmDeleteKey: "",
    confirmDeleteTimer: null,
    toastTimer: null,

    notifyPerm: "unsupported",
    notifyScheduledCount: 0,
    openedFromNotify: false
  };

  /* ===================== 1. Tiện ích chung ===================== */
  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function normalizeVi(str) {
    return String(str == null ? "" : str)
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  }

  function isNative() {
    var cap = window.Capacitor;
    return !!(cap && cap.isNativePlatform && cap.isNativePlatform());
  }

  function showToast(msg) {
    var el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () { el.hidden = true; }, 2800);
  }

  function setBanner(id, msg, kind) {
    var el = document.getElementById(id);
    if (!el) return;
    if (!msg) {
      el.hidden = true;
      el.textContent = "";
      el.className = "notice-banner";
      return;
    }
    el.textContent = msg;
    el.className = "notice-banner" + (kind === "ok" ? " is-ok" : kind === "error" ? " is-error" : "");
    el.hidden = false;
  }

  function getDeviceZone() {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Ho_Chi_Minh";
    } catch (e) {
      return "Asia/Ho_Chi_Minh";
    }
  }

  function loadAllIanaZones() {
    if (typeof Intl !== "undefined" && typeof Intl.supportedValuesOf === "function") {
      try {
        var list = Intl.supportedValuesOf("timeZone");
        if (list && list.length) return list;
      } catch (e) {}
    }
    var seen = {}, out = [];
    A.PRESETS.forEach(function (p) {
      if (!seen[p[0]]) { seen[p[0]] = true; out.push(p[0]); }
    });
    return out;
  }

  function findPresetByZone(z) {
    for (var i = 0; i < A.PRESETS.length; i++) {
      if (A.PRESETS[i][0] === z) return A.PRESETS[i];
    }
    return null;
  }

  function findPresetIndexByName(name) {
    for (var i = 0; i < A.PRESETS.length; i++) {
      if (A.PRESETS[i][1] === name) return i;
    }
    return -1;
  }

  function applySettingsToState() {
    var set = state.userData.settings;
    var z = set.zone || "auto";
    if (z === "auto") {
      state.zoneMode = "auto";
    } else if (z.indexOf("preset:") === 0) {
      var idx = findPresetIndexByName(z.slice(7));
      if (idx >= 0) {
        state.zoneMode = "preset";
        state.presetIdx = idx;
      } else {
        state.zoneMode = "auto";
      }
    } else {
      state.zoneMode = "iana";
      state.ianaZone = z;
    }
    state.customLon = typeof set.lon === "number" && isFinite(set.lon) ? set.lon : null;
    state.solar = !!set.solar;
  }

  function syncStateToSettingsAndSave() {
    var set = state.userData.settings;
    if (state.zoneMode === "auto") set.zone = "auto";
    else if (state.zoneMode === "preset") set.zone = "preset:" + A.PRESETS[state.presetIdx][1];
    else set.zone = state.ianaZone || "auto";
    set.lon = state.customLon;
    set.solar = state.solar;
    return S.saveUserData(state.userData);
  }

  function getActiveZone() {
    if (state.zoneMode === "preset") return A.PRESETS[state.presetIdx][0];
    if (state.zoneMode === "iana") return state.ianaZone || state.deviceZone;
    return state.deviceZone;
  }

  function getActivePlaceLabel() {
    var z = getActiveZone();
    if (state.zoneMode === "preset") return A.PRESETS[state.presetIdx][1];
    if (state.zoneMode === "auto") {
      var match = findPresetByZone(z);
      return match ? match[1] + " (theo máy)" : z + " (theo máy)";
    }
    return z;
  }

  function getEffectiveLon(jd) {
    if (typeof state.customLon === "number" && isFinite(state.customLon)) {
      return { lon: state.customLon, source: "tự nhập" };
    }
    if (state.zoneMode === "preset") {
      var pr = A.PRESETS[state.presetIdx];
      return { lon: pr[2], source: "theo " + pr[1] };
    }
    var z = getActiveZone();
    var match = findPresetByZone(z);
    if (match) return { lon: match[2], source: "theo " + match[1] };
    var off = A.offsetHours(z, A.jdToMs(jd));
    return { lon: Math.round(off * 15 * 100) / 100, source: "ước tính từ " + A.fmtOff(off) };
  }

  function formatDateInputValue(sd) {
    return sd[2] + "-" + A.pad(sd[1]) + "-" + A.pad(sd[0]);
  }

  function formatLon(lon) {
    var dir = lon >= 0 ? "Đ" : "T";
    return Math.abs(Math.round(lon * 100) / 100) + "°" + dir;
  }

  /* ===================== 2. Vẽ hình Mặt Trăng đúng pha ===================== */
  function moonPhaseName(age) {
    if (age < 0.03 || age > 0.97) return "Trăng mới";
    if (age < 0.22) return "Trăng lưỡi liềm đầu tháng";
    if (age < 0.28) return "Thượng huyền";
    if (age < 0.47) return "Trăng khuyết tròn dần";
    if (age < 0.53) return "Trăng tròn";
    if (age < 0.72) return "Trăng khuyết cuối tháng";
    if (age < 0.78) return "Hạ huyền";
    return "Trăng tàn";
  }

  function renderMoonSvg(age) {
    var r = 42, cx = 50, cy = 50;
    var lit = "";
    if (Math.abs(age - 0.5) < 0.015) {
      lit = '<circle cx="50" cy="50" r="42" fill="#f7d97e" />';
    } else if (age >= 0.015 && age <= 0.985) {
      var phi = age * 2 * Math.PI;
      var rx = Math.abs(Math.cos(phi)) * r;
      var outerSweep = age <= 0.5 ? 1 : 0;
      var innerSweep = age <= 0.5 ? (age < 0.25 ? 0 : 1) : (age < 0.75 ? 0 : 1);
      var d =
        "M " + cx + " " + (cy - r) +
        " A " + r + " " + r + " 0 0 " + outerSweep + " " + cx + " " + (cy + r) +
        " A " + rx.toFixed(2) + " " + r + " 0 0 " + innerSweep + " " + cx + " " + (cy - r) +
        " Z";
      lit = '<path d="' + d + '" fill="#f7d97e" />';
    }
    return (
      '<svg viewBox="0 0 100 100" role="img" aria-label="Hình Mặt Trăng">' +
      '<circle cx="50" cy="50" r="42" fill="#132548" stroke="rgba(247,217,126,0.35)" stroke-width="2" />' +
      lit +
      "</svg>"
    );
  }

  /* ===================== 3. Kho câu, Thông báo & Lời chào ===================== */
  function getActiveQuotePool() {
    var hiddenSet = new Set(state.userData.hidden);
    var visibleBuiltin = state.builtinQuotes.filter(function (q) {
      return !hiddenSet.has(q.id);
    });
    var mine = state.userData.quotes;

    if (state.userData.onlyMine) {
      if (mine.length > 0) return { pool: mine, notice: "" };
      var fallbackPool = visibleBuiltin.length ? visibleBuiltin : state.builtinQuotes;
      return {
        pool: fallbackPool,
        notice: "Bạn đang bật \"Chỉ lấy câu của tôi\" nhưng chưa có câu nào, app đang tạm dùng kho có sẵn."
      };
    }

    var combined = visibleBuiltin.concat(mine);
    if (combined.length > 0) return { pool: combined, notice: "" };
    if (state.builtinQuotes.length > 0) {
      return {
        pool: state.builtinQuotes,
        notice: "Bạn đã ẩn hết câu có sẵn và chưa thêm câu mới, app tạm hiển thị lại kho có sẵn."
      };
    }
    return { pool: [], notice: "" };
  }

  function getTodayQuote() {
    var res = getActiveQuotePool();
    var q = A.quoteOfDay(res.pool, state.todayJd, state.quoteShift);
    return { quote: q, poolSize: res.pool.length, notice: res.notice };
  }

  function scheduleNotifications() {
    if (!N || !state.userData) return Promise.resolve();
    var poolRes = getActiveQuotePool();
    return N.rescheduleAll({
      zone: getActiveZone(),
      userData: state.userData,
      pool: poolRes.pool
    }).then(function (out) {
      if (out) {
        state.notifyPerm = out.permission;
        state.notifyScheduledCount = out.scheduled;
      }
      renderWebRemindBanner();
      if (state.view === "caidat") renderCaiDat();
    });
  }

  function renderWebRemindBanner() {
    var el = document.getElementById("web-remind-banner");
    if (!el || !N || !state.userData) return;
    if (isNative()) {
      el.hidden = true;
      return;
    }
    var rem = N.buildReminderForTriggerDay(state.todayJd, getActiveZone(), state.userData.settings.remind);
    if (rem && rem.lines.length) {
      el.textContent = "🔔 " + rem.lines.join("\n");
      el.hidden = false;
    } else {
      el.hidden = true;
    }
  }

  function renderGreeting() {
    var zone = getActiveZone();
    var nowMs = Date.now();
    var nowParts = A.partsIn(zone, nowMs);
    var info = A.dayInfo(state.todayJd, zone);
    var age = A.moonAge(A.msToJd(nowMs));

    document.getElementById("greet-heading").textContent = A.greeting(nowParts.h);
    document.getElementById("greet-solar").textContent =
      info.thu + ", " + info.sd[0] + "/" + info.sd[1] + "/" + info.sd[2];
    document.getElementById("greet-lunar").textContent = A.lunarLabel(info.L, true);
    document.getElementById("greet-canchi").textContent =
      "Tháng " + info.monthCanChi + " · Năm " + info.yearCanChi + " (" + info.yearAnimal + ")";
    document.getElementById("greet-moon-svg").innerHTML = renderMoonSvg(age);
    document.getElementById("greet-moon-text").textContent = moonPhaseName(age);

    var res = getTodayQuote();
    setBanner("greet-notice", res.notice, "");

    var textEl = document.getElementById("greet-quote-text");
    var authorEl = document.getElementById("greet-quote-author");
    var nextBtn = document.getElementById("btn-greet-next");
    var shareBtn = document.getElementById("btn-greet-share");

    if (res.quote) {
      textEl.textContent = res.quote.text;
      if (res.quote.author) {
        authorEl.textContent = "— " + res.quote.author;
        authorEl.hidden = false;
      } else {
        authorEl.hidden = true;
      }
      nextBtn.disabled = res.poolSize <= 1;
      shareBtn.disabled = false;
    } else {
      textEl.textContent = "Chưa có câu nói nào trong kho. Hãy thêm câu hoặc nhập file ở mục Lời hay.";
      authorEl.hidden = true;
      nextBtn.disabled = true;
      shareBtn.disabled = true;
    }
  }

  function shouldAutoOpenGreeting() {
    var zone = getActiveZone();
    var nowParts = A.partsIn(zone, Date.now());
    if (nowParts.h < 4) return false;
    try {
      var lastJd = parseInt(localStorage.getItem(LAST_GREET_KEY) || "0", 10);
      return lastJd !== state.todayJd;
    } catch (e) {
      return false;
    }
  }

  function markGreetingShownToday() {
    try { localStorage.setItem(LAST_GREET_KEY, String(state.todayJd)); } catch (e) {}
  }

  /* ===================== 4. Hiển thị màn Lịch ===================== */
  function renderHeroAndDetails() {
    var zone = getActiveZone();
    var info = A.dayInfo(state.selectedJd, zone);
    var off = A.offsetHours(zone, A.jdToMs(state.selectedJd));
    var moonJdUT = state.selectedJd === state.todayJd ? A.msToJd(Date.now()) : (info.start + info.end) / 2;
    var age = A.moonAge(moonJdUT);

    document.getElementById("hero-zone").textContent =
      getActivePlaceLabel() + " · " + A.fmtOff(off);
    document.getElementById("hero-solar").textContent =
      info.thu + ", " + info.sd[0] + "/" + info.sd[1] + "/" + info.sd[2];
    document.getElementById("hero-lunar").textContent = A.lunarLabel(info.L, true);
    document.getElementById("hero-canchi").textContent =
      "Ngày " + info.dayCanChi +
      " · Tháng " + info.monthCanChi +
      " · Năm " + info.yearCanChi + " (" + info.yearAnimal + ")";
    document.getElementById("hero-moon-svg").innerHTML = renderMoonSvg(age);
    document.getElementById("hero-moon-text").textContent = moonPhaseName(age);

    var cmp = A.compareVN(state.selectedJd, zone);
    var heroDiffEl = document.getElementById("hero-vn-diff");
    if (cmp) {
      var msg = "Lệch với Việt Nam: ở VN là " + A.lunarLabel(cmp.vn, false);
      if (info.L.day === 1) {
        msg += " (mùng 1 ở Việt Nam là " + (cmp.vn.day === 2 ? "hôm trước" : "hôm sau") + ")";
      }
      heroDiffEl.textContent = msg;
      heroDiffEl.hidden = false;
    } else {
      heroDiffEl.hidden = true;
    }

    document.getElementById("btn-today").classList.toggle("active", state.selectedJd === state.todayJd);
    document.getElementById("btn-tomorrow").classList.toggle("active", state.selectedJd === state.todayJd + 1);
    document.getElementById("input-date").value = formatDateInputValue(info.sd);
    document.getElementById("date-picker-label").textContent =
      "Chọn ngày (" + info.sd[0] + "/" + info.sd[1] + ")";

    var badges = [];
    badges.push('<span class="badge ' + (info.hoangDao ? "badge-good" : "badge-bad") + '">' +
      (info.hoangDao ? "Hoàng đạo" : "Hắc đạo") + "</span>");
    if (info.soc) badges.push('<span class="badge badge-info">Mùng 1 (Sóc)</span>');
    if (info.vong) badges.push('<span class="badge badge-info">Rằm (Vọng)</span>');
    if (info.lucTrai) badges.push('<span class="badge badge-good">Lục trai</span>');
    else if (info.thapTrai) badges.push('<span class="badge badge-good">Thập trai</span>');
    if (info.tamNuong) badges.push('<span class="badge badge-warn">Tam nương</span>');
    if (info.nguyetKy) badges.push('<span class="badge badge-warn">Nguyệt kỵ</span>');
    document.getElementById("detail-badges").innerHTML = badges.join("");

    var rows = [];
    function addRow(label, htmlVal) {
      rows.push('<div class="detail-row"><dt>' + esc(label) + "</dt><dd>" + htmlVal + "</dd></div>");
    }

    addRow("Ngày âm lịch", esc(A.lunarLabel(info.L, true) + " năm " + info.yearCanChi + " (" + info.yearAnimal + ")"));
    addRow("Can chi", esc("Ngày " + info.dayCanChi + " · Tháng " + info.monthCanChi + " · Năm " + info.yearCanChi));
    addRow("Nạp âm", esc(info.napAm));
    addRow("Tuổi xung", esc("Xung " + info.xung));
    addRow(
      "Hoàng / Hắc đạo",
      '<span class="badge ' + (info.hoangDao ? "badge-good" : "badge-bad") + '">' +
        (info.hoangDao ? "Hoàng đạo" : "Hắc đạo") + "</span> " + esc(info.than[0])
    );
    addRow(
      "Trực",
      "<strong>Trực " + esc(info.truc[0]) + "</strong>" +
      '<span class="detail-desc">' + esc(info.truc[1]) + "</span>"
    );
    addRow(
      "Nhị thập bát tú",
      "Sao " + esc(info.tu[1]) + " (" +
      '<span class="badge ' + (info.tu[2] === 1 ? "badge-good" : "badge-bad") + '">' +
      (info.tu[2] === 1 ? "Cát tú" : "Hung tú") + "</span>)"
    );

    if (info.newTerm) {
      addRow(
        "Tiết khí",
        "<strong>" + esc(info.newTerm.name) + "</strong> (bắt đầu lúc " +
        esc(A.localTime(zone, info.newTerm.jd, false)) + ")"
      );
    } else {
      var nt = A.nextTerm(info);
      addRow(
        "Tiết khí",
        esc(info.term) +
        '<span class="detail-desc">Tiết kế tiếp: ' + esc(nt.name) + " lúc " +
        esc(A.localTime(zone, nt.jd, true)) + "</span>"
      );
    }

    var chayTags = [];
    if (info.lucTrai) chayTags.push("Lục trai");
    if (info.thapTrai) chayTags.push("Thập trai");
    addRow("Ngày chay", chayTags.length ? esc(chayTags.join(", ")) : "Không");

    var kyTags = [];
    if (info.tamNuong) kyTags.push("Tam nương");
    if (info.nguyetKy) kyTags.push("Nguyệt kỵ");
    addRow("Ngày kỵ dân gian", kyTags.length ? esc(kyTags.join(", ")) : "Không");

    if (info.phases && info.phases.length) {
      var phaseTexts = info.phases.map(function (p) {
        return (p.full ? "Trăng tròn (Vọng)" : "Trăng mới (Sóc)") + " lúc " + A.localTime(zone, p.jd, false);
      });
      addRow("Sóc / Vọng hôm nay", "<strong>" + esc(phaseTexts.join(" · ")) + "</strong>");
    }

    document.getElementById("detail-list").innerHTML = rows.join("");

    var lacVietWrap = document.getElementById("lacviet-wrap");
    if (state.isOnline) {
      lacVietWrap.hidden = false;
      document.getElementById("lacviet-hint").textContent =
        "Nhập ngày dương " + info.sd[0] + "/" + info.sd[1] + "/" + info.sd[2] + " trên trang đó.";
    } else {
      lacVietWrap.hidden = true;
    }

    renderHours(info, zone);
  }

  function renderHours(info, zone) {
    var lonInfo = getEffectiveLon(state.selectedJd);
    var hours = A.hoursOfDay(info, zone, state.solar, lonInfo.lon);

    document.getElementById("hours-mode-note").textContent = state.solar
      ? "Giờ Mặt Trời thật (" + formatLon(lonInfo.lon) + ")"
      : "Giờ đồng hồ (mặc định)";

    var curMin = -1;
    if (state.selectedJd === state.todayJd) {
      var nowParts = A.partsIn(zone, Date.now());
      curMin = nowParts.h * 60 + nowParts.mi;
    }

    document.getElementById("hours-grid").innerHTML = hours.map(function (h) {
      var isCurrent = false;
      if (curMin >= 0) {
        isCurrent = h.fromMin < h.toMin
          ? (curMin >= h.fromMin && curMin < h.toMin)
          : (curMin >= h.fromMin || curMin < h.toMin);
      }
      var cls = "hour-cell" + (h.good ? " good" : "") + (isCurrent ? " current" : "");
      return (
        '<div class="' + cls + '">' +
          '<div class="hour-top">' +
            '<span class="hour-chi">Giờ ' + esc(h.chi) + "</span>" +
            '<span class="hour-tag">' + (h.good ? "Hoàng đạo" : "Hắc đạo") + "</span>" +
          "</div>" +
          '<span class="hour-time">' + esc(h.from + "–" + h.to) + "</span>" +
          '<span class="hour-than">' + esc(h.than) + "</span>" +
        "</div>"
      );
    }).join("");
  }

  function renderMonthCalendar() {
    var zone = getActiveZone();
    var tz = A.tzFn(zone);
    var y = state.viewYear;
    var m = state.viewMonth;

    document.getElementById("heading-month").textContent = "Tháng " + m + " / " + y;

    var todaySd = A.jdToDate(state.todayJd);
    document.getElementById("btn-curr-month").hidden = (todaySd[1] === m && todaySd[2] === y);

    var firstJd = A.jdFromDate(1, m, y);
    var nextM = m === 12 ? 1 : m + 1;
    var nextY = m === 12 ? y + 1 : y;
    var daysInMonth = A.jdFromDate(1, nextM, nextY) - firstJd;
    var offset = (((firstJd + 1) % 7) + 6) % 7;

    var cells = [];
    for (var i = 0; i < offset; i++) {
      cells.push('<div class="cal-empty" aria-hidden="true"></div>');
    }

    for (var d = 1; d <= daysInMonth; d++) {
      var jd = firstJd + d - 1;
      var L = A.solar2lunar(d, m, y, tz);
      var wd = (jd + 1) % 7;
      var lunarShort = L.day === 1 ? "1/" + L.month + (L.leap ? "N" : "") : String(L.day);
      var cls = "cal-cell" +
        (jd === state.todayJd ? " is-today" : "") +
        (jd === state.selectedJd ? " is-selected" : "") +
        (wd === 0 ? " is-sunday" : "") +
        (L.day === 1 || L.day === 15 ? " is-lunar-special" : "");

      cells.push(
        '<button type="button" class="' + cls + '" data-jd="' + jd + '"' +
        ' aria-label="Ngày ' + d + "/" + m + "/" + y + ", âm lịch " + esc(A.lunarLabel(L, false)) + '">' +
          '<span class="cal-solar">' + d + "</span>" +
          '<span class="cal-lunar">' + esc(lunarShort) + "</span>" +
        "</button>"
      );
    }

    document.getElementById("cal-grid").innerHTML = cells.join("");
  }

  function renderUpcomingPhases() {
    var zone = getActiveZone();
    var todayInfo = A.dayInfo(state.todayJd, zone);
    var list = A.phasesWithLocal(todayInfo.start, todayInfo.start + 62, zone);

    if (!list.length) {
      document.getElementById("phases-list").innerHTML =
        '<li class="simple-item">Không có dữ liệu sóc vọng trong khoảng này.</li>';
      return;
    }

    document.getElementById("phases-list").innerHTML = list.map(function (p) {
      var kind = p.full ? "🌕 Trăng tròn (Vọng)" : "🌑 Trăng mới (Sóc)";
      var solarStr = p.date[0] + "/" + p.date[1] + "/" + p.date[2];
      return (
        '<li class="simple-item">' +
          "<strong>" + kind + "</strong> · " + esc(p.time) + " ngày " + esc(solarStr) +
          '<br><span class="diff-sub">Âm lịch: ' + esc(A.lunarLabel(p.L, false)) + "</span>" +
        "</li>"
      );
    }).join("");
  }

  /* ===================== 5. Hiển thị màn Lời hay ===================== */
  function clearPendingDelete() {
    if (state.confirmDeleteTimer) {
      clearTimeout(state.confirmDeleteTimer);
      state.confirmDeleteTimer = null;
    }
    state.confirmDeleteKey = "";
  }

  function renderImportPreview() {
    var box = document.getElementById("import-preview");
    var pending = state.pendingImport;
    if (!pending) {
      box.hidden = true;
      return;
    }

    box.hidden = false;
    var defaultSource = document.getElementById("input-import-source").value.trim();
    var summary =
      "Tìm thấy " + pending.totalFound + " câu · " +
      pending.items.length + " câu mới · " +
      pending.duplicates + " câu trùng bị bỏ.";
    if (pending.switchedToPara) {
      summary += " (File không có dòng trống nên đã tự chuyển sang tách mỗi dòng một câu.)";
    }
    document.getElementById("import-summary").textContent = summary;

    var samples = pending.items.slice(0, 3);
    var sampleEl = document.getElementById("import-sample-list");
    if (!samples.length) {
      sampleEl.innerHTML = '<div class="sample-card">Tất cả câu trong file này đã có sẵn trong kho.</div>';
    } else {
      sampleEl.innerHTML = samples.map(function (item) {
        var displayAuthor = item.author || defaultSource;
        var previewText = item.text.length > 260 ? item.text.slice(0, 260) + "…" : item.text;
        return (
          '<div class="sample-card">' +
            esc(previewText) +
            (displayAuthor ? '<div class="sample-author">— ' + esc(displayAuthor) + "</div>" : "") +
          "</div>"
        );
      }).join("");
    }

    var confirmBtn = document.getElementById("btn-import-confirm");
    confirmBtn.textContent = "Nhập " + pending.items.length + " câu";
    confirmBtn.disabled = pending.items.length === 0;
  }

  function renderImportedSources() {
    var counts = {};
    var order = [];
    state.userData.quotes.forEach(function (q) {
      if (!q.source) return;
      if (!counts[q.source]) {
        counts[q.source] = 0;
        order.push(q.source);
      }
      counts[q.source]++;
    });

    var card = document.getElementById("sources-card");
    var listEl = document.getElementById("sources-list");
    if (!order.length) {
      card.hidden = true;
      listEl.innerHTML = "";
      return;
    }

    card.hidden = false;
    listEl.innerHTML = order.map(function (src) {
      var delKey = "src:" + src;
      var isConf = state.confirmDeleteKey === delKey;
      return (
        '<li class="simple-item source-item">' +
          '<div class="source-meta">' +
            "<strong>" + esc(src) + "</strong>" +
            '<span class="diff-sub">' + counts[src] + " câu</span>" +
          "</div>" +
          '<button type="button" class="btn-danger' + (isConf ? " confirming" : "") +
            '" data-action="delete-source" data-source="' + esc(src) + '" data-del-key="' + esc(delKey) + '">' +
            (isConf ? "Bấm lại để xóa" : "Xóa cả nhóm") +
          "</button>" +
        "</li>"
      );
    }).join("");
  }

  function getFilteredQuotes() {
    var hiddenSet = new Set(state.userData.hidden);
    var qNorm = normalizeVi(state.quoteSearch.trim());
    var all = [];

    if (state.quoteFilter === "all" || state.quoteFilter === "mine") {
      for (var i = state.userData.quotes.length - 1; i >= 0; i--) {
        all.push({ isMine: true, isHidden: false, quote: state.userData.quotes[i] });
      }
    }

    if (state.quoteFilter === "all" || state.quoteFilter === "builtin" || state.quoteFilter === "hidden") {
      for (var b = 0; b < state.builtinQuotes.length; b++) {
        var bq = state.builtinQuotes[b];
        var isHid = hiddenSet.has(bq.id);
        if (state.quoteFilter === "hidden" && !isHid) continue;
        if (state.quoteFilter === "builtin" && isHid) continue;
        all.push({ isMine: false, isHidden: isHid, quote: bq });
      }
    }

    if (!qNorm) return all;
    return all.filter(function (entry) {
      var q = entry.quote;
      return normalizeVi(q.text + " " + (q.author || "") + " " + (q.source || "")).indexOf(qNorm) >= 0;
    });
  }

  function renderQuotesList() {
    var filtered = getFilteredQuotes();
    var limit = state.quotePage * PAGE_SIZE;
    var slice = filtered.slice(0, limit);

    document.getElementById("quote-count-label").textContent = filtered.length + " câu";
    var listEl = document.getElementById("quotes-list");

    if (!slice.length) {
      listEl.innerHTML = '<p class="muted-text">Không có câu nào phù hợp.</p>';
      document.getElementById("btn-quotes-more").hidden = true;
      return;
    }

    listEl.innerHTML = slice.map(function (entry) {
      var q = entry.quote;
      var expanded = !!state.expandedQuotes[q.id];
      var isLong = q.text.length > TRUNCATE_LEN;
      var displayText = isLong && !expanded ? q.text.slice(0, TRUNCATE_LEN) + "…" : q.text;
      var delKey = "q:" + q.id;
      var isConf = state.confirmDeleteKey === delKey;

      var metaTags = [];
      if (q.author) metaTags.push("<strong>— " + esc(q.author) + "</strong>");
      if (entry.isMine) {
        metaTags.push('<span class="badge badge-info">Của tôi</span>');
        if (q.source) metaTags.push("<span>Nguồn: " + esc(q.source) + "</span>");
      } else {
        metaTags.push('<span class="badge ' + (entry.isHidden ? "badge-warn" : "badge-good") + '">' +
          (entry.isHidden ? "Có sẵn · Đã ẩn" : "Có sẵn") + "</span>");
      }

      var actionBtns = [];
      if (isLong) {
        actionBtns.push(
          '<button type="button" class="btn-small" data-action="toggle-expand" data-id="' + esc(q.id) + '">' +
            (expanded ? "Thu gọn" : "Đọc hết") +
          "</button>"
        );
      }
      actionBtns.push(
        '<button type="button" class="btn-small" data-action="share-quote" data-id="' + esc(q.id) + '" data-mine="' + (entry.isMine ? "1" : "0") + '">Chia sẻ</button>'
      );
      if (entry.isMine) {
        actionBtns.push(
          '<button type="button" class="btn-danger' + (isConf ? " confirming" : "") +
            '" data-action="delete-quote" data-id="' + esc(q.id) + '" data-del-key="' + esc(delKey) + '">' +
            (isConf ? "Bấm lại để xóa" : "Xóa") +
          "</button>"
        );
      } else {
        actionBtns.push(
          '<button type="button" class="btn-small" data-action="toggle-hide" data-id="' + esc(q.id) + '">' +
            (entry.isHidden ? "Dùng lại" : "Ẩn câu này") +
          "</button>"
        );
      }

      return (
        '<article class="quote-item' + (entry.isHidden ? " is-hidden" : "") + '">' +
          '<p class="quote-item-text">' + esc(displayText) + "</p>" +
          '<div class="quote-item-meta">' + metaTags.join("") + "</div>" +
          '<div class="quote-item-actions">' + actionBtns.join("") + "</div>" +
        "</article>"
      );
    }).join("");

    var moreBtn = document.getElementById("btn-quotes-more");
    if (filtered.length > limit) {
      moreBtn.hidden = false;
      moreBtn.textContent = "Xem thêm (" + (filtered.length - limit) + " câu còn lại)";
    } else {
      moreBtn.hidden = true;
    }
  }

  function renderLoiHay() {
    document.getElementById("quote-stats").textContent =
      "Kho có sẵn: " + state.builtinQuotes.length + " câu (đang ẩn " + state.userData.hidden.length +
      ") · Câu của tôi: " + state.userData.quotes.length + " câu";

    document.getElementById("toggle-only-mine").checked = !!state.userData.onlyMine;
    if (state.userData.onlyMine && state.userData.quotes.length === 0) {
      setBanner("only-mine-notice", "Bạn chưa có câu nào của riêng mình. App vẫn tạm dùng kho có sẵn cho đến khi bạn thêm câu.", "");
    } else {
      setBanner("only-mine-notice", "", "");
    }

    var filterBtns = document.querySelectorAll(".filter-btn");
    for (var i = 0; i < filterBtns.length; i++) {
      filterBtns[i].classList.toggle("active", filterBtns[i].getAttribute("data-filter") === state.quoteFilter);
    }

    renderImportedSources();
    renderQuotesList();
  }

  /* ===================== 6. Hiển thị màn Nơi xem & Cài đặt ===================== */
  function renderNoiXem() {
    var zone = getActiveZone();
    var off = A.offsetHours(zone, Date.now());
    var lonInfo = getEffectiveLon(state.selectedJd);

    document.getElementById("place-summary-title").textContent = getActivePlaceLabel();
    document.getElementById("place-summary-meta").textContent =
      zone + " · " + A.fmtOff(off) + " · Kinh độ " + formatLon(lonInfo.lon);

    var devOff = A.offsetHours(state.deviceZone, Date.now());
    document.getElementById("device-zone-desc").textContent =
      state.deviceZone + " (" + A.fmtOff(devOff) + ")";

    var radios = document.querySelectorAll('input[name="zone-mode"]');
    for (var i = 0; i < radios.length; i++) {
      radios[i].checked = radios[i].value === state.zoneMode;
    }

    document.getElementById("preset-picker-box").hidden = state.zoneMode !== "preset";
    document.getElementById("iana-picker-box").hidden = state.zoneMode !== "iana";
    document.getElementById("select-preset").value = String(state.presetIdx);

    var lonInput = document.getElementById("input-lon");
    if (document.activeElement !== lonInput) {
      lonInput.value = state.customLon !== null ? String(state.customLon) : "";
    }
    lonInput.placeholder = "Tự động: " + lonInfo.lon;
    document.getElementById("lon-effective-note").textContent =
      "Đang dùng kinh độ: " + formatLon(lonInfo.lon) + " (" + lonInfo.source + ").";
    document.getElementById("toggle-solar").checked = state.solar;

    var selInfo = A.dayInfo(state.selectedJd, zone);
    var vnInfo = A.lunarVN(state.selectedJd);
    var cmp = A.compareVN(state.selectedJd, zone);
    var dateStr = selInfo.sd[0] + "/" + selInfo.sd[1] + "/" + selInfo.sd[2];
    var compareHtml = "";

    if (!cmp) {
      compareHtml =
        "<strong>Trùng ngày âm với Việt Nam</strong>" +
        "<br>Ngày dương " + esc(dateStr) + ": cả nơi đang xem và Việt Nam (UTC+7) đều là <strong>" +
        esc(A.lunarLabel(selInfo.L, false)) + "</strong>.";
    } else {
      compareHtml =
        "<strong>Lệch ngày âm so với Việt Nam</strong>" +
        "<br>Ngày dương " + esc(dateStr) + ":" +
        "<br>• Tại " + esc(getActivePlaceLabel()) + ": <strong>" + esc(A.lunarLabel(cmp.here, false)) + "</strong>" +
        "<br>• Tại Việt Nam (UTC+7): <strong>" + esc(A.lunarLabel(vnInfo, false)) + "</strong>";
      if (cmp.here.day === 1) {
        compareHtml +=
          "<br>• Mùng 1 tháng " + esc(A.lunarMonthName(cmp.here.month)) +
          (cmp.here.leap ? " nhuận" : "") + " ở Việt Nam là <strong>" +
          (cmp.vn.day === 2 ? "hôm trước" : "hôm sau") + "</strong>.";
      }
    }
    document.getElementById("vn-compare-box").innerHTML = compareHtml;

    var diffs = A.upcomingDiffs(zone, 6);
    var diffsEl = document.getElementById("diffs-list");
    if (!diffs.length) {
      diffsEl.innerHTML =
        '<li class="simple-item">Không có ngày mùng 1 nào bị lệch so với Việt Nam trong 400 ngày tới.</li>';
    } else {
      diffsEl.innerHTML = diffs.map(function (d) {
        var mName = "Mùng 1 tháng " + A.lunarMonthName(d.month) + (d.leap ? " nhuận" : "");
        var sdStr = d.sd[0] + "/" + d.sd[1] + "/" + d.sd[2];
        return (
          '<li>' +
            '<button type="button" class="diff-btn" data-jump-jd="' + d.jd + '">' +
              "<strong>" + esc(sdStr) + " · " + esc(mName) + "</strong>" +
              '<span class="diff-sub">Ở Việt Nam là ' + esc(d.vnIs) + " (bấm để xem ngày này)</span>" +
            "</button>" +
          "</li>"
        );
      }).join("");
    }
  }

  function renderCaiDat() {
    var set = state.userData.settings;
    var native = isNative();

    document.getElementById("notify-web-note").hidden = native;
    document.getElementById("notify-perm-card").hidden = !native || state.notifyPerm === "granted";

    document.getElementById("toggle-morning-on").checked = !!set.morning.on;
    var
