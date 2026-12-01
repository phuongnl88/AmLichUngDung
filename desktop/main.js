"use strict";

const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, nativeImage, protocol, net, shell } = require("electron");
const path = require("path");
const fs = require("fs");
const { pathToFileURL } = require("url");

const APP_ID = "vn.amlich.ungdung.desktop";
const START_HIDDEN = process.argv.includes("--hidden");

// Dang ky giao thuc noi bo app:// de fetch() va IndexedDB chay on dinh ngoai tuyen
protocol.registerSchemesAsPrivileged([
  {
    scheme: "app",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true
    }
  }
]);

let mainWindow = null;
let tray = null;
let isQuitting = false;
let notifiedTrayOnce = false;
let scheduledItems = [];
let firedKeys = new Set();

function resolveResource(localName, fallbackSegments) {
  const localPath = path.join(__dirname, localName);
  if (fs.existsSync(localPath)) return localPath;
  return path.join(__dirname, "..", ...fallbackSegments);
}

const WWW_DIR = resolveResource("www", ["www"]);
const ICON_PATH = resolveResource("icon.png", ["assets", "icon-only.png"]);

// Chi cho phep mo 1 phien ban ung dung cung luc
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    showMainWindow();
  });
}

function showMainWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function openAndNavigate(extra) {
  showMainWindow();
  if (mainWindow && extra) {
    mainWindow.webContents.send("desktop:navigate", extra);
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 420,
    minHeight: 560,
    title: "Âm lịch ứng dụng",
    icon: ICON_PATH,
    show: !START_HIDDEN,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadURL("app://amlich/index.html");

  // Mo link ben ngoai (vi du Dia Ly Lac Viet) bang trinh duyet mac dinh
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: "deny" };
  });

  // Bam nut X se thu nho xuong khay he thong thay vi tat han
  mainWindow.on("close", (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
      if (!notifiedTrayOnce && Notification.isSupported()) {
        notifiedTrayOnce = true;
        new Notification({
          title: "Âm lịch ứng dụng đang chạy ngầm",
          body: "Ứng dụng đã thu nhỏ xuống khay hệ thống (góc phải thanh tác vụ) để tiếp tục nhắc lịch.",
          icon: ICON_PATH
        }).show();
      }
    }
  });
}

function buildTrayMenu() {
  const loginSettings = app.getLoginItemSettings({ args: ["--hidden"] });
  return Menu.buildFromTemplate([
    {
      label: "Mở Lịch",
      click: () => openAndNavigate({ screen: "lich" })
    },
    {
      label: "Lời chào hôm nay",
      click: () => openAndNavigate({ screen: "loichao" })
    },
    { type: "separator" },
    {
      label: "Khởi động cùng Windows",
      type: "checkbox",
      checked: !!loginSettings.openAtLogin,
      click: (menuItem) => {
        app.setLoginItemSettings({
          openAtLogin: menuItem.checked,
          args: ["--hidden"]
        });
      }
    },
    { type: "separator" },
    {
      label: "Thoát hoàn toàn",
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);
}

function createTray() {
  let trayImg = nativeImage.createFromPath(ICON_PATH);
  if (!trayImg.isEmpty()) {
    trayImg = trayImg.resize({ width: 16, height: 16 });
  }
  tray = new Tray(trayImg);
  tray.setToolTip("Âm lịch ứng dụng");
  tray.setContextMenu(buildTrayMenu());

  tray.on("click", () => {
    if (!mainWindow) return;
    if (mainWindow.isVisible() && mainWindow.isFocused()) {
      mainWindow.hide();
    } else {
      showMainWindow();
    }
  });

  tray.on("right-click", () => {
    tray.setContextMenu(buildTrayMenu());
    tray.popUpContextMenu();
  });
}

function checkDueNotifications() {
  if (!Notification.isSupported() || !scheduledItems.length) return;
  const now = Date.now();
  const MAX_LATE_MS = 6 * 3600 * 1000;

  for (const item of scheduledItems) {
    if (!item || !item.atMs) continue;
    const key = item.id + "_" + item.atMs;
    if (firedKeys.has(key)) continue;

    if (now >= item.atMs && (now - item.atMs) < MAX_LATE_MS) {
      firedKeys.add(key);
      const notif = new Notification({
        title: item.title || "Âm lịch ứng dụng",
        body: item.body || "",
        icon: ICON_PATH
      });
      notif.on("click", () => {
        openAndNavigate(item.extra || { screen: "lich" });
      });
      notif.show();
    }
  }
}

ipcMain.on("desktop:sync-schedule", (_event, list) => {
  if (!Array.isArray(list)) return;
  scheduledItems = list;
  checkDueNotifications();
});

app.whenReady().then(() => {
  if (!gotLock) return;

  if (process.platform === "win32") {
    app.setAppUserModelId(APP_ID);
  }

  protocol.handle("app", (request) => {
    const reqUrl = new URL(request.url);
    let relPath = decodeURIComponent(reqUrl.pathname || "/");
    if (relPath === "/" || relPath === "") relPath = "/index.html";
    const safePath = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, "");
    const fullPath = path.join(WWW_DIR, safePath);
    return net.fetch(pathToFileURL(fullPath).toString());
  });

  createWindow();
  createTray();
  setInterval(checkDueNotifications, 30000);
});

app.on("before-quit", () => {
  isQuitting = true;
});

app.on("window-all-closed", () => {
  if (isQuitting) app.quit();
});
