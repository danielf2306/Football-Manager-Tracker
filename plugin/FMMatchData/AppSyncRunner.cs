using System;
using System.Threading;

namespace FMMatchData
{
    /// <summary>
    /// The sync's background half (0.30.0): FMTrackerBridge drops the app's history into
    /// AppHandoff.ExportQueue every few minutes; this thread takes the newest copy, waits while a match
    /// runs, and hands it to Data.SyncWithApp. Never on the game thread — a big history takes a moment.
    /// </summary>
    internal static class AppSyncRunner
    {
        public static void Start()
        {
            var q = AppHandoff.ExportQueue();
            if (q == null) return;
            new Thread(() =>
            {
                while (true)
                {
                    try
                    {
                        Thread.Sleep(3000);
                        if (HeadToHead.MatchRunning || q.IsEmpty) continue;
                        string? latest = null;
                        while (q.TryDequeue(out var json)) latest = json;
                        if (latest != null) Data.SyncWithApp(latest);
                    }
                    catch (Exception e) { Plugin.Log.LogWarning("[sync] failed (game unaffected): " + e.Message); }
                }
            }) { IsBackground = true, Name = "FMMatchData app sync", Priority = ThreadPriority.BelowNormal }.Start();
        }
    }
}
