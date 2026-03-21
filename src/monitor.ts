import { exec } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import fs from 'fs';

const execAsync = promisify(exec);

// FM process names to detect (lowercase for comparison)
const FM_PROCESS_NAMES = [
  'fm.exe',
  'fm2024.exe',
  'fm2025.exe',
  'fm2026.exe',
  'football manager',
];

export interface MonitorState {
  isMonitoring: boolean;
  isFmRunning: boolean;
  lastScreenshot: string | null;
  lastScreenshotTime: number | null;
  screenshotCount: number;
  intervalMs: number;
  seasonId: number | null;
}

let monitorInterval: ReturnType<typeof setInterval> | null = null;
let state: MonitorState = {
  isMonitoring: false,
  isFmRunning: false,
  lastScreenshot: null,
  lastScreenshotTime: null,
  screenshotCount: 0,
  intervalMs: 30000, // default 30s
  seasonId: null,
};

// Callback for when a screenshot is captured
let onScreenshotCallback: ((base64Image: string) => Promise<void>) | null = null;

/**
 * Detect if Football Manager is running (Windows via tasklist, Linux via ps)
 */
export async function detectFmProcess(): Promise<boolean> {
  try {
    const isWindows = process.platform === 'win32';

    if (isWindows) {
      // Use WMIC for more reliable detection, fallback to tasklist
      try {
        const { stdout } = await execAsync(
          'wmic process get name /format:csv',
          { timeout: 5000 }
        );
        const lowerOut = stdout.toLowerCase();
        const found = FM_PROCESS_NAMES.some(name => lowerOut.includes(name));
        console.log(`[monitor] WMIC detect: found=${found}`);
        return found;
      } catch {
        // Fallback to tasklist with filter for better performance
        const checks = await Promise.any(
          FM_PROCESS_NAMES.filter(n => n.endsWith('.exe')).map(async (name) => {
            const { stdout } = await execAsync(
              `tasklist /FI "IMAGENAME eq ${name}" /NH`,
              { timeout: 5000 }
            );
            if (stdout.toLowerCase().includes(name)) return true;
            throw new Error('not found');
          })
        ).catch(() => false);
        console.log(`[monitor] tasklist detect: found=${checks}`);
        return !!checks;
      }
    } else {
      const { stdout } = await execAsync('ps aux', { timeout: 5000 });
      const lowerOut = stdout.toLowerCase();
      return FM_PROCESS_NAMES.some(name => lowerOut.includes(name));
    }
  } catch (error: any) {
    console.error('[monitor] Detection error:', error.message);
    return false;
  }
}

/**
 * Capture a screenshot and return it as base64 data URL
 */
export async function captureScreenshot(): Promise<string> {
  // Dynamic import for screenshot-desktop (CommonJS module)
  const screenshot = (await import('screenshot-desktop')).default;

  const imgBuffer: Buffer = await screenshot({ format: 'png' });
  const base64 = imgBuffer.toString('base64');
  return `data:image/png;base64,${base64}`;
}

/**
 * Start monitoring: periodically check if FM is running and capture screenshots
 */
export function startMonitoring(
  seasonId: number,
  intervalMs: number,
  onScreenshot: (base64Image: string) => Promise<void>
): MonitorState {
  if (state.isMonitoring) {
    return state;
  }

  state.isMonitoring = true;
  state.seasonId = seasonId;
  state.intervalMs = intervalMs;
  state.screenshotCount = 0;
  onScreenshotCallback = onScreenshot;

  console.log(`[monitor] Starting auto-monitor for season ${seasonId}, interval=${intervalMs}ms`);

  monitorInterval = setInterval(async () => {
    try {
      // Check if FM is running
      const fmRunning = await detectFmProcess();
      state.isFmRunning = fmRunning;

      if (!fmRunning) {
        console.log('[monitor] FM not detected, skipping screenshot');
        return;
      }

      // Capture screenshot
      console.log('[monitor] FM detected, capturing screenshot...');
      const screenshot = await captureScreenshot();
      state.lastScreenshot = screenshot;
      state.lastScreenshotTime = Date.now();
      state.screenshotCount++;

      console.log(`[monitor] Screenshot #${state.screenshotCount} captured`);

      // Send to callback for processing
      if (onScreenshotCallback) {
        await onScreenshotCallback(screenshot);
      }
    } catch (error: any) {
      console.error('[monitor] Error during monitoring cycle:', error.message);
    }
  }, intervalMs);

  return state;
}

/**
 * Stop monitoring
 */
export function stopMonitoring(): MonitorState {
  if (monitorInterval) {
    clearInterval(monitorInterval);
    monitorInterval = null;
  }
  state.isMonitoring = false;
  onScreenshotCallback = null;
  console.log('[monitor] Monitoring stopped');
  return state;
}

/**
 * Get current monitor state
 */
export function getMonitorState(): MonitorState {
  return { ...state };
}

/**
 * Take a single manual screenshot (without monitoring loop)
 */
export async function takeManualScreenshot(): Promise<string> {
  return captureScreenshot();
}
