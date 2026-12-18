import fs from 'fs';
import path from 'path';
import { sanitizePreferencesPatch, type UserPreferences } from '../../shared/preferences';
import { getAppDataDir } from './appData';

export function getPreferencesFile(): string {
  return path.join(getAppDataDir(), 'preferences.json');
}

export function readUserPreferences(): UserPreferences {
  const file = getPreferencesFile();
  try {
    if (!fs.existsSync(file)) return {};
    const raw = fs.readFileSync(file, 'utf8');
    if (!raw.trim()) return {};
    return sanitizePreferencesPatch(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function saveUserPreferencesPatch(rawPatch: unknown): UserPreferences {
  const current = readUserPreferences();
  const patch = sanitizePreferencesPatch(rawPatch);

  const merged: UserPreferences = {
    ...current,
    ...patch,
  };
  if (patch.fontSettings) {
    merged.fontSettings = {
      ...(current.fontSettings || {}),
      ...patch.fontSettings,
    };
  }
  if ('skippedUpdateVersion' in patch) {
    merged.skippedUpdateVersion = patch.skippedUpdateVersion;
  }

  const file = getPreferencesFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const serialized = JSON.stringify(merged, null, 2);
  const tmpFile = `${file}.${process.pid}.${Date.now()}.tmp`;

  try {
    fs.writeFileSync(tmpFile, serialized, 'utf8');
    fs.renameSync(tmpFile, file);
  } catch {
    try {
      fs.writeFileSync(file, serialized, 'utf8');
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  }

  return merged;
}

export function replaceUserPreferences(raw: unknown): UserPreferences {
  const next = sanitizePreferencesPatch(raw);
  const file = getPreferencesFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const serialized = JSON.stringify(next, null, 2);
  const tmpFile = `${file}.${process.pid}.${Date.now()}.tmp`;

  try {
    fs.writeFileSync(tmpFile, serialized, 'utf8');
    fs.renameSync(tmpFile, file);
  } catch {
    try {
      fs.writeFileSync(file, serialized, 'utf8');
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  }

  return next;
}
