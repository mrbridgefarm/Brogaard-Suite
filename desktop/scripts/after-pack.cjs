const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

/**
 * electron-builder springer indlejrede `node_modules` over inde i `extraResources`.
 * Dette afterPack-hook kopierer `bundle/backend/node_modules` direkte ind i den pakkede
 * app og kører en ægte ESM-import-test af `resources/backend/dist/server.js`, før
 * installeren (NSIS / Portable / AppImage / deb) bliver bygget.
 */
exports.default = async function afterPack(context) {
  const desktopDir = path.resolve(__dirname, '..');
  const srcNodeModules = path.join(desktopDir, 'bundle', 'backend', 'node_modules');
  const resourcesDir =
    context.electronPlatformName === 'darwin'
      ? path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`, 'Contents', 'Resources')
      : path.join(context.appOutDir, 'resources');

  const dstBackendDir = path.join(resourcesDir, 'backend');
  const dstNodeModules = path.join(dstBackendDir, 'node_modules');
  const serverEntry = path.join(dstBackendDir, 'dist', 'server.js');
  const publicIndex = path.join(dstBackendDir, 'public', 'index.html');
  const trayPng = path.join(resourcesDir, 'assets', 'icon.png');
  const trayIco = path.join(resourcesDir, 'assets', 'icon.ico');

  if (!fs.existsSync(srcNodeModules)) {
    throw new Error(`[afterPack] Missing backend node_modules at ${srcNodeModules}`);
  }
  if (!fs.existsSync(serverEntry)) {
    throw new Error(`[afterPack] Missing packaged server entrypoint at ${serverEntry}`);
  }
  if (!fs.existsSync(publicIndex)) {
    throw new Error(`[afterPack] Missing packaged frontend entry at ${publicIndex}`);
  }
  if (!fs.existsSync(trayPng) || !fs.existsSync(trayIco)) {
    throw new Error(`[afterPack] Missing packaged tray icons in ${path.join(resourcesDir, 'assets')}`);
  }

  fs.rmSync(dstNodeModules, { recursive: true, force: true });
  fs.cpSync(srcNodeModules, dstNodeModules, {
    recursive: true,
    dereference: true
  });

  // Røg-test: Bekræft at den pakkede ESM backend kan loade alle moduler (express, imapflow, tsdav osv.)
  const mod = await import(pathToFileURL(serverEntry).href);
  if (typeof mod.startSuiteServer !== 'function') {
    throw new Error('[afterPack] Packaged backend loaded, but startSuiteServer export was not found');
  }

  console.log(`[afterPack] Verified packaged backend + node_modules at ${dstBackendDir}`);
};
