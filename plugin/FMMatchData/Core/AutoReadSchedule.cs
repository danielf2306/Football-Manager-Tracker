using System;
using System.Collections.Generic;

namespace FMMatchData.Core
{
    /// <summary>
    /// When the plugin reads FM's screens by itself — no key to press. Reading a binding tree
    /// is a walk over thousands of nodes on the game's thread, so it is never done every frame:
    ///  • when the screen changes (FM's tab title moved): shortly after, once FM has filled
    ///    it (<see cref="Settle"/>), and once more a few seconds later (<see cref="FollowUp"/>),
    ///    for data that loads late (FM27's Player Stats columns, a table's rows);
    ///  • otherwise every <see cref="Interval"/>, which doubles (up to <see cref="MaxInterval"/>)
    ///    while a walk takes longer than <see cref="SlowWalk"/> — a big tree costs a frame;
    ///  • never while a match is being played (the caller checks).
    /// Each tree (FM keeps several) is scheduled on its own; a read whose lines are the same as
    /// that tree's last read is skipped (<see cref="Changed"/>). Pure, so it is tested.
    /// </summary>
    public sealed class AutoReadSchedule
    {
        public TimeSpan Settle = TimeSpan.FromSeconds(1.5);
        public TimeSpan FollowUp = TimeSpan.FromSeconds(5);
        public TimeSpan Interval;
        public TimeSpan MaxInterval = TimeSpan.FromMinutes(2);
        public TimeSpan SlowWalk = TimeSpan.FromMilliseconds(150);

        private sealed class Tree
        {
            public DateTime Due;
            public bool FollowUpPending;
            public ulong? LastHash;
        }

        private readonly Dictionary<long, Tree> _trees = new();
        private string? _tab;

        public AutoReadSchedule(TimeSpan interval) => Interval = interval;

        private Tree Of(long key, DateTime now)
        {
            if (!_trees.TryGetValue(key, out var t)) _trees[key] = t = new Tree { Due = now + Settle };
            return t;
        }

        /// <summary>FM's tab title as seen now; true when it changed (every tree is then read soon, twice).</summary>
        public bool SeeTab(string? tab, DateTime now)
        {
            if (tab == null || tab == _tab) return false;
            var first = _tab == null;
            _tab = tab;
            if (first) return false;
            foreach (var t in _trees.Values)
            {
                t.Due = now + Settle;
                t.FollowUpPending = true;
            }
            return true;
        }

        public bool Due(long key, DateTime now) => now >= Of(key, now).Due;

        /// <summary>A read of this tree finished, taking <paramref name="walk"/>: when the next one is.</summary>
        public void Read(long key, DateTime now, TimeSpan walk)
        {
            var t = Of(key, now);
            if (walk > SlowWalk && Interval < MaxInterval)
                Interval = TimeSpan.FromTicks(Math.Min(MaxInterval.Ticks, Interval.Ticks * 2));
            if (t.FollowUpPending)
            {
                t.FollowUpPending = false;
                t.Due = now + FollowUp;
            }
            else t.Due = now + Interval;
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
