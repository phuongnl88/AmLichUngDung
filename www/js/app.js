(function () {
  "use strict";

  function renderToday() {
    var A = window.AmLich;
    var statusEl = document.getElementById("status-text");

    if (!A) {
      statusEl.textContent =
        "Lỗi: không tải được lunar-core.js.";
      return;
    }

    try {
      var zone =
        Intl.DateTimeFormat().resolvedOptions().timeZone ||
        "Asia/Ho_Chi_Minh";

      var jd = A.todayJd(zone);
      var info = A.dayInfo(jd, zone);
      var off = A.offsetHours(zone, Date.now());

      document.getElementById("solar-date").textContent =
        info.thu + ", " + info.sd.join("/");

      document.getElementById("lunar-date").textContent =
        A.lunarLabel(info.L, true);

      document.getElementById("can-chi").textContent =
        "Ngày " + info.dayCanChi +
        " · Tháng " + info.monthCanChi +
        " · Năm " + info.yearCanChi;

      document.getElementById("zone-label").textContent =
        "Múi giờ đang xem: " +
        zone + " (" + A.fmtOff(off) + ")";

      statusEl.textContent =
        "Bộ tính âm lịch hoạt động bình thường. " +
        "Tiết khí: " + info.term +
        " · Ngày " +
        (info.hoangDao ? "Hoàng đạo" : "Hắc đạo") +
        " (" + info.than[0] + ").";

    } catch (error) {
      console.error(error);
      statusEl.textContent =
        "Không thể tính âm lịch. Vui lòng mở lại ứng dụng.";
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    renderToday();

    // Kiểm tra ngày và múi giờ mỗi phút.
    setInterval(renderToday, 60000);

    // Cập nhật khi quay lại trang web hoặc ứng dụng.
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) {
        renderToday();
      }
    });

    window.addEventListener("focus", renderToday);

    // Sự kiện quay lại ứng dụng Android.
    var cap = window.Capacitor;

    if (
      cap &&
      cap.isNativePlatform &&
      cap.isNativePlatform() &&
      cap.Plugins &&
      cap.Plugins.App
    ) {
      cap.Plugins.App.addListener(
        "appStateChange",
        function (state) {
          if (state.isActive) {
            renderToday();
          }
        }
      );
    }
  });
})();
