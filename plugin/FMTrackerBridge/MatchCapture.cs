using System;
using System.Collections.Generic;

namespace FMTrackerBridge
{
    /// <summary>
    /// Where game data becomes MatchDto / league-table / squad payloads.
    ///
    /// PHASE 2 — not wired yet. Which FM26 class fires when a match ends (and
    /// which objects hold the ratings, the goal events, the standings) is only
    /// knowable from the game itself, so this waits on the TypeDiscovery
    /// output. Once we know the names, each hook is a Harmony postfix like:
    ///
    ///   [HarmonyPatch(typeof(SomeMatchResultClass), nameof(SomeMatchResultClass.OnFullTime))]
    ///   static class FullTimePatch
    ///   {
    ///       static void Postfix(SomeMatchResultClass __instance)
    ///           => MatchCapture.Report(Read(__instance));
    ///   }
    ///
    /// compiled with -p:FMGameDir=... so the interop types resolve.
    /// Everything downstream of Report() (outbox, retries, the server
    /// pipeline) is already in place.
    /// </summary>
    public static class MatchCapture
    {
        internal static TrackerClient? Client;
        internal static string? SaveName;

        // A single match can surface through several screens/events; only
        // report each fixture once per session.
        private static readonly HashSet<string> Reported = new();

        /// <summary>Queues one finished match for upload. Call from a game hook.</summary>
        public static void Report(MatchDto match)
        {
            if (Client == null) return;
            var key = $"{match.MatchDate}|{match.Opponent}|{match.GoalsFor}-{match.GoalsAgainst}";
            lock (Reported) { if (!Reported.Add(key)) return; }

            // Deterministic id: the same match re-reported after a game
            // restart is recognised as a resend by the server.
            var eventId = "match-" + StableHash(key + "|" + match.Competition);
            Client.EnqueueMatches(new MatchBatch
            {
                EventId = eventId,
                Save = string.IsNullOrWhiteSpace(SaveName) ? null : SaveName,
                CapturedAt = DateTime.UtcNow.ToString("o"),
                Matches = { match },
            });
            Plugin.Log.LogInfo($"Queued {match.MatchDate} vs {match.Opponent} {match.GoalsFor}-{match.GoalsAgainst} ({match.Players.Count} players)");
        }

        /// <summary>
        /// 0.13.0: a batch of matches FM Match Data read from the save file ({"eventId", "source": "save",
        /// or, 0.14.0, "source": "tracker" + "appSaveId" — what its sync found the app lacks,
        /// "matches": [...]}, FMMatchData/Core/Save/SaveFill.Wire) — sent to /api/plugin/matches as it is,
        /// with this plugin's save name; the app adds the missing ones and fills the rest, fill-only.
        /// </summary>
        public static void ReportSaveMatches(string json)
        {
            if (Client == null) return;
            try
            {
                var node = System.Text.Json.Nodes.JsonNode.Parse(json)?.AsObject();
                if (node == null || node["eventId"]?.GetValue<string>() is not { Length: > 0 } eventId) return;
                // 0.14.0: the sync names the app's own save (appSaveId) — this plugin's Save setting stays out of it.
                if (!string.IsNullOrWhiteSpace(SaveName) && node["appSaveId"] == null) node["save"] = SaveName;
                node["capturedAt"] = DateTime.UtcNow.ToString("o");
                var count = node["matches"]?.AsArray().Count ?? 0;
                var from = node["source"]?.GetValue<string>() == "tracker" ? "the Tracker (sync)" : "the save";
                Client.EnqueueMatchesJson(eventId, node.ToJsonString());
                Plugin.Log.LogInfo($"Queued {count} match(es) from {from} for the app");
            }
            catch (Exception e) { Plugin.Log.LogWarning("Matches from the save not sent: " + e.Message); }
        }

        /// <summary>Queues a screen's binding lines for /api/plugin/screens —
        /// with the match recorded at the final whistle when the screen is
        /// its Full-Time Report (the server completes it with the ratings).</summary>
        public static void ReportScreen(List<string> lines, MatchDto? match, string trigger)
        {
            if (Client == null) return;
            var key = string.Join("\n", lines);
            if (match != null)
            {
                var matchKey = $"{match.MatchDate}|{match.Opponent}|{match.GoalsFor}-{match.GoalsAgainst}";
                lock (Reported) { if (!Reported.Add(matchKey)) match = null; }
                if (match != null) key += "|" + matchKey;
            }
            var eventId = "screen-" + StableHash(key);
            Client.EnqueueScreen(eventId, new { eventId, save = string.IsNullOrWhiteSpace(SaveName) ? null : SaveName, trigger, capturedAt = DateTime.UtcNow.ToString("o"), match, lines });
            Plugin.Log.LogInfo(match != null
                ? $"Queued {match.MatchDate} vs {match.Opponent} {match.GoalsFor}-{match.GoalsAgainst} with its Full-Time Report ({lines.Count} lines)"
                : $"Queued the screen for the app ({lines.Count} lines, {trigger})");
        }

        /// <summary>Queues a non-match snapshot (league_table, squad, transfers) — stored raw server-side for now.</summary>
        public static void ReportEvent(string kind, string naturalKey, object payload)
        {
            if (Client == null) return;
            Client.EnqueueEvent(kind, kind + "-" + StableHash(naturalKey), new { save = SaveName, eventId = kind + "-" + StableHash(naturalKey), data = payload });
        }

        // FNV-1a — string.GetHashCode() is randomised per process in .NET 6.
        private static string StableHash(string s)
        {
            unchecked
            {
                ulong h = 14695981039346656037;
                foreach (var c in s) { h ^= c; h *= 1099511628211; }
                return h.ToString("x16");
            }
        }
    }
}
