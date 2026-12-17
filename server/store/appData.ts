import fs from 'fs';
import os from 'os';
import path from 'path';

export function getAppDataDir(): string {
  const override = process.env.SQLGOD_DATA_DIR || process.env.NAVICAT_STUDIO_DATA_DIR;
  if (override && override.trim()) {
    fs.mkdirSync(override, { recursive: true });
    return override;
  }

  const baseDir =
    process.platform === 'win32'
      ? process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
      : process.platform === 'darwin'
        ? path.join(os.homedir(), 'Library', 'Application Support')
        : process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');

  const legacyDir = path.join(baseDir, 'navicat-studio');
  const dir = fs.existsSync(legacyDir) ? legacyDir : path.join(baseDir, 'sqlgod');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getDemoDatabasesDir(): string {
  const dir = path.join(getAppDataDir(), 'demo-databases');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
