/* lunar-core.js — Bộ tính âm lịch cho "Âm lịch ứng dụng"
 * KHÔNG SỬA CÔNG THỨC TRONG FILE NÀY. Chỉ gọi các hàm ở cuối file (AmLich.*).
 *
 * Âm lịch Việt Nam tính theo múi giờ bất kỳ. Dựa trên thuật toán của Hồ Ngọc Đức
 * (có tham số múi giờ), mở rộng để múi giờ là một hàm theo thời điểm (hỗ trợ giờ mùa hè),
 * cộng công thức pha Mặt Trăng chính xác của Meeus (Astronomical Algorithms, ch. 49).
 *
 * Quy ước: "jd" là số ngày Julius (số nguyên) của một ngày dương lịch.
 *          "jdUT" là thời điểm Julius dạng số thực theo giờ UT.
 *          Múi giờ là tên IANA, ví dụ "Asia/Ho_Chi_Minh", "Europe/Berlin".
 * Chạy được trong trình duyệt (window.AmLich) và trong Node (require("./lunar-core.js")).
 */
(function (root) {
  "use strict";
  var PI = Math.PI, INT = Math.floor;

  /* ===================== 1. Thiên văn ===================== */
  function jdFromDate(dd, mm, yy) {
    var a = INT((14 - mm) / 12), y = yy + 4800 - a, m = mm + 12 * a - 3;
    var jd = dd + INT((153 * m + 2) / 5) + 365 * y + INT(y / 4) - INT(y / 100) + INT(y / 400) - 32045;
    if (jd < 2299161) jd = dd + INT((153 * m + 2) / 5) + 365 * y + INT(y / 4) - 32083;
    return jd;
  }
  function jdToDate(jd) {
    var a, b, c;
    if (jd > 2299160) { a = jd + 32044; b = INT((4 * a + 3) / 146097); c = a - INT((b * 146097) / 4); }
    else { b = 0; c = jd + 32082; }
    var d = INT((4 * c + 3) / 1461), e = c - INT((1461 * d) / 4), m = INT((5 * e + 2) / 153);
    return [e - INT((153 * m + 2) / 5) + 1, m + 3 - 12 * INT(m / 10), b * 100 + d - 4800 + INT(m / 10)];
  }

  // Thời điểm trăng mới thứ k (tính từ 1/1/1900), JD theo UT
  function newMoon(k) {
    var T = k / 1236.85, T2 = T * T, T3 = T2 * T, dr = PI / 180;
    var Jd1 = 2415020.75933 + 29.53058868 * k + 0.0001178 * T2 - 0.000000155 * T3;
    Jd1 += 0.00033 * Math.sin((166.56 + 132.87 * T - 0.009173 * T2) * dr);
    var M = 359.2242 + 29.10535608 * k - 0.0000333 * T2 - 0.00000347 * T3;
    var Mpr = 306.0253 + 385.81691806 * k + 0.0107306 * T2 + 0.00001236 * T3;
    var F = 21.2964 + 390.67050646 * k - 0.0016528 * T2 - 0.00000239 * T3;
    var C1 = (0.1734 - 0.000393 * T) * Math.sin(M * dr) + 0.0021 * Math.sin(2 * dr * M);
    C1 = C1 - 0.4068 * Math.sin(Mpr * dr) + 0.0161 * Math.sin(dr * 2 * Mpr);
    C1 = C1 - 0.0004 * Math.sin(dr * 3 * Mpr);
    C1 = C1 + 0.0104 * Math.sin(dr * 2 * F) - 0.0051 * Math.sin(dr * (M + Mpr));
    C1 = C1 - 0.0074 * Math.sin(dr * (M - Mpr)) + 0.0004 * Math.sin(dr * (2 * F + M));
    C1 = C1 - 0.0004 * Math.sin(dr * (2 * F - M)) - 0.0006 * Math.sin(dr * (2 * F + Mpr));
    C1 = C1 + 0.0010 * Math.sin(dr * (2 * F - Mpr)) + 0.0005 * Math.sin(dr * (2 * Mpr + M));
    var deltat;
    if (T < -11) deltat = 0.001 + 0.000839 * T + 0.0002261 * T2 - 0.00000845 * T3 - 0.000000081 * T * T3;
    else deltat = -0.000278 + 0.000265 * T + 0.000262 * T2;
    return Jd1 + C1 - deltat;
  }

  // Kinh độ Mặt Trời (độ, 0..360) tại thời điểm jdn (UT). mean = true: kinh độ trung bình.
  function sunLongDeg(jdn, mean) {
    var T = (jdn - 2451545.0) / 36525, T2 = T * T, dr = PI / 180;
    var M = 357.52910 + 35999.05030 * T - 0.0001559 * T2 - 0.00000048 * T * T2;
    var L0 = 280.46645 + 36000.76983 * T + 0.0003032 * T2;
    var DL = (1.914600 - 0.004817 * T - 0.000014 * T2) * Math.sin(dr * M);
    DL += (0.019993 - 0.000101 * T) * Math.sin(dr * 2 * M) + 0.000290 * Math.sin(dr * 3 * M);
    var L = L0 + DL;
    var omega = 125.04 - 1934.136 * T;
    if (!mean) L = L - 0.00569 - 0.00478 * Math.sin(omega * dr);
    L = L % 360; if (L < 0) L += 360;
    return L;
  }

  /* tz(jdUT) -> độ lệch giờ (giờ, có thể lẻ) của nơi đang xem tại thời điểm đó */
  function getNewMoonDay(k, tz) { var j = newMoon(k); return INT(j + 0.5 + tz(j) / 24); }
  function sunSector(dayNumber, tz) {
    var j = dayNumber - 0.5; j -= tz(j) / 24;
    return INT(sunLongDeg(j, true) / 30);
  }
  function getLunarMonth11(yy, tz) {
    var off = jdFromDate(31, 12, yy) - 2415021;
    var k = INT(off / 29.530588853);
    var nm = getNewMoonDay(k, tz);
    if (sunSector(nm, tz) >= 9) nm = getNewMoonDay(k - 1, tz);
    return nm;
  }
  function getLeapMonthOffset(a11, tz) {
    var k = INT((a11 - 2415021.076998695) / 29.530588853 + 0.5), last, i = 1;
    var arc = sunSector(getNewMoonDay(k + i, tz), tz);
    do { last = arc; i++; arc = sunSector(getNewMoonDay(k + i, tz), tz); } while (arc != last && i < 14);
    return i - 1;
  }

  // Dương -> âm. Trả về {day, month, year, leap (0/1), monthStart (jd), monthLen (29/30), jd}
  function solar2lunar(dd, mm, yy, tz) {
    var dayNumber = jdFromDate(dd, mm, yy);
    var k = INT((dayNumber - 2415021.076998695) / 29.530588853);
    var monthStart = getNewMoonDay(k + 1, tz);
    while (monthStart > dayNumber) { monthStart = getNewMoonDay(k, tz); k--; } // ước lượng k có thể dư một tháng (vd. 7/5/2054)
    var kk = INT((monthStart - 2415021.076998695) / 29.530588853 + 0.5);
    var nextStart = getNewMoonDay(kk + 1, tz);
    if (nextStart <= monthStart) nextStart = getNewMoonDay(kk + 2, tz);
    var a11 = getLunarMonth11(yy, tz), b11 = a11, lunarYear;
    if (a11 >= monthStart) { lunarYear = yy; a11 = getLunarMonth11(yy - 1, tz); }
    else { lunarYear = yy + 1; b11 = getLunarMonth11(yy + 1, tz); }
    var lunarDay = dayNumber - monthStart + 1;
    var diff = INT((monthStart - a11) / 29);
    var lunarLeap = 0, lunarMonth = diff + 11;
    if (b11 - a11 > 365) {
      var leapMonthDiff = getLeapMonthOffset(a11, tz);
      if (diff >= leapMonthDiff) {
        lunarMonth = diff + 10;
        if (diff == leapMonthDiff) lunarLeap = 1;
      }
    }
    if (lunarMonth > 12) lunarMonth -= 12;
    if (lunarMonth >= 11 && diff < 4) lunarYear -= 1;
    return { day: lunarDay, month: lunarMonth, year: lunarYear, leap: lunarLeap,
      monthStart: monthStart, monthLen: nextStart - monthStart, jd: dayNumber };
  }

  // Pha Mặt Trăng chính xác (Meeus ch. 49)
  function deltaTdays(jd) {
    var y = 2000 + (jd - 2451545) / 365.25, t = y - 2000, s;
    if (y >= 2005 && y < 2050) s = 62.92 + 0.32217 * t + 0.005589 * t * t;
    else if (y >= 1986 && y < 2005) s = 63.86 + 0.3345 * t - 0.060374 * t * t + 0.0017275 * t * t * t;
    else { var u = (y - 1820) / 100; s = -20 + 32 * u * u; }
    return s / 86400;
  }
  // k nguyên = trăng mới (sóc), k + 0.5 = trăng tròn (vọng). Trả về JD theo UT.
  function moonPhaseJD(k) {
    var T = k / 1236.85, T2 = T * T, T3 = T2 * T, T4 = T3 * T, dr = PI / 180;
    var JDE = 2451550.09766 + 29.530588861 * k + 0.00015437 * T2 - 0.00000015 * T3 + 0.00000000073 * T4;
    var E = 1 - 0.002516 * T - 0.0000074 * T2;
    var M = (2.5534 + 29.1053567 * k - 0.0000014 * T2 - 0.00000011 * T3) * dr;
    var Mp = (201.5643 + 385.81693528 * k + 0.0107582 * T2 + 0.00001238 * T3 - 0.000000058 * T4) * dr;
    var F = (160.7108 + 390.67050284 * k - 0.0016118 * T2 - 0.00000227 * T3 + 0.000000011 * T4) * dr;
    var O = (124.7746 - 1.56375588 * k + 0.0020672 * T2 + 0.00000215 * T3) * dr;
    var s = Math.sin, c;
    var full = Math.abs(k - Math.round(k)) > 0.25;
    if (!full) {
      c = -0.40720 * s(Mp) + 0.17241 * E * s(M) + 0.01608 * s(2 * Mp) + 0.01039 * s(2 * F)
        + 0.00739 * E * s(Mp - M) - 0.00514 * E * s(Mp + M) + 0.00208 * E * E * s(2 * M)
        - 0.00111 * s(Mp - 2 * F) - 0.00057 * s(Mp + 2 * F) + 0.00056 * E * s(2 * Mp + M)
        - 0.00042 * s(3 * Mp) + 0.00042 * E * s(M + 2 * F) + 0.00038 * E * s(M - 2 * F)
        - 0.00024 * E * s(2 * Mp - M) - 0.00017 * s(O) - 0.00007 * s(Mp + 2 * M)
        + 0.00004 * s(2 * Mp - 2 * F) + 0.00004 * s(3 * M) + 0.00003 * s(Mp + M - 2 * F)
        + 0.00003 * s(2 * Mp + 2 * F) - 0.00003 * s(Mp + M + 2 * F) + 0.00003 * s(Mp - M + 2 * F)
        - 0.00002 * s(Mp - M - 2 * F) - 0.00002 * s(3 * Mp + M) + 0.00002 * s(4 * Mp);
    } else {
      c = -0.40614 * s(Mp) + 0.17302 * E * s(M) + 0.01614 * s(2 * Mp) + 0.01043 * s(2 * F)
        + 0.00734 * E * s(Mp - M) - 0.00515 * E * s(Mp + M) + 0.00209 * E * E * s(2 * M)
        - 0.00111 * s(Mp - 2 * F) - 0.00057 * s(Mp + 2 * F) + 0.00056 * E * s(2 * Mp + M)
        - 0.00042 * s(3 * Mp) + 0.00042 * E * s(M + 2 * F) + 0.00038 * E * s(M - 2 * F)
        - 0.00024 * E * s(2 * Mp - M) - 0.00017 * s(O) - 0.00007 * s(Mp + 2 * M)
        + 0.00004 * s(2 * Mp - 2 * F) + 0.00004 * s(3 * M) + 0.00003 * s(Mp + M - 2 * F)
        + 0.00003 * s(2 * Mp + 2 * F) - 0.00003 * s(Mp + M + 2 * F) + 0.00003 * s(Mp - M + 2 * F)
        - 0.00002 * s(Mp - M - 2 * F) - 0.00002 * s(3 * Mp + M) + 0.00002 * s(4 * Mp);
    }
    var A1 = (299.77 + 0.107408 * k - 0.009173 * T2) * dr;
    c += 0.000325 * s(A1);
    var jde = JDE + c;
    return jde - deltaTdays(jde);
  }
  // Các pha (sóc/vọng) trong khoảng [jdFrom, jdTo) theo UT -> [{jd, full}]
  function phasesBetween(jdFrom, jdTo) {
    var k0 = Math.floor((jdFrom - 2451550.09766) / 29.530588861) - 1, out = [];
    for (var k = k0; k <= k0 + 4 + (jdTo - jdFrom) / 29; k += 0.5) {
      var j = moonPhaseJD(k);
      if (j >= jdFrom && j < jdTo) out.push({ jd: j, full: Math.abs(k - Math.round(k)) > 0.25 });
    }
    return out;
  }
  // Thời điểm Mặt Trời đạt kinh độ target (độ), gần jdGuess (UT)
  function solarTermJD(target, jdGuess) {
    var j = jdGuess;
    for (var i = 0; i < 8; i++) {
      var d = target - sunLongDeg(j);
      d = ((d + 540) % 360) - 180;
      j += d / 360 * 365.2422;
    }
    return j;
  }
  // Tuổi trăng 0..1 tại thời điểm jdUT (0 = trăng mới, 0.5 = trăng tròn), dùng để vẽ hình trăng
  function moonAge(jdUT) {
    var k = Math.floor((jdUT - 2451550.09766) / 29.530588861) + 1, nm;
    do { nm = moonPhaseJD(k); k--; } while (nm > jdUT);
    // chia cho độ dài thật của tháng trăng này (29,27–29,83 ngày), không chia cho độ dài trung bình,
    // để kết quả luôn nằm trong [0, 1) (trước đây có lúc ra 1,006, ví dụ 02h00 ngày 19/01/2026 giờ VN)
    var next = moonPhaseJD(k + 2);
    return (jdUT - nm) / (next - nm);
  }

  /* ===================== 2. Dữ liệu tra cứu ===================== */
  var CAN = ["Giáp","Ất","Bính","Đinh","Mậu","Kỷ","Canh","Tân","Nhâm","Quý"];
  var CHI = ["Tý","Sửu","Dần","Mão","Thìn","Tỵ","Ngọ","Mùi","Thân","Dậu","Tuất","Hợi"];
  var CON_GIAP = ["Chuột","Trâu","Hổ","Mèo","Rồng","Rắn","Ngựa","Dê","Khỉ","Gà","Chó","Lợn"];
  var NAP_AM = ["Hải Trung Kim","Lư Trung Hỏa","Đại Lâm Mộc","Lộ Bàng Thổ","Kiếm Phong Kim","Sơn Đầu Hỏa","Giản Hạ Thủy","Thành Đầu Thổ","Bạch Lạp Kim","Dương Liễu Mộc","Tuyền Trung Thủy","Ốc Thượng Thổ","Tích Lịch Hỏa","Tùng Bách Mộc","Trường Lưu Thủy","Sa Trung Kim","Sơn Hạ Hỏa","Bình Địa Mộc","Bích Thượng Thổ","Kim Bạch Kim","Phú Đăng Hỏa","Thiên Hà Thủy","Đại Trạch Thổ","Thoa Xuyến Kim","Tang Đố Mộc","Đại Khê Thủy","Sa Trung Thổ","Thiên Thượng Hỏa","Thạch Lựu Mộc","Đại Hải Thủy"];
  // 12 thần trực nhật: [tên, 1 = hoàng đạo / 0 = hắc đạo]
  var THAN = [
    ["Thanh Long",1],["Minh Đường",1],["Thiên Hình",0],["Chu Tước",0],["Kim Quỹ",1],["Kim Đường (Bảo Quang)",1],
    ["Bạch Hổ",0],["Ngọc Đường",1],["Thiên Lao",0],["Huyền Vũ",0],["Tư Mệnh",1],["Câu Trận",0]];
  var TRUC = [
    ["Kiến","Tốt cho khởi công, xuất hành, nhậm chức; kỵ động thổ, đào giếng."],
    ["Trừ","Tốt cho trừ bỏ cái cũ, chữa bệnh, dọn dẹp; kỵ cưới hỏi, khai trương."],
    ["Mãn","Tốt cho cầu tài, cúng tế, mở kho; kỵ kiện tụng, nhậm chức."],
    ["Bình","Ngày bình thường, hợp sửa sang đường sá, nhà cửa; việc lớn nên cân nhắc."],
    ["Định","Tốt cho cưới hỏi, giao dịch, nhập học, ký kết; kỵ kiện tụng, xuất quân."],
    ["Chấp","Tốt cho xây dựng, trồng cây, tuyển người; kỵ dọn nhà, xuất hành xa."],
    ["Phá","Hợp phá dỡ, chữa bệnh; kỵ cưới hỏi, khai trương, ký kết."],
    ["Nguy","Mọi việc nên thận trọng; kỵ leo cao, đi thuyền."],
    ["Thành","Tốt cho hầu hết mọi việc: cưới hỏi, khai trương, nhập trạch; kỵ kiện tụng."],
    ["Thu","Tốt cho thu hoạch, thu nợ, nhập kho; kỵ khai trương, an táng."],
    ["Khai","Tốt cho khai trương, nhập học, cưới hỏi, xuất hành; kỵ an táng, động thổ."],
    ["Bế","Hợp đắp đê, lấp hố, an táng; kỵ khai trương, nhậm chức, chữa mắt."]];
  var TRUC_GOOD = [1,1,0,0,1,1,0,0,1,0,1,0];
  // Nhị thập bát tú: [tên ngắn, tên đầy đủ, 1 = cát tú / 0 = hung tú]
  var TU = [
    ["Giác","Giác Mộc Giao",1],["Cang","Cang Kim Long",0],["Đê","Đê Thổ Lạc",0],["Phòng","Phòng Nhật Thố",1],
    ["Tâm","Tâm Nguyệt Hồ",0],["Vĩ","Vĩ Hỏa Hổ",1],["Cơ","Cơ Thủy Báo",1],["Đẩu","Đẩu Mộc Giải",1],
    ["Ngưu","Ngưu Kim Ngưu",0],["Nữ","Nữ Thổ Bức",0],["Hư","Hư Nhật Thử",0],["Nguy","Nguy Nguyệt Yến",0],
    ["Thất","Thất Hỏa Trư",1],["Bích","Bích Thủy Du",1],["Khuê","Khuê Mộc Lang",0],["Lâu","Lâu Kim Cẩu",1],
    ["Vị","Vị Thổ Trĩ",1],["Mão","Mão Nhật Kê",0],["Tất","Tất Nguyệt Ô",1],["Chủy","Chủy Hỏa Hầu",0],
    ["Sâm","Sâm Thủy Viên",1],["Tỉnh","Tỉnh Mộc Hãn",1],["Quỷ","Quỷ Kim Dương",0],["Liễu","Liễu Thổ Chương",0],
    ["Tinh","Tinh Nhật Mã",0],["Trương","Trương Nguyệt Lộc",1],["Dực","Dực Hỏa Xà",0],["Chẩn","Chẩn Thủy Dẫn",1]];
  // 24 tiết khí, bắt đầu từ Xuân phân (kinh độ Mặt Trời 0°), mỗi tiết 15°
  var TIET_KHI = ["Xuân phân","Thanh minh","Cốc vũ","Lập hạ","Tiểu mãn","Mang chủng","Hạ chí","Tiểu thử","Đại thử","Lập thu","Xử thử","Bạch lộ","Thu phân","Hàn lộ","Sương giáng","Lập đông","Tiểu tuyết","Đại tuyết","Đông chí","Tiểu hàn","Đại hàn","Lập xuân","Vũ thủy","Kinh trập"];
  var THU = ["Chủ nhật","Thứ hai","Thứ ba","Thứ tư","Thứ năm","Thứ sáu","Thứ bảy"];
  // Thành phố có sẵn: [múi giờ IANA, tên, kinh độ, vĩ độ]
  var PRESETS = [
    ["Asia/Ho_Chi_Minh","Hà Nội",105.85,21.03],["Asia/Ho_Chi_Minh","TP. Hồ Chí Minh",106.70,10.78],
    ["Asia/Bangkok","Bangkok",100.50,13.75],["Asia/Singapore","Singapore",103.82,1.35],["Asia/Shanghai","Bắc Kinh",116.40,39.90],
    ["Asia/Taipei","Đài Bắc",121.56,25.03],["Asia/Seoul","Seoul",126.98,37.57],["Asia/Tokyo","Tokyo",139.69,35.69],
    ["Asia/Kolkata","New Delhi",77.21,28.61],["Asia/Dubai","Dubai",55.27,25.20],["Europe/Moscow","Moskva",37.62,55.76],
    ["Europe/Berlin","Berlin",13.40,52.52],["Europe/Paris","Paris",2.35,48.86],["Europe/Prague","Praha",14.42,50.08],["Europe/Warsaw","Warszawa",21.01,52.23],
    ["Europe/London","London",-0.13,51.51],["America/New_York","New York",-74.01,40.71],["America/Toronto","Toronto",-79.38,43.65],
    ["America/Chicago","Houston / Chicago",-95.37,29.76],["America/Los_Angeles","Los Angeles",-118.24,34.05],["America/Vancouver","Vancouver",-123.12,49.28],
    ["Pacific/Honolulu","Honolulu",-157.86,21.31],["Australia/Sydney","Sydney",151.21,-33.87],["Australia/Melbourne","Melbourne",144.96,-37.81],
    ["Australia/Perth","Perth",115.86,-31.95],["Pacific/Auckland","Auckland",174.76,-36.85]];

  /* ===================== 3. Múi giờ ===================== */
  var fmtCache = {}, offCache = {};
  function partsIn(z, ms) {
    var f = fmtCache[z] || (fmtCache[z] = new Intl.DateTimeFormat("en-US", { timeZone: z, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }));
    var o = {}; f.formatToParts(new Date(ms)).forEach(function (p) { o[p.type] = p.value; });
    return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute, s: +o.second };
  }
  // Độ lệch giờ (giờ) của múi giờ z tại thời điểm ms (mili giây Unix)
  function offsetHours(z, ms) {
    var key = z + "@" + Math.floor(ms / 1800000); if (offCache[key] !== undefined) return offCache[key];
    var p = partsIn(z, ms); var asUTC = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
    return (offCache[key] = Math.round((asUTC - Math.floor(ms / 1000) * 1000) / 60000) / 60);
  }
  function jdToMs(jd) { return (jd - 2440587.5) * 86400000; }
  function msToJd(ms) { return ms / 86400000 + 2440587.5; }
  function tzFn(z) { return function (jdUT) { return offsetHours(z, jdToMs(jdUT)); }; }
  var TZ_VN = function () { return 7; };
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function fmtOff(h) { var s = h < 0 ? "−" : "+"; h = Math.abs(h); var hh = Math.floor(h), mm = Math.round((h - hh) * 60); return "UTC" + s + hh + (mm ? ":" + pad(mm) : ""); }
  // "HH:MM" (hoặc "HH:MM ngày D/M") theo giờ địa phương của z
  function localTime(z, jdUT, withDate) {
    var p = partsIn(z, jdToMs(jdUT)); var t = pad(p.h) + ":" + pad(p.mi);
    return withDate ? t + " ngày " + p.d + "/" + p.m : t;
  }
  // jd của "hôm nay" theo múi giờ z
  function todayJd(z, nowMs) { var p = partsIn(z, nowMs === undefined ? Date.now() : nowMs); return jdFromDate(p.d, p.m, p.y); }

  /* ===================== 4. Thông tin một ngày ===================== */
  function lunarMonthName(m) { return m === 1 ? "Giêng" : m === 12 ? "Chạp" : String(m); }
  function lunarDayName(d) { return d <= 10 ? "Mùng " + d : String(d); }
  function canChi(n) { return CAN[n % 10] + " " + CHI[n % 12]; }
  // "Mùng 1 tháng Giêng", full = true thêm "(đủ)" / "(thiếu)"
  function lunarLabel(L, full) {
    var s = lunarDayName(L.day) + " tháng " + lunarMonthName(L.month) + (L.leap ? " nhuận" : "");
    if (full) s += " (" + (L.monthLen === 30 ? "đủ" : "thiếu") + ")";
    return s;
  }

  // Mọi thông tin của ngày jd, xem tại múi giờ z
  function dayInfo(jd, z) {
    var tz = tzFn(z), sd = jdToDate(jd), L = solar2lunar(sd[0], sd[1], sd[2], tz);
    var dayChi = (jd + 1) % 12, sexa = (jd + 49) % 60;
    var mCan = (L.year * 12 + L.month + 3) % 10, mChi = (L.month + 1) % 12;
    var yCan = (L.year + 6) % 10, yChi = (L.year + 8) % 12;
    var thanStart = ((L.month - 1) % 6) * 2, thanIdx = (dayChi - thanStart + 12) % 12;
    var start = jd - 0.5; start -= tz(start) / 24; var end = jd + 0.5; end -= tz(end) / 24;
    var lonEnd = sunLongDeg(end), lonStart = sunLongDeg(start);
    var monthChiTiet = (2 + Math.floor(((lonEnd - 315 + 720) % 360) / 30)) % 12;
    var trucIdx = (dayChi - monthChiTiet + 12) % 12;
    var termStart = Math.floor(lonStart / 15), termEnd = Math.floor(lonEnd / 15), newTerm = null;
    if (termStart !== termEnd) newTerm = { name: TIET_KHI[termEnd], jd: solarTermJD(termEnd * 15, start) };
    var len = L.monthLen, d = L.day;
    var thap = len === 29 ? [1,8,14,15,18,23,24,27,28,29] : [1,8,14,15,18,23,24,28,29,30];
    var luc = len === 29 ? [8,14,15,23,28,29] : [8,14,15,23,29,30];
    return {
      jd: jd, sd: sd, wd: (jd + 1) % 7, thu: THU[(jd + 1) % 7], L: L,
      dayCanChi: canChi(sexa), napAm: NAP_AM[Math.floor(sexa / 2)],
      monthCanChi: CAN[mCan] + " " + CHI[mChi], yearCanChi: CAN[yCan] + " " + CHI[yChi], yearAnimal: CON_GIAP[yChi],
      dayChi: dayChi, than: THAN[thanIdx], hoangDao: THAN[thanIdx][1] === 1,
      truc: TRUC[trucIdx], trucGood: TRUC_GOOD[trucIdx] === 1, tu: TU[(jd + 11) % 28],
      term: TIET_KHI[termEnd], newTerm: newTerm, phases: phasesBetween(start, end),
      thapTrai: thap.indexOf(d) >= 0, lucTrai: luc.indexOf(d) >= 0,
      tamNuong: [3,7,13,18,22,27].indexOf(d) >= 0, nguyetKy: [5,14,23].indexOf(d) >= 0,
      soc: d === 1, vong: d === 15, xung: CHI[(dayChi + 6) % 12], start: start, end: end
    };
  }

  // Tiết khí kế tiếp sau ngày I (kết quả của dayInfo) -> {name, jd}
  function nextTerm(I) {
    var L = sunLongDeg(I.end), target = (Math.floor(L / 15) + 1) * 15;
    var j = solarTermJD(target % 360, I.end + ((target - L) / 360) * 365.24);
    return { name: TIET_KHI[(target / 15) % 24], jd: j };
  }

  // 12 giờ trong ngày. solar = true: dời theo giờ Mặt Trời thật ở kinh độ lon.
  // -> [{chi, from:"HH:MM", to:"HH:MM", fromMin, toMin, than, good}]
  function hoursOfDay(I, z, solar, lon) {
    var start = (8 + 2 * (I.dayChi % 6)) % 12, shiftMin = 0, out = [];
    if (solar) { var off = offsetHours(z, jdToMs(I.jd)); shiftMin = Math.round((off - lon / 15) * 60); }
    for (var c = 0; c < 12; c++) {
      var t = THAN[(c - start + 12) % 12];
      var a = ((c * 120 - 60 + shiftMin) % 1440 + 1440) % 1440, b = (a + 120) % 1440;
      out.push({ chi: CHI[c], fromMin: a, toMin: b, from: pad(Math.floor(a / 60)) + ":" + pad(a % 60), to: pad(Math.floor(b / 60)) + ":" + pad(b % 60), than: t[0], good: t[1] === 1 });
    }
    return out;
  }

  // Ngày âm của jd ở Việt Nam (UTC+7)
  function lunarVN(jd) { var sd = jdToDate(jd); return solar2lunar(sd[0], sd[1], sd[2], TZ_VN); }
  // Ngày jd ở múi giờ z có khác ngày âm ở Việt Nam không -> null nếu giống, hoặc {here, vn}
  function compareVN(jd, z) {
    var sd = jdToDate(jd), a = solar2lunar(sd[0], sd[1], sd[2], tzFn(z)), v = lunarVN(jd);
    if (a.day === v.day && a.month === v.month && a.leap === v.leap) return null;
    return { here: a, vn: v };
  }
  // Các mùng 1 sắp tới (trong 400 ngày) ở z bị lệch so với Việt Nam, tối đa max mục
  // -> [{jd, sd, month, leap, vnIs: "hôm trước" | "hôm sau"}]
  function upcomingDiffs(z, max, nowMs) {
    var tj = todayJd(z, nowMs), out = []; max = max || 4;
    for (var jd = tj; jd < tj + 400 && out.length < max; jd++) {
      var sd = jdToDate(jd), a = solar2lunar(sd[0], sd[1], sd[2], tzFn(z));
      if (a.day !== 1) continue;
      var v = lunarVN(jd);
      if (v.day !== 1) out.push({ jd: jd, sd: sd, month: a.month, leap: a.leap, vnIs: v.day === 2 ? "hôm trước" : "hôm sau" });
    }
    return out;
  }
  // Các sóc vọng thật trong [jdFrom, jdTo) kèm giờ địa phương và ngày âm -> [{jd, full, time, date, L}]
  function phasesWithLocal(jdFromUT, jdToUT, z) {
    return phasesBetween(jdFromUT, jdToUT).map(function (p) {
      var lp = partsIn(z, jdToMs(p.jd));
      return { jd: p.jd, full: p.full, time: pad(lp.h) + ":" + pad(lp.mi), date: [lp.d, lp.m, lp.y], L: solar2lunar(lp.d, lp.m, lp.y, tzFn(z)) };
    });
  }

  /* ===================== 5. Câu nói mỗi ngày ===================== */
  function hashStr(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  // Chọn câu cho ngày jd từ danh sách pool (mỗi phần tử có id). shift = số lần bấm "Câu khác".
  // Cùng ngày, cùng kho -> cùng câu (thông báo và màn hình khớp nhau).
  function quoteOfDay(pool, jd, shift) {
    if (!pool || !pool.length) return null;
    var P = pool.slice().sort(function (a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
    return P[(hashStr("ngay-" + jd) + (shift || 0)) % P.length];
  }
  function greeting(h) { return h < 4 ? "Chúc ngủ ngon" : h < 11 ? "Chào buổi sáng" : h < 13 ? "Chào buổi trưa" : h < 18 ? "Chào buổi chiều" : "Chào buổi tối"; }

  /* ===================== 6. Tách đoạn khi nhập file ===================== */
  // paras: mảng các dòng/đoạn. mode "blank": tách ở dòng trống (dòng liền nhau giữ chung một câu);
  // mode "para": mỗi dòng một câu.
  function splitPassages(paras, mode) {
    var clean = paras.map(function (s) { return String(s).replace(/ /g, " ").replace(/[ \t]+\n/g, "\n").trim(); });
    if (mode === "para") return clean.filter(Boolean);
    var out = [], cur = [];
    clean.forEach(function (s) { if (!s) { if (cur.length) out.push(cur.join("\n")); cur = []; } else cur.push(s); });
    if (cur.length) out.push(cur.join("\n"));
    return out;
  }
  // Tách một đoạn thành {text, author}: dòng cuối bắt đầu bằng "—", "–" hoặc "-" là tác giả.
  function splitAuthor(passage) {
    var lines = passage.split("\n"), last = lines[lines.length - 1];
    if (lines.length > 1 && /^[—–-]\s*\S/.test(last)) return { text: lines.slice(0, -1).join("\n"), author: last.replace(/^[—–-]\s*/, "").trim() };
    return { text: passage, author: "" };
  }

  var AmLich = {
    // thiên văn
    jdFromDate: jdFromDate, jdToDate: jdToDate, solar2lunar: solar2lunar, sunLongDeg: sunLongDeg,
    phasesBetween: phasesBetween, solarTermJD: solarTermJD, moonPhaseJD: moonPhaseJD, moonAge: moonAge,
    // múi giờ
    partsIn: partsIn, offsetHours: offsetHours, tzFn: tzFn, TZ_VN: TZ_VN, jdToMs: jdToMs, msToJd: msToJd,
    fmtOff: fmtOff, localTime: localTime, todayJd: todayJd, pad: pad,
    // ngày
    dayInfo: dayInfo, nextTerm: nextTerm, hoursOfDay: hoursOfDay, lunarLabel: lunarLabel,
    lunarMonthName: lunarMonthName, lunarDayName: lunarDayName, canChi: canChi,
    lunarVN: lunarVN, compareVN: compareVN, upcomingDiffs: upcomingDiffs, phasesWithLocal: phasesWithLocal,
    // câu nói, nhập file
    quoteOfDay: quoteOfDay, greeting: greeting, splitPassages: splitPassages, splitAuthor: splitAuthor, hashStr: hashStr,
    // dữ liệu
    CAN: CAN, CHI: CHI, CON_GIAP: CON_GIAP, NAP_AM: NAP_AM, THAN: THAN, TRUC: TRUC, TU: TU,
    TIET_KHI: TIET_KHI, THU: THU, PRESETS: PRESETS
  };
  if (typeof module !== "undefined" && module.exports) module.exports = AmLich;
  else root.AmLich = AmLich;
})(typeof window !== "undefined" ? window : this);
