(function (root) {
  "use strict";

  // 1. Ngày nghỉ lễ, ngày kỷ niệm Việt Nam & quốc tế phổ biến (Dương lịch - không gồm lễ Kitô giáo)
  var SOLAR_HOLIDAYS = [
    { month: 1, day: 1, title: "Tết Dương lịch", major: true },
    { month: 2, day: 3, title: "Ngày thành lập Đảng Cộng sản Việt Nam (3/2)", major: false },
    { month: 2, day: 27, title: "Ngày Thầy thuốc Việt Nam (27/2)", major: false },
    { month: 3, day: 8, title: "Ngày Quốc tế Phụ nữ (8/3)", major: false },
    { month: 3, day: 26, title: "Ngày thành lập Đoàn TNCS Hồ Chí Minh (26/3)", major: false },
    { month: 4, day: 30, title: "Ngày Giải phóng miền Nam, thống nhất đất nước (30/4)", major: true },
    { month: 5, day: 1, title: "Ngày Quốc tế Lao động (1/5)", major: true },
    { month: 5, day: 7, title: "Ngày Chiến thắng Điện Biên Phủ (7/5)", major: false },
    { month: 5, day: 19, title: "Ngày sinh Chủ tịch Hồ Chí Minh (19/5)", major: false },
    { month: 6, day: 1, title: "Ngày Quốc tế Thiếu nhi (1/6)", major: false },
    { month: 6, day: 6, title: "Ngày Người cao tuổi Việt Nam (6/6)", major: false },
    { month: 6, day: 21, title: "Ngày Báo chí Cách mạng Việt Nam (21/6)", major: false },
    { month: 6, day: 28, title: "Ngày Gia đình Việt Nam (28/6)", major: false },
    { month: 7, day: 27, title: "Ngày Thương binh - Liệt sĩ (27/7)", major: false },
    { month: 8, day: 19, title: "Ngày Cách mạng Tháng Tám thành công (19/8)", major: false },
    { month: 9, day: 2, title: "Ngày Quốc khánh nước CHXHCN Việt Nam (2/9)", major: true },
    { month: 10, day: 10, title: "Ngày Giải phóng Thủ đô (10/10)", major: false },
    { month: 10, day: 13, title: "Ngày Doanh nhân Việt Nam (13/10)", major: false },
    { month: 10, day: 20, title: "Ngày Phụ nữ Việt Nam (20/10)", major: false },
    { month: 11, day: 9, title: "Ngày Pháp luật Việt Nam (9/11)", major: false },
    { month: 11, day: 18, title: "Ngày Đại đoàn kết toàn dân tộc (18/11)", major: false },
    { month: 11, day: 20, title: "Ngày Nhà giáo Việt Nam (20/11)", major: false },
    { month: 11, day: 24, title: "Ngày Văn hóa Việt Nam (24/11)", major: false },
    { month: 12, day: 19, title: "Ngày Toàn quốc kháng chiến (19/12)", major: false },
    { month: 12, day: 22, title: "Ngày thành lập Quân đội Nhân dân Việt Nam (22/12)", major: false }
  ];

  // 2. Ngày lễ truyền thống Việt Nam & giỗ kỵ Anh hùng Dân tộc (Âm lịch - tính theo tháng chính)
  var LUNAR_HOLIDAYS = [
    { month: 1, day: 1, title: "Mùng 1 Tết Nguyên Đán", major: true },
    { month: 1, day: 2, title: "Mùng 2 Tết Nguyên Đán", major: true },
    { month: 1, day: 3, title: "Mùng 3 Tết Nguyên Đán", major: true },
    { month: 1, day: 5, title: "Kỷ niệm Chiến thắng Ngọc Hồi - Đống Đa (Vua Quang Trung)", major: false },
    { month: 1, day: 6, title: "Lễ hội đền Hai Bà Trưng (Mê Linh - ngày tế cờ khởi nghĩa)", major: false },
    { month: 1, day: 7, title: "Lễ Khai hạ (hạ cây nêu)", major: false },
    { month: 1, day: 15, title: "Tết Nguyên Tiêu (Rằm tháng Giêng)", major: false },
    { month: 1, day: 18, title: "Ngày giỗ Đức Vua Ngô Quyền", major: false },
    { month: 2, day: 22, title: "Ngày giỗ Bà Triệu (Triệu Thị Trinh)", major: false },
    { month: 3, day: 3, title: "Tết Hàn Thực (3/3 âm lịch)", major: false },
    { month: 3, day: 6, title: "Ngày giỗ Hai Bà Trưng (Lễ hội đền Hát Môn, Phúc Thọ, Hà Nội)", major: false },
    { month: 3, day: 10, title: "Giỗ Tổ Hùng Vương (10/3 âm lịch)", major: true },
    { month: 5, day: 5, title: "Tết Đoan Ngọ (5/5 âm lịch)", major: false },
    { month: 7, day: 15, title: "Lễ Vu Lan báo hiếu (Rằm tháng Bảy)", major: true },
    { month: 7, day: 21, title: "Ngày giỗ Chủ tịch Hồ Chí Minh (21/7 âm lịch)", major: false },
    { month: 7, day: 29, title: "Ngày giỗ Hoàng đế Quang Trung (Nguyễn Huệ)", major: false },
    { month: 8, day: 15, title: "Tết Trung Thu (Rằm tháng Tám)", major: false },
    { month: 8, day: 16, title: "Ngày giỗ Anh hùng dân tộc Nguyễn Trãi", major: false },
    { month: 8, day: 20, title: "Ngày giỗ Đức Thánh Trần (Hưng Đạo Đại Vương Trần Quốc Tuấn)", major: false },
    { month: 8, day: 21, title: "Ngày giỗ Anh hùng dân tộc Lê Lai", major: false },
    { month: 8, day: 22, title: "Ngày giỗ Vua Lê Thái Tổ (Lê Lợi)", major: false },
    { month: 9, day: 9, title: "Tết Trùng Cửu (9/9 âm lịch)", major: false },
    { month: 10, day: 15, title: "Tết Cơm mới / Thường Tân (Rằm Hạ Nguyên 15/10 âm lịch)", major: false },
    { month: 12, day: 23, title: "Lễ tiễn Ông Công Ông Táo (23 tháng Chạp)", major: false },
    { month: 12, day: 25, title: "Lễ Chạp mả / Tạ mộ cuối năm (25 tháng Chạp)", major: false },
    { month: 12, day: 30, title: "Tất niên / Giao thừa (cuối năm âm lịch)", major: true, endOfMonth: true }
  ];

  // 3. Ngày vía chư Phật, Bồ Tát, Tổ sư & Tuần lễ Phật Đản Vesak (Âm lịch - tính theo tháng chính)
  var BUDDHIST_DAYS = [
    { month: 1, day: 1, title: "Ngày vía Đức Phật Di Lặc đản sinh" },
    { month: 1, day: 15, title: "Lễ Thượng Nguyên (Rằm tháng Giêng)" },
    { month: 2, day: 8, title: "Ngày Đức Phật Thích Ca Mâu Ni xuất gia" },
    { month: 2, day: 15, title: "Ngày Đức Phật Thích Ca Mâu Ni nhập Niết-bàn" },
    { month: 2, day: 19, title: "Ngày vía Bồ Tát Quán Thế Âm đản sinh" },
    { month: 2, day: 21, title: "Ngày vía Bồ Tát Phổ Hiền đản sinh" },
    { month: 3, day: 16, title: "Ngày vía Bồ Tát Chuẩn Đề đản sinh" },
    { month: 4, day: 4, title: "Ngày vía Bồ Tát Văn Thù Sư Lợi đản sinh" },
    { month: 4, day: 8, title: "Khai mạc Tuần lễ Phật Đản (Vesak)" },
    { month: 4, day: 9, title: "Tuần lễ Phật Đản (Vesak)", silent: true },
    { month: 4, day: 10, title: "Tuần lễ Phật Đản (Vesak)", silent: true },
    { month: 4, day: 11, title: "Tuần lễ Phật Đản (Vesak)", silent: true },
    { month: 4, day: 12, title: "Tuần lễ Phật Đản (Vesak)", silent: true },
    { month: 4, day: 13, title: "Tuần lễ Phật Đản (Vesak)", silent: true },
    { month: 4, day: 14, title: "Tuần lễ Phật Đản (Vesak)", silent: true },
    { month: 4, day: 15, title: "Chính lễ Đại lễ Phật Đản (Vesak)" },
    { month: 4, day: 20, title: "Lễ tưởng niệm Bồ Tát Thích Quảng Đức vị pháp thiêu thân" },
    { month: 6, day: 3, title: "Ngày vía Hộ Pháp Vi Đà Bồ Tát" },
    { month: 6, day: 19, title: "Ngày vía Bồ Tát Quán Thế Âm thành đạo" },
    { month: 7, day: 13, title: "Ngày vía Bồ Tát Đại Thế Chí đản sinh" },
    { month: 7, day: 15, title: "Đại lễ Vu Lan - Tự Tứ (Phật Hoan Hỷ)" },
    { month: 7, day: 24, title: "Ngày vía Bồ Tát Long Thọ" },
    { month: 7, day: 30, title: "Ngày vía Bồ Tát Địa Tạng Vương đản sinh", endOfMonth: true },
    { month: 8, day: 3, title: "Ngày giỗ Lục Tổ Huệ Năng (viên tịch)" },
    { month: 8, day: 22, title: "Ngày vía Đức Phật Nhiên Đăng đản sinh" },
    { month: 9, day: 19, title: "Ngày vía Bồ Tát Quán Thế Âm xuất gia" },
    { month: 9, day: 30, title: "Ngày vía Đức Phật Dược Sư đản sinh", endOfMonth: true },
    { month: 10, day: 5, title: "Ngày giỗ Sơ Tổ Bồ Đề Đạt Ma" },
    { month: 10, day: 15, title: "Lễ Hạ Nguyên (Rằm tháng Mười)" },
    { month: 11, day: 1, title: "Ngày giỗ Tổ Trúc Lâm Đại Đầu Đà (Phật hoàng Trần Nhân Tông)" },
    { month: 11, day: 17, title: "Ngày vía Đức Phật A Di Đà đản sinh" },
    { month: 12, day: 8, title: "Ngày Đức Phật Thích Ca Mâu Ni thành đạo (Lễ Thành Đạo)" },
    { month: 12, day: 29, title: "Ngày vía Bồ Tát Hoa Nghiêm" }
  ];

  // 4. Các ngày hội chùa lớn tiêu biểu của Việt Nam (Âm lịch - tính theo tháng chính)
  var TEMPLE_FESTIVALS = [
    { month: 1, day: 4, title: "Hội Xuân Chùa Keo (Thái Bình), Chùa Phật Tích (Bắc Ninh), Chùa Trăm Gian (Hà Nội) & Khai hội Chùa Bà Đen (Tây Ninh)" },
    { month: 1, day: 6, title: "Khai hội Chùa Hương (Hà Nội) & Chùa Bái Đính (Ninh Bình)" },
    { month: 1, day: 8, title: "Hội Chùa Đậu (Thường Tín, Hà Nội)" },
    { month: 1, day: 10, title: "Khai hội Xuân Yên Tử (Quảng Ninh)" },
    { month: 1, day: 12, title: "Chính hội Chùa Bối Khê (Thanh Oai, Hà Nội) & Khai hội Chùa Tam Chúc (Hà Nam)" },
    { month: 1, day: 16, title: "Chính hội Xuân Chùa Côn Sơn (Hải Dương)" },
    { month: 2, day: 14, title: "Hội Chùa Vĩnh Nghiêm (Bắc Giang)" },
    { month: 2, day: 19, title: "Lễ hội Quán Thế Âm - Ngũ Hành Sơn (Đà Nẵng)" },
    { month: 3, day: 6, title: "Chính hội Chùa Tây Phương (Thạch Thất, Hà Nội)" },
    { month: 3, day: 7, title: "Chính hội Chùa Thầy & Chùa Láng (Hà Nội)" },
    { month: 3, day: 24, title: "Hội Chùa Bút Tháp (Bắc Ninh)" },
    { month: 4, day: 8, title: "Hội Chùa Dâu (Bắc Ninh)" },
    { month: 5, day: 5, title: "Chính lễ Vía Bà Đen (Núi Bà Đen, Tây Ninh)" },
    { month: 9, day: 14, title: "Chính hội mùa thu Chùa Keo (Thái Bình)" },
    { month: 9, day: 15, title: "Chính hội Chùa Cổ Lễ (Nam Định)" }
  ];

  function isLastDayOfLunarMonth(jd, zone) {
    var A = root.AmLich;
    if (!A) return false;
    var nextInfo = A.dayInfo(jd + 1, zone);
    return !!(nextInfo && nextInfo.L && nextInfo.L.day === 1);
  }

  function matchLunarEntry(entry, jd, zone, L) {
    if (L.leap) return null;
    if (entry.month !== L.month) return null;
    if (entry.day === L.day) {
      return {
        title: entry.title,
        major: !!entry.major,
        silent: !!entry.silent,
        shortMonthAdjusted: false
      };
    }
    if (entry.endOfMonth && entry.day === 30 && L.day === 29 && isLastDayOfLunarMonth(jd, zone)) {
      return {
        title: entry.title,
        major: !!entry.major,
        silent: !!entry.silent,
        shortMonthAdjusted: true
      };
    }
    return null;
  }

  function getFloatingSolarHolidays(sd, jd) {
    // wd: 0 = Chủ nhật
    var wd = (jd + 1) % 7;
    if (wd !== 0) return [];
    var out = [];
    // Ngày của Mẹ: Chủ nhật thứ 2 của tháng 5
    if (sd[1] === 5 && sd[0] >= 8 && sd[0] <= 14) {
      out.push({ title: "Ngày của Mẹ (Chủ nhật thứ 2 tháng 5)", calendar: "solar", major: false, silent: false, shortMonthAdjusted: false });
    }
    // Ngày của Cha: Chủ nhật thứ 3 của tháng 6
    if (sd[1] === 6 && sd[0] >= 15 && sd[0] <= 21) {
      out.push({ title: "Ngày của Cha (Chủ nhật thứ 3 tháng 6)", calendar: "solar", major: false, silent: false, shortMonthAdjusted: false });
    }
    return out;
  }

  function getSpecialDaysOnJd(jd, zone) {
    var A = root.AmLich;
    if (!A) return { holidays: [], buddhist: [], temples: [] };

    var info = A.dayInfo(jd, zone);
    var sd = info.sd;
    var L = info.L;
    var holidays = getFloatingSolarHolidays(sd, jd);
    var buddhist = [];
    var temples = [];
    var i, m;

    for (i = 0; i < SOLAR_HOLIDAYS.length; i++) {
      var sh = SOLAR_HOLIDAYS[i];
      if (sh.day === sd[0] && sh.month === sd[1]) {
        holidays.push({
          title: sh.title,
          calendar: "solar",
          major: !!sh.major,
          silent: false,
          shortMonthAdjusted: false
        });
      }
    }

    for (i = 0; i < LUNAR_HOLIDAYS.length; i++) {
      m = matchLunarEntry(LUNAR_HOLIDAYS[i], jd, zone, L);
      if (m) {
        holidays.push({
          title: m.title,
          calendar: "lunar",
          major: m.major,
          silent: m.silent,
          shortMonthAdjusted: m.shortMonthAdjusted
        });
      }
    }

    for (i = 0; i < BUDDHIST_DAYS.length; i++) {
      m = matchLunarEntry(BUDDHIST_DAYS[i], jd, zone, L);
      if (m) {
        buddhist.push({
          title: m.title,
          calendar: "lunar",
          silent: m.silent,
          shortMonthAdjusted: m.shortMonthAdjusted
        });
      }
    }

    for (i = 0; i < TEMPLE_FESTIVALS.length; i++) {
      m = matchLunarEntry(TEMPLE_FESTIVALS[i], jd, zone, L);
      if (m) {
        temples.push({
          title: m.title,
          calendar: "lunar",
          silent: false,
          shortMonthAdjusted: m.shortMonthAdjusted
        });
      }
    }

    return { holidays: holidays, buddhist: buddhist, temples: temples };
  }

  root.AmLichFestivals = {
    SOLAR_HOLIDAYS: SOLAR_HOLIDAYS,
    LUNAR_HOLIDAYS: LUNAR_HOLIDAYS,
    BUDDHIST_DAYS: BUDDHIST_DAYS,
    TEMPLE_FESTIVALS: TEMPLE_FESTIVALS,
    getSpecialDaysOnJd: getSpecialDaysOnJd
  };
})(window);
