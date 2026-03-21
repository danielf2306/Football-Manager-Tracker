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
        // Parse CSV lines and match exact process names to avoid false positives
        // WMIC CSV format: "Node,Name" with each process on its own line
        const lines = stdout.toLowerCase().split(/[\r\n]+/);
        const processNames = lines.map(line => {
          const parts = line.split(',');
          return parts[parts.length - 1]?.trim() || '';
        }).filter(Boolean);
        const found = FM_PROCESS_NAMES.some(name =>
          processNames.some(proc => proc === name || (name === 'football manager' && proc.includes('football manager')))
        );
        console.log(`[monitor] WMIC detect: found=${found}, processes checked: ${processNames.length}`);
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
 * Start monitoring: requires FM to be running first, then periodically captures screenshots.
 * Auto-stops if FM is closed.
 */
export async function startMonitoring(
  seasonId: number,
  intervalMs: number,
  onScreenshot: (base64Image: string) => Promise<void>
): Promise<MonitorState> {
  if (state.isMonitoring) {
    return state;
  }

  // MUST detect FM running before allowing monitoring to start
  const fmRunning = await detectFmProcess();
  if (!fmRunning) {
    state.isFmRunning = false;
    throw new Error('Football Manager is not running. Please open the game before starting the monitor.');
  }

  state.isMonitoring = true;
  state.isFmRunning = true;
  state.seasonId = seasonId;
  state.intervalMs = intervalMs;
  state.screenshotCount = 0;
  onScreenshotCallback = onScreenshot;

  let consecutiveFmNotFound = 0;
  const MAX_CONSECUTIVE_NOT_FOUND = 3; // Auto-stop after 3 consecutive checks without FM

  console.log(`[monitor] Starting auto-monitor for season ${seasonId}, interval=${intervalMs}ms`);

  monitorInterval = setInterval(async () => {
    try {
      // Check if FM is running
      const fmRunning = await detectFmProcess();
      state.isFmRunning = fmRunning;

      if (!fmRunning) {
        consecutiveFmNotFound++;
        console.log(`[monitor] FM not detected (${consecutiveFmNotFound}/${MAX_CONSECUTIVE_NOT_FOUND})`);

        if (consecutiveFmNotFound >= MAX_CONSECUTIVE_NOT_FOUND) {
          console.log('[monitor] FM not detected for multiple checks, auto-stopping monitor.');
          stopMonitoring();
          return;
        }
        return;
      }

      // Reset counter when FM is found
      consecutiveFmNotFound = 0;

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
