(function () {
  "use strict";

  var A = window.AmLich;
  var S = window.AmLichStorage;
  var I = window.AmLichImport;
  var N = window.AmLichNotify;
  var LACVIET_URL = "https://congcu.dialylacviet.com/apps/xem-ngay-tot-xau.php";
  var LAST_GREET_KEY = "amlich_last_greeting_jd";
  var ONBOARD_KEY = "amlich_onboarded_v1";
  var PAGE_SIZE = 30;
  var TRUNCATE_LEN = 240;

  var state = {
    booted: false,
    dataLoaded: false,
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
    pendingNotifyAction: null
  };

  function byId(id) {
    return document.getElementById(id);
  }

  function setText(id, text) {
    var el = byId(id);
    if (el) el.textContent = text;
  }

  function on(id, evt, fn) {
    var el = byId(id);
    if (el) el.addEventListener(evt, fn);
  }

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
      var timer = setTimeout(function () {
        if (!done) { done = true; resolve(fallbackVal); }
      }, ms);
      Promise.resolve(promise).then(
        function (val) {
          if (!done) { done = true; clearTimeout(timer); resolve(val); }
        },
        function () {
          if (!done) { done = true; clearTimeout(timer); resolve(fallbackVal); }
        }
      );
    });
  }

  /* ===================== 1. Tiện ích chung ===================== */
  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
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
