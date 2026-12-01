(function (root) {
  "use strict";

  var CHANNEL_MORNING = "morning_greeting";
  var CHANNEL_REMIND = "lunar_reminders";
  var MORNING_DAYS = 14;
  var REMIND_DAYS = 60;
  var MAX_PENDING = 100;
  var SAME_DAY_HOUR = 7;
  var SAME_DAY_MIN = 0;

  var channelsReady = false;
  var listenerAttached = false;
  var scheduleQueue = Promise.resolve();

  function isNative() {
    var cap = root.Capacitor;
    return !!(cap && cap.isNativePlatform && cap.isNativePlatform());
  }

  function getPlugin() {
    var cap = root.Capacitor;
    return cap && cap.Plugins ? cap.Plugins.LocalNotifications : null;
  }

  function parseTime(str, defH, defM) {
    var m = /^(\d{2}):(\d{2})$/.exec(String(str || ""));
    if (!m) return { h: defH, m: defM };
    var hh = parseInt(m[1], 10);
    var mm = parseInt(m[2], 10);
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return { h: defH, m: defM };
    return { h: hh, m: mm };
  }

  function localDateTimeToDate(sd, hh, mm, zone) {
    var A = root.AmLich;
    var guess = Date.UTC(sd[2], sd[1] - 1, sd[0], hh, mm, 0, 0);
    var off1 = A.offsetHours(zone, guess);
    var utc = guess - off1 * 3600000;
    var off2 = A.offsetHours(zone, utc);
    if (off2 !== off1) utc = guess - off2 * 3600000;
    return new Date(utc);
  }

  /* ===================== 1. Khớp ngày giỗ gia đình & ngày lễ / ngày vía / hội chùa ===================== */
  function getEventsOnDay(jd, zone, events) {
    var A = root.AmLich;
    if (!A || !Array.isArray(events) || !events.length) return [];

    var info = A.dayInfo(jd, zone);
    var L = info.L;
    // Ngày giỗ tính theo tháng chính, không lặp lại vào tháng nhuận
    if (L.leap) return [];

    var isShortMonth29 = null;
    var matches = [];

    for (var i = 0; i < events.length; i++) {
      var ev = events[i];
      if (!ev || ev.month !== L.month) continue;

      if (ev.day === L.day) {
        matches.push({ event: ev, shortMonthAdjusted: false });
      } else if (ev.day === 30 && L.day === 29) {
        if (isShortMonth29 === null) {
          var nextInfo = A.dayInfo(jd + 1, zone);
          isShortMonth29 = !!(nextInfo && nextInfo.L && nextInfo.L.day === 1);
        }
        if (isShortMonth29) {
          matches.push({ event: ev, shortMonthAdjusted: true });
        }
      }
    }
    return matches;
  }

  function formatEventLabel(match, info, includeSolar) {
    var A = root.AmLich;
    var ev = match.event;
    var lunarText = ev.day + "/" + A.lunarMonthName(ev.month) + " âm";
    if (match.shortMonthAdjusted) lunarText += ", tháng thiếu";
    var out = ev.title + " (" + lunarText;
    if (includeSolar && info) {
      out += " · " + info.thu + " " + info.sd[0] + "/" + info.sd[1];
    }
    out += ")";
    return out;
  }

  function formatFestivalLabel(item, info, includeSolar) {
    var out = item.title;
    var parts = [];
    if (item.shortMonthAdjusted) parts.push("tháng thiếu");
    if (includeSolar && info) parts.push(info.thu + " " + info.sd[0] + "/" + info.sd[1]);
    if (parts.length) out += " (" + parts.join(" · ") + ")";
    return out;
  }

  function collectFestivalItems(jd, zone, remindCfg, includeSilent) {
    var F = root.AmLichFestivals;
    if (!F || !remindCfg) return [];

    var sp = F.getSpecialDaysOnJd(jd, zone);
    var out = [];
    var seen = {};

    function pushList(list, enabled) {
      if (!enabled || !Array.isArray(list)) return;
      for (var i = 0; i < list.length; i++) {
        var it = list[i];
        if (!includeSilent && it.silent) continue;
        if (seen[it.title]) continue;
        seen[it.title] = true;
        out.push(it);
      }
    }

    pushList(sp.buddhist, remindCfg.buddhist !== false);
    pushList(sp.holidays, remindCfg.holidays !== false);
    pushList(sp.temples, remindCfg.temples !== false);
    return out;
  }
  function getTietKhiRemind(jd, zone, remindCfg) {
  var TK = root.AmLichTietKhi;
  if (!TK || !remindCfg) return null;
  var mode = remindCfg.tietkhi || "major";
  if (mode === "off") return null;
  var term = TK.getTermOnJd(jd, zone);
  if (!term) return null;
  if (mode === "major" && !term.major) return null;
  return term;
}
  function describeStandardDay(info, remindCfg, includeSolar) {
    var A = root.AmLich;
    if (!remindCfg) return null;

    var isMung1 = !!remindCfg.mung1 && info.L.day === 1;
    var isRam = !!remindCfg.ram && info.L.day === 15;
    var isChay =
      (remindCfg.chay === "luc" && info.lucTrai) ||
      (remindCfg.chay === "thap" && info.thapTrai);

    if (!isMung1 && !isRam && !isChay) return null;

    var mLabel = A.lunarMonthName(info.L.month) + (info.L.leap ? " nhuận" : "");
    var base = "";
    if (isMung1) {
      base = "Mùng 1 tháng " + mLabel + (isChay ? " (ngày chay)" : "");
    } else if (isRam) {
      base = "Rằm tháng " + mLabel + (isChay ? " (ngày chay)" : "");
    } else {
      base = "ngày chay (" + A.lunarLabel(info.L, false) + ")";
    }

    if (includeSolar) {
      base += " (" + info.thu + " " + info.sd[0] + "/" + info.sd[1] + ")";
    }
    return base;
  }

  /* ===================== 2. Tạo dòng hiển thị CHÍNH NGÀY & NHẮC TRƯỚC ===================== */
  function buildTodayHighlights(jd, zone, remindCfg, events, includeSilent) {
    var A = root.AmLich;
    if (!A || !remindCfg) return null;

    var info = A.dayInfo(jd, zone);
    var lines = [];
    var i;

    if (remindCfg.events !== false && Array.isArray(events) && events.length) {
      var evMatches = getEventsOnDay(jd, zone, events);
      for (i = 0; i < evMatches.length; i++) {
        var line = "Hôm nay là " + formatEventLabel(evMatches[i], info, false);
        if (evMatches[i].event.note) line += " — " + evMatches[i].event.note;
        lines.push(line);
      }
    }

    var festItems = collectFestivalItems(jd, zone, remindCfg, includeSilent !== false);
    for (i = 0; i < festItems.length; i++) {
      lines.push("Hôm nay là " + formatFestivalLabel(festItems[i], info, false));
    }
    var tkToday = getTietKhiRemind(jd, zone, remindCfg);
    if (tkToday && !(tkToday.id === 6 && remindCfg.holidays !== false)) {
      lines.push("Hôm nay giao tiết " + tkToday.name + " lúc " + tkToday.timeText);
    }
    var stdDesc = describeStandardDay(info, remindCfg, false);
    if (stdDesc) {
      lines.push("Hôm nay là " + stdDesc);
    }

    if (!lines.length) return null;
    return { lines: lines, jd: jd };
  }

  // Nhắc TRƯỚC trên ngày triggerJd:
  // - Giỗ chạp / sự kiện gia đình: trước 7 ngày, 3 ngày sau (còn 4 ngày), và trước 1 ngày
  // - Ngày lễ VN, Ngày vía Phật Bồ Tát, Hội chùa lớn: trước 2 ngày
  // - Mùng 1 / Rằm / Ngày chay: trước 2 ngày và trước 1 ngày
  function buildAdvanceReminders(triggerJd, zone, remindCfg, events) {
    var A = root.AmLich;
    if (!A || !remindCfg) return null;

    var lines = [];
    var firstTargetJd = null;
    var eventsOn = remindCfg.events !== false && Array.isArray(events) && events.length > 0;
    var stdOn = !!(remindCfg.mung1 || remindCfg.ram || (remindCfg.chay && remindCfg.chay !== "off"));
    var festOn = !!(root.AmLichFestivals && (remindCfg.holidays !== false || remindCfg.buddhist !== false || remindCfg.temples !== false));
    var tkOn = !!(root.AmLichTietKhi && (remindCfg.tietkhi || "major") !== "off");
    if (!eventsOn && !stdOn && !festOn && !tkOn) return null;

    var offsets = [1, 2, 4, 7];
    for (var o = 0; o < offsets.length; o++) {
      var diff = offsets[o];
      var targetJd = triggerJd + diff;
      var info = A.dayInfo(targetJd, zone);
      var prefix = diff === 1 ? "Ngày mai là " : "Còn " + diff + " ngày nữa là ";
      var i;

      if (eventsOn && (diff === 1 || diff === 4 || diff === 7)) {
        var evMatches = getEventsOnDay(targetJd, zone, events);
        for (i = 0; i < evMatches.length; i++) {
          lines.push(prefix + formatEventLabel(evMatches[i], info, true));
          if (firstTargetJd === null) firstTargetJd = targetJd;
        }
      }

      if (festOn && diff === 2) {
        var festItems = collectFestivalItems(targetJd, zone, remindCfg, false);
        for (i = 0; i < festItems.length; i++) {
          lines.push(prefix + formatFestivalLabel(festItems[i], info, true));
          if (firstTargetJd === null) firstTargetJd = targetJd;
        }
      }
      if (tkOn && diff === 1) {
        var tkNext = getTietKhiRemind(targetJd, zone, remindCfg);
        if (tkNext) {
          lines.push("Ngày mai giao tiết " + tkNext.name + " lúc " + tkNext.timeText + " (" + info.thu + " " + info.sd[0] + "/" + info.sd[1] + ")");
        if (firstTargetJd === null) firstTargetJd = targetJd;
        }
      }
      if (stdOn && (diff === 1 || diff === 2)) {
        var stdDesc = describeStandardDay(info, remindCfg, true);
        if (stdDesc) {
          lines.push(prefix + stdDesc);
          if (firstTargetJd === null) firstTargetJd = targetJd;
        }
      }
    }

    if (!lines.length) return null;
    return { lines: lines, firstTargetJd: firstTargetJd };
  }

  function buildBannerForDay(jd, zone, remindCfg, events) {
    var todayRes = buildTodayHighlights(jd, zone, remindCfg, events, true);
    var advRes = buildAdvanceReminders(jd, zone, remindCfg, events);
    return {
      todayLines: todayRes ? todayRes.lines : [],
      upcomingLines: advRes ? advRes.lines : []
    };
  }

  function getUpcomingEvents(fromJd, days, zone, events) {
    var A = root.AmLich;
    if (!A || !Array.isArray(events) || !events.length) return [];
    var out = [];
    for (var d = 0; d <= days; d++) {
      var jd = fromJd + d;
      var matches = getEventsOnDay(jd, zone, events);
      if (!matches.length) continue;
      var info = A.dayInfo(jd, zone);
      for (var i = 0; i < matches.length; i++) {
        out.push({
          jd: jd,
          daysLeft: d,
          event: matches[i].event,
          shortMonthAdjusted: matches[i].shortMonthAdjusted,
          info: info
        });
      }
    }
    return out;
  }

  /* ===================== 3. Kênh & Quyền thông báo Android ===================== */
  function ensureChannels() {
    var LN = getPlugin();
    if (!isNative() || !LN || channelsReady) return Promise.resolve();
    if (typeof LN.createChannel !== "function") {
      channelsReady = true;
      return Promise.resolve();
    }

    return Promise.all([
      LN.createChannel({
        id: CHANNEL_MORNING,
        name: "Lời chào buổi sáng",
        description: "Lời chào và câu nói mỗi sáng, không chuông, không rung",
        importance: 2,
        visibility: 1,
        vibration: false
      }),
      LN.createChannel({
        id: CHANNEL_REMIND,
        name: "Nhắc ngày giỗ, ngày lễ, ngày vía, rằm",
        description: "Nhắc trước và báo chính ngày giỗ chạp, lễ Việt Nam, ngày vía Phật Bồ Tát, hội chùa, rằm, mùng 1",
        importance: 3,
        visibility: 1,
        vibration: true
      })
    ])
      .then(function () { channelsReady = true; })
      .catch(function () {});
  }

  function checkPermission() {
    var LN = getPlugin();
    if (!isNative() || !LN) return Promise.resolve("unsupported");
    return LN.checkPermissions()
      .then(function (res) { return res && res.display ? res.display : "prompt"; })
      .catch(function () { return "denied"; });
  }

  function requestPermission() {
    var LN = getPlugin();
    if (!isNative() || !LN) return Promise.resolve("unsupported");
    return LN.requestPermissions()
      .then(function (res) { return res && res.display ? res.display : "denied"; })
      .catch(function () { return "denied"; });
  }

  function init(onAction) {
    var LN = getPlugin();
    if (!isNative() || !LN || listenerAttached) return;
    listenerAttached = true;

    LN.addListener("localNotificationActionPerformed", function (event) {
      var extra = event && event.notification && event.notification.extra
        ? event.notification.extra
        : { screen: "loichao" };
      if (typeof onAction === "function") onAction(extra);
    });
  }

  /* ===================== 4. Lập lịch thông báo ===================== */
  function buildScheduledList(opts) {
    var A = root.AmLich;
    var zone = opts.zone;
    var settings = opts.userData.settings;
    var events = opts.userData.events || [];
    var pool = opts.pool || [];
    var remindCfg = settings.remind || {};

    var nowMs = Date.now();
    var todayJd = A.todayJd(zone, nowMs);
    var notifications = [];

    // 1. Lời chào buổi sáng (14 ngày, kèm dòng tóm tắt nếu đúng chính ngày có sự kiện/lễ/vía/rằm)
    if (settings.morning && settings.morning.on) {
      var mTime = parseTime(settings.morning.time, 4, 30);
      for (var d = 0; d < MORNING_DAYS; d++) {
        var jd = todayJd + d;
        var info = A.dayInfo(jd, zone);
        var at = localDateTimeToDate(info.sd, mTime.h, mTime.m, zone);
        if (at.getTime() <= nowMs + 5000) continue;

        var title =
          A.greeting(mTime.h) + " · " +
          A.lunarLabel(info.L, false) + " · Ngày " +
          info.dayCanChi;

        var quote = A.quoteOfDay(pool, jd, 0);
        var bodyParts = [];
        var todayHi = buildTodayHighlights(jd, zone, remindCfg, events, true);
        if (todayHi && todayHi.lines.length) {
          bodyParts.push("🔔 " + todayHi.lines.join(" · "));
        }
        if (quote) {
          bodyParts.push(quote.author ? quote.text + "\n— " + quote.author : quote.text);
        } else if (!bodyParts.length) {
          bodyParts.push("Chúc bạn một ngày bình an.");
        }

        var fullBody = bodyParts.join("\n");
        notifications.push({
          id: 1000 + d,
          channelId: CHANNEL_MORNING,
          title: title,
          body: fullBody,
          largeBody: fullBody,
          schedule: { at: at, allowWhileIdle: true },
          extra: { screen: "loichao", jd: jd }
        });
      }
    }

    // 2. Nhắc CHÍNH NGÀY (07:00 sáng) & Nhắc TRƯỚC (giờ remind.time buổi tối) trong 60 ngày tới
    var rTime = parseTime(remindCfg.time, 20, 0);
    for (var r = 0; r <= REMIND_DAYS; r++) {
      var curJd = todayJd + r;
      var curSd = A.jdToDate(curJd);

      // 2a. Báo chính ngày đó lúc 07:00 sáng (bỏ qua các ngày silent ở giữa tuần lễ Vesak)
      var sameDay = buildTodayHighlights(curJd, zone, remindCfg, events, false);
      if (sameDay && sameDay.lines.length) {
        var sAt = localDateTimeToDate(curSd, SAME_DAY_HOUR, SAME_DAY_MIN, zone);
        if (sAt.getTime() > nowMs + 5000) {
          var sBody = sameDay.lines.join("\n");
          notifications.push({
            id: 3000 + r,
            channelId: CHANNEL_REMIND,
            title: "Ngày quan trọng hôm nay",
            body: sBody,
            largeBody: sBody,
            schedule: { at: sAt, allowWhileIdle: true },
            extra: { screen: "lich", jd: curJd }
          });
        }
      }

      // 2b. Nhắc trước vào buổi tối
      var adv = buildAdvanceReminders(curJd, zone, remindCfg, events);
      if (adv && adv.lines.length) {
        var rAt = localDateTimeToDate(curSd, rTime.h, rTime.m, zone);
        if (rAt.getTime() > nowMs + 5000) {
          var rBody = adv.lines.join("\n");
          notifications.push({
            id: 2000 + r,
            channelId: CHANNEL_REMIND,
            title: "Nhắc ngày sắp tới",
            body: rBody,
            largeBody: rBody,
            schedule: { at: rAt, allowWhileIdle: true },
            extra: { screen: "lich", jd: adv.firstTargetJd }
          });
        }
      }
    }

    notifications.sort(function (a, b) {
      return a.schedule.at.getTime() - b.schedule.at.getTime();
    });

    return notifications.slice(0, MAX_PENDING);
  }

  function rescheduleNow(opts) {
    var LN = getPlugin();
    if (!isNative() || !LN) {
      return Promise.resolve({ permission: "unsupported", scheduled: 0 });
    }

    return ensureChannels()
      .then(function () { return checkPermission(); })
      .then(function (perm) {
        return LN.getPending()
          .then(function (res) {
            var list = res && Array.isArray(res.notifications) ? res.notifications : [];
            if (!list.length) return;
            return LN.cancel({
              notifications: list.map(function (n) { return { id: n.id }; })
            });
          })
          .catch(function () {})
          .then(function () {
            if (perm !== "granted") {
              return { permission: perm, scheduled: 0 };
            }
            var toSchedule = buildScheduledList(opts);
            if (!toSchedule.length) {
              return { permission: perm, scheduled: 0 };
            }
            return LN.schedule({ notifications: toSchedule })
              .then(function () {
                return { permission: perm, scheduled: toSchedule.length };
              })
              .catch(function () {
                return { permission: perm, scheduled: 0 };
              });
          });
      });
  }

  function rescheduleAll(opts) {
    scheduleQueue = scheduleQueue
      .catch(function () {})
      .then(function () { return rescheduleNow(opts); });
    return scheduleQueue;
  }

  root.AmLichNotify = {
    init: init,
    checkPermission: checkPermission,
    requestPermission: requestPermission,
    rescheduleAll: rescheduleAll,
    buildScheduledList: buildScheduledList,
    getEventsOnDay: getEventsOnDay,
    getUpcomingEvents: getUpcomingEvents,
    buildTodayHighlights: buildTodayHighlights,
    buildAdvanceReminders: buildAdvanceReminders,
    buildBannerForDay: buildBannerForDay,
    buildReminderForTriggerDay: buildAdvanceReminders
  };
})(window);
