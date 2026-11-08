using System;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using Il2CppInterop.Runtime;

namespace FMKitPicker
{
    /// <summary>
    /// Read-only, once a session: the native methods (with parameter types) of FM's
    /// binding classes. FMKitSwitcher (FM26) read every kit of both clubs — goalkeeper
    /// kits included — by binding paths such as HomeTeam/KitHomeGK/BackgroundColour
    /// itself (Bindings.Bind(Key&amp;, ReadOnlySpan&lt;char&gt;, ValueChangedCallback)).
    /// This lists what FM27 offers for that. Output: BepInEx/FMKitPicker/bindings-api.txt.
    /// </summary>
    internal static class BindingsProbe
    {
        private static bool _done;
        private static readonly string[] Classes =
        {
            "SI.Bindable.Bindings", "SI.Bindable.Bindings+Node", "SI.Bindable.Key", "SI.Bindable.BindingPath",
            "SI.Bindable.BindingSubsystem", "SI.Bindable.BindingExpect", "SI.Bindable.BindingRemapper", "SI.Bindable.BindingVariables",
        };

        public static void WriteOnce()
        {
            if (_done) return;
            _done = true;
            try
            {
                var sb = new StringBuilder();
                sb.AppendLine($"# FM Kit Picker — FM27's binding API, {DateTime.Now:yyyy-MM-dd HH:mm:ss}");
                foreach (var name in Classes)
                {
                    var t = Refl.FindType(name);
                    var store = t == null ? null : Refl.FindType("Il2CppInterop.Runtime.Il2CppClassPointerStore`1")?.MakeGenericType(t);
                    var cls = store?.GetField("NativeClassPtr", BindingFlags.Public | BindingFlags.Static)?.GetValue(null) is IntPtr p ? p : IntPtr.Zero;
                    sb.AppendLine($"\n## {name}{(cls == IntPtr.Zero ? " — not found" : "")}");
                    if (cls == IntPtr.Zero) continue;
                    var iter = IntPtr.Zero;
                    IntPtr m;
                    while ((m = IL2CPP.il2cpp_class_get_methods(cls, ref iter)) != IntPtr.Zero)
                    {
                        var mname = Marshal.PtrToStringAnsi(IL2CPP.il2cpp_method_get_name(m));
                        var count = IL2CPP.il2cpp_method_get_param_count(m);
                        var ps = new string[count];
                        for (uint i = 0; i < count; i++)
                            ps[i] = Marshal.PtrToStringAnsi(IL2CPP.il2cpp_type_get_name(IL2CPP.il2cpp_method_get_param(m, i))) + " " +
                                    Marshal.PtrToStringAnsi(IL2CPP.il2cpp_method_get_param_name(m, i));
                        var ret = Marshal.PtrToStringAnsi(IL2CPP.il2cpp_type_get_name(IL2CPP.il2cpp_method_get_return_type(m)));
                        sb.AppendLine($"  {ret} {mname}({string.Join(", ", ps)})");
                    }
                }
                File.WriteAllText(Path.Combine(Plugin.OutDir, "bindings-api.txt"), sb.ToString(), Encoding.UTF8);
                Plugin.Log.LogInfo("[probe] FM's binding API → bindings-api.txt");
            }
            catch (Exception e) { Plugin.Log.LogWarning("[probe] binding API: " + (e.InnerException ?? e).Message); }
        }
    }
}
