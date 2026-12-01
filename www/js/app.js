(function () {
  "use strict";

  var A = window.AmLich;
  var S = window.AmLichStorage;
  var I = window.AmLichImport;
  var N = window.AmLichNotify;
  var F = window.AmLichFestivals;
  var TK = window.AmLichTietKhi;

function renderTietKhiTable(year, zone) {
  var listEl = byId("tietkhi-list"), yrEl = byId("tietkhi-year-label");
  if (!listEl || !TK) return;
  if (yrEl) yrEl.textContent = String(year);
  var terms = TK.getYearTerms(year, zone);
  var html = [];
  for (var i = 0; i < terms.length; i++) {
    var t = terms[i];
    var infoT = A.dayInfo(t.jd, zone);
    var cls = "tietkhi-item" + (t.major ? " is-major" : "") + (t.jd === state.selectedJd ? " is-active" : "");
    html.push(
      '<button type="button" class="' + cls + '" data-tk-jd="' + t.jd + '">' +
        '<div class="tietkhi-item-title">' + esc(t.name) + (t.major ? " ★" : "") + '</div>' +
        '<div class="tietkhi-item-sub">' + t.sd[0] + '/' + t.sd[1] + ' · ' + esc(t.timeText) + ' (' + esc(A.lunarLabel(infoT.L, false)) + ')</div>' +
      '</button>'
    );
  }
  listEl.innerHTML = html.join("");
  var btns = listEl.querySelectorAll("[data-tk-jd]");
  for (var j = 0; j < btns.length; j++) {
    btns[j].addEventListener("click", function () {
      var targetJd = parseInt(this.getAttribute("data-tk-jd"), 10);
      if (!isNaN(targetJd)) handleNotifyAction({ screen: "lich", jd: targetJd });
    });
  }
}
  var LACVIET_URL = "https://congcu.dialylacviet.com/apps/xem-ngay-tot-xau.php";
  var LAST_GREET_KEY = "amlich_last_greeting_jd";
  var ONBOARD_KEY = "amlich_onboarded_v1";
  var PAGE_SIZE = 30;
  var TRUNCATE_LEN = 240;

  var state = {
    booted: false,
    dataLoaded: false,
    appVersion: "1.0.0",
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
    openedFromNotify: false,
    pendingNotifyAction: null,
    deferredInstallPrompt: null
  };

  function byId(id) { return document.getElementById(id); }
  function setText(id, text) { var el = byId(id); if (el) el.textContent = text; }
  function on(id, evt, fn) { var el = byId(id); if (el) el.addEventListener(evt, fn); }

  function showBootError(msg) {
    if (state.booted) return;
    setText("hero-lunar", "Lỗi khởi động ứng dụng");
    setText("hero-canchi", String(msg || "Không rõ nguyên nhân"));
  }

  window.addEventListener("error", function (e) {
    showBootError(e && e.message ? e.message : "Lỗi JavaScript");
  });
  window.addEventListener("unhandledrejection", function (e) {
    var r = e && e.reason;
    showBootError(r && r.message ? r.message : String(r || "Lỗi đọc dữ liệu"));
  });

  function withTimeout(promise, ms, fallbackVal) {
    return new Promise(function (resolve) {
      var done = false;
      var timer = setTimeout(function () { if (!done) { done = true; resolve(fallbackVal); } }, ms);
      Promise.resolve(promise).then(
        function (val) { if (!done) { done = true; clearTimeout(timer); resolve(val); } },
        function () { if (!done) { done = true; clearTimeout(timer); resolve(fallbackVal); } }
      );
    });
  }

  /* ===================== 1. Tiện ích chung ===================== */
  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function normalizeVi(str) {
    var s = String(str == null ? "" : str).replace(/đ/g, "d").replace(/Đ/g, "D");
    if (s.normalize) s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return s.toLowerCase();
  }

  function isNative() {
    var cap = window.Capacitor;
    return !!(cap && cap.isNativePlatform && cap.isNativePlatform());
  }

  function applyTheme(mode) {
    var val = (mode === "light" || mode === "dark") ? mode : "auto";
    document.documentElement.setAttribute("data-theme", val);
  }

  function showToast(msg) {
    var el = byId("toast");
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () { el.hidden = true; }, 2800);
  }

  function setBanner(id, msg, kind) {
    var el = byId(id);
    if (!el) return;
    if (!msg) { el.hidden = true; el.textContent = ""; el.className = "notice-banner"; return; }
    el.textContent = msg;
    el.className = "notice-banner" + (kind === "ok" ? " is-ok" : kind === "error" ? " is-error" : "");
    el.hidden = false;
  }

  function getDeviceZone() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Ho_Chi_Minh"; }
    catch (e) { return "Asia/Ho_Chi_Minh"; }
  }

  function loadAllIanaZones() {
    if (typeof Intl !== "undefined" && typeof Intl.supportedValuesOf === "function") {
      try { var list = Intl.supportedValuesOf("timeZone"); if (list && list.length) return list; } catch (e) {}
    }
    var seen = {}, out = [];
    A.PRESETS.forEach(function (p) { if (!seen[p[0]]) { seen[p[0]] = true; out.push(p[0]); } });
    return out;
  }

  function findPresetByZone(z) {
    for (var i = 0; i < A.PRESETS.length; i++) if (A.PRESETS[i][0] === z) return A.PRESETS[i];
    return null;
  }

  function findPresetIndexByName(name) {
    for (var i = 0; i < A.PRESETS.length; i++) if (A.PRESETS[i][1] === name) return i;
    return -1;
  }

  function applySettingsToState() {
    var set = state.userData.settings, z = set.zone || "auto";
    if (z === "auto") {
      state.zoneMode = "auto";
    } else if (z.indexOf("preset:") === 0) {
      var idx = findPresetIndexByName(z.slice(7));
      if (idx >= 0) { state.zoneMode = "preset"; state.presetIdx = idx; }
      else state.zoneMode = "auto";
    } else {
      state.zoneMode = "iana";
      state.ianaZone = z;
    }
    state.customLon = typeof set.lon === "number" && isFinite(set.lon) ? set.lon : null;
    state.solar = !!set.solar;
    applyTheme(set.theme || "auto");
  }

  function syncStateToSettingsAndSave() {
    var set = state.userData.settings;
    if (state.zoneMode === "auto") set.zone = "auto";
    else if (state.zoneMode === "preset") set.zone = "preset:" + A.PRESETS[state.presetIdx][1];
    else set.zone = state.ianaZone || "auto";
    set.lon = state.customLon;
    set.solar = state.solar;
    return S ? S.saveUserData(state.userData) : Promise.resolve();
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
    if (typeof state.customLon === "number" && isFinite(state.customLon)) return { lon: state.customLon, source: "tự nhập" };
    if (state.zoneMode === "preset") { var pr = A.PRESETS[state.presetIdx]; return { lon: pr[2], source: "theo " + pr[1] }; }
    var z = getActiveZone(), match = findPresetByZone(z);
    if (match) return { lon: match[2], source: "theo " + match[1] };
    var off = A.offsetHours(z, A.jdToMs(jd));
    return { lon: Math.round(off * 15 * 100) / 100, source: "ước tính từ " + A.fmtOff(off) };
  }

  function formatDateInputValue(sd) { return sd[2] + "-" + A.pad(sd[1]) + "-" + A.pad(sd[0]); }
  function formatLon(lon) { return Math.abs(Math.round(lon * 100) / 100) + "°" + (lon >= 0 ? "Đ" : "T"); }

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
    var r = 42, cx = 50, cy = 50, lit = "";
    if (Math.abs(age - 0.5) < 0.015) {
      lit = '<circle cx="50" cy="50" r="42" fill="#f7d97e" />';
    } else if (age >= 0.015 && age <= 0.985) {
      var phi = age * 2 * Math.PI, rx = Math.abs(Math.cos(phi)) * r;
      var outerSweep = age <= 0.5 ? 1 : 0;
      var innerSweep = age <= 0.5 ? (age < 0.25 ? 0 : 1) : (age < 0.75 ? 0 : 1);
      var d = "M " + cx + " " + (cy - r) +
        " A " + r + " " + r + " 0 0 " + outerSweep + " " + cx + " " + (cy + r) +
        " A " + rx.toFixed(2) + " " + r + " 0 0 " + innerSweep + " " + cx + " " + (cy - r) + " Z";
      lit = '<path d="' + d + '" fill="#f7d97e" />';
    }
    return '<svg viewBox="0 0 100 100" role="img" aria-label="Hình Mặt Trăng">' +
      '<circle cx="50" cy="50" r="42" fill="#132548" stroke="rgba(247,217,126,0.35)" stroke-width="2" />' +
      lit + "</svg>";
  }

  /* ===================== 3. Kho câu, Dải nhắc & Thông báo ===================== */
  function getActiveQuotePool() {
    var hiddenSet = new Set(state.userData.hidden);
    var visibleBuiltin = state.builtinQuotes.filter(function (q) { return !hiddenSet.has(q.id); });
    var mine = state.userData.quotes;

    if (state.userData.onlyMine) {
      if (mine.length > 0) return { pool: mine, notice: "" };
      var fb = visibleBuiltin.length ? visibleBuiltin : state.builtinQuotes;
      return { pool: fb, notice: "Bạn đang bật \"Chỉ lấy câu của tôi\" nhưng chưa có câu nào, app đang tạm dùng kho có sẵn." };
    }
    var combined = visibleBuiltin.concat(mine);
    if (combined.length > 0) return { pool: combined, notice: "" };
    if (state.builtinQuotes.length > 0) {
      return { pool: state.builtinQuotes, notice: "Bạn đã ẩn hết câu có sẵn và chưa thêm câu mới, app tạm hiển thị lại kho có sẵn." };
    }
    return { pool: [], notice: "" };
  }

  function getTodayQuote() {
    var res = getActiveQuotePool();
    return { quote: A.quoteOfDay(res.pool, state.todayJd, state.quoteShift), poolSize: res.pool.length, notice: res.notice };
  }

  // Hiển thị dải CHÍNH NGÀY và dải NHẮC SẮP TỚI trên cả điện thoại lẫn máy tính
  function renderDayBanners() {
    if (!N || !state.userData) return;
    var res = N.buildBannerForDay(state.todayJd, getActiveZone(), state.userData.settings.remind, state.userData.events || []);

    var todayEl = byId("today-highlight-banner");
    var greetEl = byId("greet-today-banner");
    if (res.todayLines.length) {
      var txt = "✨ " + res.todayLines.join("\n✨ ");
      if (todayEl) { todayEl.textContent = txt; todayEl.hidden = false; }
      if (greetEl) { greetEl.textContent = txt; greetEl.hidden = false; }
    } else {
      if (todayEl) todayEl.hidden = true;
      if (greetEl) greetEl.hidden = true;
    }

    var upEl = byId("upcoming-remind-banner");
    if (upEl) {
      if (res.upcomingLines.length) {
        upEl.textContent = "🔔 " + res.upcomingLines.join("\n🔔 ");
        upEl.hidden = false;
      } else {
        upEl.hidden = true;
      }
    }
  }

  function scheduleNotifications() {
  renderDayBanners();
  if (!N || !state.userData || !state.dataLoaded) return Promise.resolve();
  var poolRes = getActiveQuotePool();
  var opts = { zone: getActiveZone(), userData: state.userData, pool: poolRes.pool };
  if (window.AmLichDesktop && typeof window.AmLichDesktop.syncSchedule === "function" && typeof N.buildScheduledList === "function") {
    var desktopList = N.buildScheduledList(opts).map(function (item) {
      return {
        id: item.id,
        title: item.title,
        body: item.body,
        atMs: item.schedule && item.schedule.at ? item.schedule.at.getTime() : 0,
        extra: item.extra || null
      };
    });
    window.AmLichDesktop.syncSchedule(desktopList);
  }
  return N.rescheduleAll(opts)
    .then(function (out) {
      if (out) { state.notifyPerm = out.permission; state.notifyScheduledCount = out.scheduled; }
      if (state.view === "caidat") renderCaiDat();
    }).catch(function () {});
}

  function handleNotifyAction(extra) {
    state.openedFromNotify = true;
    if (!state.dataLoaded) { state.pendingNotifyAction = extra || { screen: "loichao" }; return; }
    if (extra && extra.screen === "lich" && isFinite(extra.jd)) { selectDay(extra.jd, true); setView("lich"); }
    else { state.quoteShift = 0; setView("loichao"); }
  }

  function renderGreeting() {
    if (!byId("view-loichao")) return;
    renderDayBanners();
    var zone = getActiveZone(), nowMs = Date.now(), nowParts = A.partsIn(zone, nowMs);
    var info = A.dayInfo(state.todayJd, zone), age = A.moonAge(A.msToJd(nowMs));

    setText("greet-heading", A.greeting(nowParts.h));
    setText("greet-solar", info.thu + ", " + info.sd[0] + "/" + info.sd[1] + "/" + info.sd[2]);
    setText("greet-lunar", A.lunarLabel(info.L, true));
    setText("greet-canchi", "Tháng " + info.monthCanChi + " · Năm " + info.yearCanChi + " (" + info.yearAnimal + ")");
    var mSvg = byId("greet-moon-svg"); if (mSvg) mSvg.innerHTML = renderMoonSvg(age);
    setText("greet-moon-text", moonPhaseName(age));

    var res = getTodayQuote();
    setBanner("greet-notice", res.notice, "");
    var textEl = byId("greet-quote-text"), authorEl = byId("greet-quote-author");
    var nextBtn = byId("btn-greet-next"), shareBtn = byId("btn-greet-share");
    if (!textEl) return;

    if (res.quote) {
      textEl.textContent = res.quote.text;
      if (authorEl) { authorEl.textContent = res.quote.author ? "— " + res.quote.author : ""; authorEl.hidden = !res.quote.author; }
      if (nextBtn) nextBtn.disabled = res.poolSize <= 1;
      if (shareBtn) shareBtn.disabled = false;
    } else {
      textEl.textContent = "Chưa có câu nói nào trong kho. Hãy thêm câu hoặc nhập file ở mục Lời hay.";
      if (authorEl) authorEl.hidden = true;
      if (nextBtn) nextBtn.disabled = true;
      if (shareBtn) shareBtn.disabled = true;
    }
  }

  function shouldAutoOpenGreeting() {
    if (!byId("view-loichao")) return false;
    var nowParts = A.partsIn(getActiveZone(), Date.now());
    if (nowParts.h < 4) return false;
    try { return parseInt(localStorage.getItem(LAST_GREET_KEY) || "0", 10) !== state.todayJd; }
    catch (e) { return false; }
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
    var dayEvents = N && state.userData ? N.getEventsOnDay(state.selectedJd, zone, state.userData.events || []) : [];
    var spDays = F ? F.getSpecialDaysOnJd(state.selectedJd, zone) : { holidays: [], buddhist: [], temples: [] };
    var termDay = TK ? TK.getTermOnJd(state.selectedJd, zone) : null;

    setText("hero-zone", getActivePlaceLabel() + " · " + A.fmtOff(off));
    setText("hero-solar", info.thu + ", " + info.sd[0] + "/" + info.sd[1] + "/" + info.sd[2]);
    setText("hero-lunar", A.lunarLabel(info.L, true));
    setText("hero-canchi", "Ngày " + info.dayCanChi + " · Tháng " + info.monthCanChi + " · Năm " + info.yearCanChi + " (" + info.yearAnimal + ")");
    var hSvg = byId("hero-moon-svg"); if (hSvg) hSvg.innerHTML = renderMoonSvg(age);
    setText("hero-moon-text", moonPhaseName(age));
    state.booted = true;

    var cmp = A.compareVN(state.selectedJd, zone);
    var heroDiffEl = byId("hero-vn-diff");
    if (heroDiffEl) {
      if (cmp) {
        var msg = "Lệch với Việt Nam: ở VN là " + A.lunarLabel(cmp.vn, false);
        if (info.L.day === 1) msg += " (mùng 1 ở Việt Nam là " + (cmp.vn.day === 2 ? "hôm trước" : "hôm sau") + ")";
        heroDiffEl.textContent = msg;
        heroDiffEl.hidden = false;
      } else heroDiffEl.hidden = true;
    }

    var btnToday = byId("btn-today"), btnTmr = byId("btn-tomorrow");
    if (btnToday) btnToday.classList.toggle("active", state.selectedJd === state.todayJd);
    if (btnTmr) btnTmr.classList.toggle("active", state.selectedJd === state.todayJd + 1);
    var inpDate = byId("input-date"); if (inpDate) inpDate.value = formatDateInputValue(info.sd);
    setText("date-picker-label", "Chọn ngày (" + info.sd[0] + "/" + info.sd[1] + ")");

    var badges = [];
    for (var evi = 0; evi < dayEvents.length; evi++) {
      badges.push('<span class="badge badge-event">' + esc(dayEvents[evi].event.title) + "</span>");
    }
    if (termDay) badges.push('<span class="badge badge-tietkhi">Tiết ' + esc(termDay.name) + ' · ' + esc(termDay.timeText) + '</span>');
    if (spDays.buddhist.length) badges.push('<span class="badge badge-buddhist">Ngày vía / Phật giáo</span>');
    if (spDays.holidays.length) badges.push('<span class="badge badge-holiday">Ngày lễ VN</span>');
    if (spDays.temples.length) badges.push('<span class="badge badge-temple">Hội chùa</span>');
    badges.push('<span class="badge ' + (info.hoangDao ? "badge-good" : "badge-bad") + '">' + (info.hoangDao ? "Hoàng đạo" : "Hắc đạo") + "</span>");
    if (info.soc) badges.push('<span class="badge badge-info">Mùng 1 (Sóc)</span>');
    if (info.vong) badges.push('<span class="badge badge-info">Rằm (Vọng)</span>');
    if (info.lucTrai) badges.push('<span class="badge badge-good">Lục trai</span>');
    else if (info.thapTrai) badges.push('<span class="badge badge-good">Thập trai</span>');
    if (info.tamNuong) badges.push('<span class="badge badge-warn">Tam nương</span>');
    if (info.nguyetKy) badges.push('<span class="badge badge-warn">Nguyệt kỵ</span>');
    var badgeEl = byId("detail-badges"); if (badgeEl) badgeEl.innerHTML = badges.join("");

    var rows = [];
    function addRow(label, htmlVal) { rows.push('<div class="detail-row"><dt>' + esc(label) + "</dt><dd>" + htmlVal + "</dd></div>"); }

    if (dayEvents.length) {
      var evHtml = dayEvents.map(function (m) {
        var line = "<strong>" + esc(m.event.title) + "</strong>";
        if (m.shortMonthAdjusted) line += ' <span class="badge badge-warn">Tháng thiếu (nhắc ngày 29)</span>';
        if (m.event.note) line += '<span class="detail-desc">' + esc(m.event.note) + "</span>";
        return line;
      }).join("<br>");
      addRow("Giỗ / Sự kiện", evHtml);
    }
    
    if (termDay) {
      addRow("Giao tiết khí", "<strong>" + esc(termDay.name) + "</strong> lúc <strong>" + esc(termDay.timeText) + "</strong>" + (termDay.major ? ' <span class="badge badge-tietkhi">Tiết lớn</span>' : ""));
    }
    renderTietKhiTable(info.sd[2], zone);
    if (spDays.buddhist.length) {
      addRow("Phật giáo / Ngày vía", spDays.buddhist.map(function (b) {
        return "<strong>" + esc(b.title) + "</strong>" + (b.shortMonthAdjusted ? ' <span class="badge badge-warn">Tháng thiếu</span>' : "");
      }).join("<br>"));
    }
    if (spDays.holidays.length) {
      addRow("Ngày lễ / Kỷ niệm", spDays.holidays.map(function (h) {
      return "<strong>" + esc(h.title) + "</strong>" + (h.shortMonthAdjusted ? ' <span class="badge badge-warn">Tháng thiếu</span>' : "");
      }).join("<br>"));
    }
    if (spDays.temples.length) {
      addRow("Hội chùa lớn", spDays.temples.map(function (t) {
      return "<strong>" + esc(t.title) + "</strong>";
      }).join("<br>"));
    }
    addRow("Ngày âm lịch", esc(A.lunarLabel(info.L, true) + " năm " + info.yearCanChi + " (" + info.yearAnimal + ")"));
    addRow("Can chi", esc("Ngày " + info.dayCanChi + " · Tháng " + info.monthCanChi + " · Năm " + info.yearCanChi));
    addRow("Nạp âm", esc(info.napAm));
    addRow("Tuổi xung", esc("Xung " + info.xung));
    addRow("Hoàng / Hắc đạo", '<span class="badge ' + (info.hoangDao ? "badge-good" : "badge-bad") + '">' + (info.hoangDao ? "Hoàng đạo" : "Hắc đạo") + "</span> " + esc(info.than[0]));
    addRow("Trực", "<strong>Trực " + esc(info.truc[0]) + '</strong><span class="detail-desc">' + esc(info.truc[1]) + "</span>");
    addRow("Nhị thập bát tú", "Sao " + esc(info.tu[1]) + ' (<span class="badge ' + (info.tu[2] === 1 ? "badge-good" : "badge-bad") + '">' + (info.tu[2] === 1 ? "Cát tú" : "Hung tú") + "</span>)");

    if (info.newTerm) {
      addRow("Tiết khí", "<strong>" + esc(info.newTerm.name) + "</strong> (bắt đầu lúc " + esc(A.localTime(zone, info.newTerm.jd, false)) + ")");
    } else {
      var nt = A.nextTerm(info);
      addRow("Tiết khí", esc(info.term) + '<span class="detail-desc">Tiết kế tiếp: ' + esc(nt.name) + " lúc " + esc(A.localTime(zone, nt.jd, true)) + "</span>");
    }

    var chayTags = []; if (info.lucTrai) chayTags.push("Lục trai"); if (info.thapTrai) chayTags.push("Thập trai");
    addRow("Ngày chay", chayTags.length ? esc(chayTags.join(", ")) : "Không");

    var kyTags = []; if (info.tamNuong) kyTags.push("Tam nương"); if (info.nguyetKy) kyTags.push("Nguyệt kỵ");
    addRow("Ngày kỵ dân gian", kyTags.length ? esc(kyTags.join(", ")) : "Không");

    if (info.phases && info.phases.length) {
      var pTxt = info.phases.map(function (p) { return (p.full ? "Trăng tròn (Vọng)" : "Trăng mới (Sóc)") + " lúc " + A.localTime(zone, p.jd, false); });
      addRow("Sóc / Vọng hôm nay", "<strong>" + esc(pTxt.join(" · ")) + "</strong>");
    }

    var detailEl = byId("detail-list"); if (detailEl) detailEl.innerHTML = rows.join("");
    var lacVietWrap = byId("lacviet-wrap");
    if (lacVietWrap) {
      lacVietWrap.hidden = !state.isOnline;
      if (state.isOnline) setText("lacviet-hint", "Nhập ngày dương " + info.sd[0] + "/" + info.sd[1] + "/" + info.sd[2] + " trên trang đó.");
    }
    renderHours(info, zone);
  }

  function renderHours(info, zone) {
    var grid = byId("hours-grid"); if (!grid) return;
    var lonInfo = getEffectiveLon(state.selectedJd);
    var hours = A.hoursOfDay(info, zone, state.solar, lonInfo.lon);
    setText("hours-mode-note", state.solar ? "Giờ Mặt Trời thật (" + formatLon(lonInfo.lon) + ")" : "Giờ đồng hồ (mặc định)");

    var curMin = -1;
    if (state.selectedJd === state.todayJd) {
      var nowParts = A.partsIn(zone, Date.now());
      curMin = nowParts.h * 60 + nowParts.mi;
    }

    grid.innerHTML = hours.map(function (h) {
      var isCurrent = curMin >= 0 && (h.fromMin < h.toMin ? (curMin >= h.fromMin && curMin < h.toMin) : (curMin >= h.fromMin || curMin < h.toMin));
      var cls = "hour-cell" + (h.good ? " good" : "") + (isCurrent ? " current" : "");
      return '<div class="' + cls + '"><div class="hour-top"><span class="hour-chi">Giờ ' + esc(h.chi) +
        '</span><span class="hour-tag">' + (h.good ? "Hoàng đạo" : "Hắc đạo") + '</span></div><span class="hour-time">' +
        esc(h.from + "–" + h.to) + '</span><span class="hour-than">' + esc(h.than) + "</span></div>";
    }).join("");
  }

  function renderMonthCalendar() {
    var grid = byId("cal-grid"); if (!grid) return;
    var zone = getActiveZone(), tz = A.tzFn(zone), y = state.viewYear, m = state.viewMonth;
    var events = state.userData ? state.userData.events || [] : [];
    setText("heading-month", "Tháng " + m + " / " + y);

    var todaySd = A.jdToDate(state.todayJd), currBtn = byId("btn-curr-month");
    if (currBtn) currBtn.hidden = (todaySd[1] === m && todaySd[2] === y);

    var firstJd = A.jdFromDate(1, m, y);
    var daysInMonth = A.jdFromDate(1, m === 12 ? 1 : m + 1, m === 12 ? y + 1 : y) - firstJd;
    var offset = (((firstJd + 1) % 7) + 6) % 7;
    var cells = [];
    for (var i = 0; i < offset; i++) cells.push('<div class="cal-empty" aria-hidden="true"></div>');

    for (var d = 1; d <= daysInMonth; d++) {
      var jd = firstJd + d - 1, L = A.solar2lunar(d, m, y, tz), wd = (jd + 1) % 7;
      var hasEv = N && events.length > 0 && N.getEventsOnDay(jd, zone, events).length > 0;
      var spM = F ? F.getSpecialDaysOnJd(jd, zone) : null;
      var hasFest = !!(spM && (spM.holidays.length || spM.buddhist.length || spM.temples.length));
      var lunarShort = L.day === 1 ? "1/" + L.month + (L.leap ? "N" : "") : String(L.day);
      var cls = "cal-cell" + (jd === state.todayJd ? " is-today" : "") + (jd === state.selectedJd ? " is-selected" : "") +
        (wd === 0 ? " is-sunday" : "") + (L.day === 1 || L.day === 15 ? " is-lunar-special" : "") +
        (hasEv ? " has-event" : "") + (hasFest ? " has-festival" : "");
      cells.push('<button type="button" class="' + cls + '" data-jd="' + jd + '" aria-label="Ngày ' + d + "/" + m + "/" + y +
        ", âm lịch " + esc(A.lunarLabel(L, false)) + (hasEv ? ", có ngày giỗ hoặc sự kiện" : "") +
        '"><span class="cal-solar">' + d + '</span><span class="cal-lunar">' + esc(lunarShort) + "</span></button>");
    }
    grid.innerHTML = cells.join("");
  }

  function renderUpcomingEventsCard() {
    var listEl = byId("upcoming-events-list");
    if (!listEl || !N || !state.userData) return;
    var events = state.userData.events || [];
    if (!events.length) {
      listEl.innerHTML = '<li class="simple-item">Chưa có ngày giỗ / sự kiện nào. Bấm "+ Thêm / sửa" để lưu ngày giỗ gia đình theo lịch âm.</li>';
      return;
    }
    var upcoming = N.getUpcomingEvents(state.todayJd, 45, getActiveZone(), events);
    if (!upcoming.length) {
      listEl.innerHTML = '<li class="simple-item">Không có ngày giỗ hay sự kiện gia đình nào trong 45 ngày tới (đã lưu ' + events.length + " ngày).</li>";
      return;
    }
    listEl.innerHTML = upcoming.map(function (u) {
      var leftTxt = u.daysLeft === 0 ? "Hôm nay" : (u.daysLeft === 1 ? "Ngày mai" : "Còn " + u.daysLeft + " ngày");
      var lunarStr = u.event.day + "/" + A.lunarMonthName(u.event.month) + " âm" + (u.shortMonthAdjusted ? " (tháng thiếu)" : "");
      var solarStr = u.info.thu + " " + u.info.sd[0] + "/" + u.info.sd[1] + "/" + u.info.sd[2];
      var cls = "diff-btn" + (u.daysLeft === 0 ? " is-event-today" : "");
      return '<li><button type="button" class="' + cls + '" data-jump-jd="' + u.jd + '">' +
        "<strong>" + esc(leftTxt + " · " + u.event.title) + "</strong>" +
        '<span class="diff-sub">' + esc(lunarStr + " · " + solarStr + (u.event.note ? " · " + u.event.note : "")) + "</span>" +
        "</button></li>";
    }).join("");
  }

  function renderUpcomingPhases() {
    var listEl = byId("phases-list"); if (!listEl) return;
    var zone = getActiveZone(), todayInfo = A.dayInfo(state.todayJd, zone);
    var list = A.phasesWithLocal(todayInfo.start, todayInfo.start + 62, zone);
    if (!list.length) { listEl.innerHTML = '<li class="simple-item">Không có dữ liệu sóc vọng trong khoảng này.</li>'; return; }
    listEl.innerHTML = list.map(function (p) {
      return '<li class="simple-item"><strong>' + (p.full ? "🌕 Trăng tròn (Vọng)" : "🌑 Trăng mới (Sóc)") + "</strong> · " +
        esc(p.time) + " ngày " + esc(p.date[0] + "/" + p.date[1] + "/" + p.date[2]) +
        '<br><span class="diff-sub">Âm lịch: ' + esc(A.lunarLabel(p.L, false)) + "</span></li>";
    }).join("");
  }

  /* ===================== 5. Hiển thị màn Lời hay ===================== */
  function clearPendingDelete() {
    if (state.confirmDeleteTimer) { clearTimeout(state.confirmDeleteTimer); state.confirmDeleteTimer = null; }
    state.confirmDeleteKey = "";
  }

  function renderImportPreview() {
    var box = byId("import-preview"); if (!box) return;
    var pending = state.pendingImport;
    if (!pending) { box.hidden = true; return; }
    box.hidden = false;

    var srcInput = byId("input-import-source"), defaultSource = srcInput ? srcInput.value.trim() : "";
    var summary = "Tìm thấy " + pending.totalFound + " câu · " + pending.items.length + " câu mới · " + pending.duplicates + " câu trùng bị bỏ.";
    if (pending.switchedToPara) summary += " (File không có dòng trống nên đã tự chuyển sang tách mỗi dòng một câu.)";
    setText("import-summary", summary);

    var samples = pending.items.slice(0, 3), sampleEl = byId("import-sample-list");
    if (sampleEl) {
      sampleEl.innerHTML = !samples.length
        ? '<div class="sample-card">Tất cả câu trong file này đã có sẵn trong kho.</div>'
        : samples.map(function (item) {
            var a = item.author || defaultSource;
            var t = item.text.length > 260 ? item.text.slice(0, 260) + "…" : item.text;
            return '<div class="sample-card">' + esc(t) + (a ? '<div class="sample-author">— ' + esc(a) + "</div>" : "") + "</div>";
          }).join("");
    }
    var confirmBtn = byId("btn-import-confirm");
    if (confirmBtn) { confirmBtn.textContent = "Nhập " + pending.items.length + " câu"; confirmBtn.disabled = pending.items.length === 0; }
  }

  function renderImportedSources() {
    var card = byId("sources-card"), listEl = byId("sources-list"); if (!card || !listEl) return;
    var counts = {}, order = [];
    state.userData.quotes.forEach(function (q) {
      if (!q.source) return;
      if (!counts[q.source]) { counts[q.source] = 0; order.push(q.source); }
      counts[q.source]++;
    });
    if (!order.length) { card.hidden = true; listEl.innerHTML = ""; return; }
    card.hidden = false;
    listEl.innerHTML = order.map(function (src) {
      var delKey = "src:" + src, isConf = state.confirmDeleteKey === delKey;
      return '<li class="simple-item source-item"><div class="source-meta"><strong>' + esc(src) +
        '</strong><span class="diff-sub">' + counts[src] + ' câu</span></div><button type="button" class="btn-danger' +
        (isConf ? " confirming" : "") + '" data-action="delete-source" data-source="' + esc(src) + '" data-del-key="' +
        esc(delKey) + '">' + (isConf ? "Bấm lại để xóa" : "Xóa cả nhóm") + "</button></li>";
    }).join("");
  }

  function getFilteredQuotes() {
    var hiddenSet = new Set(state.userData.hidden), qNorm = normalizeVi(state.quoteSearch.trim()), all = [];
    if (state.quoteFilter === "all" || state.quoteFilter === "mine") {
      for (var i = state.userData.quotes.length - 1; i >= 0; i--) all.push({ isMine: true, isHidden: false, quote: state.userData.quotes[i] });
    }
    if (state.quoteFilter === "all" || state.quoteFilter === "builtin" || state.quoteFilter === "hidden") {
      for (var b = 0; b < state.builtinQuotes.length; b++) {
        var bq = state.builtinQuotes[b], isHid = hiddenSet.has(bq.id);
        if ((state.quoteFilter === "hidden" && !isHid) || (state.quoteFilter === "builtin" && isHid)) continue;
        all.push({ isMine: false, isHidden: isHid, quote: bq });
      }
    }
    if (!qNorm) return all;
    return all.filter(function (e) { return normalizeVi(e.quote.text + " " + (e.quote.author || "") + " " + (e.quote.source || "")).indexOf(qNorm) >= 0; });
  }

  function renderQuotesList() {
    var listEl = byId("quotes-list"); if (!listEl) return;
    var filtered = getFilteredQuotes(), limit = state.quotePage * PAGE_SIZE, slice = filtered.slice(0, limit);
    setText("quote-count-label", filtered.length + " câu");
    var moreBtn = byId("btn-quotes-more");
    if (!slice.length) { listEl.innerHTML = '<p class="muted-text">Không có câu nào phù hợp.</p>'; if (moreBtn) moreBtn.hidden = true; return; }

    listEl.innerHTML = slice.map(function (entry) {
      var q = entry.quote, expanded = !!state.expandedQuotes[q.id], isLong = q.text.length > TRUNCATE_LEN;
      var displayText = isLong && !expanded ? q.text.slice(0, TRUNCATE_LEN) + "…" : q.text;
      var delKey = "q:" + q.id, isConf = state.confirmDeleteKey === delKey, metaTags = [], actionBtns = [];

      if (q.author) metaTags.push("<strong>— " + esc(q.author) + "</strong>");
      if (entry.isMine) {
        metaTags.push('<span class="badge badge-info">Của tôi</span>');
        if (q.source) metaTags.push("<span>Nguồn: " + esc(q.source) + "</span>");
      } else {
        metaTags.push('<span class="badge ' + (entry.isHidden ? "badge-warn" : "badge-good") + '">' + (entry.isHidden ? "Có sẵn · Đã ẩn" : "Có sẵn") + "</span>");
      }
      if (isLong) actionBtns.push('<button type="button" class="btn-small" data-action="toggle-expand" data-id="' + esc(q.id) + '">' + (expanded ? "Thu gọn" : "Đọc hết") + "</button>");
      actionBtns.push('<button type="button" class="btn-small" data-action="share-quote" data-id="' + esc(q.id) + '" data-mine="' + (entry.isMine ? "1" : "0") + '">Chia sẻ</button>');
      if (entry.isMine) {
        actionBtns.push('<button type="button" class="btn-danger' + (isConf ? " confirming" : "") + '" data-action="delete-quote" data-id="' + esc(q.id) + '" data-del-key="' + esc(delKey) + '">' + (isConf ? "Bấm lại để xóa" : "Xóa") + "</button>");
      } else {
        actionBtns.push('<button type="button" class="btn-small" data-action="toggle-hide" data-id="' + esc(q.id) + '">' + (entry.isHidden ? "Dùng lại" : "Ẩn câu này") + "</button>");
      }
      return '<article class="quote-item' + (entry.isHidden ? " is-hidden" : "") + '"><p class="quote-item-text">' + esc(displayText) +
        '</p><div class="quote-item-meta">' + metaTags.join("") + '</div><div class="quote-item-actions">' + actionBtns.join("") + "</div></article>";
    }).join("");

    if (moreBtn) {
      moreBtn.hidden = filtered.length <= limit;
      if (filtered.length > limit) moreBtn.textContent = "Xem thêm (" + (filtered.length - limit) + " câu còn lại)";
    }
  }

  function renderLoiHay() {
    if (!byId("quote-stats")) return;
    setText("quote-stats", "Kho có sẵn: " + state.builtinQuotes.length + " câu (đang ẩn " + state.userData.hidden.length + ") · Câu của tôi: " + state.userData.quotes.length + " câu");
    var onlyToggle = byId("toggle-only-mine"); if (onlyToggle) onlyToggle.checked = !!state.userData.onlyMine;
    setBanner("only-mine-notice", state.userData.onlyMine && state.userData.quotes.length === 0 ? "Bạn chưa có câu nào của riêng mình. App vẫn tạm dùng kho có sẵn cho đến khi bạn thêm câu." : "", "");
    var filterBtns = document.querySelectorAll(".filter-btn");
    for (var i = 0; i < filterBtns.length; i++) filterBtns[i].classList.toggle("active", filterBtns[i].getAttribute("data-filter") === state.quoteFilter);
    renderImportedSources();
    renderQuotesList();
  }

  /* ===================== 6. Hiển thị màn Nơi xem & Cài đặt ===================== */
  function renderNoiXem() {
    if (!byId("place-summary-title")) return;
    var zone = getActiveZone(), off = A.offsetHours(zone, Date.now()), lonInfo = getEffectiveLon(state.selectedJd);
    setText("place-summary-title", getActivePlaceLabel());
    setText("place-summary-meta", zone + " · " + A.fmtOff(off) + " · Kinh độ " + formatLon(lonInfo.lon));
    setText("device-zone-desc", state.deviceZone + " (" + A.fmtOff(A.offsetHours(state.deviceZone, Date.now())) + ")");

    var radios = document.querySelectorAll('input[name="zone-mode"]');
    for (var i = 0; i < radios.length; i++) radios[i].checked = radios[i].value === state.zoneMode;
    var presetBox = byId("preset-picker-box"), ianaBox = byId("iana-picker-box"), selPreset = byId("select-preset");
    if (presetBox) presetBox.hidden = state.zoneMode !== "preset";
    if (ianaBox) ianaBox.hidden = state.zoneMode !== "iana";
    if (selPreset) selPreset.value = String(state.presetIdx);

    var lonInput = byId("input-lon");
    if (lonInput) {
      if (document.activeElement !== lonInput) lonInput.value = state.customLon !== null ? String(state.customLon) : "";
      lonInput.placeholder = "Tự động: " + lonInfo.lon;
    }
    setText("lon-effective-note", "Đang dùng kinh độ: " + formatLon(lonInfo.lon) + " (" + lonInfo.source + ").");
    var tSolar = byId("toggle-solar"); if (tSolar) tSolar.checked = state.solar;

    var selInfo = A.dayInfo(state.selectedJd, zone), vnInfo = A.lunarVN(state.selectedJd), cmp = A.compareVN(state.selectedJd, zone);
    var dateStr = selInfo.sd[0] + "/" + selInfo.sd[1] + "/" + selInfo.sd[2], compareHtml = "";
    if (!cmp) {
      compareHtml = "<strong>Trùng ngày âm với Việt Nam</strong><br>Ngày dương " + esc(dateStr) + ": cả nơi đang xem và Việt Nam (UTC+7) đều là <strong>" + esc(A.lunarLabel(selInfo.L, false)) + "</strong>.";
    } else {
      compareHtml = "<strong>Lệch ngày âm so với Việt Nam</strong><br>Ngày dương " + esc(dateStr) + ":<br>• Tại " + esc(getActivePlaceLabel()) + ": <strong>" + esc(A.lunarLabel(cmp.here, false)) + "</strong><br>• Tại Việt Nam (UTC+7): <strong>" + esc(A.lunarLabel(vnInfo, false)) + "</strong>";
      if (cmp.here.day === 1) compareHtml += "<br>• Mùng 1 tháng " + esc(A.lunarMonthName(cmp.here.month)) + (cmp.here.leap ? " nhuận" : "") + " ở Việt Nam là <strong>" + (cmp.vn.day === 2 ? "hôm trước" : "hôm sau") + "</strong>.";
    }
    var cmpBox = byId("vn-compare-box"); if (cmpBox) cmpBox.innerHTML = compareHtml;

    var diffs = A.upcomingDiffs(zone, 6), diffsEl = byId("diffs-list");
    if (diffsEl) {
      diffsEl.innerHTML = !diffs.length
        ? '<li class="simple-item">Không có ngày mùng 1 nào bị lệch so với Việt Nam trong 400 ngày tới.</li>'
        : diffs.map(function (d) {
            var mName = "Mùng 1 tháng " + A.lunarMonthName(d.month) + (d.leap ? " nhuận" : "");
            return '<li><button type="button" class="diff-btn" data-jump-jd="' + d.jd + '"><strong>' +
              esc(d.sd[0] + "/" + d.sd[1] + "/" + d.sd[2] + " · " + mName) + '</strong><span class="diff-sub">Ở Việt Nam là ' +
              esc(d.vnIs) + " (bấm để xem ngày này)</span></button></li>";
          }).join("");
    }
  }

  function renderEventsManagerList() {
    var listEl = byId("events-list");
    if (!listEl || !state.userData) return;
    var sorted = (state.userData.events || []).slice().sort(function (a, b) {
      return a.month !== b.month ? a.month - b.month : a.day - b.day;
    });
    if (!sorted.length) {
      listEl.innerHTML = '<li class="simple-item">Chưa có ngày giỗ / sự kiện nào được lưu.</li>';
      return;
    }
    listEl.innerHTML = sorted.map(function (ev) {
      var delKey = "ev:" + ev.id, isConf = state.confirmDeleteKey === delKey;
      var sub = "Ngày " + ev.day + " tháng " + A.lunarMonthName(ev.month) + " âm lịch" + (ev.note ? " · " + ev.note : "");
      return '<li class="simple-item source-item"><div class="source-meta"><strong>' + esc(ev.title) +
        '</strong><span class="diff-sub">' + esc(sub) + '</span></div><button type="button" class="btn-danger' +
        (isConf ? " confirming" : "") + '" data-action="delete-event" data-id="' + esc(ev.id) + '" data-del-key="' +
        esc(delKey) + '">' + (isConf ? "Bấm lại để xóa" : "Xóa") + "</button></li>";
    }).join("");
  }

  function renderCaiDat() {
    if (!state.userData) return;
    var set = state.userData.settings, native = isNative();
    var webNote = byId("notify-web-note"), permCard = byId("notify-perm-card");
    if (webNote) webNote.hidden = native;
    if (permCard) permCard.hidden = !native || state.notifyPerm === "granted";

    renderEventsManagerList();

    var tMorning = byId("toggle-morning-on"), mTime = byId("input-morning-time");
    if (tMorning) tMorning.checked = !!set.morning.on;
    if (mTime) { mTime.value = set.morning.time || "04:30"; mTime.disabled = !set.morning.on; }

    var rTime = byId("input-remind-time"), tEvents = byId("toggle-remind-events");
    var tMung1 = byId("toggle-remind-mung1"), tRam = byId("toggle-remind-ram"), sChay = byId("select-remind-chay");
    if (rTime) rTime.value = set.remind.time || "20:00";
    if (tEvents) tEvents.checked = set.remind.events !== false;
    var tHolidays = byId("toggle-remind-holidays"), tBuddhist = byId("toggle-remind-buddhist"), tTemples = byId("toggle-remind-temples");
    if (tHolidays) tHolidays.checked = set.remind.holidays !== false;
    if (tBuddhist) tBuddhist.checked = set.remind.buddhist !== false;
    if (tTemples) tTemples.checked = set.remind.temples !== false;
    var sTietKhi = byId("select-remind-tietkhi");
    if (sTietKhi) sTietKhi.value = set.remind.tietkhi || "major";
    if (tMung1) tMung1.checked = !!set.remind.mung1;
    if (tRam) tRam.checked = !!set.remind.ram;
    if (sChay) sChay.value = set.remind.chay || "off";

    var statusEl = byId("notify-schedule-status");
    if (statusEl) {
      statusEl.hidden = !(native && state.notifyPerm === "granted");
      if (!statusEl.hidden) statusEl.textContent = "Đang hẹn sẵn " + state.notifyScheduledCount + " thông báo trên máy (tính theo " + getActivePlaceLabel() + ").";
    }

    var themeVal = set.theme || "auto";
    var themeRadios = document.querySelectorAll('input[name="theme-mode"]');
    for (var i = 0; i < themeRadios.length; i++) themeRadios[i].checked = themeRadios[i].value === themeVal;

    var pwaBtn = byId("btn-pwa-install");
    if (pwaBtn) pwaBtn.hidden = native || !state.deferredInstallPrompt;

    setText("app-version", state.appVersion);
  }

  function populateEventSelects() {
    var dSel = byId("select-event-day"), mSel = byId("select-event-month");
    if (dSel) {
      var dOpts = [];
      for (var d = 1; d <= 30; d++) dOpts.push('<option value="' + d + '">' + (d <= 10 ? "Mùng " + d : "Ngày " + d) + "</option>");
      dSel.innerHTML = dOpts.join("");
    }
    if (mSel) {
      var mOpts = [];
      for (var m = 1; m <= 12; m++) mOpts.push('<option value="' + m + '">Tháng ' + esc(A.lunarMonthName(m)) + "</option>");
      mSel.innerHTML = mOpts.join("");
    }
  }

  function populatePresetSelect() {
    var sel = byId("select-preset"); if (!sel) return;
    var now = Date.now();
    sel.innerHTML = A.PRESETS.map(function (p, idx) {
      return '<option value="' + idx + '">' + esc(p[1] + " (" + A.fmtOff(A.offsetHours(p[0], now)) + " · " + p[0] + ")") + "</option>";
    }).join("");
  }

  function populateIanaSelect(filterText) {
    var sel = byId("select-iana"); if (!sel) return;
    var q = (filterText || "").trim().toLowerCase();
    var filtered = state.allZones.filter(function (z) { return !q || z.toLowerCase().indexOf(q) >= 0; });
    if (!filtered.length) { sel.innerHTML = '<option value="">Không tìm thấy múi giờ phù hợp</option>'; return; }
    sel.innerHTML = filtered.map(function (z) { return '<option value="' + esc(z) + '">' + esc(z) + "</option>"; }).join("");
    if (filtered.indexOf(state.ianaZone) >= 0) sel.value = state.ianaZone;
  }

  /* ===================== 7. Điều hướng, PWA & Đồng bộ ===================== */
  function setView(viewName) {
    if (!byId("view-" + viewName)) viewName = "lich";
    state.view = viewName;
    ["loichao", "lich", "loihay", "noixem", "caidat"].forEach(function (v) {
      var el = byId("view-" + v); if (el) el.hidden = (v !== viewName);
    });
    var btns = document.querySelectorAll(".tab-btn");
    for (var i = 0; i < btns.length; i++) {
      var active = btns[i].getAttribute("data-tab") === viewName;
      btns[i].classList.toggle("active", active);
      if (active) btns[i].setAttribute("aria-current", "page");
      else btns[i].removeAttribute("aria-current");
    }
    if (viewName === "loichao") { markGreetingShownToday(); renderGreeting(); }
    else if (viewName === "loihay") renderLoiHay();
    else if (viewName === "noixem") renderNoiXem();
    else if (viewName === "caidat") renderCaiDat();
    window.scrollTo(0, 0);
  }

  function selectDay(jd, syncMonth) {
    state.selectedJd = jd;
    if (syncMonth) { var sd = A.jdToDate(jd); state.viewYear = sd[2]; state.viewMonth = sd[1]; }
    renderAll();
  }

  function renderAll() {
    renderDayBanners();
    renderHeroAndDetails();
    renderMonthCalendar();
    renderUpcomingEventsCard();
    renderUpcomingPhases();
    if (state.view === "loichao") renderGreeting();
    if (state.view === "loihay") renderLoiHay();
    if (state.view === "noixem") renderNoiXem();
    if (state.view === "caidat") renderCaiDat();
  }

  function refreshClockAndZone(forceToday, forceReschedule) {
    var prevDeviceZone = state.deviceZone, prevTodayJd = state.todayJd, wasOnToday = (state.selectedJd === prevTodayJd);
    state.deviceZone = getDeviceZone();
    state.todayJd = A.todayJd(getActiveZone());
    var dayChanged = state.todayJd !== prevTodayJd;
    var zoneChanged = state.zoneMode === "auto" && state.deviceZone !== prevDeviceZone;

    if (dayChanged) state.quoteShift = 0;
    if (forceToday || !state.selectedJd || (wasOnToday && dayChanged)) {
      state.selectedJd = state.todayJd;
      var sd = A.jdToDate(state.selectedJd); state.viewYear = sd[2]; state.viewMonth = sd[1];
      renderAll();
    } else if (zoneChanged || dayChanged) {
      renderAll();
    } else if (state.selectedJd === state.todayJd) {
      renderHeroAndDetails();
      if (state.view === "loichao") renderGreeting();
    }
    if (forceReschedule || zoneChanged || dayChanged) scheduleNotifications();
  }

  function handleZoneChanged() {
    syncStateToSettingsAndSave().then(function () {
      var wasOnToday = (state.selectedJd === state.todayJd);
      state.todayJd = A.todayJd(getActiveZone());
      if (wasOnToday) {
        state.selectedJd = state.todayJd;
        var sd = A.jdToDate(state.selectedJd); state.viewYear = sd[2]; state.viewMonth = sd[1];
      }
      renderAll();
      scheduleNotifications();
    });
  }

  function openInitialScreenAfterOnboarding() {
    if (state.pendingNotifyAction) { var act = state.pendingNotifyAction; state.pendingNotifyAction = null; handleNotifyAction(act); return; }
    if (state.openedFromNotify) return;
    setView(shouldAutoOpenGreeting() ? "loichao" : "lich");
  }

  function maybeShowOnboarding() {
    var overlay = byId("onboarding-overlay");
    if (!isNative() || !overlay) { scheduleNotifications(); openInitialScreenAfterOnboarding(); return; }
    var done = false;
    try { done = localStorage.getItem(ONBOARD_KEY) === "1"; } catch (e) {}
    if (done) { scheduleNotifications(); openInitialScreenAfterOnboarding(); return; }
    overlay.hidden = false;
  }

  function finishOnboarding(askPerm) {
    try { localStorage.setItem(ONBOARD_KEY, "1"); } catch (e) {}
    var overlay = byId("onboarding-overlay"); if (overlay) overlay.hidden = true;
    var step = askPerm && N ? N.requestPermission() : Promise.resolve();
    step.then(scheduleNotifications).then(openInitialScreenAfterOnboarding);
  }

  function setupNetwork() {
    function setOnline(online) {
      var next = !!online;
      if (state.isOnline !== next) { state.isOnline = next; renderHeroAndDetails(); }
    }
    window.addEventListener("online", function () { setOnline(true); });
    window.addEventListener("offline", function () { setOnline(false); });
    var cap = window.Capacitor;
    if (isNative() && cap.Plugins && cap.Plugins.Network) {
      cap.Plugins.Network.getStatus().then(function (s) { setOnline(s && s.connected); }).catch(function () {});
      cap.Plugins.Network.addListener("networkStatusChange", function (s) { setOnline(s && s.connected); });
    }
  }

  function setupPWA() {
    if (isNative()) return;
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", function () {
        navigator.serviceWorker.register("./sw.js").catch(function () {});
      });
    }
    window.addEventListener("beforeinstallprompt", function (e) {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      if (state.view === "caidat") renderCaiDat();
    });
    window.addEventListener("appinstalled", function () {
      state.deferredInstallPrompt = null;
      if (state.view === "caidat") renderCaiDat();
      showToast("Đã cài Âm lịch ứng dụng lên máy tính.");
    });
  }

  function findQuoteById(id, isMine) {
    var list = isMine ? state.userData.quotes : state.builtinQuotes;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function handleConfirmableDelete(delKey, onConfirmed, rerenderFn) {
    if (state.confirmDeleteKey === delKey) { clearPendingDelete(); onConfirmed(); return; }
    clearPendingDelete();
    state.confirmDeleteKey = delKey;
    if (typeof rerenderFn === "function") rerenderFn();
    state.confirmDeleteTimer = setTimeout(function () {
      state.confirmDeleteKey = "";
      if (typeof rerenderFn === "function") rerenderFn();
    }, 5000);
  }

  function loadNativeVersion() {
    var cap = window.Capacitor;
    if (isNative() && cap.Plugins && cap.Plugins.App && typeof cap.Plugins.App.getInfo === "function") {
      cap.Plugins.App.getInfo().then(function (info) {
        if (info && info.version) {
          state.appVersion = info.version + (info.build ? " (" + info.build + ")" : "");
          setText("app-version", state.appVersion);
        }
      }).catch(function () {});
    }
  }

  function setupEvents() {
    on("btn-onboard-allow", "click", function () { finishOnboarding(true); });
    on("btn-onboard-skip", "click", function () { finishOnboarding(false); });

    var tabBtns = document.querySelectorAll(".tab-btn");
    for (var i = 0; i < tabBtns.length; i++) {
      tabBtns[i].addEventListener("click", function () { setView(this.getAttribute("data-tab")); });
    }

    on("btn-greet-next", "click", function () { state.quoteShift++; renderGreeting(); });
    on("btn-greet-share", "click", function () {
      var res = getTodayQuote(); if (!res.quote || !S) return;
      S.shareQuote(res.quote).then(function (out) { if (out.mode === "copied") showToast("Đã sao chép câu nói vào bộ nhớ tạm."); })
        .catch(function () { showToast("Không thể chia sẻ câu nói lúc này."); });
    });
    on("btn-greet-to-lich", "click", function () { setView("lich"); });
    on("btn-open-greeting", "click", function () { state.quoteShift = 0; setView("loichao"); });

    on("btn-today", "click", function () { selectDay(state.todayJd, true); });
    on("btn-tomorrow", "click", function () { selectDay(state.todayJd + 1, true); });
    on("input-date", "change", function () {
      if (!this.value) return;
      var p = this.value.split("-"); if (p.length !== 3) return;
      var y = parseInt(p[0], 10), m = parseInt(p[1], 10), d = parseInt(p[2], 10);
      if (y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) selectDay(A.jdFromDate(d, m, y), true);
    });
    on("btn-lacviet", "click", function () {
      if (isNative()) window.open(LACVIET_URL, "_system");
      else window.open(LACVIET_URL, "_blank", "noopener,noreferrer");
    });
    on("btn-prev-month", "click", function () {
      if (state.viewMonth === 1) { state.viewMonth = 12; state.viewYear--; } else state.viewMonth--;
      renderMonthCalendar();
    });
    on("btn-next-month", "click", function () {
      if (state.viewMonth === 12) { state.viewMonth = 1; state.viewYear++; } else state.viewMonth++;
      renderMonthCalendar();
    });
    on("btn-curr-month", "click", function () {
      var sd = A.jdToDate(state.todayJd); state.viewYear = sd[2]; state.viewMonth = sd[1]; renderMonthCalendar();
    });
    on("cal-grid", "click", function (e) {
      var btn = e.target.closest(".cal-cell"); if (!btn) return;
      var jd = parseInt(btn.getAttribute("data-jd"), 10); if (isFinite(jd)) selectDay(jd, false);
    });
    on("btn-manage-events", "click", function () {
      setView("caidat");
      var sec = byId("events-section");
      if (sec && sec.scrollIntoView) sec.scrollIntoView({ behavior: "smooth" });
    });
    on("upcoming-events-list", "click", function (e) {
      var btn = e.target.closest(".diff-btn"); if (!btn) return;
      var jd = parseInt(btn.getAttribute("data-jump-jd"), 10); if (isFinite(jd)) selectDay(jd, true);
    });

    // Phím tắt máy tính: mũi tên trái/phải đổi ngày, phím T về hôm nay
    document.addEventListener("keydown", function (e) {
      if (state.view !== "lich" || e.altKey || e.ctrlKey || e.metaKey) return;
      var tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : "";
      if (tag === "input" || tag === "textarea" || tag === "select" || (e.target && e.target.isContentEditable)) return;
      if (e.key === "ArrowLeft") { e.preventDefault(); selectDay(state.selectedJd - 1, true); }
      else if (e.key === "ArrowRight") { e.preventDefault(); selectDay(state.selectedJd + 1, true); }
      else if (e.key === "t" || e.key === "T") { e.preventDefault(); selectDay(state.todayJd, true); }
    });

    // Màn Lời hay
    on("toggle-only-mine", "change", function () {
      state.userData.onlyMine = this.checked; state.quoteShift = 0;
      S.saveUserData(state.userData).then(function () { renderLoiHay(); scheduleNotifications(); });
    });

    on("form-add-quote", "submit", function (e) {
      e.preventDefault();
      var textEl = byId("input-quote-text"), authorEl = byId("input-quote-author"), msgEl = byId("add-quote-msg");
      if (!textEl) return;
      var text = textEl.value.trim(), author = authorEl ? authorEl.value.trim() : "";
      if (!text) return;
      var dup = state.builtinQuotes.some(function (q) { return q.text.trim() === text; }) ||
        state.userData.quotes.some(function (q) { return q.text.trim() === text; });
      if (dup) { if (msgEl) { msgEl.textContent = "Câu này đã có sẵn trong kho."; msgEl.hidden = false; } return; }
      state.userData.quotes.push({ id: "u-" + Date.now(), text: text, author: author, source: "", createdAt: Date.now() });
      S.saveUserData(state.userData).then(function () {
        textEl.value = ""; if (authorEl) authorEl.value = "";
        if (msgEl) { msgEl.textContent = "Đã lưu câu nói vào kho của bạn."; msgEl.hidden = false; }
        state.quotePage = 1; renderLoiHay(); scheduleNotifications(); showToast("Đã thêm 1 câu mới.");
      });
    });

    on("input-import-file", "change", function () {
      var input = this, file = input.files && input.files[0]; if (!file || !I) return;
      state.pendingImport = null;
      var previewBox = byId("import-preview"); if (previewBox) previewBox.hidden = true;
      setBanner("import-msg", "Đang đọc file " + file.name + "...", "");
      I.parseFileForImport(file, state.builtinQuotes, state.userData.quotes)
        .then(function (result) {
          setBanner("import-msg", "", ""); state.pendingImport = result;
          var srcIn = byId("input-import-source"); if (srcIn) srcIn.value = result.filename;
          renderImportPreview();
        })
        .catch(function (err) { setBanner("import-msg", err && err.message ? err.message : "Không đọc được file này.", "error"); })
        .then(function () { input.value = ""; });
    });
    on("input-import-source", "input", function () { if (state.pendingImport) renderImportPreview(); });
    on("btn-import-cancel", "click", function () {
      state.pendingImport = null;
      var previewBox = byId("import-preview"); if (previewBox) previewBox.hidden = true;
      setBanner("import-msg", "", "");
    });
    on("btn-import-confirm", "click", function () {
      var pending = state.pendingImport; if (!pending || !pending.items.length) return;
      var srcIn = byId("input-import-source"), sourceLabel = (srcIn ? srcIn.value.trim() : "") || pending.filename, now = Date.now();
      for (var k = 0; k < pending.items.length; k++) {
        var it = pending.items[k];
        state.userData.quotes.push({ id: "u-" + now + "-" + k, text: it.text, author: it.author || sourceLabel, source: pending.filename, createdAt: now });
      }
      var countAdded = pending.items.length, countDup = pending.duplicates;
      state.pendingImport = null;
      var previewBox = byId("import-preview"); if (previewBox) previewBox.hidden = true;
      S.saveUserData(state.userData).then(function () {
        state.quotePage = 1;
        setBanner("import-msg", "Đã nhập " + countAdded + " câu từ \"" + pending.filename + "\"" + (countDup ? " (bỏ qua " + countDup + " câu trùng)." : "."), "ok");
        renderLoiHay(); scheduleNotifications(); showToast("Đã nhập " + countAdded + " câu.");
      });
    });

    on("sources-list", "click", function (e) {
      var btn = e.target.closest('[data-action="delete-source"]'); if (!btn) return;
      var src = btn.getAttribute("data-source");
      handleConfirmableDelete(btn.getAttribute("data-del-key"), function () {
        var before = state.userData.quotes.length;
        state.userData.quotes = state.userData.quotes.filter(function (q) { return q.source !== src; });
        var removed = before - state.userData.quotes.length;
        S.saveUserData(state.userData).then(function () { renderLoiHay(); scheduleNotifications(); showToast("Đã xóa " + removed + " câu thuộc \"" + src + "\"."); });
      }, function () { if (state.view === "loihay") renderLoiHay(); });
    });

    on("btn-backup", "click", function () {
      S.exportBackup(state.userData, A.jdToDate(state.todayJd)).then(function (out) {
        setBanner("backup-msg", (out.mode === "downloaded" ? "Đã tải file sao lưu: " : "Đã mở bảng chia sẻ cho file: ") + out.filename, "ok");
      }).catch(function () { setBanner("backup-msg", "Không thể xuất file sao lưu lúc này.", "error"); });
    });

    on("input-restore-file", "change", function () {
      var input = this, file = input.files && input.files[0]; if (!file) return;
      file.text().then(function (txt) {
        var check = S.parseAndValidateBackup(txt);
        if (!check.ok) { setBanner("backup-msg", check.error, "error"); return; }
        var res = S.mergeBackup(state.userData, state.builtinQuotes, check.data);
        state.userData = res.data;
        return S.saveUserData(state.userData).then(function () {
          var parts = ["Đã thêm " + res.added + " câu mới"];
          if (res.eventsAdded) parts.push("thêm " + res.eventsAdded + " ngày giỗ");
          if (res.duplicates) parts.push("bỏ qua " + res.duplicates + " câu trùng");
          if (res.hiddenAdded) parts.push("cập nhật " + res.hiddenAdded + " câu ẩn");
          setBanner("backup-msg", "Khôi phục xong: " + parts.join(", ") + ".", "ok");
          state.quotePage = 1; renderAll(); scheduleNotifications(); showToast("Đã khôi phục dữ liệu.");
        });
      }).catch(function () { setBanner("backup-msg", "Không đọc được file sao lưu đã chọn.", "error"); })
        .then(function () { input.value = ""; });
    });

    on("input-quote-search", "input", function () { state.quoteSearch = this.value; state.quotePage = 1; renderQuotesList(); });
    var filterBtns = document.querySelectorAll(".filter-btn");
    for (var f = 0; f < filterBtns.length; f++) {
      filterBtns[f].addEventListener("click", function () { state.quoteFilter = this.getAttribute("data-filter"); state.quotePage = 1; renderLoiHay(); });
    }
    on("btn-quotes-more", "click", function () { state.quotePage++; renderQuotesList(); });

    on("quotes-list", "click", function (e) {
      var btn = e.target.closest("button[data-action]"); if (!btn) return;
      var action = btn.getAttribute("data-action"), id = btn.getAttribute("data-id");
      if (action === "toggle-expand") { state.expandedQuotes[id] = !state.expandedQuotes[id]; renderQuotesList(); }
      else if (action === "share-quote") {
        var q = findQuoteById(id, btn.getAttribute("data-mine") === "1"); if (!q) return;
        S.shareQuote(q).then(function (out) { if (out.mode === "copied") showToast("Đã sao chép câu nói vào bộ nhớ tạm."); })
          .catch(function () { showToast("Không thể chia sẻ câu nói lúc này."); });
      } else if (action === "toggle-hide") {
        var idx = state.userData.hidden.indexOf(id);
        if (idx >= 0) { state.userData.hidden.splice(idx, 1); showToast("Đã dùng lại câu này."); }
        else { state.userData.hidden.push(id); showToast("Đã ẩn câu có sẵn này."); }
        S.saveUserData(state.userData).then(function () { renderLoiHay(); scheduleNotifications(); });
      } else if (action === "delete-quote") {
        handleConfirmableDelete(btn.getAttribute("data-del-key"), function () {
          state.userData.quotes = state.userData.quotes.filter(function (item) { return item.id !== id; });
          S.saveUserData(state.userData).then(function () { renderLoiHay(); scheduleNotifications(); showToast("Đã xóa 1 câu của bạn."); });
        }, function () { if (state.view === "loihay") renderLoiHay(); });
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
    on("select-preset", "change", function () { state.presetIdx = parseInt(this.value, 10) || 0; state.zoneMode = "preset"; handleZoneChanged(); });
    on("input-iana-search", "input", function () { populateIanaSelect(this.value); });
    on("select-iana", "change", function () { if (!this.value) return; state.ianaZone = this.value; state.zoneMode = "iana"; handleZoneChanged(); });
    on("input-lon", "change", function () {
      var raw = this.value.trim();
      if (!raw) state.customLon = null;
      else { var v = parseFloat(raw); if (isFinite(v) && v >= -180 && v <= 180) state.customLon = Math.round(v * 100) / 100; }
      syncStateToSettingsAndSave().then(renderAll);
    });
    on("btn-lon-auto", "click", function () {
      state.customLon = null; var lonEl = byId("input-lon"); if (lonEl) lonEl.value = "";
      syncStateToSettingsAndSave().then(renderAll);
    });
    on("toggle-solar", "change", function () { state.solar = this.checked; syncStateToSettingsAndSave().then(renderAll); });
    on("diffs-list", "click", function (e) {
      var btn = e.target.closest(".diff-btn"); if (!btn) return;
      var jd = parseInt(btn.getAttribute("data-jump-jd"), 10); if (isFinite(jd)) { selectDay(jd, true); setView("lich"); }
    });

    // Màn Cài đặt: Ngày giỗ chạp & sự kiện gia đình
    on("form-add-event", "submit", function (e) {
      e.preventDefault();
      var titleEl = byId("input-event-title"), dayEl = byId("select-event-day");
      var monthEl = byId("select-event-month"), noteEl = byId("input-event-note"), msgEl = byId("add-event-msg");
      if (!titleEl || !dayEl || !monthEl) return;
      var title = titleEl.value.trim();
      var day = parseInt(dayEl.value, 10), month = parseInt(monthEl.value, 10);
      var note = noteEl ? noteEl.value.trim() : "";
      if (!title || !isFinite(day) || !isFinite(month)) return;

      var events = state.userData.events || (state.userData.events = []);
      var dup = events.some(function (ev) { return ev.title.toLowerCase() === title.toLowerCase() && ev.day === day && ev.month === month; });
      if (dup) {
        if (msgEl) { msgEl.textContent = "Ngày giỗ / sự kiện này đã có trong danh sách."; msgEl.hidden = false; }
        return;
      }

      events.push({ id: "e-" + Date.now(), title: title, day: day, month: month, note: note, createdAt: Date.now() });
      S.saveUserData(state.userData).then(function () {
        titleEl.value = ""; if (noteEl) noteEl.value = "";
        if (msgEl) { msgEl.textContent = "Đã lưu \"" + title + "\" (ngày " + day + "/" + A.lunarMonthName(month) + " âm lịch)."; msgEl.hidden = false; }
        renderAll();
        scheduleNotifications();
        showToast("Đã thêm ngày giỗ / sự kiện.");
      });
    });

    on("events-list", "click", function (e) {
      var btn = e.target.closest('[data-action="delete-event"]'); if (!btn) return;
      var id = btn.getAttribute("data-id");
      handleConfirmableDelete(btn.getAttribute("data-del-key"), function () {
        state.userData.events = (state.userData.events || []).filter(function (ev) { return ev.id !== id; });
        S.saveUserData(state.userData).then(function () {
          renderAll();
          scheduleNotifications();
          showToast("Đã xóa ngày giỗ / sự kiện.");
        });
      }, function () { if (state.view === "caidat") renderEventsManagerList(); });
    });

    // Màn Cài đặt: Thông báo, Giao diện, Cài PWA
    function saveNotifySettings() {
      S.saveUserData(state.userData).then(function () { renderAll(); scheduleNotifications(); });
    }
    on("btn-open-notify-settings", "click", function () {
      if (!N) return;
      N.requestPermission().then(function (perm) {
        state.notifyPerm = perm;
        var guide = byId("notify-perm-guide");
        if (perm === "granted") { if (guide) guide.hidden = true; showToast("Đã bật quyền thông báo."); scheduleNotifications(); }
        else if (guide) guide.hidden = false;
        renderCaiDat();
      });
    });
    on("toggle-morning-on", "change", function () { state.userData.settings.morning.on = this.checked; saveNotifySettings(); });
    on("input-morning-time", "change", function () { if (/^\d{2}:\d{2}$/.test(this.value)) { state.userData.settings.morning.time = this.value; saveNotifySettings(); } });
    on("input-remind-time", "change", function () { if (/^\d{2}:\d{2}$/.test(this.value)) { state.userData.settings.remind.time = this.value; saveNotifySettings(); } });
    on("toggle-remind-events", "change", function () { state.userData.settings.remind.events = this.checked; saveNotifySettings(); });
    function runIcsExport(mode) {
    var statusEl = byId("ics-export-status");
    if (!window.AmLichIcs) return;
    var events = state.userData && Array.isArray(state.userData.events) ? state.userData.events : [];
    window.AmLichIcs.exportEventsIcs({
      events: events,
      zone: getActiveZone(),
      years: 5,
      mode: mode
    }).then(function (res) {
      if (!res || !res.message) return;
      if (statusEl) statusEl.textContent = res.message;
      else alert(res.message);
    });
  }
  on("btn-export-ics", "click", function () { runIcsExport("download"); });
  on("btn-share-ics", "click", function () { runIcsExport("share"); });
    on("toggle-remind-holidays", "change", function () { state.userData.settings.remind.holidays = this.checked; saveNotifySettings(); });
    on("toggle-remind-buddhist", "change", function () { state.userData.settings.remind.buddhist = this.checked; saveNotifySettings(); });
    on("toggle-remind-temples", "change", function () { state.userData.settings.remind.temples = this.checked; saveNotifySettings(); });
    on("select-remind-tietkhi", "change", function () { state.userData.settings.remind.tietkhi = this.value; saveNotifySettings(); });
    on("toggle-remind-mung1", "change", function () { state.userData.settings.remind.mung1 = this.checked; saveNotifySettings(); });
    on("toggle-remind-ram", "change", function () { state.userData.settings.remind.ram = this.checked; saveNotifySettings(); });
    on("select-remind-chay", "change", function () { state.userData.settings.remind.chay = this.value; saveNotifySettings(); });

    var themeRadios = document.querySelectorAll('input[name="theme-mode"]');
    for (var t = 0; t < themeRadios.length; t++) {
      themeRadios[t].addEventListener("change", function () {
        if (!this.checked) return;
        state.userData.settings.theme = this.value;
        applyTheme(this.value);
        S.saveUserData(state.userData);
      });
    }

    on("btn-pwa-install", "click", function () {
      var p = state.deferredInstallPrompt;
      if (!p) return;
      p.prompt();
      p.userChoice.then(function () {
        state.deferredInstallPrompt = null;
        renderCaiDat();
      }).catch(function () {});
    });

    setInterval(function () { refreshClockAndZone(false, false); }, 60000);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) { refreshClockAndZone(false, false); if (shouldAutoOpenGreeting()) setView("loichao"); }
    });
    window.addEventListener("focus", function () { refreshClockAndZone(false, false); });

    var cap = window.Capacitor;
    if (isNative() && cap.Plugins && cap.Plugins.App) {
      cap.Plugins.App.addListener("appStateChange", function (s) {
        if (s && s.isActive) { refreshClockAndZone(false, false); if (shouldAutoOpenGreeting()) setView("loichao"); }
      });
      cap.Plugins.App.addListener("backButton", function () {
        var onboard = byId("onboarding-overlay");
        if (onboard && !onboard.hidden) { finishOnboarding(false); return; }
        if (state.view !== "lich") setView("lich");
        else cap.Plugins.App.exitApp();
      });
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    try {
      if (!A) { showBootError("Không tải được www/js/lunar-core.js"); return; }
      if (!S) { showBootError("Không tải được www/js/storage.js"); return; }
      if (!N) { showBootError("Không tải được www/js/notify.js"); return; }

      state.deviceZone = getDeviceZone();
      state.ianaZone = state.deviceZone;
      state.allZones = loadAllIanaZones();
      state.userData = S.defaultUserData();

      N.init(handleNotifyAction);
      if (window.AmLichDesktop && typeof window.AmLichDesktop.onNavigate === "function") {
        window.AmLichDesktop.onNavigate(function (extra) { handleNotifyAction(extra); });
      }
      loadNativeVersion();
      setupPWA();
      populateEventSelects();
      populatePresetSelect();
      populateIanaSelect("");
      setupNetwork();
      setupEvents();
      refreshClockAndZone(true, false);

      Promise.all([
        withTimeout(S.loadBuiltinQuotes(), 3000, []),
        withTimeout(S.loadUserData(), 3000, S.defaultUserData())
      ]).then(function (results) {
        state.builtinQuotes = results[0] || [];
        state.userData = results[1] || S.defaultUserData();
        state.dataLoaded = true;
        applySettingsToState();
        refreshClockAndZone(true, false);
        maybeShowOnboarding();
      }).catch(function (err) {
        state.dataLoaded = true;
        showToast("Lỗi tải dữ liệu: " + (err && err.message ? err.message : "không rõ"));
        maybeShowOnboarding();
      });
    } catch (err) {
      showBootError(err && err.message ? err.message : String(err));
    }
  });
})();
