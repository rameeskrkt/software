const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld("folioDesktop", {
  isDesktop: true,
  platform: process.platform
});
