using System;
using System.Collections.Generic;
using System.IO;
using System.Text.Json;
using System.Threading.Tasks;
using BepInEx.Logging;

namespace FMTrackerBridge
{
    /// <summary>
    /// The web app gets FM's own pictures with no script to run (0.12.0): every 10 minutes the app is
    /// asked what it still lacks (GET /api/plugin/image-targets — players with an FM id and no photo,
    /// clubs with no crest), each is looked up in FM's graphics folder through FM Match Data's index
    /// (AppDomain data "FMPlugins.ImageLookup.v1", FMMatchData/AppHandoff.cs: facepacks, logo packs,
    /// FaceDrop, by FM id or club name) and the files go to POST /api/plugin/images, which stores
    /// them fill-only. Without FM Match Data nothing happens. A picture over 220 KB is skipped.
    /// </summary>
    internal static class ImageUpload
    {
        private const string Slot = "FMPlugins.ImageLookup.v1";
        private const int MaxRaw = 220 * 1024, BatchChars = 3_000_000;
        private static readonly HashSet<string> Skip = new();
        private static bool _toldMissing;

        public static void Start(TrackerClient client, ManualLogSource log, TimeSpan every) => Task.Run(async () =>
        {
            await Task.Delay(TimeSpan.FromSeconds(90)).ConfigureAwait(false); // FM Match Data indexes the graphics first
            while (true)
            {
                try { await Round(client, log).ConfigureAwait(false); }
                catch (Exception e) { log.LogWarning("Pictures for the app: " + e.Message); }
                await Task.Delay(every).ConfigureAwait(false);
            }
        });

        private static async Task Round(TrackerClient client, ManualLogSource log)
        {
            if (AppDomain.CurrentDomain.GetData(Slot) is not Func<string, string, string> look)
            {
                if (!_toldMissing) { _toldMissing = true; log.LogInfo("Pictures for the app: FM Match Data isn't here (or is older than 0.26.0) — no pictures sent"); }
                return;
            }
            if (look("ready", "") == null) return; // its index of FM's graphics isn't built yet

            var (ok, body) = await client.GetAsync("api/plugin/image-targets").ConfigureAwait(false);
            if (!ok) { log.LogWarning("Pictures for the app: couldn't ask what it lacks — " + body); return; }

            var faces = new List<string>();
            var crests = new List<string>();
            using (var doc = JsonDocument.Parse(body))
            {
                if (doc.RootElement.TryGetProperty("faces", out var f))
                    foreach (var x in f.EnumerateArray()) if (x.TryGetInt64(out var id)) faces.Add(id.ToString());
                if (doc.RootElement.TryGetProperty("crests", out var c))
                    foreach (var x in c.EnumerateArray()) if (x.GetString() is { Length: > 0 } n) crests.Add(n);
            }

            var batch = new Batch();
            int sentFaces = 0, sentCrests = 0, tooBig = 0;
            async Task Flush()
            {
                if (batch.Count == 0) return;
                var json = JsonSerializer.Serialize(new { faces = batch.Faces, crests = batch.Crests });
                var (done, answer) = await client.PostJsonAsync("api/plugin/images", json).ConfigureAwait(false);
                if (!done) log.LogWarning("Pictures for the app: sending failed — " + answer);
                else
                {
                    using var r = JsonDocument.Parse(answer);
                    if (r.RootElement.TryGetProperty("faces", out var nf)) sentFaces += nf.GetInt32();
                    if (r.RootElement.TryGetProperty("crests", out var nc)) sentCrests += nc.GetInt32();
                }
                batch = new Batch();
            }

            foreach (var id in faces)
            {
                var url = Picture(look("face", id), "face:" + id, ref tooBig);
                if (url == null) continue;
                batch.Faces.Add(new Dictionary<string, object> { ["fm_id"] = long.Parse(id), ["data_url"] = url });
                batch.Chars += url.Length;
                if (batch.Chars > BatchChars || batch.Count >= 150) await Flush().ConfigureAwait(false);
            }
            foreach (var club in crests)
            {
                var url = Picture(look("crest", club), "crest:" + club, ref tooBig);
                if (url == null) continue;
                batch.Crests.Add(new Dictionary<string, object> { ["club"] = club, ["data_url"] = url });
                batch.Chars += url.Length;
                if (batch.Chars > BatchChars || batch.Count >= 150) await Flush().ConfigureAwait(false);
            }
            await Flush().ConfigureAwait(false);

            if (sentFaces + sentCrests + tooBig > 0)
                log.LogInfo($"Pictures for the app: {sentFaces} player picture(s), {sentCrests} crest(s) sent from FM's graphics"
                    + (tooBig > 0 ? $" ({tooBig} skipped — over {MaxRaw / 1024} KB)" : ""));
        }

        /// <summary>The file as a data: URL, or null (not found, too big, unreadable — the last two not tried again).</summary>
        private static string? Picture(string? file, string key, ref int tooBig)
        {
            if (file == null || Skip.Contains(key)) return null;
            try
            {
                var mime = Path.GetExtension(file).ToLowerInvariant() switch
                {
                    ".png" => "image/png",
                    ".jpg" or ".jpeg" => "image/jpeg",
                    ".webp" => "image/webp",
                    _ => null,
                };
                if (mime == null) { Skip.Add(key); return null; }
                var info = new FileInfo(file);
                if (!info.Exists) return null;
                if (info.Length > MaxRaw) { Skip.Add(key); tooBig++; return null; }
                return $"data:{mime};base64," + Convert.ToBase64String(File.ReadAllBytes(file));
            }
            catch { Skip.Add(key); return null; }
        }

        private sealed class Batch
        {
            public readonly List<Dictionary<string, object>> Faces = new();
            public readonly List<Dictionary<string, object>> Crests = new();
            public int Chars;
            public int Count => Faces.Count + Crests.Count;
        }
    }
}
