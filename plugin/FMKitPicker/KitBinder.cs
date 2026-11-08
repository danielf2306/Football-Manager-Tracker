using System;
using System.Collections.Generic;
using System.Linq;
using System.Linq.Expressions;
using System.Reflection;
using System.Runtime.InteropServices;
using Il2CppInterop.Runtime;

namespace FMKitPicker
{
    /// <summary>
    /// Asks FM's binding system for every kit of both clubs — as FMKitSwitcher did on
    /// FM26: FM only binds what a screen shows (our Home / Away on Team Selection), so
    /// the third kit, the goalkeeper kits and all the opponent's kits are never in the
    /// tree. Binding a path (Bindings.Bind(ReadOnlySpan&lt;char&gt;&amp; path, object owner,
    /// ValueChangedCallback)) makes FM resolve and keep it there, where ScreenWatch reads it.
    ///
    /// Called on the game's thread once per Team Selection visit; a few seconds later
    /// it logs which kits arrived. Read-only for the game: it only adds subscriptions.
    /// </summary>
    internal static class KitBinder
    {
        public static readonly string[] Kits = { "KitHome", "KitAway", "KitThird", "KitHomeGK", "KitAwayGK", "KitThirdGK" };
        private static readonly string[] Props =
        {
            "BackgroundColour", "ForegroundColour", "OutlineColour", "NumberColour", "NumberOutlineColour",
            "ShortsBackgroundColour", "ShortsForegroundColour", "SocksBackgroundColour", "SocksForegroundColour", "KitShirtStyle",
        };
        private static readonly string[] Teams = { "Human/Team", "Human/Team/NextMatchOpponent" };

        private static IntPtr _bindMethod;
        private static object? _callback;
        private static readonly HashSet<string> Bound = new();
        private static DateTime _requestedAt = DateTime.MinValue;
        private static bool _reported, _failed;

        public static void RequestOnce(object tree)
        {
            if (_requestedAt != DateTime.MinValue)
            {
                if (!_reported && (DateTime.Now - _requestedAt).TotalSeconds > 4) Report(tree);
                return;
            }
            _requestedAt = DateTime.Now;
            if (_failed) return;
            try
            {
                if (Refl.Get(tree, "Pointer") is not IntPtr treePtr || treePtr == IntPtr.Zero) return;
                var bound = 0;
                foreach (var team in Teams)
                    foreach (var kit in Kits)
                        foreach (var prop in Props)
                        {
                            var path = $"{team}/{kit}/{prop}".Replace('/', '.');
                            if (Bound.Contains(path)) continue;
                            if (Bind(treePtr, path)) { Bound.Add(path); bound++; }
                        }
                Plugin.Log.LogInfo($"[bind] asked FM for {bound} kit values (both clubs, goalkeepers included)");
            }
            catch (Exception e)
            {
                _failed = true;
                Plugin.Log.LogWarning("[bind] asking FM for the kits failed (game unaffected): " + (e.InnerException ?? e).Message);
            }
        }

        private static void Report(object tree)
        {
            _reported = true;
            var lines = new List<string>();
            foreach (var team in Teams)
                lines.Add((team.EndsWith("Opponent") ? "opponent: " : "my team: ") + string.Join(", ",
                    Kits.Select(k => $"{k} {(Tree.ValueAt(tree, $"{team}/{k}/BackgroundColour") != null ? "yes" : "no")}")));
            Plugin.Log.LogInfo("[bind] kits FM gave us — " + string.Join(" | ", lines));
        }

        /// <summary>Bindings.Bind(ReadOnlySpan&lt;char&gt;&amp; path, object owner, ValueChangedCallback) on the game's own method.</summary>
        private static unsafe bool Bind(IntPtr treePtr, string path)
        {
            if (_bindMethod == IntPtr.Zero)
            {
                var iter = IntPtr.Zero;
                IntPtr m;
                var cls = IL2CPP.il2cpp_object_get_class(treePtr);
                while ((m = IL2CPP.il2cpp_class_get_methods(cls, ref iter)) != IntPtr.Zero)
                {
                    if (Marshal.PtrToStringAnsi(IL2CPP.il2cpp_method_get_name(m)) != "Bind" || IL2CPP.il2cpp_method_get_param_count(m) != 3) continue;
                    var p0 = Marshal.PtrToStringAnsi(IL2CPP.il2cpp_type_get_name(IL2CPP.il2cpp_method_get_param(m, 0))) ?? "";
                    var p2 = Marshal.PtrToStringAnsi(IL2CPP.il2cpp_type_get_name(IL2CPP.il2cpp_method_get_param(m, 2))) ?? "";
                    if (p0.StartsWith("System.ReadOnlySpan") && p2.EndsWith("ValueChangedCallback")) { _bindMethod = m; break; }
                }
                if (_bindMethod == IntPtr.Zero) throw new InvalidOperationException("Bindings.Bind(path, owner, callback) not found");
                _callback = MakeCallback();
                Plugin.Log.LogInfo($"[bind] Bindings.Bind found; callback {(_callback != null ? "made" : "unavailable")}");
            }
            var cb = _callback != null && Refl.Get(_callback, "Pointer") is IntPtr c ? c : IntPtr.Zero;
            var str = IL2CPP.ManagedStringToIl2Cpp(path);
            var span = stackalloc byte[16];
            *(IntPtr*)span = str + 2 * IntPtr.Size + 4; // Il2CppString: object header, int length, then the chars
            *(int*)(span + IntPtr.Size) = path.Length;
            var args = stackalloc IntPtr[3];
            args[0] = (IntPtr)span;
            args[1] = treePtr;
            args[2] = cb;
            var exc = IntPtr.Zero;
            IL2CPP.il2cpp_runtime_invoke(_bindMethod, treePtr, (void**)args, ref exc);
            if (exc != IntPtr.Zero) { Il2CppException.RaiseExceptionIfNecessary(exc); return false; }
            return true;
        }

        /// <summary>An Il2Cpp ValueChangedCallback that does nothing (FM keeps a bound path resolved while it has a callback).</summary>
        private static object? MakeCallback()
        {
            try
            {
                var type = Refl.FindType("SI.Bindable.Bindings+ValueChangedCallback");
                var invoke = type?.GetMethod("Invoke");
                if (type == null || invoke == null) return null;
                var ps = invoke.GetParameters().Select(p => Expression.Parameter(p.ParameterType, p.Name)).ToArray();
                var managed = Expression.Lambda(Expression.Empty(), ps).Compile();
                var convert = typeof(DelegateSupport).GetMethod("ConvertDelegate")!.MakeGenericMethod(type);
                return convert.Invoke(null, new object[] { managed });
            }
            catch (Exception e) { Plugin.Log.LogWarning("[bind] callback: " + (e.InnerException ?? e).Message); return null; }
        }
    }
}
