using System;
using System.Collections.Concurrent;
using System.Threading.Tasks;
using BepInEx.Logging;

namespace FMTrackerBridge
{
    /// <summary>
    /// The two-way sync with FM Match Data (0.14.0): every <c>[Sync] Minutes</c> (and at once when its
    /// "Sync now" is pressed) the app's whole history is fetched — GET /api/plugin/export, import.json's
    /// shape, with If-None-Match so an unchanged app answers 304 — and handed to FM Match Data through
    /// AppDomain data "FMPlugins.AppExport.v1" (a ConcurrentQueue&lt;string&gt; FM Match Data 0.30.0 makes
    /// when it loads). FM Match Data compares it with its history (Core/Sync/AppSync.cs), keeps what it
    /// lacks, and puts back what the app lacks into "FMPlugins.SaveMatches.v1" (source "tracker"), which
    /// ScreenCapture.TakeHandoffs sends on. On a 304 the last copy is handed again, so what the Tracker
    /// learnt since still reaches the app. Without FM Match Data nothing is fetched.
    /// </summary>
    internal static class AppSyncFetch
    {
        private const string ExportSlot = "FMPlugins.AppExport.v1";
        private const string NowSlot = "FMPlugins.AppSyncNow.v1";

        public static void Start(TrackerClient client, ManualLogSource log, TimeSpan every) => Task.Run(async () =>
        {
            await Task.Delay(TimeSpan.FromSeconds(60)).ConfigureAwait(false); // FM Match Data loads its history first
            string? etag = null, last = null;
            var next = DateTime.UtcNow;
            long seenNow = Convert.ToInt64(AppDomain.CurrentDomain.GetData(NowSlot) ?? 0L);
            var told = false;
            while (true)
            {
                try
                {
                    if (AppDomain.CurrentDomain.GetData(ExportSlot) is ConcurrentQueue<string> q)
                    {
                        var now = Convert.ToInt64(AppDomain.CurrentDomain.GetData(NowSlot) ?? 0L);
                        var asked = now != seenNow;
                        if ((asked || DateTime.UtcNow >= next) && q.Count < 2)
                        {
                            seenNow = now;
                            next = DateTime.UtcNow + every;
                            var (code, body, tag) = await client.GetEtagAsync("api/plugin/export", etag).ConfigureAwait(false);
                            if (code == 200) { etag = tag; last = body; q.Enqueue(body); log.LogInfo($"Sync: the app's history fetched ({body.Length / 1024} KB) — FM Match Data compares it"); }
                            else if (code == 304 && last != null) q.Enqueue(last);
                            else if (code == 304) etag = null; // nothing kept to compare: fetch it whole next time
                            else log.LogWarning($"Sync: couldn't fetch the app's history (HTTP {code}) — {body}");
                        }
                    }
                    else if (!told) { told = true; log.LogInfo("Sync: FM Match Data 0.30.0+ isn't here — no sync with the app"); }
                }
                catch (Exception e) { log.LogWarning("Sync with the app: " + e.Message); }
                await Task.Delay(TimeSpan.FromSeconds(15)).ConfigureAwait(false);
            }
        });
    }
}
