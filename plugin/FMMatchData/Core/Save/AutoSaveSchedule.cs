using System;

namespace FMMatchData.Core.Save
{
    /// <summary>
    /// When a save FM wrote should be read by itself (0.31.0): a save file is known by path + write
    /// time + size; it's due once it has stayed the same for <see cref="Settle"/> (FM is still writing
    /// while it grows), and each one is read once. Pure — SaveAutoWatcher asks it every few seconds.
    /// </summary>
    public sealed class AutoSaveSchedule
    {
        public TimeSpan Settle { get; }
        private string? _done, _seen;
        private DateTime _seenAt;

        public AutoSaveSchedule(TimeSpan settle) { Settle = settle; }

        public static string Key(string path, DateTime writeUtc, long size) => $"{path}|{writeUtc.Ticks}|{size}";

        /// <summary>True when the save known by `key` has stood still long enough and wasn't read yet.</summary>
        public bool Due(string key, DateTime now)
        {
            if (key == _done) return false;
            if (key != _seen) { _seen = key; _seenAt = now; return false; }
            return now - _seenAt >= Settle;
        }

        /// <summary>This save is dealt with (read, or skipped for good) — not again until FM writes another.</summary>
        public void Done(string key) => _done = key;
    }
}
