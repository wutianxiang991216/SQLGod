import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const cscPath = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const exeName = `SQLGod-${pkg.version}-windows-x64-lite.exe`;
const releaseDir = path.join(rootDir, 'release');
const outExe = path.join(releaseDir, exeName);
const csFile = path.join(rootDir, 'scripts', 'lite-launcher.cs');
const iconFile = path.join(rootDir, 'build', 'icon.ico');

if (!fs.existsSync(cscPath)) {
  console.error(`Missing .NET compiler at ${cscPath}`);
  process.exit(1);
}

fs.mkdirSync(releaseDir, { recursive: true });

const args = [
  '/nologo',
  '/target:winexe',
  '/optimize+',
  '/utf8output',
  '/codepage:65001',
  `/win32icon:${iconFile}`,
  '/r:System.Windows.Forms.dll',
  '/r:System.Drawing.dll',
  '/r:System.Net.Http.dll',
  `/out:${outExe}`,
  csFile,
];

console.log(`Compiling ${exeName}...`);
execFileSync(cscPath, args, { stdio: 'inherit', cwd: rootDir });
const stat = fs.statSync(outExe);
console.log(`Built ${outExe} (${(stat.size / 1024).toFixed(1)} KB)`);
