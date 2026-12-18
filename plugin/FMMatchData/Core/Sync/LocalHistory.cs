using System;
using System.Threading;

namespace FMMatchData.Core.Sync
{
    /// <summary>The history as it stood at one moment under the history lock, ready for the disk.</summary>
    public sealed class HistorySnapshot
    {
        internal readonly long Seq;
        internal readonly string Json;
        internal HistorySnapshot(long seq, string json) { Seq = seq; Json = json; }
    }

    /// <summary>
    /// history.json's writer. A snapshot is taken under the history lock (Capture — the serializing)
    /// and written outside it (Write — the disk, Store.Write's temp file and replace). Snapshots are
    /// numbered in the order they were taken, and one older than what the file already holds is
    /// dropped — so two writers that finish out of order can never put an older history over a newer one.
    /// </summary>
    public sealed class HistoryFile
    {
        private readonly string _path;
        private readonly Action<string, string> _write;
        private readonly object _disk = new();
        private long _taken, _written;

        /// <param name="write">(path, json) → the file; Store.Write unless a test says otherwise.</param>
        public HistoryFile(string path, Action<string, string>? write = null)
        {
            _path = path;
            _write = write ?? Store.Write;
        }

        /// <summary>Call while holding the history lock: the order of the snapshots is the order of the history's states.</summary>
        public HistorySnapshot Capture(History h) => new(Interlocked.Increment(ref _taken), Store.Serialize(h));

        /// <summary>
        /// Call outside the history lock. Throws when the disk refuses. False when the file already holds a
        /// newer snapshot (which, taken later from the same history, carries everything this one does).
        /// </summary>
        public bool Write(HistorySnapshot s)
        {
            lock (_disk)
            {
                if (s.Seq <= _written) return false;
                _write(_path, s.Json);
                _written = s.Seq;
                return true;
            }
        }
    }

    /// <summary>
    /// The local history as the sync sees it. Its owner (Data) holds the one lock every reader and
    /// writer of the history takes; nothing touches the history but inside <see cref="Locked{T}"/>.
    /// </summary>
    public interface ILocalHistory
    {
        /// <summary>Runs <paramref name="work"/> holding the history lock. No disk, no Bridge, no UI in there.</summary>
        T Locked<T>(Func<History, T> work);
        /// <summary>The history as it is now, for <see cref="Write"/> — call inside <see cref="Locked{T}"/>.</summary>
        HistorySnapshot Capture(History h);
        /// <summary>Writes a snapshot — call outside <see cref="Locked{T}"/>. Throws when the write fails.</summary>
        void Write(HistorySnapshot s);
    }

    /// <summary>ILocalHistory over the owner's history, lock and file.</summary>
    public sealed class LocalHistory : ILocalHistory
    {
        private readonly Func<History> _history;
        private readonly object _gate;
        private readonly HistoryFile _file;

        /// <param name="history">The owner's current history (it may replace the object, e.g. at load).</param>
        /// <param name="gate">The owner's history lock.</param>
        public LocalHistory(Func<History> history, object gate, HistoryFile file)
        {
            _history = history;
            _gate = gate;
            _file = file;
        }

        public T Locked<T>(Func<History, T> work) { lock (_gate) return work(_history()); }
        public HistorySnapshot Capture(History h) => _file.Capture(h);
        public void Write(HistorySnapshot s) => _file.Write(s);
    }
}
