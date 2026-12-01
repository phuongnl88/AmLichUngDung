"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("AmLichDesktop", {
  syncSchedule: (list) => {
    ipcRenderer.send("desktop:sync-schedule", Array.isArray(list) ? list : []);
  },
  onNavigate: (callback) => {
    if (typeof callback !== "function") return;
    ipcRenderer.on("desktop:navigate", (_event, extra) => {
      callback(extra);
    });
  }
});
