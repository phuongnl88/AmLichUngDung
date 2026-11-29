(function () {
  "use strict";

  var A = window.AmLich;
  var PREF_KEY = "amlich_step2_place_v1";
  var LACVIET_URL = "https://congcu.dialylacviet.com/apps/xem-ngay-tot-xau.php";

  var state = {
    tab: "lich",
    zoneMode: "auto",      // "auto" | "preset" | "iana"
    presetIdx: 0,
    ianaZone: "Asia/Ho_Chi_Minh",
    customLon: null,       // number hoặc null (tự động)
    solar: false,          // giờ Mặt Trời thật (mặc định tắt)
    deviceZone: "",
    todayJd: 0,
    selectedJd: 0,
    viewYear: 2026,
    viewMonth: 1,
    isOnline: typeof navigator !== "undefined" ? navigator.onLine !== false : true,
    allZones: []
  };

  /* ===================== 1. Tiện ích chung ===================== */
  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function isNative() {
    var cap = window.Capacitor;
    return !!(cap && cap.isNativePlatform && cap.isNativePlatform());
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

  function loadPlacePrefs() {
    try {
      var raw = localStorage.getItem(PREF_KEY);
      if (!raw) return;
      var saved = JSON.parse(raw);
      if (saved.zoneMode === "auto" || saved.zoneMode === "preset" || saved.zoneMode === "iana") {
        state.zoneMode = saved.zoneMode;
      }
      if (typeof saved.presetIdx === "number" && saved.presetIdx >= 0 && saved.presetIdx < A.PRESETS.length) {
        state.presetIdx = saved.presetIdx;
      }
      if (typeof saved.ianaZone === "string" && saved.ianaZone) {
        state.ianaZone = saved.ianaZone;
      }
      if (typeof saved.customLon === "number" && isFinite(saved.customLon)) {
        state.customLon = saved.customLon;
      } else {
        state.customLon = null;
      }
      state.solar = !!saved.solar;
    } catch (e) {}
  }

  function savePlacePrefs() {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify({
        zoneMode: state.zoneMode,
        presetIdx: state.presetIdx,
        ianaZone: state.ianaZone,
        customLon: state.customLon,
        solar: state.solar
      }));
    } catch (e) {}
  }

  function getActiveZone() {
    if (state.zoneMode === "preset") {
      return A.PRESETS[state.presetIdx][0];
    }
    if (state.zoneMode === "iana") {
      return state.ianaZone || state.deviceZone;
    }
    return state.deviceZone;
  }

  function getActivePlaceLabel() {
    var z = getActiveZone();
    if (state.zoneMode === "preset") {
      return A.PRESETS[state.presetIdx][1];
    }
    if (state.zoneMode === "auto") {
      var match = findPresetByZone(z);
      return match ? match[1] + " (theo máy)" : z + " (theo máy)";
    }
    return z;
  }

  function findPresetByZone(z) {
    for (var i = 0; i < A.PRESETS.length; i++) {
      if (A.PRESETS[i][0] === z) return A.PRESETS[i];
    }
    return null;
  }

  // Quy tắc kinh độ: người dùng nhập -> thành phố có sẵn cùng múi giờ -> độ lệch giờ * 15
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
    if (match) {
      return { lon: match[2], source: "theo " + match[1] };
    }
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
      var innerSweep;
      if (age <= 0.5) {
        innerSweep = age < 0.25 ? 0 : 1;
      } else {
        innerSweep = age < 0.75 ? 0 : 1;
      }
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

  /* ===================== 3. Hiển thị màn Lịch ===================== */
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

    document.getElementById("hero-lunar").textContent =
      A.lunarLabel(info.L, true);

    document.getElementById("hero-canchi").textContent =
      "Ngày " + info.dayCanChi +
      " · Tháng " + info.monthCanChi +
      " · Năm " + info.yearCanChi + " (" + info.yearAnimal + ")";

    document.getElementById("hero-moon-svg").innerHTML = renderMoonSvg(age);
    document.getElementById("hero-moon-text").textContent = moonPhaseName(age);

    // Báo lệch với Việt Nam ngay trên thẻ đêm trăng nếu khác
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

    // Cập nhật trạng thái thanh nút chọn ngày
    document.getElementById("btn-today").classList.toggle("active", state.selectedJd === state.todayJd);
    document.getElementById("btn-tomorrow").classList.toggle("active", state.selectedJd === state.todayJd + 1);
    document.getElementById("input-date").value = formatDateInputValue(info.sd);
    document.getElementById("date-picker-label").textContent =
      "Chọn ngày (" + info.sd[0] + "/" + info.sd[1] + ")";

    // Nhãn nhanh trên đầu thẻ Chi tiết ngày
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

    // Nội dung chi tiết ngày
    var rows = [];
    function addRow(label, htmlVal) {
      rows.push('<div class="detail-row"><dt>' + esc(label) + "</dt><dd>" + htmlVal + "</dd></div>");
    }

    var lunarStr = A.lunarLabel(info.L, true) + " năm " + info.yearCanChi + " (" + info.yearAnimal + ")";
    addRow("Ngày âm lịch", esc(lunarStr));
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

    // Nút Địa Lý Lạc Việt (ẩn khi không có mạng)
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

    var modeNote = state.solar
      ? "Giờ Mặt Trời thật (" + formatLon(lonInfo.lon) + ")"
      : "Giờ đồng hồ (mặc định)";
    document.getElementById("hours-mode-note").textContent = modeNote;

    var curMin = -1;
    if (state.selectedJd === state.todayJd) {
      var nowParts = A.partsIn(zone, Date.now());
      curMin = nowParts.h * 60 + nowParts.mi;
    }

    var html = hours.map(function (h) {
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

    document.getElementById("hours-grid").innerHTML = html;
  }

  function renderMonthCalendar() {
    var zone = getActiveZone();
    var tz = A.tzFn(zone);
    var y = state.viewYear;
    var m = state.viewMonth;

    document.getElementById("heading-month").textContent = "Tháng " + m + " / " + y;

    var todaySd = A.jdToDate(state.todayJd);
    var currMonthBtn = document.getElementById("btn-curr-month");
    currMonthBtn.hidden = (todaySd[1] === m && todaySd[2] === y);

    var firstJd = A.jdFromDate(1, m, y);
    var nextM = m === 12 ? 1 : m + 1;
    var nextY = m === 12 ? y + 1 : y;
    var daysInMonth = A.jdFromDate(1, nextM, nextY) - firstJd;

    // Thứ 2 = 0 ... Chủ nhật = 6
    var firstWd = (firstJd + 1) % 7;
    var offset = (firstWd + 6) % 7;

    var cells = [];
    for (var i = 0; i < offset; i++) {
      cells.push('<div class="cal-empty" aria-hidden="true"></div>');
    }

    for (var d = 1; d <= daysInMonth; d++) {
      var jd = firstJd + d - 1;
      var L = A.solar2lunar(d, m, y, tz);
      var wd = (jd + 1) % 7;
      var lunarShort = L.day === 1
        ? "1/" + L.month + (L.leap ? "N" : "")
        : String(L.day);
      var isSpecial = (L.day === 1 || L.day === 15);
      var cls = "cal-cell" +
        (jd === state.todayJd ? " is-today" : "") +
        (jd === state.selectedJd ? " is-selected" : "") +
        (wd === 0 ? " is-sunday" : "") +
        (isSpecial ? " is-lunar-special" : "");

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

    var html = list.map(function (p) {
      var kind = p.full ? "🌕 Trăng tròn (Vọng)" : "🌑 Trăng mới (Sóc)";
      var solarStr = p.date[0] + "/" + p.date[1] + "/" + p.date[2];
      var lunarStr = A.lunarLabel(p.L, false);
      return (
        '<li class="simple-item">' +
          "<strong>" + kind + "</strong> · " + esc(p.time) + " ngày " + esc(solarStr) +
          "<br><span class=\"diff-sub\">Âm lịch: " + esc(lunarStr) + "</span>" +
        "</li>"
      );
    }).join("");

    document.getElementById("phases-list").innerHTML = html;
  }

  /* ===================== 4. Hiển thị màn Nơi xem ===================== */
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

    // Đồng bộ radio mode
    var radios = document.querySelectorAll('input[name="zone-mode"]');
    for (var i = 0; i < radios.length; i++) {
      radios[i].checked = radios[i].value === state.zoneMode;
    }

    document.getElementById("preset-picker-box").hidden = state.zoneMode !== "preset";
    document.getElementById("iana-picker-box").hidden = state.zoneMode !== "iana";
    document.getElementById("select-preset").value = String(state.presetIdx);

    // Kinh độ & giờ Mặt Trời thật
    var lonInput = document.getElementById("input-lon");
    if (document.activeElement !== lonInput) {
      lonInput.value = state.customLon !== null ? String(state.customLon) : "";
    }
    lonInput.placeholder = "Tự động: " + lonInfo.lon;
    document.getElementById("lon-effective-note").textContent =
      "Đang dùng kinh độ: " + formatLon(lonInfo.lon) + " (" + lonInfo.source + ").";
    document.getElementById("toggle-solar").checked = state.solar;

    // So sánh ngày âm với Việt Nam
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

    // Các mùng 1 sắp tới bị lệch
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

    if (filtered.indexOf(state.ianaZone) >= 0) {
      sel.value = state.ianaZone;
    }
  }

  /* ===================== 5. Điều hướng & đồng bộ thời gian ===================== */
  function setTab(tabName) {
    state.tab = tabName;
    var views = ["lich", "loihay", "noixem", "caidat"];
    views.forEach(function (v) {
      var el = document.getElementById("view-" + v);
      if (el) el.hidden = (v !== tabName);
    });

    var btns = document.querySelectorAll(".tab-btn");
    for (var i = 0; i < btns.length; i++) {
      var active = btns[i].getAttribute("data-tab") === tabName;
      btns[i].classList.toggle("active", active);
      if (active) btns[i].setAttribute("aria-current", "page");
      else btns[i].removeAttribute("aria-current");
    }

    if (tabName === "noixem") renderNoiXem();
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
    renderNoiXem();
  }

  function refreshClockAndZone(forceToday) {
    var prevDeviceZone = state.deviceZone;
    var prevTodayJd = state.todayJd;
    var wasOnToday = (state.selectedJd === prevTodayJd);

    state.deviceZone = getDeviceZone();
    var activeZone = getActiveZone();
    state.todayJd = A.todayJd(activeZone);

    if (forceToday || !state.selectedJd || (wasOnToday && state.todayJd !== prevTodayJd)) {
      state.selectedJd = state.todayJd;
      var sd = A.jdToDate(state.selectedJd);
      state.viewYear = sd[2];
      state.viewMonth = sd[1];
      renderAll();
      return;
    }

    // Nếu máy đổi múi giờ khi đang chọn "Theo điện thoại" hoặc đổi ngày mới
    if ((state.zoneMode === "auto" && state.deviceZone !== prevDeviceZone) || state.todayJd !== prevTodayJd) {
      renderAll();
    } else if (state.selectedJd === state.todayJd) {
      // Cập nhật khung giờ hiện tại và tuổi trăng theo thời điểm thực
      renderHeroAndDetails();
    }
  }

  function handleZoneChanged() {
    savePlacePrefs();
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

  function setupEvents() {
    // Thanh tab dưới cùng
    var tabBtns = document.querySelectorAll(".tab-btn");
    for (var i = 0; i < tabBtns.length; i++) {
      tabBtns[i].addEventListener("click", function () {
        setTab(this.getAttribute("data-tab"));
      });
    }

    // Nút Hôm nay, Ngày mai, Chọn ngày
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

    // Nút Địa Lý Lạc Việt
    document.getElementById("btn-lacviet").addEventListener("click", function () {
      if (isNative()) {
        window.open(LACVIET_URL, "_system");
      } else {
        window.open(LACVIET_URL, "_blank", "noopener,noreferrer");
      }
    });

    // Điều hướng lịch tháng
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

    // Màn Nơi xem: chọn chế độ múi giờ
    var radios = document.querySelectorAll('input[name="zone-mode"]');
    for (var r = 0; r < radios.length; r++) {
      radios[r].addEventListener("change", function () {
        if (!this.checked) return;
        state.zoneMode = this.value;
        if (state.zoneMode === "iana" && !state.ianaZone) {
          state.ianaZone = state.deviceZone;
        }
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

    // Kinh độ & giờ Mặt Trời thật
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
      savePlacePrefs();
      renderAll();
    });

    document.getElementById("btn-lon-auto").addEventListener("click", function () {
      state.customLon = null;
      document.getElementById("input-lon").value = "";
      savePlacePrefs();
      renderAll();
    });

    document.getElementById("toggle-solar").addEventListener("change", function () {
      state.solar = this.checked;
      savePlacePrefs();
      renderAll();
    });

    // Bấm vào mùng 1 lệch để xem ngày đó trên màn Lịch
    document.getElementById("diffs-list").addEventListener("click", function (e) {
      var btn = e.target.closest(".diff-btn");
      if (!btn) return;
      var jd = parseInt(btn.getAttribute("data-jump-jd"), 10);
      if (isFinite(jd)) {
        selectDay(jd, true);
        setTab("lich");
      }
    });

    // Kiểm tra qua nửa đêm & đổi múi giờ mỗi phút và khi quay lại app
    setInterval(function () { refreshClockAndZone(false); }, 60000);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) refreshClockAndZone(false);
    });
    window.addEventListener("focus", function () { refreshClockAndZone(false); });

    // Sự kiện Android: quay lại app & nút Back
    var cap = window.Capacitor;
    if (isNative() && cap.Plugins && cap.Plugins.App) {
      cap.Plugins.App.addListener("appStateChange", function (s) {
        if (s && s.isActive) refreshClockAndZone(false);
      });

      cap.Plugins.App.addListener("backButton", function () {
        if (state.tab !== "lich") {
          setTab("lich");
        } else {
          cap.Plugins.App.exitApp();
        }
      });
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    if (!A) {
      document.getElementById("hero-lunar").textContent = "Lỗi: không tải được lunar-core.js.";
      return;
    }
    state.deviceZone = getDeviceZone();
    state.ianaZone = state.deviceZone;
    state.allZones = loadAllIanaZones();
    loadPlacePrefs();
    populatePresetSelect();
    populateIanaSelect("");
    setupNetwork();
    setupEvents();
    refreshClockAndZone(true);
  });
})();
