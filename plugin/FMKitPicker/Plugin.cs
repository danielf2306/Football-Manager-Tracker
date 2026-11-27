using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using BepInEx;
using BepInEx.Configuration;
using BepInEx.Logging;
using BepInEx.Unity.IL2CPP;
using HarmonyLib;

namespace FMKitPicker
{
    public static class PluginInfo
    {
        public const string Guid = "com.fmstats.kitpicker";
        public const string Name = "FM Kit Picker";
        public const string Version = "0.12.21";
    }

    /// <summary>
    /// Choose both teams' kits before a match in FM27.
    ///
    /// 0.6: the picker lives inside FM's own UI (NativeUi): a "Kit Picker"
    /// button in the Team Selection title bar beside Instant Result, and the
    /// picker as an overlay with the real kit pictures — FM's classes, as
    /// FMKitSwitcher did on FM26. [Picker] Style = Window brings back the
    /// separate window.
    ///
    /// 0.5: the choice is applied by KitSwap — FM's licensed-kit texture lookup
    /// answers with the chosen kit — instead of changing the match's kit type
    /// (which left the players blank white: FM's kit slots were already laid
    /// out for its own pick). The approach follows how FMKitSwitcher (FM26)
    /// works: it leaves FM's kit bookkeeping alone and changes the texture.
    ///
    /// 0.4: a "Kit Picker" button over FM's top bar on the pre-match Team
    /// Selection screen (beside Instant Result / Go To Match; F9 opens it too)
    /// opens a window with both teams' kits drawn in their colours — Auto /
    /// Home / Away / Third — and Ready. The choice is applied by KitOverride
    /// when the match loads (the way that works), for that match only
    /// (PickerWindow, ScreenWatch). The opponent's kit colours aren't on that
    /// screen, so each match that loads teaches them (KitCache, kits.txt).
    ///
    /// 0.3 changed a kit live during the match (F9 / F10); FM redrew the
    /// players in blank white whatever was tried, so it was dropped.
    ///
    /// 0.2 added the first CHANGE, to prove the mechanism: a kit chosen in the
    /// config ([Kits] MyTeam / Opponent = Auto | Home | Away | Third) replaces
    /// FM's choice while the match loads (KitOverride). FM's own kit3d
    /// textures follow kitType (kit3d_&lt;teamId&gt;_home / _away / _third), so
    /// the players should come out in the chosen kit. The picker on the
    /// line-up screen itself builds on this.
    ///
    /// The probe (0.1) stays: it changes nothing. On the line-up screen
    /// (FM.Match.TeamLineupState.OnStateEnter) it writes what FM chose for this
    /// match — the MatchEnvironmentSetup the engine hands over
    /// (homeTeamKit / awayTeamKit: kitType Home/Away/Third/Generic + every
    /// colour and style) — and which licensed kit textures exist for each team
    /// (KitMaterials.TryGetLicensedKitTextureResourceID). That is what the
    /// picker itself (0.2) gets built from.
    ///
    /// Output: BepInEx/FMKitPicker/kit-probe-&lt;timestamp&gt;.txt
    /// </summary>
    [BepInPlugin(PluginInfo.Guid, PluginInfo.Name, PluginInfo.Version)]
    public class Plugin : BasePlugin
    {
        internal static new ManualLogSource Log = null!;
        internal static string OutDir = "";

        private ConfigEntry<bool> _enabled = null!;
        private ConfigEntry<bool> _hookEnvironment = null!;
        internal static ConfigEntry<string> MyTeamKit = null!;
        internal static ConfigEntry<string> OpponentKit = null!;
        private ConfigEntry<int> _pickerKey = null!;
        private ConfigEntry<bool> _showButton = null!;
        private ConfigEntry<int> _buttonX = null!;
        private ConfigEntry<int> _buttonY = null!;
        private ConfigEntry<int> _uiDumpKey = null!;
        private ConfigEntry<string> _kitsFolder = null!;
        private ConfigEntry<bool> _preferPacks = null!;
        internal static bool UiKitTypes = true;
        private ConfigEntry<string> _style = null!;
        internal static bool NativeMode;

        public override void Load()
        {
            Log = base.Log;
            _enabled = Config.Bind("General", "Enabled", true,
                "Master switch. false = the plugin does nothing.");
            _hookEnvironment = Config.Bind("Probe", "LogEnvironmentSetupCalls", true,
                "Log each time the match engine hands over the kits (GetEnvironmentSetup). Read-only.");
            MyTeamKit = Config.Bind("Kits", "MyTeam", "Auto",
                new ConfigDescription("Your club's kit in EVERY match unless the Kit Picker chose one: Auto = FM decides, or Home / Away / Third.",
                    new AcceptableValueList<string>("Auto", "Home", "Away", "Third")));
            OpponentKit = Config.Bind("Kits", "Opponent", "Auto",
                new ConfigDescription("The opponent's kit: Auto = FM decides, or Home / Away / Third.",
                    new AcceptableValueList<string>("Auto", "Home", "Away", "Third")));
            _pickerKey = Config.Bind("Picker", "OpenKey", 0x78,
                "Windows virtual-key code that opens / closes the Kit Picker on the Team Selection screen before a match (0x78 = F9, 0 = off).");
            _showButton = Config.Bind("Picker", "ShowButton", true,
                "Show the \"Kit Picker\" button over FM's top bar on the Team Selection screen before a match.");
            _buttonX = Config.Bind("Picker", "ButtonOffsetX", 0,
                "Moves the button right (+) / left (-) by this many pixels, if it doesn't sit beside Instant Result.");
            _buttonY = Config.Bind("Picker", "ButtonOffsetY", 0,
                "Moves the button down (+) / up (-) by this many pixels.");
            _uiDumpKey = Config.Bind("Probe", "UiTreeKey", 0x79,
                "Windows virtual-key code that writes FM's UI tree to BepInEx/FMKitPicker/ui-tree-*.txt (0x79 = F10, 0 = off). Read-only.");
            _kitsFolder = Config.Bind("Picker", "KitsFolder", "",
                "Folder with the kit pictures — <teamId>_home.png / _away.png / _third.png, or a per-club pack <league>\\<club>\\<teamId>_home_kit.png with its 3D textures in a 3d folder beside them (<teamId>_home_kit.png, <teamId>_gk_home_kit.png …). Searched with every subfolder. Empty = Documents\\Sports Interactive\\Football Manager 27\\graphics\\kits.");
            // 0.12.7: a new key, off by default — 0.12.1's PreferClubPacks (true in every cfg it wrote)
            // renamed the older folders' config.xml, and with it went the outfield 3D kits FM loaded
            // from them: players in plain kits, only the name and number drawn.
            UiKitTypes = Config.Bind("Kits", "ChosenKitInMatchUi", true,
                "true = the 2D match, the team talk and the match screens get the chosen kit's TYPE as well as its colours (they look a kit up by type). false = colours only (0.12.12) — if a match screen misbehaves.").Value;
            _preferPacks = Config.Bind("Kits", "SetAsideOlderKits", false,
                "true = an older 3D folder (kits\\3D, kits\\GK, FM27_HEB\\kits3d) holding nothing but clubs with their own pack (kits\\<league>\\<club>\\3d) has its config.xml renamed config.xml.fmkitpicker-off, so FM loads only the pack's. false (default) = every config.xml stays, and any renamed one is put back. The picker shows a pack's kits either way.");
            _style = Config.Bind("Picker", "Style", "Native",
                new ConfigDescription("Native = the Kit Picker inside FM's own UI (0.6); Window = the separate window laid over FM (0.4–0.5).",
                    new AcceptableValueList<string>("Native", "Window")));
            NativeMode = _style.Value != "Window";
            if (!_enabled.Value) { Log.LogInfo($"{PluginInfo.Name} {PluginInfo.Version} disabled in config"); return; }

            OutDir = Directory.CreateDirectory(Path.Combine(Paths.BepInExRootPath, "FMKitPicker")).FullName;
            var harmony = new Harmony(PluginInfo.Guid);
            KitProbe.Install(harmony, _hookEnvironment.Value);
            KitOverride.Install(harmony);
            KitSwap.Install(harmony);
            MatchPainter.Install(harmony);
            GkProbe.Install(harmony);
            KitCache.Load(OutDir);
            GoalkeeperAlternatives.Load(OutDir);
            KitImages.Start(_kitsFolder.Value.Trim(), _preferPacks.Value);
            ScreenWatch.Install(harmony);
            if (NativeMode) { if (_pickerKey.Value > 0) KeyWatch.Start(_pickerKey.Value, () => NativeUi.ToggleRequested = true); }
            else PickerWindow.Start(_showButton.Value, _buttonX.Value, _buttonY.Value, _pickerKey.Value);
            if (_uiDumpKey.Value > 0) KeyWatch.Start(_uiDumpKey.Value, () => UiTree.Requested = true);
            Log.LogInfo($"{PluginInfo.Name} {PluginInfo.Version} loaded → {OutDir} (kits: my team {MyTeamKit.Value}, opponent {OpponentKit.Value})");
        }
    }

    internal static class KitProbe
    {
        private const string LineupState = "FM.Match.TeamLineupState";
        private const string EnvWrapper = "FM.GamePlugin.Bindings.MarshallingWrappers+SI_Match_IPluginMatchInterface_NativeWrapper";
        private const string KitMaterials = "FM.Graphics.CharacterBuilder.KitCreator.KitMaterials";
        private const string KitTypeEnum = "FM.Graphics.GraphicsUtils+KitType";
        private const string CharacterFactory = "FM.Match.MatchCharacterFactory";

        private static int _envCalls;

        public static void Install(Harmony harmony, bool hookEnvironment)
        {
            var enter = Refl.Method(LineupState + ":OnStateEnter");
            if (enter == null) Plugin.Log.LogWarning($"{LineupState}.OnStateEnter not found — an FM update changed it?");
            else harmony.Patch(enter, postfix: Hook(nameof(OnLineupEnter)));

            if (hookEnvironment)
            {
                var env = Refl.Method(EnvWrapper + ":GetEnvironmentSetup");
                if (env == null) Plugin.Log.LogWarning("GetEnvironmentSetup not found");
                else harmony.Patch(env, postfix: Hook(nameof(OnEnvironmentSetup)));
            }

            // What the picker will need later — reported now, so one run tells us.
            Report("line-up screen", enter != null);
            Report("engine kit hand-over (GetEnvironmentSetup)", Refl.Method(EnvWrapper + ":GetEnvironmentSetup") != null);
            Report("licensed kit lookup", Refl.Method(KitMaterials + ":TryGetLicensedKitTextureResourceID") != null);
            Report("kit type enum", Refl.FindType(KitTypeEnum) != null);
            Report("re-render a player's kit (MatchCharacterFactory.RerenderPlayerKit)", Refl.Method(CharacterFactory + ":RerenderPlayerKit") != null);
        }

        private static HarmonyMethod Hook(string name) =>
            new(typeof(KitProbe).GetMethod(name, BindingFlags.Static | BindingFlags.NonPublic));

        private static void Report(string what, bool found) =>
            Plugin.Log.LogInfo($"[probe] {(found ? "found" : "MISSING")}: {what}");

        private static void OnEnvironmentSetup()
        {
            _envCalls++;
            Plugin.Log.LogInfo($"[probe] engine handed over the match kits (GetEnvironmentSetup call #{_envCalls}) at {DateTime.Now:HH:mm:ss}");
        }

        private static void OnLineupEnter(object __instance)
        {
            GkProbe.PutOnLate();
            try
            {
                var isHome = Refl.Get(__instance, "m_isHomeTeam");
                var controller = Refl.Get(__instance, "Controller");
                var setup = Refl.Get(controller, "Setup");
                var env = Refl.Get(setup, "Environment");
                var home = Refl.Get(env, "homeTeamKit");
                var away = Refl.Get(env, "awayTeamKit");

                var sb = new StringBuilder();
                sb.AppendLine($"# FM Kit Picker probe — line-up screen, {DateTime.Now:yyyy-MM-dd HH:mm:ss}");
                sb.AppendLine($"# state m_isHomeTeam = {isHome}");
                sb.AppendLine($"# GetEnvironmentSetup calls so far: {_envCalls}");
                sb.AppendLine();
                Dumper.Write(sb, "Setup.UniqueIds", Refl.Get(setup, "UniqueIds"), 2);
                Dumper.Write(sb, "Setup.MatchInfo", Refl.Get(setup, "MatchInfo"), 2);
                sb.AppendLine();
                Dumper.Write(sb, "homeTeamKit", home, 4);
                sb.AppendLine();
                Dumper.Write(sb, "awayTeamKit", away, 4);
                sb.AppendLine();
                sb.AppendLine("## Licensed kit textures (KitMaterials.TryGetLicensedKitTextureResourceID)");
                foreach (var (label, kit) in new[] { ("home team", home), ("away team", away) })
                {
                    var teamId = Refl.Get(kit, "teamID");
                    sb.AppendLine($"  {label} (teamID {teamId}):");
                    foreach (var kt in new[] { "Home", "Away", "Third", "Generic" })
                        sb.AppendLine($"    {kt,-8} → {LicensedKit(teamId, kt)}");
                }
                sb.AppendLine();
                sb.AppendLine("## Member names (where the players' kits live — for 0.2)");
                Dumper.Names(sb, "Controller", controller);
                Dumper.Names(sb, "Controller.Match", Refl.Get(controller, "Match"));
                Dumper.Names(sb, "Setup", setup);
                sb.AppendLine();
                sb.AppendLine("## Match components (which one builds the players)");
                foreach (var comp in Refl.Items(Refl.Get(controller, "MatchComponents")))
                {
                    if (comp == null) continue;
                    sb.AppendLine($"  {Refl.Il2CppClassName(comp) ?? comp.GetType().FullName}");
                    foreach (var p in comp.GetType().GetProperties(BindingFlags.Public | BindingFlags.Instance))
                    {
                        if (p.PropertyType.FullName != "FM.Match.MatchCharacterFactory" || p.GetIndexParameters().Length > 0) continue;
                        object? factory; try { factory = p.GetValue(comp); } catch { factory = null; }
                        sb.AppendLine($"    → character factory in .{p.Name}");
                        Dumper.Names(sb, "factory", factory);
                        var fenv = Refl.Get(factory, "m_environmentSetup");
                        sb.AppendLine($"    factory kits: home kitType {Refl.Get(Refl.Get(fenv, "homeTeamKit"), "kitType")}, away kitType {Refl.Get(Refl.Get(fenv, "awayTeamKit"), "kitType")}");
                        Dumper.Names(sb, "factory.CharacterData", Refl.Get(factory, "CharacterData"));
                    }
                }

                var file = Path.Combine(Plugin.OutDir, $"kit-probe-{DateTime.Now:yyyyMMdd-HHmmss}.txt");
                File.WriteAllText(file, sb.ToString(), Encoding.UTF8);
                Plugin.Log.LogInfo($"[probe] line-up screen: home kit {KitSummary(home)}, away kit {KitSummary(away)} → {Path.GetFileName(file)}");
            }
            catch (Exception e)
            {
                Plugin.Log.LogError("[probe] line-up read failed (game unaffected): " + e);
            }
        }

        private static string KitSummary(object? teamKit) =>
            teamKit == null ? "?" : $"team {Refl.Get(teamKit, "teamID")} kitType {Refl.Get(teamKit, "kitType")} shirt {Refl.Get(Refl.Get(teamKit, "playerKit"), "shirtBackgroundColor")}";

        /// <summary>The club's kit3d texture id for this kit (kit3d_1093_third), or null when it has none.</summary>
        internal static string? LicensedKitId(object? teamId, string kitType)
        {
            var k = Array.IndexOf(new[] { "Home", "Away", "Third" }, kitType);
            try { return k < 0 || teamId == null ? null : KitSwap.LicensedId(Convert.ToInt64(teamId), k); }
            catch { return null; }
        }

        private static string LicensedKit(object? teamId, string kitType) =>
            kitType == "Generic" ? "(not looked up)" : LicensedKitId(teamId, kitType) is { } id ? $"yes: {id}" : "none";
    }

    /// <summary>
    /// Sees a match load: every match component gets the MatchSetup in
    /// Initialise(MatchSetup&amp;) before the players are built. A prefix on
    /// those notes both clubs for KitSwap, remembers the colours of FM's kits
    /// (KitCache) and hides the picker button. (Up to 0.4 it rewrote
    /// TeamKitSetup.kitType here, from the picker or the config — too late
    /// for FM's kit slots.)
    /// </summary>
    internal static class KitOverride
    {
        private static readonly string[] Components =
        {
            "FM.Match.Match3DBuilder", "FM.Match.Animation.Match3DAnimation", "FM.Match.Audio.MatchAudioComponent",
            "FM.Match.Camera.CameraDirectorComponent", "FM.Match.CityGeneratorComponent",
            "FM.Match.Cutscene.MatchCutscenePlaybackComponent", "FM.Match.DynamicHighlights", "FM.Match.FMMatchUIComponent",
            "FM.Match.MatchCommentaryComponent", "FM.Match.PlayerBillboard.PlayerBillboardsComponent",
            "FM.Match.Simulation.Match2DSimulation", "FM.Match.Stadium.StadiumAPI", "FM.Match.TimeOfDayComponent",
            "FM.UI.MatchStateCache", "FM.Match.MatchComponent",
        };
        private static readonly string[] KitNames = { "Home", "Away", "Third", "Generic" };

        public static void Install(Harmony harmony)
        {
            var prefix = new HarmonyMethod(typeof(KitOverride).GetMethod(nameof(Before), BindingFlags.Static | BindingFlags.NonPublic));
            var patched = 0;
            foreach (var name in Components)
            {
                var t = Refl.FindType(name);
                var m = t?.GetMethods(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance | BindingFlags.DeclaredOnly)
                          .FirstOrDefault(x => x.Name == "Initialise" && x.GetParameters().Length == 1);
                if (m == null) continue;
                try { harmony.Patch(m, prefix: prefix); patched++; }
                catch (Exception e) { Plugin.Log.LogWarning($"[kits] could not hook {name}.Initialise: {e.Message}"); }
            }
            Plugin.Log.LogInfo($"[kits] kit override armed on {patched} match components");
        }

        internal static int Wanted(string v) => Array.IndexOf(KitNames, v); // -1 = Auto

        private static readonly HashSet<long> Learnt = new();
        private static int _coloured;
        /// <summary>Match components that draw a kit by its type rather than from the 3D kit slots.</summary>
        private static readonly HashSet<string> UiComponents = new() { "Match2DSimulation", "FMMatchUIComponent", "MatchStateCache", "PlayerBillboardsComponent" };

        private static void Before(object __instance, object[] __args)
        {
            try
            {
                var setup = __args.Length > 0 ? __args[0] : null;
                if (setup == null) return;
                var env = Refl.Get(setup, "_Environment_k__BackingField") ?? Refl.Get(setup, "Environment");
                if (env == null || !Sane(env)) return; // a setup still being filled in (or not a match's) — never write into it

                ScreenWatch.MatchRunning = true; // the Kit Picker button hides until FM shows another screen
                long homeId = TeamId(env, "homeTeamKit"), awayId = TeamId(env, "awayTeamKit");
                var firstCall = Learn(setup, env, homeId, awayId);

                // userTeamId: 0 = we're home, 1 = away; anything else (spectating) → treat home as "my".
                var userTeam = Convert.ToInt32(Refl.Get(Refl.Get(setup, "MatchInfo"), "userTeamId") ?? 0);
                var opponent = userTeam == 1 ? homeId : awayId;

                // The Kit Picker's choice, for the match it was made for; else the config's.
                int my = Wanted(Plugin.MyTeamKit.Value), opp = Wanted(Plugin.OpponentKit.Value);
                var choice = ScreenWatch.Choice;
                var picked = choice != null && (choice.Opponent == opponent || choice.Opponent <= 0);
                int myGk = -1, oppGk = -1;
                if (picked) { my = choice!.My; opp = choice.Opp; myGk = choice.MyGk; oppGk = choice.OppGk; ScreenWatch.ChoiceUsed = true; }

                // 0.5: the kit type stays FM's — KitSwap answers FM's texture lookup with the chosen kit.
                var myTeam = userTeam == 1 ? awayId : homeId;
                if (!firstCall)
                {
                    // 0.12.12: every match component is handed its OWN copy of the setup, and until
                    // now only the first got the chosen kit's colours — the 2D match's dots, the
                    // walk-out line-up and the team talk kept FM's. Each one is coloured now.
                    if (my < 0 && opp < 0 && myGk < 0 && oppGk < 0) return;
                    var mf = userTeam == 1 ? "awayTeamKit" : "homeTeamKit";
                    var of = userTeam == 1 ? "homeTeamKit" : "awayTeamKit";
                    var changed = KitColours(env, mf, my, ChosenLook(myTeam, my));
                    changed |= KitColours(env, of, opp, ChosenLook(opponent, opp));
                    changed |= GoalkeeperColours(env, mf, myGk, myTeam);
                    changed |= GoalkeeperColours(env, of, oppGk, opponent);
                    // 0.12.14: the 2D match, the team talk and the match UI still drew FM's kit with
                    // the colours written — they look a kit up by its TYPE. Those components (never
                    // the 3D builder: its kit slots stay FM's, the texture is swapped by KitSwap)
                    // get the chosen kit type too.
                    var component = __instance?.GetType().Name ?? "?";
                    var typed = false;
                    if (Plugin.UiKitTypes && UiComponents.Contains(component))
                    {
                        typed |= Set(env, mf, my);
                        typed |= Set(env, of, opp);
                    }
                    if (!changed && !typed) return;
                    (setup.GetType().GetProperty("_Environment_k__BackingField") ?? setup.GetType().GetProperty("Environment"))?.SetValue(setup, env);
                    var n = System.Threading.Interlocked.Increment(ref _coloured);
                    Plugin.Log.LogInfo($"[kits] chosen kit {(typed ? "type and colours" : "colours")} written into {component}'s setup (#{n + 1})");
                    return;
                }
                _coloured = 0;
                KitSwap.MatchMyTeam = myTeam;
                KitSwap.MatchOpponent = opponent;
                KitSwap.MatchMyHome = userTeam != 1;
                var myField = userTeam == 1 ? "awayTeamKit" : "homeTeamKit";
                var oppField = userTeam == 1 ? "homeTeamKit" : "awayTeamKit";
                var myLook = ChosenLook(myTeam, my);
                var oppLook = ChosenLook(opponent, opp);
                // The kit each club actually wears (the chosen one, else FM's), recorded before the
                // colours change. Both are shown on FM's line-up shirts: FM draws those from its
                // own colour data, which can differ from the real kit (HRG's home: black/red icons,
                // a red shirt) — the kit's picture is the real one.
                int FmKit(string f) => Convert.ToInt32(Refl.Get(env.GetType().GetField(f)?.GetValue(env), "kitType") ?? -1);
                // The goalkeeper's: the chosen one of FM's goalkeeper kits, else the one FM put in the setup.
                KitLook? Keeper(long team, int chosenGk, string field)
                {
                    if (chosenGk >= 0 && KitCache.Get(team, KitCache.GkOffset + chosenGk) is { } picked) return picked;
                    return KitCache.FromPlayerKit(Refl.Get(env.GetType().GetField(field)?.GetValue(env), "goalKeeperKit"));
                }
                MatchKits.Side? Worn(long team, bool home, int chosen, KitLook? chosenLook, string field, int chosenGk)
                {
                    var fm = FmKit(field);
                    var kit = chosen >= 0 ? chosen : fm;
                    if (kit < 0 || kit > 2) return null;
                    var look = chosen >= 0 ? chosenLook : KitCache.Get(team, kit) ?? KitImages.Sample(team, kit);
                    var gk = Keeper(team, chosenGk, field);
                    if (look == null && KitImages.PathOf(team, kit) == null && gk == null) return null;
                    return new MatchKits.Side
                    {
                        Team = team, Home = home, Kit = kit, Look = look ?? new KitLook { Source = "none", Number = Native.Rgb(255, 255, 255) },
                        Changed = chosen >= 0 && chosen != fm && look != null, Gk = gk,
                    };
                }
                var mineSide = Worn(myTeam, userTeam != 1, my, myLook, myField, myGk);
                var theirSide = Worn(opponent, userTeam == 1, opp, oppLook, oppField, oppGk);
                MatchKits.Set(mineSide, theirSide);
                ShirtArt.Warm(new[] { mineSide?.Gk, theirSide?.Gk }); // the keepers' line-up shirts, drawn before the line-up shows
                if (my < 0 && opp < 0 && myGk < 0 && oppGk < 0) return;
                var coloured = new List<string>();
                if (KitColours(env, myField, my, myLook)) coloured.Add($"my team (colours from {myLook!.Source})");
                if (KitColours(env, oppField, opp, oppLook)) coloured.Add($"opponent (colours from {oppLook!.Source})");
                if (GoalkeeperColours(env, myField, myGk, myTeam)) coloured.Add($"my goalkeeper ({GkName(myGk)} GK)");
                if (GoalkeeperColours(env, oppField, oppGk, opponent)) coloured.Add($"opponent's goalkeeper ({GkName(oppGk)} GK)");
                var firstComponent = __instance?.GetType().Name ?? "?";
                if (Plugin.UiKitTypes && UiComponents.Contains(firstComponent) && (Set(env, myField, my) | Set(env, oppField, opp)))
                    coloured.Add($"kit type for {firstComponent}");
                if (coloured.Count > 0)
                {
                    (setup.GetType().GetProperty("_Environment_k__BackingField") ?? setup.GetType().GetProperty("Environment"))?.SetValue(setup, env);
                    Plugin.Log.LogInfo($"[kits] kit colours (numbers, 2D shirts, scoreboard) set for the chosen kit: {string.Join(", ", coloured)}");
                }
                string Plan(int k, long team) => k < 0 ? "FM's" : $"{KitNames[k]} ({KitSwap.LicensedId(team, k) ?? "no licensed texture — FM's stays"})";
                Plugin.Log.LogInfo($"[kits] match loading{(picked ? " (Kit Picker)" : " (config)")}: my team {myTeam} → {Plan(my, myTeam)}, opponent {opponent} → {Plan(opp, opponent)}; FM picked home {Describe(env, "homeTeamKit")}, away {Describe(env, "awayTeamKit")}");
                KitImages.ReportRegistrations(myTeam, my);
                KitImages.ReportRegistrations(opponent, opp);
            }
            catch (Exception e)
            {
                Plugin.Log.LogError("[kits] kit override failed (FM's own kits stay): " + e);
            }
        }

        /// <summary>
        /// Everything but the 3D texture is drawn from the match setup's kit
        /// colours, i.e. FM's own pick: the shirt numbers, the 2D shirts in the
        /// match's line-up, the scoreboard (titleBackgroundColor …). This
        /// writes the chosen kit's colours into that club's TeamKitSetup —
        /// from FM's data for the kit (KitCache), else read from its picture
        /// (KitImages.Sample). The kit type and slots stay FM's.
        /// </summary>
        /// <summary>The chosen kit's colours: FM's data for it (KitCache), else read from its picture; null for Auto or unknown.</summary>
        private static KitLook? ChosenLook(long team, int kit)
        {
            if (kit < 0) return null;
            var look = KitCache.Get(team, kit);
            if (look == null || look.Source == "club") look = KitImages.Sample(team, kit);
            return look;
        }

        private static bool KitColours(object env, string field, int kit, KitLook? look)
        {
            if (kit < 0 || look == null) return false;
            var tf = env.GetType().GetField(field);
            var teamKit = tf?.GetValue(env);
            if (tf == null || teamKit == null || Convert.ToInt32(Refl.Get(teamKit, "kitType") ?? -1) == kit) return false;
            var pf = teamKit.GetType().GetField("playerKit");
            var pk = pf?.GetValue(teamKit);
            var colourType = pk?.GetType().GetField("shirtBackgroundColor")?.FieldType;
            if (pf == null || pk == null || colourType == null) return false;
            object Col(uint c) => Activator.CreateInstance(colourType, Native.R(c) / 255f, Native.G(c) / 255f, Native.B(c) / 255f, 1f)!;
            void Put(object o, string f, uint c) => o.GetType().GetField(f)?.SetValue(o, Col(c));

            Put(pk, "shirtBackgroundColor", look.Shirt);
            Put(pk, "shirtForegroundColor", look.Trim);
            Put(pk, "shirtOutlineColor", look.Outline);
            Put(pk, "shirtNumberColor", look.Number);
            Put(pk, "shirtNumberOutlineColor", look.NumberOutline ?? look.Shirt);
            Put(pk, "shortsBackgroundColor", look.ShortsBg);
            Put(pk, "shortsForegroundColor", look.ShortsFg);
            Put(pk, "socksBackgroundColor", look.SocksBg);
            Put(pk, "socksForegroundColor", look.SocksFg);
            Put(pk, "iconBackgroundColor", look.Shirt);
            Put(pk, "iconForegroundColor", look.Trim);
            Put(pk, "iconOutlineColor", look.Outline);
            Put(pk, "iconNumberColor", look.Number);
            if (look.Style > 0 && look.Source is "fm" or "match")
            {
                var sf = pk.GetType().GetField("shirtStyle");
                try { sf?.SetValue(pk, Convert.ChangeType(look.Style, sf.FieldType)); } catch { }
            }
            pf.SetValue(teamKit, pk);
            // The scoreboard's colours.
            Put(teamKit, "titleBackgroundColor", look.Shirt);
            Put(teamKit, "titleForegroundColor", Distinct(look.Number, look.Shirt) ? look.Number : look.Trim);
            Put(teamKit, "titleOutlineColor", look.Shirt);
            tf.SetValue(env, teamKit);
            return true;
        }

        /// <summary>
        /// The chosen goalkeeper kit — one of FM's own (KitHomeGK / KitAwayGK / KitThirdGK, remembered
        /// by the picker as kit 3..5) — written into that club's TeamKitSetup.goalKeeperKit. FM has no
        /// licensed goalkeeper texture: the keeper is drawn from these colours.
        /// </summary>
        private static bool GoalkeeperColours(object env, string field, int kit, long team)
        {
            if (kit < 0 || kit >= KitCache.GkKits) return false;
            var look = KitCache.Get(team, KitCache.GkOffset + kit);
            if (look == null) { Plugin.Log.LogWarning($"[kits] team {team}'s {GkName(kit)} GK kit isn't known — FM's goalkeeper kit stays"); return false; }
            var tf = env.GetType().GetField(field);
            var teamKit = tf?.GetValue(env);
            var gf = teamKit?.GetType().GetField("goalKeeperKit");
            var gk = gf?.GetValue(teamKit);
            var colourType = gk?.GetType().GetField("shirtBackgroundColor")?.FieldType;
            if (tf == null || teamKit == null || gf == null || gk == null || colourType == null) return false;
            object Col(uint c) => Activator.CreateInstance(colourType, Native.R(c) / 255f, Native.G(c) / 255f, Native.B(c) / 255f, 1f)!;
            void Put(string f, uint c) => gk.GetType().GetField(f)?.SetValue(gk, Col(c));

            Put("shirtBackgroundColor", look.Shirt);
            Put("shirtForegroundColor", look.Trim);
            Put("shirtOutlineColor", look.Outline);
            Put("shirtNumberColor", look.Number);
            Put("shirtNumberOutlineColor", look.NumberOutline ?? look.Shirt);
            Put("shortsBackgroundColor", look.ShortsBg);
            Put("shortsForegroundColor", look.ShortsFg);
            Put("socksBackgroundColor", look.SocksBg);
            Put("socksForegroundColor", look.SocksFg);
            Put("iconBackgroundColor", look.Shirt);
            Put("iconForegroundColor", look.Trim);
            Put("iconOutlineColor", look.Outline);
            Put("iconNumberColor", look.Number);
            if (look.Style > 0)
            {
                var sf = gk.GetType().GetField("shirtStyle");
                try { sf?.SetValue(gk, Convert.ChangeType(look.Style, sf.FieldType)); } catch { }
            }
            gf.SetValue(teamKit, gk);
            tf.SetValue(env, teamKit);
            return true;
        }

        private static string GkName(int kit) => kit switch { 0 => "Home", 1 => "Away", 2 => "Third", _ => $"extra {kit - 2}" };

        private static bool Distinct(uint a, uint b) =>
            Math.Abs(Native.R(a) - Native.R(b)) + Math.Abs(Native.G(a) - Native.G(b)) + Math.Abs(Native.B(a) - Native.B(b)) > 60;

        private static long TeamId(object env, string field)
        {
            try { return Convert.ToInt64(Refl.Get(env.GetType().GetField(field)?.GetValue(env), "teamID") ?? 0); }
            catch { return 0; }
        }

        /// <summary>
        /// Remembers the colours of the kit FM picked for each club (KitCache) —
        /// once per match, before anything here changes the kit type (the
        /// colours in the setup stay those of FM's pick).
        /// </summary>
        private static bool Learn(object setup, object env, long homeId, long awayId)
        {
            long matchId;
            try { matchId = Convert.ToInt64(Refl.Get(Refl.Get(setup, "UniqueIds"), "matchUniqueId") ?? 0); } catch { matchId = 0; }
            var key = matchId != 0 ? matchId : homeId * 1_000_003 + awayId;
            lock (Learnt) { if (!Learnt.Add(key)) return false; }
            foreach (var (field, id) in new[] { ("homeTeamKit", homeId), ("awayTeamKit", awayId) })
            {
                var teamKit = env.GetType().GetField(field)?.GetValue(env);
                var kitType = Convert.ToInt32(Refl.Get(teamKit, "kitType") ?? -1);
                var look = KitCache.FromPlayerKit(Refl.Get(teamKit, "playerKit"));
                if (look == null || kitType < 0 || kitType > 2) continue;
                KitCache.Remember(id, kitType, look);
                Plugin.Log.LogInfo($"[kits] remembered team {id}'s {KitNames[kitType]} kit");
            }
            return true;
        }

        /// <summary>
        /// True when both teams carry a real club id and a known kit type — a
        /// MatchSetup met before the engine filled it in reads as garbage
        /// (0.3 once "set" team 2139097398698's kit to -52).
        /// </summary>
        internal static bool Sane(object env)
        {
            foreach (var f in new[] { "homeTeamKit", "awayTeamKit" })
            {
                var tk = env.GetType().GetField(f)?.GetValue(env);
                long id; int kt;
                try { id = Convert.ToInt64(Refl.Get(tk, "teamID") ?? 0); kt = Convert.ToInt32(Refl.Get(tk, "kitType") ?? -1); }
                catch { return false; }
                if (id <= 0 || id > 100_000_000_000L || kt < 0 || kt > 3) return false;
            }
            return true;
        }

        /// <summary>Sets one TeamKitSetup.kitType inside the boxed MatchEnvironmentSetup. True when it changed.</summary>
        internal static bool Set(object env, string teamField, int kitType)
        {
            if (kitType < 0) return false;
            var tf = env.GetType().GetField(teamField);
            var teamKit = tf?.GetValue(env);
            var kf = teamKit?.GetType().GetField("kitType");
            if (tf == null || teamKit == null || kf == null) return false;
            if (Convert.ToInt32(kf.GetValue(teamKit)) == kitType) return false;
            kf.SetValue(teamKit, kf.FieldType.IsEnum ? Enum.ToObject(kf.FieldType, kitType) : Convert.ChangeType(kitType, kf.FieldType));
            tf.SetValue(env, teamKit);
            return true;
        }

        private static string Describe(object env, string teamField)
        {
            var teamKit = env.GetType().GetField(teamField)?.GetValue(env);
            var k = Convert.ToInt32(Refl.Get(teamKit, "kitType") ?? -1);
            return $"team {Refl.Get(teamKit, "teamID")} → {(k >= 0 && k < KitNames.Length ? KitNames[k] : k.ToString())}";
        }
    }

    /// <summary>Writes fields / properties of game objects (Il2Cpp structs and objects) as text.</summary>
    internal static class Dumper
    {
        private static readonly HashSet<string> Skip = new(StringComparer.Ordinal)
        {
            "Pointer", "ObjectClass", "WasCollected", "isWrapped", "pooledPtr", "gcHandle",
        };

        public static void Write(StringBuilder sb, string name, object? o, int depth, int indent = 0)
        {
            var pad = new string(' ', indent * 2);
            if (o == null) { sb.AppendLine($"{pad}{name} = null"); return; }
            var t = o.GetType();
            if (IsLeaf(t) || depth <= 0) { sb.AppendLine($"{pad}{name} = {Text(o)}"); return; }
            sb.AppendLine($"{pad}{name}  [{t.Name}]");
            foreach (var (member, value) in Members(o))
                Write(sb, member, value, depth - 1, indent + 1);
        }

        public static void Names(StringBuilder sb, string name, object? o)
        {
            if (o == null) { sb.AppendLine($"  {name}: null"); return; }
            var members = Members(o).Select(m => m.Name).Distinct().OrderBy(n => n);
            sb.AppendLine($"  {name} [{o.GetType().FullName}]: {string.Join(", ", members)}");
        }

        private static IEnumerable<(string Name, object? Value)> Members(object o)
        {
            const BindingFlags F = BindingFlags.Public | BindingFlags.Instance;
            var t = o.GetType();
            foreach (var f in t.GetFields(F))
            {
                if (Skip.Contains(f.Name)) continue;
                object? v; try { v = f.GetValue(o); } catch { v = "!"; }
                yield return (f.Name, v);
            }
            foreach (var p in t.GetProperties(F))
            {
                if (Skip.Contains(p.Name) || p.GetIndexParameters().Length > 0 || p.PropertyType.IsByRef) continue;
                if (typeof(Delegate).IsAssignableFrom(p.PropertyType)) continue;
                object? v; try { v = p.GetValue(o); } catch { v = "!"; }
                yield return (p.Name, v);
            }
        }

        private static bool IsLeaf(Type t) =>
            t.IsPrimitive || t.IsEnum || t == typeof(string) || t == typeof(decimal)
            || t.Name is "Color" or "Color32" or "Vector2" or "Vector3" or "String" or "BlittableBool" or "BlittableString";

        private static string Text(object o)
        {
            try { return o.ToString() ?? ""; } catch { return "!"; }
        }
    }

    /// <summary>Polls one key on a background thread (GetAsyncKeyState — no Unity needed) and runs an action per press.</summary>
    internal static class KeyWatch
    {
        public static void Start(int key, Action onPress)
        {
            new System.Threading.Thread(() =>
            {
                Native.GetAsyncKeyState(key);
                var was = false;
                while (true)
                {
                    var s = Native.GetAsyncKeyState(key);
                    var down = (s & 0x8000) != 0;
                    if ((down && !was) || (!down && (s & 1) != 0)) onPress();
                    was = down;
                    System.Threading.Thread.Sleep(40);
                }
            }) { IsBackground = true, Name = "FMKitPicker key 0x" + key.ToString("X2") }.Start();
        }
    }

    /// <summary>By-name access to game members (the plugin compiles without the game's interop assemblies).</summary>
    internal static class Refl
    {
        public static object? Get(object? obj, string name)
        {
            if (obj == null) return null;
            const BindingFlags F = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance;
            for (var cur = obj.GetType(); cur != null; cur = cur.BaseType)
            {
                try
                {
                    var p = cur.GetProperty(name, F | BindingFlags.DeclaredOnly);
                    if (p != null && p.GetIndexParameters().Length == 0 && !p.PropertyType.IsByRef) return p.GetValue(obj);
                    var f = cur.GetField(name, F | BindingFlags.DeclaredOnly);
                    if (f != null) return f.GetValue(obj);
                }
                catch { return null; }
            }
            return null;
        }

        /// <summary>The game-side class of an Il2Cpp object (an interface wrapper only knows "IMatchComponent").</summary>
        public static string? Il2CppClassName(object o)
        {
            try
            {
                if (Get(o, "Pointer") is not IntPtr ptr || ptr == IntPtr.Zero) return null;
                var cls = Il2CppInterop.Runtime.IL2CPP.il2cpp_object_get_class(ptr);
                var ns = System.Runtime.InteropServices.Marshal.PtrToStringAnsi(Il2CppInterop.Runtime.IL2CPP.il2cpp_class_get_namespace(cls));
                var name = System.Runtime.InteropServices.Marshal.PtrToStringAnsi(Il2CppInterop.Runtime.IL2CPP.il2cpp_class_get_name(cls));
                return string.IsNullOrEmpty(ns) ? name : ns + "." + name;
            }
            catch { return null; }
        }

        /// <summary>Items of a managed or Il2Cpp collection (Count/Length + int indexer).</summary>
        public static IEnumerable<object?> Items(object? coll)
        {
            if (coll == null) yield break;
            var t = coll.GetType();
            var countProp = t.GetProperty("Count") ?? t.GetProperty("Length");
            var indexer = t.GetProperties().FirstOrDefault(p => p.GetIndexParameters() is { Length: 1 } ps && ps[0].ParameterType == typeof(int));
            if (countProp == null || indexer == null) yield break;
            int count;
            try { count = Convert.ToInt32(countProp.GetValue(coll)); } catch { yield break; }
            for (var i = 0; i < count; i++)
            {
                object? item;
                try { item = indexer.GetValue(coll, new object[] { i }); } catch { item = null; }
                yield return item;
            }
        }

        /// <summary>A game type by full name, asked of each loaded assembly directly (no assembly-wide scan).</summary>
        public static Type? FindType(string fullName)
        {
            foreach (var asm in AppDomain.CurrentDomain.GetAssemblies())
            {
                Type? t = null;
                try { t = asm.GetType(fullName, false); } catch { }
                if (t != null) return t;
            }
            return null;
        }

        public static MethodInfo? Method(string typeColonMethod)
        {
            var i = typeColonMethod.LastIndexOf(':');
            var t = i > 0 ? FindType(typeColonMethod.Substring(0, i)) : null;
            return t == null ? null : AccessTools.Method(t, typeColonMethod.Substring(i + 1));
        }
    }
}
