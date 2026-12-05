using System;
using System.IO;
using System.Threading;
using FMMatchData.Core.Save;

namespace FMMatchData
{
    /// <summary>
    /// Reading the save by itself (0.31.0): every few seconds the newest save in FM's games folder is
    /// looked at; once FM has written a new one (autosave or a save by hand) and it has stood still for
    /// 10 s, it's read and filled in — Data.ReadSaveNow + Data.FillFromSave, the Tracker's two buttons —
    /// on a background thread, never while a match runs. Fill-only, and the app gets what's new.
    /// </summary>
    internal static class SaveAutoWatcher
    {
        public static bool Enabled = true;
        private static readonly AutoSaveSchedule Schedule = new AutoSaveSchedule(TimeSpan.FromSeconds(10));
        private static string _lastWait = "";

        public static void Start()
        {
            if (!Enabled) return;
            SaveReader.Auto = true;
            new Thread(() =>
            {
                while (true)
                {
                    try { Thread.Sleep(5000); Tick(); }
                    catch (Exception e) { Plugin.Log.LogWarning("[save] reading by itself failed (game unaffected): " + e.Message); }
                }
            }) { IsBackground = true, Name = "FMMatchData save watcher", Priority = ThreadPriority.BelowNormal }.Start();
        }

        private static void Tick()
        {
            if (HeadToHead.MatchRunning || HeadToHead.MatchLive || Data.SaveReading) return;
            var path = SaveReader.NewestSave(Data.SavesFolder);
            if (path == null) return;
            var fi = new FileInfo(path);
            var key = AutoSaveSchedule.Key(path, fi.LastWriteTimeUtc, fi.Length);
            if (!Schedule.Due(key, DateTime.UtcNow)) return;
            // Not until the game names its date and the club's database row is known — else a later
            // save tries again (this one is left for then).
            var club = Data.KnownClub;
            var today = Data.LastGameDay;
            string? wait = today == null ? "the game date isn't known yet"
                : club.Length == 0 ? "the club isn't known yet"
                : Data.ClubRowOf(club) == null ? $"{club}'s place in FM's database isn't known yet (open the league table once)"
                : null;
            if (wait != null)
            {
                if (wait != _lastWait) Plugin.Log.LogInfo($"[save] {Path.GetFileName(path)} not read by itself: {wait}");
                _lastWait = wait;
                return;
            }
            _lastWait = "";
            Schedule.Done(key);
            Plugin.Log.LogInfo($"[save] FM wrote {Path.GetFileName(path)} — reading it by itself");
            Data.ReadSaveNow(club, today, auto: true);
        }
    }
}
