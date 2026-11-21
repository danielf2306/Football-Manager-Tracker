using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;

namespace FMKitPicker
{
    /// <summary>
    /// SI.Core.ResourcesSubsystem.ResourceExists(key, null): whether FM's graphics registry
    /// (built from every config.xml under graphics\) knows a resource such as kit3d_1093_away.
    /// null = FM couldn't be asked (the registry isn't loaded / not found) — callers then do
    /// what they did before 0.12.7.
    /// </summary>
    internal static class FmResources
    {
        private static readonly Dictionary<string, bool?> Known = new();
        private static bool _missingLogged;

        /// <summary>A new match: ask again (a cache clear / reloaded skin can change the answer).</summary>
        public static void Forget() { lock (Known) Known.Clear(); }

        public static bool? Exists(string key)
        {
            lock (Known) if (Known.TryGetValue(key, out var known)) return known;
            bool? found = null;
            try
            {
                var type = Refl.FindType("SI.Core.ResourcesSubsystem");
                var subsystem = type == null ? null : Ui.FindObjects(type).FirstOrDefault();
                var method = type?.GetMethods(BindingFlags.Public | BindingFlags.Instance)
                    .FirstOrDefault(x => x.Name == "ResourceExists" && x.GetParameters().Length == 2);
                var objType = Refl.FindType("Il2CppSystem.Object");
                if (subsystem != null && method != null && objType != null)
                {
                    var boxed = Activator.CreateInstance(objType, Il2CppInterop.Runtime.IL2CPP.ManagedStringToIl2Cpp(key));
                    found = true.Equals(method.Invoke(subsystem, new[] { boxed, null }));
                }
                else if (!_missingLogged)
                {
                    _missingLogged = true;
                    Plugin.Log.LogInfo("[resources] FM's resource registry not found — kits can't be checked before they're used");
                }
            }
            catch (Exception e) { Plugin.Log.LogWarning("[resources] asking FM for " + key + ": " + (e.InnerException ?? e).Message); }
            if (found != null) lock (Known) Known[key] = found;
            return found;
        }
    }
}
