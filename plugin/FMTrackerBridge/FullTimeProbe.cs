using System;
using System.IO;
using System.Reflection;
using HarmonyLib;

namespace FMTrackerBridge
{
    /// <summary>
    /// Discovery step 2: at the final whistle, snapshot what the match objects
    /// hold. FM.Match.FullTimeState.OnStateEnter runs once per match when the
    /// full-time cutscene starts (FM Scoreboards hooks the same method), and
    /// its state object reaches the MatchPlaybackController → MatchSetup →
    /// MatchInfo / Teams / Players, plus the state's own StateData bag.
    ///
    /// The patch is resolved by name at runtime, so this compiles without the
    /// game's interop assemblies. Output: discovery/fulltime-&lt;timestamp&gt;.txt
    /// </summary>
    public static class FullTimeProbe
    {
        private const string Target = "FM.Match.FullTimeState:OnStateEnter";

        private static string _outDir = "";
        private static int _maxDepth = 4;
        private static int _remaining;

        public static void Install(Harmony harmony, string outDir, int maxDepth, int maxSnapshots)
        {
            _outDir = outDir;
            _maxDepth = maxDepth;
            _remaining = maxSnapshots;

            var original = AccessTools.Method(Target);
            if (original == null)
            {
                Plugin.Log.LogWarning($"Full-time probe: {Target} not found — an FM update (or a new FM) changed it?");
                return;
            }
            var postfix = typeof(FullTimeProbe).GetMethod(nameof(Postfix), BindingFlags.Static | BindingFlags.NonPublic);
            harmony.Patch(original, postfix: new HarmonyMethod(postfix));
            Plugin.Log.LogInfo($"Full-time probe armed on {Target} ({maxSnapshots} snapshot(s) this session)");
        }

        // Runs on the game's main thread, so reading the objects is safe.
        // Never let an exception escape into the game's state machine.
        private static void Postfix(object __instance)
        {
            try
            {
                if (_remaining <= 0) return;
                _remaining--;

                var dumper = new ObjectDumper(_maxDepth);
                dumper.Line($"# FMTrackerBridge full-time snapshot — {DateTime.Now:yyyy-MM-dd HH:mm:ss}");
                dumper.Line("");

                var controller = Read(__instance, "Controller");
                dumper.Dump("State.StateData", Read(__instance, "StateData"));
                dumper.Dump("State.DisplayedStateMatchPeriod", Read(__instance, "DisplayedStateMatchPeriod"));
                dumper.Line("");
                dumper.Dump("Controller.MatchReference", Read(controller, "MatchReference"));
                dumper.Dump("Controller.CurrentManagerFixtureTeam", Read(controller, "CurrentManagerFixtureTeam"));
                dumper.Dump("Controller.IsPastMatch", Read(controller, "IsPastMatch"));
                dumper.Dump("Controller.IsFinished", Read(controller, "IsFinished"));
                dumper.Line("");
                var setup = Read(controller, "Setup");
                dumper.Dump("Setup.MatchInfo", Read(setup, "MatchInfo"));
                dumper.Dump("Setup.UniqueIds", Read(setup, "UniqueIds"));
                dumper.Dump("Setup.Stadium", Read(setup, "Stadium"));
                dumper.Dump("Setup.Entities", Read(setup, "Entities"));
                dumper.Line("");
                var match = Read(controller, "Match");
                dumper.Dump("Match.m_matchState", Read(match, "m_matchState"));
                dumper.Dump("Match.UserTeamId", Read(match, "_UserTeamId_k__BackingField"));
                dumper.Dump("Match.m_commentaryEvents", Read(match, "m_commentaryEvents"));
                dumper.Line("");
                dumper.Dump("Controller (everything else)", controller);

                Directory.CreateDirectory(_outDir);
                var path = Path.Combine(_outDir, $"fulltime-{DateTime.Now:yyyyMMdd-HHmmss}.txt");
                File.WriteAllText(path, dumper.ToString());
                Plugin.Log.LogInfo($"Full-time snapshot → {path}");
            }
            catch (Exception e)
            {
                Plugin.Log.LogError("Full-time probe failed (game unaffected): " + e);
            }
        }

        private static object? Read(object? obj, string name)
        {
            if (obj == null) return null;
            var t = obj.GetType();
            try
            {
                var p = AccessTools.Property(t, name);
                if (p != null && !p.PropertyType.IsByRef) return p.GetValue(obj);
                var f = AccessTools.Field(t, name);
                return f?.GetValue(obj);
            }
            catch (Exception e)
            {
                return $"<{name}: {(e.InnerException ?? e).GetType().Name}>";
            }
        }
    }
}
