// Chạy: node tests/lunar.test.js  (từ thư mục gốc dự án). Mọi dòng phải in "OK".
const A = require("../www/js/lunar-core.js");
const VN = A.TZ_VN, CN = () => 8;
let fail = 0;
function check(name, got, want) {
  const ok = got === want;
  if (!ok) fail++;
  console.log((ok ? "OK   " : "SAI  ") + name + ": " + got + (ok ? "" : " (cần " + want + ")"));
}
function L(d, m, y, tz) { const r = A.solar2lunar(d, m, y, tz); return r.day + "/" + r.month + (r.leap ? "N" : "") + "/" + r.year; }

/* ===================== 1. Kiểm thử gốc của tác giả ===================== */
check("Tết 2007 ở Việt Nam (17/2/2007)", L(17, 2, 2007, VN), "1/1/2007");
check("17/2/2007 ở Trung Quốc vẫn là 30 tháng Chạp", L(17, 2, 2007, CN), "30/12/2006");
check("Tết 2025 (29/1/2025)", L(29, 1, 2025, VN), "1/1/2025");
check("Mùng 1 tháng 6 nhuận 2025 (25/7/2025)", L(25, 7, 2025, VN), "1/6N/2025");
check("Mùng 1 tháng 7 năm 2025 (23/8/2025)", L(23, 8, 2025, VN), "1/7/2025");
check("Tết 2026 (17/2/2026)", L(17, 2, 2026, VN), "1/1/2026");
check("Tết 2027 (6/2/2027)", L(6, 2, 2027, VN), "1/1/2027");
const I = A.dayInfo(A.jdFromDate(1, 1, 2000), "Asia/Ho_Chi_Minh");
check("Can chi ngày 1/1/2000", I.dayCanChi, "Mậu Ngọ");
check("Thứ của 1/1/2000", I.thu, "Thứ bảy");
const J = A.dayInfo(A.jdFromDate(28, 11, 2026), "Asia/Ho_Chi_Minh");
check("28/11/2026", A.lunarLabel(J.L) + " năm " + J.yearCanChi, "20 tháng 10 năm Bính Ngọ");
const diffs = A.upcomingDiffs("America/Los_Angeles", 1, Date.UTC(2026, 10, 28, 12));
check("Mùng 1 lệch đầu tiên ở Los Angeles sau 28/11/2026", diffs[0].sd.join("/") + " " + diffs[0].vnIs, "8/12/2026 hôm sau");
check("Tách tác giả", JSON.stringify(A.splitAuthor("Có công mài sắt\n— Tục ngữ")), '{"text":"Có công mài sắt","author":"Tục ngữ"}');

// Mọi ngày 1900–2100: ngày âm luôn từ 1 đến 30 và tăng đều
let prev = null, bad = 0;
for (let jd = A.jdFromDate(1, 1, 1900); jd <= A.jdFromDate(31, 12, 2100); jd++) {
  const d = A.jdToDate(jd), r = A.solar2lunar(d[0], d[1], d[2], VN);
  if (r.day < 1 || r.day > 30 || (prev && r.day !== 1 && r.day !== prev.day + 1)) bad++;
  prev = r;
}
check("Ngày âm liên tục 1900–2100", bad, 0);
// Tuổi trăng luôn trong [0, 1): quét mỗi giờ năm 2026, mỗi 6 giờ từ 1900 đến 2100
let ageBad = 0, ageMax = 0;
function scanAge(from, to, step) {
  for (let j = from; j < to; j += step) {
    const a = A.moonAge(j);
    if (a > ageMax) ageMax = a;
    if (!(a >= 0 && a < 1)) ageBad++;
  }
}
scanAge(A.jdFromDate(1, 1, 2026) - 0.5, A.jdFromDate(1, 1, 2027) - 0.5, 1 / 24);
scanAge(A.jdFromDate(1, 1, 1900) - 0.5, A.jdFromDate(1, 1, 2101) - 0.5, 0.25);
check("Tuổi trăng luôn trong [0, 1)", ageBad, 0);
check("Tuổi trăng lúc 02h00 19/01/2026 giờ VN (sát trăng mới) dưới 1", A.moonAge(A.jdFromDate(19, 1, 2026) - 0.5 - 5 / 24) < 1, true);
check("Tuổi trăng lúc trăng tròn 3/1/2026 khoảng 0,5", Math.abs(A.moonAge(A.moonPhaseJD(Math.round((A.jdFromDate(3, 1, 2026) - 2451550.09766) / 29.530588861 - 0.5) + 0.5)) - 0.5) < 0.03, true);

/* ===================== 2. Kiểm thử múi giờ quốc tế & DST ===================== */
const jan2026 = Date.UTC(2026, 0, 15, 12, 0);
const jul2026 = Date.UTC(2026, 6, 15, 12, 0);
const cities = [
  ["Hà Nội", "Asia/Ho_Chi_Minh", 7, 7],
  ["Los Angeles", "America/Los_Angeles", -8, -7],
  ["New York", "America/New_York", -5, -4],
  ["Berlin", "Europe/Berlin", 1, 2],
  ["London", "Europe/London", 0, 1],
  ["Sydney", "Australia/Sydney", 11, 10],
  ["New Delhi", "Asia/Kolkata", 5.5, 5.5]
];
for (const [label, zone, offJan, offJul] of cities) {
  check("Múi giờ 15/1/2026 " + label, A.offsetHours(zone, jan2026), offJan);
  check("Múi giờ 15/7/2026 " + label, A.offsetHours(zone, jul2026), offJul);
}

// Ngày chuyển giờ mùa hè (DST) năm 2026
check("LA trước DST xuân (8/3/2026 09:00 UTC)", A.offsetHours("America/Los_Angeles", Date.UTC(2026, 2, 8, 9, 0)), -8);
check("LA sau DST xuân (8/3/2026 11:00 UTC)", A.offsetHours("America/Los_Angeles", Date.UTC(2026, 2, 8, 11, 0)), -7);
check("LA trước DST thu (1/11/2026 08:00 UTC)", A.offsetHours("America/Los_Angeles", Date.UTC(2026, 10, 1, 8, 0)), -7);
check("LA sau DST thu (1/11/2026 10:00 UTC)", A.offsetHours("America/Los_Angeles", Date.UTC(2026, 10, 1, 10, 0)), -8);

check("New York trước DST xuân (8/3/2026 06:00 UTC)", A.offsetHours("America/New_York", Date.UTC(2026, 2, 8, 6, 0)), -5);
check("New York sau DST xuân (8/3/2026 08:00 UTC)", A.offsetHours("America/New_York", Date.UTC(2026, 2, 8, 8, 0)), -4);

check("Berlin trước DST xuân (29/3/2026 00:00 UTC)", A.offsetHours("Europe/Berlin", Date.UTC(2026, 2, 29, 0, 0)), 1);
check("Berlin sau DST xuân (29/3/2026 02:00 UTC)", A.offsetHours("Europe/Berlin", Date.UTC(2026, 2, 29, 2, 0)), 2);
check("Berlin trước DST thu (25/10/2026 00:00 UTC)", A.offsetHours("Europe/Berlin", Date.UTC(2026, 9, 25, 0, 0)), 2);
check("Berlin sau DST thu (25/10/2026 02:00 UTC)", A.offsetHours("Europe/Berlin", Date.UTC(2026, 9, 25, 2, 0)), 1);

check("London trước DST xuân (29/3/2026 00:00 UTC)", A.offsetHours("Europe/London", Date.UTC(2026, 2, 29, 0, 0)), 0);
check("London sau DST xuân (29/3/2026 02:00 UTC)", A.offsetHours("Europe/London", Date.UTC(2026, 2, 29, 2, 0)), 1);

check("Sydney trước kết thúc DST (4/4/2026 15:00 UTC)", A.offsetHours("Australia/Sydney", Date.UTC(2026, 3, 4, 15, 0)), 11);
check("Sydney sau kết thúc DST (4/4/2026 17:00 UTC)", A.offsetHours("Australia/Sydney", Date.UTC(2026, 3, 4, 17, 0)), 10);
check("Sydney trước bắt đầu DST (3/10/2026 15:00 UTC)", A.offsetHours("Australia/Sydney", Date.UTC(2026, 9, 3, 15, 0)), 10);
check("Sydney sau bắt đầu DST (3/10/2026 17:00 UTC)", A.offsetHours("Australia/Sydney", Date.UTC(2026, 9, 3, 17, 0)), 11);

// Độ dài ngày chuyển DST trong dayInfo (23 giờ ngày đổi hè, 25 giờ ngày đổi đông)
const laSpring = A.dayInfo(A.jdFromDate(8, 3, 2026), "America/Los_Angeles");
const laFall = A.dayInfo(A.jdFromDate(1, 11, 2026), "America/Los_Angeles");
const berSpring = A.dayInfo(A.jdFromDate(29, 3, 2026), "Europe/Berlin");
const berFall = A.dayInfo(A.jdFromDate(25, 10, 2026), "Europe/Berlin");
check("Độ dài ngày chuyển DST xuân ở LA là 23 giờ", Math.round((laSpring.end - laSpring.start) * 24), 23);
check("Độ dài ngày chuyển DST thu ở LA là 25 giờ", Math.round((laFall.end - laFall.start) * 24), 25);
check("Độ dài ngày chuyển DST xuân ở Berlin là 23 giờ", Math.round((berSpring.end - berSpring.start) * 24), 23);
check("Độ dài ngày chuyển DST thu ở Berlin là 25 giờ", Math.round((berFall.end - berFall.start) * 24), 25);

// Thời điểm qua nửa đêm (23:59 -> 00:01) theo giờ địa phương kể cả DST và múi giờ lẻ +5:30
check("Berlin mùa hè 23:59 ngày 15/7/2026", A.todayJd("Europe/Berlin", Date.UTC(2026, 6, 15, 21, 59)), A.jdFromDate(15, 7, 2026));
check("Berlin mùa hè 00:01 ngày 16/7/2026", A.todayJd("Europe/Berlin", Date.UTC(2026, 6, 15, 22, 1)), A.jdFromDate(16, 7, 2026));
check("LA mùa hè 23:59 ngày 15/7/2026", A.todayJd("America/Los_Angeles", Date.UTC(2026, 6, 16, 6, 59)), A.jdFromDate(15, 7, 2026));
check("LA mùa hè 00:01 ngày 16/7/2026", A.todayJd("America/Los_Angeles", Date.UTC(2026, 6, 16, 7, 1)), A.jdFromDate(16, 7, 2026));
check("New Delhi (UTC+5:30) 23:59 ngày 15/7/2026", A.todayJd("Asia/Kolkata", Date.UTC(2026, 6, 15, 18, 29)), A.jdFromDate(15, 7, 2026));
check("New Delhi (UTC+5:30) 00:01 ngày 16/7/2026", A.todayJd("Asia/Kolkata", Date.UTC(2026, 6, 15, 18, 31)), A.jdFromDate(16, 7, 2026));

// Sóc gần ranh giới ngày dương lịch giữa các múi giờ
const laDec8 = A.solar2lunar(8, 12, 2026, A.tzFn("America/Los_Angeles"));
const vnDec8 = A.solar2lunar(8, 12, 2026, VN);
const vnDec9 = A.solar2lunar(9, 12, 2026, VN);
check("Ranh giới sóc 8/12/2026: LA là mùng 1, VN chưa mùng 1, 9/12 VN mới mùng 1",
  laDec8.day === 1 && vnDec8.day !== 1 && vnDec9.day === 1, true);

// Khớp ngày âm liên tục 2025–2027 và đối chiếu kỳ sóc năm 2026 trên cả 7 thành phố
let dstBad = 0, socBad = 0;
const jd2025 = A.jdFromDate(1, 1, 2025), jd2027 = A.jdFromDate(31, 12, 2027);
const jd2026Start = A.jdFromDate(1, 1, 2026) - 0.5, jd2026End = A.jdFromDate(1, 1, 2027) - 0.5;
for (const [, zone] of cities) {
  const tz = A.tzFn(zone);
  let p = null;
  for (let jd = jd2025; jd <= jd2027; jd++) {
    const d = A.jdToDate(jd), r = A.solar2lunar(d[0], d[1], d[2], tz);
    if (r.day < 1 || r.day > r.monthLen || (r.monthLen !== 29 && r.monthLen !== 30) || (p && r.day !== 1 && r.day !== p.day + 1)) {
      dstBad++;
    }
    p = r;
  }
  const phases = A.phasesWithLocal(jd2026Start, jd2026End, zone);
  for (const ph of phases) {
    if (ph.full) continue;
    const hm = ph.time.split(":");
    const mins = (+hm[0]) * 60 + (+hm[1]);
    if (mins >= 30 && mins <= 1410 && ph.L.day !== 1) socBad++;
  }
}
check("Ngày âm liên tục 2025–2027 trên cả 7 thành phố (kể cả ngày chuyển DST)", dstBad, 0);
check("Các kỳ sóc năm 2026 khớp mùng 1 âm lịch trên cả 7 thành phố", socBad, 0);

console.log(fail ? fail + " mục SAI" : "Tất cả đúng");
process.exit(fail ? 1 : 0);
