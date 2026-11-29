(function (root) {
  "use strict";

  var CHANNEL_MORNING = "morning-greeting-v1";
  var CHANNEL_REMIND = "lunar-reminders-v1";
  var MORNING_DAYS = 14;
  var REMIND_DAYS = 60;
  var MAX_PENDING = 100;

  var channelsReady = false;
  var listenerBound = false;
  var scheduleQueue = Promise.resolve();

  function isNative() {
    var cap = root.Capacitor;
    return !!(cap && cap.isNativePlatform && cap.isNativePlatform());
  }

  function getPlugin() {
    var cap = root.Capacitor;
    return isNative() && cap && cap.Plugins ? cap.Plugins.LocalNotifications : null;
  }

  function parseTimeHM(str, fallbackH, fallbackM) {
    if (typeof str === "string" && /^\d{2}:\d{2}$/.test(str)) {
      var parts = str.split(":");
      var h = parseInt(parts[0], 10);
      var m = parseInt(parts[1], 10);
      if (h >= 0 && h <= 23 && m >= 0 && m <= 59) return [h, m];
    }
    return [fallbackH, fallbackM];
  }

  // Đổi (jd, hh, mm) theo múi giờ IANA `zone` sang mốc mili giây UTC chính xác (hỗ trợ DST)
  function localTimeToUtcMs(jd, hh, mm, zone) {
    var A = root.AmLich;
    var baseUtc = A.jdToMs(jd - 0.5) + (hh * 60 + mm) * 60000;
    var off1 = A.offsetHours(zone, baseUtc);
    var ms1 = baseUtc - off1 * 3600000;
    var off2 = A.offsetHours(zone, ms1);
    return baseUtc - off2 * 3600000;
  }

  function describeNotableDay(jd, zone, remind) {
    var A = root.AmLich;
    var info = A.dayInfo(jd, zone);
    var isMung1 = !!(remind.mung1 && info.L.day === 1);
    var isRam = !!(remind.ram && info.L.day === 15);
    var isChay =
      (remind.chay === "luc" && info.lucTrai) ||
      (remind.chay === "thap" && info.thapTrai);

    if (!isMung1 && !isRam && !isChay) return null;

    var monthStr = A.lunarMonthName(info.L.month) + (info.L.leap ? " nhuận" : "");
    var datePart = "(" + info.thu + " " + info.sd[0] + "/" + info.sd[1] + ")";
    var label = "";

    if (isMung1) {
      label = "Mùng 1 tháng " + monthStr + (isChay ? " — ngày chay" : "");
    } else if (isRam) {
      label = "Rằm tháng " + monthStr + (isChay ? " — ngày chay" : "");
    } else {
      label = "ngày chay " + A.lunarLabel(info.L, false);
    }

    return {
      jd: jd,
      label: label,
      datePart: datePart,
      isMung1: isMung1,
      isRam: isRam,
      isChay: isChay
    };
  }

  // Tạo nội dung nhắc trên ngày triggerJd (gộp chung nếu ngày mai và ngày kia cùng đáng nhớ)
  function buildReminderForTriggerDay(triggerJd, zone, remind) {
    if (!remind || (!remind.mung1 && !remind.ram && remind.chay === "off")) {
      return null;
    }

    var d1 = describeNotableDay(triggerJd + 1, zone, remind);
    var d2 = describeNotableDay(triggerJd + 2, zone, remind);
    if (!d1 && !d2) return null;

    var lines = [];
    if (d1) lines.push("Ngày mai là " + d1.label + " " + d1.datePart);
    if (d2) lines.push("Còn 2 ngày nữa là " + d2.label + " " + d2.datePart);

    var title = "Nhắc ngày rằm, mùng 1";
    if (!d1 && d2 && !d2.isMung1 && !d2.isRam) title = "Nhắc ngày chay";
    else if (d1 && !d2 && !d1.isMung1 && !d1.isRam) title = "Nhắc ngày chay";
    else if (d1 && d2 && !d1.isMung1 && !d1.isRam && !d2.isMung1 && !d2.isRam) title = "Nhắc ngày chay";

    return {
      title: title,
      lines: lines,
      body: lines.join("\n"),
      firstEventJd: d1 ? d1.jd : d2.jd
    };
  }

  function ensureChannels() {
    var LN = getPlugin();
    if (!LN || channelsReady) return Promise.resolve();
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
        vibration: false,
        lights: false
      }).catch(function () {}),
      LN.createChannel({
        id: CHANNEL_REMIND,
        name: "Nhắc ngày rằm, mùng 1",
        description: "Nhắc trước 2 ngày và 1 ngày cho mùng 1, rằm và ngày chay",
        importance: 3,
        visibility: 1,
        vibration: true
      }).catch(function () {})
    ]).then(function () {
      channelsReady = true;
    });
  }

  function checkPermission() {
    var LN = getPlugin();
    if (!LN) return Promise.resolve("unsupported");
    return LN.checkPermissions()
      .then(function (res) { return (res && res.display) || "prompt"; })
      .catch(function () { return "denied"; });
  }

  function requestPermission() {
    var LN = getPlugin();
    if (!LN) return Promise.resolve("unsupported");
    return ensureChannels()
      .then(function () { return LN.requestPermissions(); })
      .then(function (res) { return (res && res.display) || "denied"; })
      .catch(function () { return "denied"; });
  }

  function init(onAction) {
    var LN = getPlugin();
    if (!LN) return Promise.resolve();

    if (!listenerBound && typeof LN.addListener === "function") {
      listenerBound = true;
      LN.addListener("localNotificationActionPerformed", function (event) {
        var extra = event && event.notification && event.notification.extra;
        if (typeof onAction === "function") {
          onAction(extra || { screen: "loichao" });
        }
      });
    }

    return ensureChannels();
  }

  function cancelAllPending(LN) {
    return LN.getPending()
      .then(function (res) {
        var list = res && Array.isArray(res.notifications) ? res.notifications : [];
        if (!list.length) return;
        return LN.cancel({
          notifications: list.map(function (n) { return { id: n.id }; })
        });
      })
      .catch(function () {});
  }

  function runRescheduleNow(ctx) {
    var LN = getPlugin();
    var A = root.AmLich;
    if (!LN || !A || !ctx || !ctx.userData) {
      return Promise.resolve({ scheduled: 0, permission: "unsupported" });
    }

    return ensureChannels()
      .then(function () { return checkPermission(); })
      .then(function (perm) {
        return cancelAllPending(LN).then(function () { return perm; });
      })
      .then(function (perm) {
        if (perm !== "granted") {
          return { scheduled: 0, permission: perm };
        }

        var zone = ctx.zone;
        var settings = ctx.userData.settings;
        var pool = Array.isArray(ctx.pool) ? ctx.pool : [];
        var nowMs = Date.now();
        var todayJd = A.todayJd(zone, nowMs);
        var notifications = [];

        // 1. Lời chào buổi sáng: lên lịch sẵn 14 ngày tới
        if (settings.morning && settings.morning.on) {
          var mhm = parseTimeHM(settings.morning.time, 4, 30);
          var morningCount = 0;

          for (var d = 0; d <= MORNING_DAYS && morningCount < MORNING_DAYS; d++) {
            var jd = todayJd + d;
            var atMs = localTimeToUtcMs(jd, mhm[0], mhm[1], zone);
            if (atMs <= nowMs + 5000) continue;

            var info = A.dayInfo(jd, zone);
            var title = "Chào buổi sáng · " + A.lunarLabel(info.L, false) + " · Ngày " + info.dayCanChi;
            var q = A.quoteOfDay(pool, jd, 0);
            var bodyParts = [];

            if (q) {
              bodyParts.push(q.author ? q.text + "\n— " + q.author : q.text);
            } else {
              bodyParts.push("Chúc bạn một ngày mới bình an.");
            }

            if (typeof ctx.getWeatherLineForJd === "function") {
              var weatherLine = ctx.getWeatherLineForJd(jd);
              if (weatherLine) bodyParts.push(weatherLine);
            }

            var fullBody = bodyParts.join("\n");
            morningCount++;
            notifications.push({
              id: 1000 + morningCount,
              title: title,
              body: fullBody,
              largeBody: fullBody,
              channelId: CHANNEL_MORNING,
              schedule: {
                at: new Date(atMs),
                allowWhileIdle: true
              },
              extra: {
                screen: "loichao",
                jd: jd
              }
            });
          }
        }

        // 2. Nhắc trước mùng 1, rằm và ngày chay: lên lịch sẵn 60 ngày tới
        var remind = settings.remind || {};
        if (remind.mung1 || remind.ram || remind.chay !== "off") {
          var rhm = parseTimeHM(remind.time, 20, 0);
          var remindCount = 0;

          for (var r = 0; r <= REMIND_DAYS && notifications.length < MAX_PENDING; r++) {
            var triggerJd = todayJd + r;
            var rAtMs = localTimeToUtcMs(triggerJd, rhm[0], rhm[1], zone);
            if (rAtMs <= nowMs + 5000) continue;

            var rem = buildReminderForTriggerDay(triggerJd, zone, remind);
            if (!rem) continue;

            remindCount++;
            notifications.push({
              id: 2000 + remindCount,
              title: rem.title,
              body: rem.body,
              largeBody: rem.body,
              channelId: CHANNEL_REMIND,
              schedule: {
                at: new Date(rAtMs),
                allowWhileIdle: true
              },
              extra: {
                screen: "lich",
                jd: rem.firstEventJd
              }
            });
          }
        }

        if (notifications.length > MAX_PENDING) {
          notifications = notifications.slice(0, MAX_PENDING);
        }

        if (!notifications.length) {
          return { scheduled: 0, permission: perm };
        }

        return LN.schedule({ notifications: notifications })
          .then(function () {
            return { scheduled: notifications.length, permission: perm };
          })
          .catch(function () {
            return { scheduled: 0, permission: perm };
          });
      });
  }

  function rescheduleAll(ctx) {
    scheduleQueue = scheduleQueue
      .catch(function () {})
      .then(function () { return runRescheduleNow(ctx); });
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
