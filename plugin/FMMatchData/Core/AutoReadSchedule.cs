using System;
using System.Collections.Generic;
using System.Linq;

namespace FMMatchData.Core
{
    /// <summary>
    /// When the plugin reads FM's screens by itself — no key to press. Reading a binding tree
    /// is a walk over thousands of nodes on the game's thread, so it is never done every frame:
    ///  • when the screen changes (FM's tab title moved, checked 5× a second): at once —
    ///    <see cref="AfterChange"/>, 0.3 s on — and again at 0.8, 2 and 5 s, so whatever FM
    ///    fills in late (a table's rows, FM27's Player Stats columns) is caught too. A read
    ///    whose lines didn't change is skipped, so the extra reads cost only the walk;
    ///  • otherwise every <see cref="Interval"/>, which doubles (up to <see cref="MaxInterval"/>)
    ///    while a walk takes longer than <see cref="SlowWalk"/> — a big tree costs a frame;
    ///  • never while a match is being played (the caller checks).
    /// Each tree (FM keeps several) is scheduled on its own. Because the first read can come
    /// before FM finished a screen, a table or a knockout round is stored only once two reads
    /// in a row agree (<see cref="Stable"/>); a match report adds fill-only, so it goes in at once.
    /// Pure, so it is tested.
    /// </summary>
    public sealed class AutoReadSchedule
    {
        /// <summary>Reads after a screen change, from the moment it was seen.</summary>
        public TimeSpan[] AfterChange = { TimeSpan.FromSeconds(0.3), TimeSpan.FromSeconds(0.8), TimeSpan.FromSeconds(2), TimeSpan.FromSeconds(5) };
        /// <summary>How often FM's tab title is checked (a few nodes — cheap).</summary>
        public TimeSpan TabCheck = TimeSpan.FromMilliseconds(200);
        public TimeSpan Interval;
        public TimeSpan MaxInterval = TimeSpan.FromMinutes(2);
        public TimeSpan SlowWalk = TimeSpan.FromMilliseconds(150);

        private sealed class Tree
        {
            public DateTime Due;
            public readonly Queue<DateTime> Burst = new();
            public ulong? LastHash;
            public ulong? Shape;
            public DateTime NextShapeCheck = DateTime.MinValue, LastShapeBurst = DateTime.MinValue;
            public bool ShapePending;
        }

        private readonly Dictionary<long, Tree> _trees = new();
        private readonly Dictionary<string, string> _seen = new();
        private string? _tab;
        private DateTime _nextTabCheck = DateTime.MinValue;

        public AutoReadSchedule(TimeSpan interval) => Interval = interval;

        private Tree Of(long key, DateTime now)
        {
            if (!_trees.TryGetValue(key, out var t))
            {
                // A tree seen for the first time is read soon, then on its interval.
                _trees[key] = t = new Tree { Due = now + AfterChange[0] };
            }
            return t;
        }

        /// <summary>True when it's time to look at FM's tab title again.</summary>
        public bool TabCheckDue(DateTime now)
        {
            if (now < _nextTabCheck) return false;
            _nextTabCheck = now + TabCheck;
            return true;
        }

        /// <summary>FM's tab title as seen now; true when it changed (every tree is then read in a burst).</summary>
        public bool SeeTab(string? tab, DateTime now)
        {
            if (tab == null || tab == _tab) return false;
            var first = _tab == null;
            _tab = tab;
            if (first) return false;
            foreach (var t in _trees.Values)
            {
                t.Burst.Clear();
                foreach (var after in AfterChange) t.Burst.Enqueue(now + after);
                t.Due = t.Burst.Dequeue();
            }
            return true;
        }

        /// <summary>At most one burst per tree in this long from its shape changing — a tree that keeps moving is not read all the time.</summary>
        public TimeSpan ShapeCooldown = TimeSpan.FromSeconds(3);

        /// <summary>True when it's time to look at this tree's shape again (5× a second, as the tab title).</summary>
        public bool ShapeCheckDue(long key, DateTime now)
        {
            var t = Of(key, now);
            if (now < t.NextShapeCheck) return false;
            t.NextShapeCheck = now + TabCheck;
            return true;
        }

        /// <summary>
        /// This tree's shape (its top levels' names) as seen now. FM's tab title doesn't move when a
        /// match report is opened from a list, or when its Player Stats tab is picked — the tree's
        /// shape does (0.20.2); such a change reads THIS tree in a burst, as a tab change reads all.
        /// True when a burst was started.
        /// </summary>
        public bool SeeShape(long key, ulong shape, DateTime now)
        {
            var t = Of(key, now);
            if (t.Shape == null) { t.Shape = shape; return false; }
            if (t.Shape != shape) { t.Shape = shape; t.ShapePending = true; }
            if (!t.ShapePending || now - t.LastShapeBurst < ShapeCooldown) return false;
            t.ShapePending = false;
            t.LastShapeBurst = now;
            t.Burst.Clear();
            foreach (var after in AfterChange) t.Burst.Enqueue(now + after);
            t.Due = t.Burst.Dequeue();
            return true;
        }

        public bool Due(long key, DateTime now) => now >= Of(key, now).Due;

        /// <summary>A read of this tree finished, taking <paramref name="walk"/>: when the next one is.</summary>
        public void Read(long key, DateTime now, TimeSpan walk)
        {
            var t = Of(key, now);
            if (walk > SlowWalk && Interval < MaxInterval)
                Interval = TimeSpan.FromTicks(Math.Min(MaxInterval.Ticks, Interval.Ticks * 2));
            while (t.Burst.Count > 0 && t.Burst.Peek() <= now) t.Burst.Dequeue();
            t.Due = t.Burst.Count > 0 ? t.Burst.Dequeue() : now + Interval;
        }

        /// <summary>True when these lines differ from this tree's last read (and remembers them).</summary>
        public bool Changed(long key, IEnumerable<string> lines)
        {
            var h = Hash(lines);
            var t = Of(key, DateTime.MinValue);
            if (t.LastHash == h) return false;
            t.LastHash = h;
            return true;
        }

        /// <summary>Makes this tree's next read count even if its lines are the same (a part waits for a second read).</summary>
        public void Forget(long key)
        {
            if (_trees.TryGetValue(key, out var t)) t.LastHash = null;
        }

        /// <summary>
        /// True when this screen part (<paramref name="what"/>: a table, a knockout round) reads
        /// the same as the last time it was seen — two reads in a row agree, so FM had finished it.
        /// </summary>
        public bool Stable(string what, string content)
        {
            var same = _seen.TryGetValue(what, out var last) && last == content;
            _seen[what] = content;
            return same;
        }

        /// <summary>FNV-1a over every line — string.GetHashCode is randomised per process.</summary>
        public static ulong Hash(IEnumerable<string> lines)
        {
            unchecked
            {
                ulong h = 14695981039346656037;
                foreach (var l in lines)
                {
                    foreach (var c in l) { h ^= c; h *= 1099511628211; }
                    h ^= '\n'; h *= 1099511628211;
                }
                return h;
            }
        }
    }
}
