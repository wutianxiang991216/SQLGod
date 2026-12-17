import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sanitizePreferencesPatch } from '../shared/preferences';
import { connectionManager } from '../server/drivers/connectionManager';

describe('Preferences Disk Persistence across Port Restarts', () => {
  let tmpDataDir: string;
  let serverA: http.Server | null = null;
  let serverB: http.Server | null = null;

  beforeAll(() => {
    tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sqlgod-pref-test-'));
    process.env.NAVICAT_STUDIO_DATA_DIR = tmpDataDir;
  });

  afterAll(async () => {
    await connectionManager.closeAll();
    for (const srv of [serverA, serverB]) {
      if (!srv) continue;
      if (typeof srv.closeAllConnections === 'function') {
        srv.closeAllConnections();
      }
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
    delete process.env.NAVICAT_STUDIO_DATA_DIR;
  });

  it('sanitizes untrusted preference patches and clamps bounds safely', () => {
    const clean = sanitizePreferencesPatch({
      theme: 'dark',
      uiZoom: 1.9,
      sidebarWidth: 999,
      infoPaneWidth: 50,
      autoCheckUpdates: false,
      skippedUpdateVersion: null,
      unknownKey: 'drop-me',
      fontSettings: {
        uiFontFamily: '  "SimSun", serif  ',
        uiFontSize: 99,
        editorFontFamily: '   ',
        editorFontSize: 3,
        gridFontSize: 13.6,
      },
    });

    expect(clean).toEqual({
      theme: 'dark',
      uiZoom: 1.5,
      sidebarWidth: 460,
      infoPaneWidth: 176,
      autoCheckUpdates: false,
      skippedUpdateVersion: null,
      fontSettings: {
        uiFontFamily: '"SimSun", serif',
        uiFontSize: 16,
        editorFontSize: 11,
        gridFontSize: 14,
      },
    });
    expect(sanitizePreferencesPatch('not-an-object')).toEqual({});
    expect(sanitizePreferencesPatch({ fontSettings: { uiFontFamily: '   ' } })).toEqual({});
  });

  it('persists fonts and preferences in appDataDir across restarts on different ports', async () => {
    const { startServer } = await import('../server/index');

    const startedA = await startServer(0);
    serverA = startedA.server;
    const baseA = `http://127.0.0.1:${startedA.port}`;

    const initialRes = await fetch(`${baseA}/api/system/preferences`).then((r) => r.json());
    expect(initialRes.preferences).toEqual({});

    const putRes = await fetch(`${baseA}/api/system/preferences`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        theme: 'dark',
        uiZoom: 1.25,
        fontSettings: {
          uiFontFamily: '"SimSun", serif',
          uiFontSize: 15,
          editorFontFamily: 'Consolas, monospace',
          editorFontSize: 16,
        },
        skippedUpdateVersion: '1.2.0',
        autoCheckUpdates: false,
      }),
    }).then((r) => r.json());

    expect(putRes.preferences.theme).toBe('dark');
    expect(putRes.preferences.fontSettings.uiFontFamily).toBe('"SimSun", serif');

    // Partial update must deep-merge fontSettings without wiping existing keys
    const mergedRes = await fetch(`${baseA}/api/system/preferences`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fontSettings: {
          gridFontSize: 14,
        },
      }),
    }).then((r) => r.json());

    expect(mergedRes.preferences.fontSettings).toEqual({
      uiFontFamily: '"SimSun", serif',
      uiFontSize: 15,
      editorFontFamily: 'Consolas, monospace',
      editorFontSize: 16,
      gridFontSize: 14,
    });

    // Clear skippedUpdateVersion explicitly to null
    const clearedRes = await fetch(`${baseA}/api/system/preferences`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ skippedUpdateVersion: null }),
    }).then((r) => r.json());
    expect(clearedRes.preferences.skippedUpdateVersion).toBeNull();

    if (typeof serverA.closeAllConnections === 'function') {
      serverA.closeAllConnections();
    }
    await new Promise<void>((resolve) => serverA!.close(() => resolve()));
    serverA = null;

    // Restart brand new server instance on a different random port
    const startedB = await startServer(0);
    serverB = startedB.server;
    expect(startedB.port).not.toBe(startedA.port);
    const baseB = `http://127.0.0.1:${startedB.port}`;

    const reloadedRes = await fetch(`${baseB}/api/system/preferences`).then((r) => r.json());
    expect(reloadedRes.preferences).toEqual({
      theme: 'dark',
      uiZoom: 1.25,
      autoCheckUpdates: false,
      skippedUpdateVersion: null,
      fontSettings: {
        uiFontFamily: '"SimSun", serif',
        uiFontSize: 15,
        editorFontFamily: 'Consolas, monospace',
        editorFontSize: 16,
        gridFontSize: 14,
      },
    });
  });
});
