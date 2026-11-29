(function () {
  "use strict";

  var A = window.AmLich;
  var S = window.AmLichStorage;
  var I = window.AmLichImport;
  var LACVIET_URL = "[https://congcu.dialylacviet.com/apps/xem-ngay-tot-xau.php](https://congcu.dialylacviet.com/apps/xem-ngay-tot-xau.php)";
  var LAST_GREET_KEY = "amlich_last_greeting_jd";
  var PAGE_SIZE = 30;
  var TRUNCATE_LEN = 240;

  var state = {
    view: "lich",          // "loichao" | "lich" | "loihay" | "noixem" | "caidat"
    zoneMode: "auto",      // "auto" | "preset" | "iana"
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

    // Kho câu & Lời chào
    builtinQuotes: [],
    userData: null,
    quoteShift: 0,
    quoteFilter: "all",    // "all" | "mine" | "builtin" | "hidden"
    quoteSearch: "",
    quotePage: 1,
    expandedQuotes: {},
    pendingImport: null,
    confirmDeleteKey: "",
    confirmDeleteTimer: null,
    toastTimer: null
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
    state.toastTimer = setTimeout(function () {
      el.hidden = true;
    }, 2800);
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
    if (state.zoneMode === "auto") {
      set.zone = "auto";
    } else if (state.zoneMode === "preset") {
      set.zone = "preset:" + A.PRESETS[state.presetIdx][1];
    } else {
      set.zone = state.ianaZone || "auto";
    }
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

  /* ===================== 3. Kho câu & Màn hình Lời chào ===================== */
  function getActiveQuotePool() {
    var hiddenSet = new Set(state.userData.hidden);
    var visibleBuiltin = state.builtinQuotes.filter(function (q) {
      return !hiddenSet.has(q.id);
    });
    var mine = state.userData.quotes;

    if (state.userData.onlyMine) {
      if (mine.length > 0) {
        return { pool: mine, notice: "" };
      }
      var fallbackPool = visibleBuiltin.length ? visibleBuiltin : state.builtinQuotes;
      return {
        pool: fallbackPool,
        notice: "Bạn đang bật \"Chỉ lấy câu của tôi\" nhưng chưa có câu nào, app đang tạm dùng kho có sẵn."
      };
    }

    var combined = visibleBuiltin.concat(mine);
    if (combined.length > 0) {
      return { pool: combined, notice: "" };
    }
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
    try {
      localStorage.setItem(LAST_GREET_KEY, String(state.todayJd));
    } catch (e) {}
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
        all.push({
          isMine: true,
          isHidden: false,
          quote: state.userData.quotes[i]
        });
      }
    }

    if (state.quoteFilter === "all" || state.quoteFilter === "builtin" || state.quoteFilter === "hidden") {
      for (var b = 0; b < state.builtinQuotes.length; b++) {
        var bq = state.builtinQuotes[b];
        var isHid = hiddenSet.has(bq.id);
        if (state.quoteFilter === "hidden" && !isHid) continue;
        if (state.quoteFilter === "builtin" && isHid) continue;
        all.push({
          isMine: false,
          isHidden: isHid,
          quote: bq
        });
      }
    }

    if (!qNorm) return all;

    return all.filter(function (entry) {
      var q = entry.quote;
      var hay = normalizeVi(q.text + " " + (q.author || "") + " " + (q.source || ""));
      return hay.indexOf(qNorm) >= 0;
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
    var hiddenCount = state.userData.hidden.length;
    var mineCount = state.userData.quotes.length;
    var builtinCount = state.builtinQuotes.length;
    document.getElementById("quote-stats").textContent =
      "Kho có sẵn: " + builtinCount + " câu (đang ẩn " + hiddenCount + ") · Câu của tôi: " + mineCount + " câu";

    document.getElementById("toggle-only-mine").checked = !!state.userData.onlyMine;
    if (state.userData.onlyMine && mineCount === 0) {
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

  /* ===================== 6. Hiển thị màn Nơi xem ===================== */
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

  function populatePresetSelect() {
    var sel = document.getElementById("select-preset");
    var now = Date.now();
    sel.innerHTML = A.PRESETS.map(function (p, idx) {
      var off = A.fmtOff(A.offsetHours(p[0], now));
      return '<option value="' + idx + '">' + esc(p[1] + " (" + off + " · " + p[0] + ")") + "</option>";
    }).join("");
  }

  function populateIanaSelect(filterText) {
    var sel = document.getElementById("select-iana");
    var q = (filterText || "").trim().toLowerCase();
    var filtered = state.allZones.filter(function (z) {
      return !q || z.toLowerCase().indexOf(q) >= 0;
    });
    if (!filtered.length) {
      sel.innerHTML = '<option value="">Không tìm thấy múi giờ phù hợp</option>';
      return;
    }
    sel.innerHTML = filtered.map(function (z) {
      return '<option value="' + esc(z) + '">' + esc(z) + "</option>";
    }).join("");
    if (filtered.indexOf(state.ianaZone) >= 0) sel.value = state.ianaZone;
  }

  /* ===================== 7. Điều hướng & đồng bộ thời gian ===================== */
  function setView(viewName) {
    state.view = viewName;
    var views = ["loichao", "lich", "loihay", "noixem", "caidat"];
    views.forEach(function (v) {
      var el = document.getElementById("view-" + v);
      if (el) el.hidden = (v !== viewName);
    });

    var btns = document.querySelectorAll(".tab-btn");
    for (var i = 0; i < btns.length; i++) {
      var active = btns[i].getAttribute("data-tab") === viewName;
      btns[i].classList.toggle("active", active);
      if (active) btns[i].setAttribute("aria-current", "page");
      else btns[i].removeAttribute("aria-current");
    }

    if (viewName === "loichao") {
      markGreetingShownToday();
      renderGreeting();
    } else if (viewName === "loihay") {
      renderLoiHay();
    } else if (viewName === "noixem") {
      renderNoiXem();
    }
    window.scrollTo(0, 0);
  }

  function selectDay(jd, syncMonth) {
    state.selectedJd = jd;
    if (syncMonth) {
      var sd = A.jdToDate(jd);
      state.viewYear = sd[2];
      state.viewMonth = sd[1];
    }
    renderAll();
  }

  function renderAll() {
    renderHeroAndDetails();
    renderMonthCalendar();
    renderUpcomingPhases();
    if (state.view === "loichao") renderGreeting();
    if (state.view === "loihay") renderLoiHay();
    if (state.view === "noixem") renderNoiXem();
  }

  function refreshClockAndZone(forceToday) {
    var prevDeviceZone = state.deviceZone;
    var prevTodayJd = state.todayJd;
    var wasOnToday = (state.selectedJd === prevTodayJd);

    state.deviceZone = getDeviceZone();
    var activeZone = getActiveZone();
    state.todayJd = A.todayJd(activeZone);

    if (state.todayJd !== prevTodayJd) {
      state.quoteShift = 0;
    }

    if (forceToday || !state.selectedJd || (wasOnToday && state.todayJd !== prevTodayJd)) {
      state.selectedJd = state.todayJd;
      var sd = A.jdToDate(state.selectedJd);
      state.viewYear = sd[2];
      state.viewMonth = sd[1];
      renderAll();
      return;
    }

    if ((state.zoneMode === "auto" && state.deviceZone !== prevDeviceZone) || state.todayJd !== prevTodayJd) {
      renderAll();
    } else if (state.selectedJd === state.todayJd) {
      renderHeroAndDetails();
      if (state.view === "loichao") renderGreeting();
    }
  }

  function handleZoneChanged() {
    syncStateToSettingsAndSave();
    var wasOnToday = (state.selectedJd === state.todayJd);
    var activeZone = getActiveZone();
    state.todayJd = A.todayJd(activeZone);
    if (wasOnToday) {
      state.selectedJd = state.todayJd;
      var sd = A.jdToDate(state.selectedJd);
      state.viewYear = sd[2];
      state.viewMonth = sd[1];
    }
    renderAll();
  }

  function setupNetwork() {
    function setOnline(online) {
      var next = !!online;
      if (state.isOnline !== next) {
        state.isOnline = next;
        renderHeroAndDetails();
      }
    }

    window.addEventListener("online", function () { setOnline(true); });
    window.addEventListener("offline", function () { setOnline(false); });

    var cap = window.Capacitor;
    if (isNative() && cap.Plugins && cap.Plugins.Network) {
      cap.Plugins.Network.getStatus().then(function (status) {
        setOnline(status && status.connected);
      }).catch(function () {});

      cap.Plugins.Network.addListener("networkStatusChange", function (status) {
        setOnline(status && status.connected);
      });
    }
  }

  function findQuoteById(id, isMine) {
    var list = isMine ? state.userData.quotes : state.builtinQuotes;
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return null;
  }

  function handleConfirmableDelete(delKey, onConfirmed) {
    if (state.confirmDeleteKey === delKey) {
      clearPendingDelete();
      onConfirmed();
      return;
    }
    clearPendingDelete();
    state.confirmDeleteKey = delKey;
    renderLoiHay();
    state.confirmDeleteTimer = setTimeout(function () {
      state.confirmDeleteKey = "";
      if (state.view === "loihay") renderLoiHay();
    }, 5000);
  }

  function setupEvents() {
    // Thanh tab dưới cùng
    var tabBtns = document.querySelectorAll(".tab-btn");
    for (var i = 0; i < tabBtns.length; i++) {
      tabBtns[i].addEventListener("click", function () {
        setView(this.getAttribute("data-tab"));
      });
    }

    // Màn Lời chào
    document.getElementById("btn-greet-next").addEventListener("click", function () {
      state.quoteShift++;
      renderGreeting();
    });

    document.getElementById("btn-greet-share").addEventListener("click", function () {
      var res = getTodayQuote();
      if (!res.quote) return;
      S.shareQuote(res.quote).then(function (out) {
        if (out.mode === "copied") showToast("Đã sao chép câu nói vào bộ nhớ tạm.");
      }).catch(function () {
        showToast("Không thể chia sẻ câu nói lúc này.");
      });
    });

    document.getElementById("btn-greet-to-lich").addEventListener("click", function () {
      setView("lich");
    });

    document.getElementById("btn-open-greeting").addEventListener("click", function () {
      state.quoteShift = 0;
      setView("loichao");
    });

    // Màn Lịch
    document.getElementById("btn-today").addEventListener("click", function () {
      selectDay(state.todayJd, true);
    });

    document.getElementById("btn-tomorrow").addEventListener("click", function () {
      selectDay(state.todayJd + 1, true);
    });

    document.getElementById("input-date").addEventListener("change", function () {
      if (!this.value) return;
      var parts = this.value.split("-");
      if (parts.length !== 3) return;
      var y = parseInt(parts[0], 10);
      var m = parseInt(parts[1], 10);
      var d = parseInt(parts[2], 10);
      if (y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        selectDay(A.jdFromDate(d, m, y), true);
      }
    });

    document.getElementById("btn-lacviet").addEventListener("click", function () {
      if (isNative()) window.open(LACVIET_URL, "_system");
      else window.open(LACVIET_URL, "_blank", "noopener,noreferrer");
    });

    document.getElementById("btn-prev-month").addEventListener("click", function () {
      if (state.viewMonth === 1) { state.viewMonth = 12; state.viewYear--; }
      else state.viewMonth--;
      renderMonthCalendar();
    });

    document.getElementById("btn-next-month").addEventListener("click", function () {
      if (state.viewMonth === 12) { state.viewMonth = 1; state.viewYear++; }
      else state.viewMonth++;
      renderMonthCalendar();
    });

    document.getElementById("btn-curr-month").addEventListener("click", function () {
      var sd = A.jdToDate(state.todayJd);
      state.viewYear = sd[2];
      state.viewMonth = sd[1];
      renderMonthCalendar();
    });

    document.getElementById("cal-grid").addEventListener("click", function (e) {
      var btn = e.target.closest(".cal-cell");
      if (!btn) return;
      var jd = parseInt(btn.getAttribute("data-jd"), 10);
      if (isFinite(jd)) selectDay(jd, false);
    });

    // Màn Lời hay: chỉ lấy câu của tôi
    document.getElementById("toggle-only-mine").addEventListener("change", function () {
      state.userData.onlyMine = this.checked;
      state.quoteShift = 0;
      S.saveUserData(state.userData).then(function () {
        renderLoiHay();
      });
    });

    // Màn Lời hay: thêm câu bằng tay
    document.getElementById("form-add-quote").addEventListener("submit", function (e) {
      e.preventDefault();
      var textEl = document.getElementById("input-quote-text");
      var authorEl = document.getElementById("input-quote-author");
      var msgEl = document.getElementById("add-quote-msg");
      var text = textEl.value.trim();
      var author = authorEl.value.trim();

      if (!text) return;

      var dup = state.builtinQuotes.some(function (q) { return q.text.trim() === text; }) ||
        state.userData.quotes.some(function (q) { return q.text.trim() === text; });
      if (dup) {
        msgEl.textContent = "Câu này đã có sẵn trong kho.";
        msgEl.hidden = false;
        return;
      }

      state.userData.quotes.push({
        id: "u-" + Date.now(),
        text: text,
        author: author,
        source: "",
        createdAt: Date.now()
      });

      S.saveUserData(state.userData).then(function () {
        textEl.value = "";
        authorEl.value = "";
        msgEl.textContent = "Đã lưu câu nói vào kho của bạn.";
        msgEl.hidden = false;
        state.quotePage = 1;
        renderLoiHay();
        showToast("Đã thêm 1 câu mới.");
      });
    });

    // Màn Lời hay: nhập từ file (.docx, .txt)
    document.getElementById("input-import-file").addEventListener("change", function () {
      var input = this;
      var file = input.files && input.files[0];
      if (!file) return;

      state.pendingImport = null;
      document.getElementById("import-preview").hidden = true;
      setBanner("import-msg", "Đang đọc file " + file.name + "...", "");

      I.parseFileForImport(file, state.builtinQuotes, state.userData.quotes)
        .then(function (result) {
          setBanner("import-msg", "", "");
          state.pendingImport = result;
          document.getElementById("input-import-source").value = result.filename;
          renderImportPreview();
        })
        .catch(function (err) {
          setBanner("import-msg", err && err.message ? err.message : "Không đọc được file này.", "error");
        })
        .finally(function () {
          input.value = "";
        });
    });

    document.getElementById("input-import-source").addEventListener("input", function () {
      if (state.pendingImport) renderImportPreview();
    });

    document.getElementById("btn-import-cancel").addEventListener("click", function () {
      state.pendingImport = null;
      document.getElementById("import-preview").hidden = true;
      setBanner("import-msg", "", "");
    });

    document.getElementById("btn-import-confirm").addEventListener("click", function () {
      var pending = state.pendingImport;
      if (!pending || !pending.items.length) return;

      var sourceLabel = document.getElementById("input-import-source").value.trim() || pending.filename;
      var now = Date.now();
      for (var k = 0; k < pending.items.length; k++) {
        var it = pending.items[k];
        state.userData.quotes.push({
          id: "u-" + now + "-" + k,
          text: it.text,
          author: it.author || sourceLabel,
          source: pending.filename,
          createdAt: now
        });
      }

      var countAdded = pending.items.length;
      var countDup = pending.duplicates;
      state.pendingImport = null;
      document.getElementById("import-preview").hidden = true;

      S.saveUserData(state.userData).then(function () {
        state.quotePage = 1;
        setBanner(
          "import-msg",
          "Đã nhập " + countAdded + " câu từ \"" + pending.filename + "\"" +
            (countDup ? " (bỏ qua " + countDup + " câu trùng)." : "."),
          "ok"
        );
        renderLoiHay();
        showToast("Đã nhập " + countAdded + " câu.");
      });
    });

    // Xóa cả nhóm theo file đã nhập (bấm 2 lần)
    document.getElementById("sources-list").addEventListener("click", function (e) {
      var btn = e.target.closest('[data-action="delete-source"]');
      if (!btn) return;
      var src = btn.getAttribute("data-source");
      var delKey = btn.getAttribute("data-del-key");
      handleConfirmableDelete(delKey, function () {
        var before = state.userData.quotes.length;
        state.userData.quotes = state.userData.quotes.filter(function (q) {
          return q.source !== src;
        });
        var removed = before - state.userData.quotes.length;
        S.saveUserData(state.userData).then(function () {
          renderLoiHay();
          showToast("Đã xóa " + removed + " câu thuộc \"" + src + "\".");
        });
      });
    });

    // Sao lưu & Khôi phục
    document.getElementById("btn-backup").addEventListener("click", function () {
      var sd = A.jdToDate(state.todayJd);
      S.exportBackup(state.userData, sd).then(function (out) {
        if (out.mode === "downloaded") {
          setBanner("backup-msg", "Đã tải file sao lưu: " + out.filename, "ok");
        } else {
          setBanner("backup-msg", "Đã mở bảng chia sẻ cho file: " + out.filename, "ok");
        }
      }).catch(function () {
        setBanner("backup-msg", "Không thể xuất file sao lưu lúc này.", "error");
      });
    });

    document.getElementById("input-restore-file").addEventListener("change", function () {
      var input = this;
      var file = input.files && input.files[0];
      if (!file) return;

      file.text().then(function (txt) {
        var check = S.parseAndValidateBackup(txt);
        if (!check.ok) {
          setBanner("backup-msg", check.error, "error");
          return;
        }
        var res = S.mergeBackup(state.userData, state.builtinQuotes, check.data);
        state.userData = res.data;
        return S.saveUserData(state.userData).then(function () {
          var parts = ["Đã thêm " + res.added + " câu mới"];
          if (res.duplicates) parts.push("bỏ qua " + res.duplicates + " câu trùng");
          if (res.hiddenAdded) parts.push("cập nhật " + res.hiddenAdded + " câu ẩn");
          setBanner("backup-msg", "Khôi phục xong: " + parts.join(", ") + ".", "ok");
          state.quotePage = 1;
          renderLoiHay();
          showToast("Đã khôi phục kho câu.");
        });
      }).catch(function () {
        setBanner("backup-msg", "Không đọc được file sao lưu đã chọn.", "error");
      }).finally(function () {
        input.value = "";
      });
    });

    // Tìm kiếm, lọc, xem thêm và thao tác từng câu
    document.getElementById("input-quote-search").addEventListener("input", function () {
      state.quoteSearch = this.value;
      state.quotePage = 1;
      renderQuotesList();
    });

    var filterBtns = document.querySelectorAll(".filter-btn");
    for (var f = 0; f < filterBtns.length; f++) {
      filterBtns[f].addEventListener("click", function () {
        state.quoteFilter = this.getAttribute("data-filter");
        state.quotePage = 1;
        renderLoiHay();
      });
    }

    document.getElementById("btn-quotes-more").addEventListener("click", function () {
      state.quotePage++;
      renderQuotesList();
    });

    document.getElementById("quotes-list").addEventListener("click", function (e) {
      var btn = e.target.closest("button[data-action]");
      if (!btn) return;
      var action = btn.getAttribute("data-action");
      var id = btn.getAttribute("data-id");

      if (action === "toggle-expand") {
        state.expandedQuotes[id] = !state.expandedQuotes[id];
        renderQuotesList();
        return;
      }

      if (action === "share-quote") {
        var q = findQuoteById(id, btn.getAttribute("data-mine") === "1");
        if (!q) return;
        S.shareQuote(q).then(function (out) {
          if (out.mode === "copied") showToast("Đã sao chép câu nói vào bộ nhớ tạm.");
        }).catch(function () {
          showToast("Không thể chia sẻ câu nói lúc này.");
        });
        return;
      }

      if (action === "toggle-hide") {
        var idx = state.userData.hidden.indexOf(id);
        if (idx >= 0) {
          state.userData.hidden.splice(idx, 1);
          showToast("Đã dùng lại câu này.");
        } else {
          state.userData.hidden.push(id);
          showToast("Đã ẩn câu có sẵn này.");
        }
        S.saveUserData(state.userData).then(function () {
          renderLoiHay();
        });
        return;
      }

      if (action === "delete-quote") {
        var delKey = btn.getAttribute("data-del-key");
        handleConfirmableDelete(delKey, function () {
          state.userData.quotes = state.userData.quotes.filter(function (item) {
            return item.id !== id;
          });
          S.saveUserData(state.userData).then(function () {
            renderLoiHay();
            showToast("Đã xóa 1 câu của bạn.");
          });
        });
      }
    });

    // Màn Nơi xem
    var radios = document.querySelectorAll('input[name="zone-mode"]');
    for (var r = 0; r < radios.length; r++) {
      radios[r].addEventListener("change", function () {
        if (!this.checked) return;
        state.zoneMode = this.value;
        if (state.zoneMode === "iana" && !state.ianaZone) state.ianaZone = state.deviceZone;
        handleZoneChanged();
      });
    }

    document.getElementById("select-preset").addEventListener("change", function () {
      state.presetIdx = parseInt(this.value, 10) || 0;
      state.zoneMode = "preset";
      handleZoneChanged();
    });

    document.getElementById("input-iana-search").addEventListener("input", function () {
      populateIanaSelect(this.value);
    });

    document.getElementById("select-iana").addEventListener("change", function () {
      if (!this.value) return;
      state.ianaZone = this.value;
      state.zoneMode = "iana";
      handleZoneChanged();
    });

    document.getElementById("input-lon").addEventListener("change", function () {
      var raw = this.value.trim();
      if (!raw) {
        state.customLon = null;
      } else {
        var v = parseFloat(raw);
        if (isFinite(v) && v >= -180 && v <= 180) {
          state.customLon = Math.round(v * 100) / 100;
        }
      }
      syncStateToSettingsAndSave().then(renderAll);
    });

    document.getElementById("btn-lon-auto").addEventListener("click", function () {
      state.customLon = null;
      document.getElementById("input-lon").value = "";
      syncStateToSettingsAndSave().then(renderAll);
    });

    document.getElementById("toggle-solar").addEventListener("change", function () {
      state.solar = this.checked;
      syncStateToSettingsAndSave().then(renderAll);
    });

    document.getElementById("diffs-list").addEventListener("click", function (e) {
      var btn = e.target.closest(".diff-btn");
      if (!btn) return;
      var jd = parseInt(btn.getAttribute("data-jump-jd"), 10);
      if (isFinite(jd)) {
        selectDay(jd, true);
        setView("lich");
      }
    });

    // Kiểm tra qua nửa đêm & đổi múi giờ mỗi phút và khi quay lại app
    setInterval(function () { refreshClockAndZone(false); }, 60000);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) {
        refreshClockAndZone(false);
        if (shouldAutoOpenGreeting()) setView("loichao");
      }
    });
    window.addEventListener("focus", function () { refreshClockAndZone(false); });

    // Sự kiện Android: quay lại app & nút Back
    var cap = window.Capacitor;
    if (isNative() && cap.Plugins && cap.Plugins.App) {
      cap.Plugins.App.addListener("appStateChange", function (s) {
        if (s && s.isActive) {
          refreshClockAndZone(false);
          if (shouldAutoOpenGreeting()) setView("loichao");
        }
      });

      cap.Plugins.App.addListener("backButton", function () {
        if (state.view !== "lich") {
          setView("lich");
        } else {
          cap.Plugins.App.exitApp();
        }
      });
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    if (!A || !S || !I) {
      document.getElementById("hero-lunar").textContent = "Lỗi: thiếu tệp mã nguồn của ứng dụng.";
      return;
    }

    state.deviceZone = getDeviceZone();
    state.ianaZone = state.deviceZone;
    state.allZones = loadAllIanaZones();

    Promise.all([S.loadBuiltinQuotes(), S.loadUserData()]).then(function (results) {
      state.builtinQuotes = results[0];
      state.userData = results[1];
      applySettingsToState();
      populatePresetSelect();
      populateIanaSelect("");
      setupNetwork();
      setupEvents();
      refreshClockAndZone(true);

      if (shouldAutoOpenGreeting()) {
        setView("loichao");
      } else {
        setView("lich");
      }
    });
  });
})();
