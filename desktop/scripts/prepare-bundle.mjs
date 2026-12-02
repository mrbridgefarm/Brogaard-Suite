import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const desktopDir = path.resolve(__dirname, '..');
const repoRoot = path.resolve(desktopDir, '..');
const frontendDist = path.join(repoRoot, 'frontend', 'dist');
const backendDir = path.join(repoRoot, 'backend');
const backendDist = path.join(backendDir, 'dist');
const backendPkg = path.join(backendDir, 'package.json');
const backendNodeModules = path.join(backendDir, 'node_modules');
const bundleBackendDir = path.join(desktopDir, 'bundle', 'backend');

function ensureExists(targetPath, label) {
  if (!fs.existsSync(targetPath)) {
    throw new Error(`Missing required build output (${label}): ${targetPath}`);
  }
}

ensureExists(frontendDist, 'frontend/dist (run frontend build first)');
ensureExists(backendPkg, 'backend/package.json');
ensureExists(backendDist, 'backend/dist (run backend build first)');
ensureExists(backendNodeModules, 'backend/node_modules (run npm install in backend first)');

fs.rmSync(bundleBackendDir, { recursive: true, force: true });
fs.mkdirSync(bundleBackendDir, { recursive: true });

fs.copyFileSync(backendPkg, path.join(bundleBackendDir, 'package.json'));
fs.cpSync(backendDist, path.join(bundleBackendDir, 'dist'), { recursive: true });
fs.cpSync(backendNodeModules, path.join(bundleBackendDir, 'node_modules'), {
  recursive: true,
  dereference: true,
  filter: (src) => !src.split(path.sep).includes('.bin')
});
fs.cpSync(frontendDist, path.join(bundleBackendDir, 'public'), { recursive: true });

console.log(`[desktop] Prepared bundle at ${bundleBackendDir}`);
