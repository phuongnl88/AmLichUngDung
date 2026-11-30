(function (root) {
  "use strict";

  var CHANNEL_MORNING = "morning_greeting";
  var CHANNEL_REMIND = "lunar_reminders";
  var MORNING_DAYS = 14;
  var REMIND_DAYS = 60;
  var MAX_PENDING = 100;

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

  // Đổi ngày [d, m, y] và giờ HH:MM theo múi giờ zone sang đối tượng Date (đúng cả ngày chuyển DST)
  function localDateTimeToDate(sd, hh, mm, zone) {
    var A = root.AmLich;
    var guess = Date.UTC(sd[2], sd[1] - 1, sd[0], hh, mm, 0, 0);
    var off1 = A.offsetHours(zone, guess);
    var utc = guess - off1 * 3600000;
    var off2 = A.offsetHours(zone, utc);
    if (off2 !== off1) utc = guess - off2 * 3600000;
    return new Date(utc);
  }

  function describeTargetDay(info, remindCfg) {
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

    return base + " (" + info.thu + " " + info.sd[0] + "/" + info.sd[1] + ")";
  }

  // Tạo nội dung nhắc trên ngày triggerJd (gộp chung nếu ngày mai và 2 ngày nữa cùng là ngày đáng nhớ)
  function buildReminderForTriggerDay(triggerJd, zone, remindCfg) {
    var A = root.AmLich;
    if (!A || !remindCfg) return null;
    if (!remindCfg.mung1 && !remindCfg.ram && remindCfg.chay === "off") return null;

    var lines = [];
    var firstTargetJd = null;

    var info1 = A.dayInfo(triggerJd + 1, zone);
    var desc1 = describeTargetDay(info1, remindCfg);
    if (desc1) {
      lines.push("Ngày mai là " + desc1);
      firstTargetJd = triggerJd + 1;
    }

    var info2 = A.dayInfo(triggerJd + 2, zone);
    var desc2 = describeTargetDay(info2, remindCfg);
    if (desc2) {
      lines.push("Còn 2 ngày nữa là " + desc2);
      if (firstTargetJd === null) firstTargetJd = triggerJd + 2;
    }

    if (!lines.length) return null;
    return {
      lines: lines,
      firstTargetJd: firstTargetJd
    };
  }

  function ensureChannels() {
    var LN = getPlugin();
    if (!isNative() || !LN || channelsReady) return Promise.resolve();
    if (typeof LN.createChannel !== "function") {
      channelsReady = true;
      return Promise.resolve();
    }

    return Promise.all([
      // Kênh lời chào buổi sáng: không chuông, không rung, hiện trên màn hình khóa
      LN.createChannel({
        id: CHANNEL_MORNING,
        name: "Lời chào buổi sáng",
        description: "Lời chào và câu nói mỗi sáng, không chuông, không rung",
        importance: 2,
        visibility: 1,
        vibration: false
      }),
      // Kênh nhắc ngày rằm, mùng 1, ngày chay: có chuông
      LN.createChannel({
        id: CHANNEL_REMIND,
        name: "Nhắc ngày rằm, mùng 1",
        description: "Nhắc trước mùng 1, ngày rằm và ngày chay",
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
      .then(function (res) {
        return res && res.display ? res.display : "prompt";
      })
      .catch(function () {
        return "denied";
      });
  }

  function requestPermission() {
    var LN = getPlugin();
    if (!isNative() || !LN) return Promise.resolve("unsupported");
    return LN.requestPermissions()
      .then(function (res) {
        return res && res.display ? res.display : "denied";
      })
      .catch(function () {
        return "denied";
      });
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

  function buildScheduledList(opts) {
    var A = root.AmLich;
    var zone = opts.zone;
    var settings = opts.userData.settings;
    var pool = opts.pool || [];
    var getWeatherLine = typeof opts.getWeatherLine === "function" ? opts.getWeatherLine : null;

    var nowMs = Date.now();
    var todayJd = A.todayJd(zone, nowMs);
    var notifications = [];

    // 1. Lời chào buổi sáng: lên lịch sẵn 14 ngày tới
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
        if (quote) {
          bodyParts.push(quote.author ? quote.text + "\n— " + quote.author : quote.text);
        } else {
          bodyParts.push("Chúc bạn một ngày bình an.");
        }

        if (getWeatherLine) {
          var wLine = getWeatherLine(info.sd);
          if (wLine) bodyParts.push(wLine);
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

    // 2. Nhắc trước mùng 1, rằm và ngày chay: lên lịch sẵn 60 ngày tới (tổng chờ <= 100)
    var remindCfg = settings.remind || {};
    if (remindCfg.mung1 || remindCfg.ram || (remindCfg.chay && remindCfg.chay !== "off")) {
      var rTime = parseTime(remindCfg.time, 20, 0);
      for (var r = 0; r <= REMIND_DAYS && notifications.length < MAX_PENDING; r++) {
        var triggerJd = todayJd + r;
        var rem = buildReminderForTriggerDay(triggerJd, zone, remindCfg);
        if (!rem) continue;

        var triggerSd = A.jdToDate(triggerJd);
        var rAt = localDateTimeToDate(triggerSd, rTime.h, rTime.m, zone);
        if (rAt.getTime() <= nowMs + 5000) continue;

        var remBody = rem.lines.join("\n");
        notifications.push({
          id: 2000 + r,
          channelId: CHANNEL_REMIND,
          title: "Nhắc ngày sắp tới",
          body: remBody,
          largeBody: remBody,
          schedule: { at: rAt, allowWhileIdle: true },
          extra: { screen: "lich", jd: rem.firstTargetJd }
        });
      }
    }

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
    buildReminderForTriggerDay: buildReminderForTriggerDay
  };
})(window);
