using System;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using BepInEx.Logging;

namespace FMTrackerBridge
{
    /// <summary>
    /// Sends collected data to the web app. Every payload is written to an
    /// on-disk outbox FIRST and only deleted once the server has answered, so
    /// nothing is lost when the PC is offline, the game crashes, or Render's
    /// free instance is still waking up (the first request after a sleep can
    /// take ~50 s).
    ///
    ///   outbox/   waiting to be sent (oldest first)
    ///   sent/     accepted by the server (kept for debugging, pruned)
    ///   rejected/ the server said the payload itself is wrong (4xx) — fix + move back to outbox/ to resend
    /// </summary>
    public sealed class TrackerClient : IDisposable
    {
        public static readonly JsonSerializerOptions Json = new()
        {
            WriteIndented = false,
            DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull,
        };

        private const int KeepSent = 200;

        private readonly HttpClient _http;
        private readonly ManualLogSource _log;
        private readonly string _outbox, _sent, _rejected;
        private readonly CancellationTokenSource _stop = new();
        private readonly SemaphoreSlim _wake = new(0);
        private Task? _loop;

        public TrackerClient(string serverUrl, string token, string dataDir, ManualLogSource log)
        {
            _log = log;
            _http = new HttpClient { BaseAddress = new Uri(serverUrl.TrimEnd('/') + "/"), Timeout = TimeSpan.FromSeconds(90) };
            _http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            // "FMTrackerBridge/0.9.0 (FM27; 27.0.1)" — which FM this is (GameInfo).
            if (!_http.DefaultRequestHeaders.UserAgent.TryParseAdd($"FMTrackerBridge/{PluginInfo.Version} ({GameInfo.UserAgentComment})"))
                _http.DefaultRequestHeaders.UserAgent.ParseAdd("FMTrackerBridge/" + PluginInfo.Version);
            _outbox = Directory.CreateDirectory(Path.Combine(dataDir, "outbox")).FullName;
            _sent = Directory.CreateDirectory(Path.Combine(dataDir, "sent")).FullName;
            _rejected = Directory.CreateDirectory(Path.Combine(dataDir, "rejected")).FullName;
        }

        public void Start() => _loop = Task.Run(() => RunAsync(_stop.Token));

        /// <summary>Queues a batch of matches. Safe to call from the game thread — it only writes a file.</summary>
        public void EnqueueMatches(MatchBatch batch)
        {
            if (string.IsNullOrEmpty(batch.EventId)) batch.EventId = "match-" + Guid.NewGuid().ToString("N");
            Enqueue("plugin/matches", batch.EventId, JsonSerializer.Serialize(batch, Json));
        }

        /// <summary>Queues a batch of matches already serialised (FM Match Data's matches from the save).</summary>
        public void EnqueueMatchesJson(string eventId, string json) => Enqueue("plugin/matches", eventId, json);

        /// <summary>Queues a payload for /api/plugin/events/{kind} (league_table, squad, transfers, discovery, raw).</summary>
        public void EnqueueEvent(string kind, string eventId, object payload)
        {
            Enqueue("plugin/events/" + kind, eventId, JsonSerializer.Serialize(payload, Json));
        }

        /// <summary>Queues a screen (binding lines, maybe with a recorded match) for /api/plugin/screens.</summary>
        public void EnqueueScreen(string eventId, object payload)
        {
            Enqueue("plugin/screens", eventId, JsonSerializer.Serialize(payload, Json));
        }

        /// <summary>
        /// While the game runs, GET /api/keepalive every <paramref name="every"/>:
        /// a free Render instance sleeps after ~15 idle minutes and takes over a
        /// minute to wake, which a match sent after a quiet spell would otherwise
        /// wait out (and time out on). Logs only when the app stops / starts answering.
        /// </summary>
        public void StartKeepAwake(TimeSpan every) => _ = Task.Run(async () =>
        {
            var ok = true;
            while (!_stop.IsCancellationRequested)
            {
                try { await Task.Delay(every, _stop.Token).ConfigureAwait(false); }
                catch (OperationCanceledException) { return; }
                bool now;
                try
                {
                    using var res = await _http.GetAsync("api/keepalive", _stop.Token).ConfigureAwait(false);
                    now = res.IsSuccessStatusCode;
                }
                catch (OperationCanceledException) when (_stop.IsCancellationRequested) { return; }
                catch { now = false; }
                if (now != ok) _log.LogInfo(now ? "Keep-awake: the web app answers again" : "Keep-awake: the web app didn't answer — will keep trying");
                ok = now;
            }
        });

        /// <summary>GET /api/plugin/ping — returns the raw JSON or null.</summary>
        /// <summary>`save` = the configured Save, so the answer says which save it resolves to.</summary>
        public async Task<string?> PingAsync(string save)
        {
            try
            {
                var url = "api/plugin/ping" + (string.IsNullOrWhiteSpace(save) ? "" : "?save=" + Uri.EscapeDataString(save.Trim()));
                using var res = await _http.GetAsync(url, _stop.Token).ConfigureAwait(false);
                var body = await res.Content.ReadAsStringAsync().ConfigureAwait(false);
                if (res.IsSuccessStatusCode) return body;
                _log.LogWarning($"Ping failed: HTTP {(int)res.StatusCode} {body}");
            }
            catch (Exception e)
            {
                _log.LogWarning("Ping failed: " + e.Message);
            }
            return null;
        }

        /// <summary>GET /api/plugin/pre-match — the Match Data panel's rows (MatchPreview). (true, json) or (false, why).</summary>
        public Task<(bool Ok, string Body)> GetPreMatchAsync(string opponent, string venue, string save)
        {
            var q = "api/plugin/pre-match?opponent=" + Uri.EscapeDataString(opponent)
                + (venue.Length > 0 ? "&venue=" + venue : "")
                + (string.IsNullOrWhiteSpace(save) ? "" : "&save=" + Uri.EscapeDataString(save.Trim()));
            return AskAsync(() => _http.GetAsync(q, _stop.Token));
        }

        /// <summary>GET a plugin route — (true, json) or (false, why).</summary>
        public Task<(bool Ok, string Body)> GetAsync(string path) => AskAsync(() => _http.GetAsync(path, _stop.Token));

        /// <summary>
        /// GET with If-None-Match (the sync, 0.14.0): (200, body, new ETag), (304, "", the same ETag),
        /// or (0 / the status, why, null) on failure.
        /// </summary>
        public async Task<(int Code, string Body, string? Etag)> GetEtagAsync(string path, string? etag)
        {
            try
            {
                using var req = new HttpRequestMessage(HttpMethod.Get, path);
                if (!string.IsNullOrEmpty(etag)) req.Headers.TryAddWithoutValidation("If-None-Match", etag);
                using var res = await _http.SendAsync(req, _stop.Token).ConfigureAwait(false);
                var tag = res.Headers.ETag?.ToString();
                if ((int)res.StatusCode == 304) return (304, "", tag ?? etag);
                var body = await res.Content.ReadAsStringAsync().ConfigureAwait(false);
                return res.IsSuccessStatusCode ? (200, body, tag) : ((int)res.StatusCode, body.Length > 200 ? body.Substring(0, 200) : body, null);
            }
            catch (Exception e) { return (0, e.Message, null); }
        }

        /// <summary>POST JSON to a plugin route right away (not through the outbox) — (true, json) or (false, why).</summary>
        public Task<(bool Ok, string Body)> PostJsonAsync(string path, string json) =>
            AskAsync(() => _http.PostAsync(path, new StringContent(json, Encoding.UTF8, "application/json"), _stop.Token));

        private async Task<(bool, string)> AskAsync(Func<Task<HttpResponseMessage>> send)
        {
            try
            {
                using var res = await send().ConfigureAwait(false);
                var body = await res.Content.ReadAsStringAsync().ConfigureAwait(false);
                if (res.IsSuccessStatusCode) return (true, body);
                var why = body;
                try { using var doc = JsonDocument.Parse(body); if (doc.RootElement.TryGetProperty("error", out var e)) why = e.GetString() ?? body; } catch { }
                return (false, $"HTTP {(int)res.StatusCode} — {why}");
            }
            catch (Exception e) { return (false, e.Message); }
        }

        // File name = "<ticks>__<route with / as ~>__<eventId>.json", so the
        // outbox sorts oldest-first and each file knows where it's going.
        private void Enqueue(string route, string eventId, string json)
        {
            var safeId = new string(eventId.Select(c => char.IsLetterOrDigit(c) || c == '-' || c == '_' ? c : '_').ToArray());
            var name = $"{DateTime.UtcNow.Ticks:D20}__{route.Replace('/', '~')}__{safeId}.json";
            var tmp = Path.Combine(_outbox, name + ".tmp");
            File.WriteAllText(tmp, json, Encoding.UTF8);
            File.Move(tmp, Path.Combine(_outbox, name)); // atomic: the sender never sees half a file
            _wake.Release();
        }

        private async Task RunAsync(CancellationToken ct)
        {
            var backoff = TimeSpan.FromSeconds(5);
            while (!ct.IsCancellationRequested)
            {
                var files = Directory.GetFiles(_outbox, "*.json").OrderBy(f => f, StringComparer.Ordinal).ToArray();
                var allSent = true;
                foreach (var file in files)
                {
                    if (ct.IsCancellationRequested) return;
                    var outcome = await SendFileAsync(file, ct).ConfigureAwait(false);
                    if (outcome == Outcome.Retry) { allSent = false; break; } // keep order: don't skip ahead
                }

                if (allSent) backoff = TimeSpan.FromSeconds(5);
                else backoff = TimeSpan.FromSeconds(Math.Min(300, backoff.TotalSeconds * 2));

                try { await _wake.WaitAsync(allSent ? TimeSpan.FromMinutes(5) : backoff, ct).ConfigureAwait(false); }
                catch (OperationCanceledException) { return; }
            }
        }

        private enum Outcome { Sent, Rejected, Retry }

        private async Task<Outcome> SendFileAsync(string file, CancellationToken ct)
        {
            var parts = Path.GetFileNameWithoutExtension(file).Split(new[] { "__" }, StringSplitOptions.None);
            if (parts.Length < 3) { Move(file, _rejected); return Outcome.Rejected; }
            var route = "api/" + parts[1].Replace('~', '/');

            try
            {
                var json = await File.ReadAllTextAsync(file, ct).ConfigureAwait(false);
                using var content = new StringContent(json, Encoding.UTF8, "application/json");
                var clock = System.Diagnostics.Stopwatch.StartNew();
                using var res = await _http.PostAsync(route, content, ct).ConfigureAwait(false);
                var body = await res.Content.ReadAsStringAsync(ct).ConfigureAwait(false);
                var code = (int)res.StatusCode;

                if (res.IsSuccessStatusCode)
                {
                    _log.LogInfo($"→ {route}: {Summarize(body)} ({clock.Elapsed.TotalSeconds:0.0} s)");
                    GameToasts.FromResponse(body);
                    Move(file, _sent);
                    PruneSent();
                    return Outcome.Sent;
                }
                // Auth, throttling, "no season yet" (409) and server errors are
                // about the connection or the app's setup, not the payload —
                // keep it and try again later.
                if (res.StatusCode == HttpStatusCode.Unauthorized || res.StatusCode == HttpStatusCode.Conflict
                    || res.StatusCode == HttpStatusCode.TooManyRequests || code >= 500)
                {
                    _log.LogWarning($"→ {route}: HTTP {code} {body} — will retry");
                    return Outcome.Retry;
                }
                _log.LogError($"→ {route}: HTTP {code} {body} — moved to rejected/");
                Move(file, _rejected);
                return Outcome.Rejected;
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                return Outcome.Retry;
            }
            catch (Exception e)
            {
                _log.LogWarning($"→ {route}: {e.Message} — will retry");
                return Outcome.Retry;
            }
        }

        private static string Summarize(string body)
        {
            try
            {
                using var doc = JsonDocument.Parse(body);
                var r = doc.RootElement;
                var status = r.TryGetProperty("status", out var s) ? s.GetString() : "ok";
                if (status == "needs_resolution")
                    return "waiting in the app's plugin inbox — some player names need confirming";
                if (r.TryGetProperty("screens", out var screens) && screens.ValueKind == JsonValueKind.Array)
                    return string.Join("; ", screens.EnumerateArray().Select(x =>
                        $"{(x.TryGetProperty("kind", out var k) ? k.GetString() : "?")}: {(x.TryGetProperty("status", out var st) ? st.GetString() : "?")}"
                        + (x.TryGetProperty("reason", out var why) ? $" ({why.GetString()})" : "")));
                if (r.TryGetProperty("reason", out var reason)) return $"{status} ({reason.GetString()})";
                if (r.TryGetProperty("matchesInserted", out var n))
                {
                    // A match the app already had is completed, not saved anew (0.14.1).
                    var done = r.TryGetProperty("enriched", out var en) && en.ValueKind == JsonValueKind.Array ? en.GetArrayLength() : 0;
                    var left = r.TryGetProperty("skipped", out var sk) && sk.ValueKind == JsonValueKind.Array ? sk.GetArrayLength() : 0;
                    return $"{status}, {n.GetInt32()} match(es) saved"
                        + (done > 0 ? $", {done} already there (empty fields filled)" : "")
                        + (left > 0 ? $", {left} left alone" : "");
                }
                return status ?? "ok";
            }
            catch { return body.Length > 200 ? body.Substring(0, 200) : body; }
        }

        private static void Move(string file, string dir)
        {
            var dest = Path.Combine(dir, Path.GetFileName(file));
            if (File.Exists(dest)) File.Delete(dest);
            File.Move(file, dest);
        }

        private void PruneSent()
        {
            var old = Directory.GetFiles(_sent, "*.json").OrderByDescending(f => f, StringComparer.Ordinal).Skip(KeepSent);
            foreach (var f in old) { try { File.Delete(f); } catch { /* best effort */ } }
        }

        public void Dispose()
        {
            _stop.Cancel();
            try { _loop?.Wait(TimeSpan.FromSeconds(2)); } catch { /* shutting down */ }
            _http.Dispose();
        }
    }
}
