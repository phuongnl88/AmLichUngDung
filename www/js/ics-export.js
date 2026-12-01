(function (root) {
  "use strict";

  var DEFAULT_YEARS = 5;

  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function escapeIcsText(str) {
    return String(str || "")
      .replace(/\\/g, "\\\\")
      .replace(/\r\n|\r|\n/g, "\\n")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,");
  }

  // Ngat dong toi da 70 ky tu theo chuan RFC 5545
  function foldLine(line) {
    var str = String(line || "");
    if (str.length <= 70) return str;
    var parts = [];
    parts.push(str.slice(0, 70));
    var idx = 70;
    while (idx < str.length) {
      parts.push(" " + str.slice(idx, idx + 69));
      idx += 69;
    }
    return parts.join("\r\n");
  }

  function formatLocalStamp(sd, hh, mm, ss) {
    return (
      String(sd[2]) +
      pad2(sd[1]) +
      pad2(sd[0]) +
      "T" +
      pad2(hh) +
      pad2(mm) +
      pad2(ss || 0)
    );
  }

  function formatUtcNow() {
    var d = new Date();
    return (
      String(d.getUTCFullYear()) +
      pad2(d.getUTCMonth() + 1) +
      pad2(d.getUTCDate()) +
      "T" +
      pad2(d.getUTCHours()) +
      pad2(d.getUTCMinutes()) +
      pad2(d.getUTCSeconds()) +
      "Z"
    );
  }

  function buildAlarmBlock(trigger, desc) {
    return [
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      foldLine("DESCRIPTION:" + escapeIcsText(desc)),
      "TRIGGER:" + trigger,
      "END:VALARM"
    ];
  }

  function buildEventsIcs(events, zone, yearsCount) {
    var A = root.AmLich;
    var N = root.AmLichNotify;
    if (!A || !N || !Array.isArray(events) || !events.length) {
      return { ics: "", count: 0 };
    }

    var years = yearsCount && yearsCount > 0 ? yearsCount : DEFAULT_YEARS;
    var todayJd = A.todayJd(zone, Date.now());
    var totalDays = Math.round(years * 365.25) + 5;
    var dtStamp = formatUtcNow();

    var lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Am Lich Ung Dung//Lich Gio Gia Dinh//VI",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      foldLine("X-WR-CALNAME:" + escapeIcsText("Ngày giỗ gia đình (Âm lịch)")),
      foldLine("X-WR-TIMEZONE:" + escapeIcsText(zone || "Asia/Ho_Chi_Minh"))
    ];

    var eventCount = 0;

    for (var d = 0; d <= totalDays; d++) {
      var jd = todayJd + d;
      var matches = N.getEventsOnDay(jd, zone, events);
      if (!matches.length) continue;

      var info = A.dayInfo(jd, zone);
      var sd = info.sd;
      var dtStart = formatLocalStamp(sd, 7, 0, 0);
      var dtEnd = formatLocalStamp(sd, 8, 0, 0);

      for (var i = 0; i < matches.length; i++) {
        var m = matches[i];
        var ev = m.event;
        var lunarText = ev.day + "/" + A.lunarMonthName(ev.month) + " âm";
        if (m.shortMonthAdjusted) lunarText += ", tháng thiếu";

        var summary = "Giỗ: " + ev.title + " (" + lunarText + ")";
        var descParts = [
          "Ngày âm lịch: " + lunarText + " năm " + info.yearCanChi,
          "Nhắc tự động: trước 7 ngày, 4 ngày, 1 ngày (20:00) và chính ngày (07:00)."
        ];
        if (ev.note) {
          descParts.unshift("Ghi chú: " + ev.note);
        }
        var desc = descParts.join("\n");
        var uid =
          "amlich-gio-" +
          String(ev.id || i) +
          "-" +
          sd[2] +
          pad2(sd[1]) +
          pad2(sd[0]) +
          "@amlichungdung.local";

        lines.push("BEGIN:VEVENT");
        lines.push(foldLine("UID:" + uid));
        lines.push("DTSTAMP:" + dtStamp);
        lines.push("DTSTART:" + dtStart);
        lines.push("DTEND:" + dtEnd);
        lines.push(foldLine("SUMMARY:" + escapeIcsText(summary)));
        lines.push(foldLine("DESCRIPTION:" + escapeIcsText(desc)));
        lines.push("STATUS:CONFIRMED");
        lines.push("TRANSP:TRANSPARENT");

        // 4 moc chuong nhac: T-7 (20:00), T-4 (20:00), T-1 (20:00), T-0 (07:00)
        lines = lines.concat(
          buildAlarmBlock("-P6DT11H", "Còn 7 ngày nữa là " + summary),
          buildAlarmBlock("-P3DT11H", "Còn 4 ngày nữa là " + summary),
          buildAlarmBlock("-PT11H", "Ngày mai là " + summary),
          buildAlarmBlock("PT0S", "Hôm nay là " + summary)
        );

        lines.push("END:VEVENT");
        eventCount++;
      }
    }

    lines.push("END:VCALENDAR");
    return { ics: lines.join("\r\n") + "\r\n", count: eventCount };
  }

  function triggerBlobDownload(icsText, filename) {
    var blob = new Blob([icsText], { type: "text/calendar;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1500);
  }

  function exportEventsIcs(opts) {
    var options = opts || {};
    var events = Array.isArray(options.events) ? options.events : [];
    var zone = options.zone || "Asia/Ho_Chi_Minh";
    var years = options.years || DEFAULT_YEARS;
    var mode = options.mode || "download";
    var filename = "lich-gio-gia-dinh-" + years + "-nam.ics";

    if (!events.length) {
      return Promise.resolve({
        ok: false,
        reason: "empty",
        message: "Chưa có ngày giỗ nào trong danh sách. Bạn hãy thêm ít nhất 1 ngày giỗ trước nhé."
      });
    }

    var built = buildEventsIcs(events, zone, years);
    if (!built.count || !built.ics) {
      return Promise.resolve({
        ok: false,
        reason: "none",
        message: "Không tạo được sự kiện nào từ danh sách hiện tại."
      });
    }

    if (mode === "share" && typeof navigator !== "undefined" && typeof File !== "undefined" && navigator.share && navigator.canShare) {
      try {
        var fileObj = new File([built.ics], filename, { type: "text/calendar" });
        if (navigator.canShare({ files: [fileObj] })) {
          return navigator
            .share({
              files: [fileObj],
              title: "Lịch giỗ gia đình (" + years + " năm)",
              text: "Mở file .ics này để thêm toàn bộ ngày giỗ và chuông nhắc tự động vào Lịch điện thoại."
            })
            .then(function () {
              return {
                ok: true,
                count: built.count,
                years: years,
                message: "Đã mở bảng chia sẻ file lịch giỗ (" + built.count + " mốc trong " + years + " năm)."
              };
            })
            .catch(function (err) {
              if (err && err.name === "AbortError") {
                return { ok: false, reason: "abort", message: "" };
              }
              triggerBlobDownload(built.ics, filename);
              return {
                ok: true,
                count: built.count,
                years: years,
                message: "Đã tải file " + filename + " (" + built.count + " mốc trong " + years + " năm)."
              };
            });
        }
      } catch (e) {}
    }

    var cap = root.Capacitor;
    if (cap && cap.isNativePlatform && cap.isNativePlatform() && cap.Plugins && cap.Plugins.Filesystem && cap.Plugins.Share) {
      var FS = cap.Plugins.Filesystem;
      var Share = cap.Plugins.Share;
      return FS.writeFile({
        path: filename,
        data: built.ics,
        directory: "CACHE",
        encoding: "utf8"
      })
        .then(function (res) {
          return Share.share({
            title: "Lịch giỗ gia đình (" + years + " năm)",
            text: "Chọn Lịch (Calendar) để lưu toàn bộ ngày giỗ và chuông báo, hoặc gửi vào nhóm gia đình.",
            url: res.uri,
            dialogTitle: "Mở bằng Lịch hoặc chia sẻ file .ics"
          });
        })
        .then(function () {
          return {
            ok: true,
            count: built.count,
            years: years,
            message: "Đã xuất " + built.count + " mốc ngày giỗ (" + years + " năm) ra file .ics."
          };
        })
        .catch(function () {
          triggerBlobDownload(built.ics, filename);
          return {
            ok: true,
            count: built.count,
            years: years,
            message: "Đã tạo file " + filename + " (" + built.count + " mốc trong " + years + " năm)."
          };
        });
    }

    triggerBlobDownload(built.ics, filename);
    return Promise.resolve({
      ok: true,
      count: built.count,
      years: years,
      message:
        "Đã xuất " +
        built.count +
        " mốc ngày giỗ cho " +
        years +
        " năm tới. Bạn mở file vừa tải về để thêm vào Lịch điện thoại nhé!"
    });
  }

  root.AmLichIcs = {
    buildEventsIcs: buildEventsIcs,
    exportEventsIcs: exportEventsIcs
  };
})(window);
