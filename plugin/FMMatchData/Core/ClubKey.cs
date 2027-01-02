using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace FMMatchData.Core
{
    /// <summary>
    /// One key per club across spellings, so FM's "Hapoel Be'er-Sheva" / "Kiryat-Shmona" /
    /// "S.C. Ashdod", the app's "Hapoel Beer Sheva" / "Ironi Kiryat Shmona" / "FC Ashdod"
    /// and the web's names meet. Mirrors the app's h2hKey (src/realH2h.ts): accents,
    /// punctuation and case ignored, an FC / SC prefix dropped, "Petach" read as
    /// "Petah", and a table of names one club goes by (renamed clubs count as one).
    /// </summary>
    public static class ClubKey
    {
        private static readonly Dictionary<string, string> SameClub = new()
        {
            ["bnei yehuda tel aviv"] = "bnei yehuda",
            ["hapoel ironi rishon lezion"] = "hapoel rishon lezion",
            ["ironi rishon lezion"] = "hapoel rishon lezion",
            ["bnei reineh"] = "maccabi bnei reineh",
            ["maccabi bnei raina"] = "maccabi bnei reineh",
            ["hapoel ramat gan givatayim"] = "hapoel ramat gan",
            ["hapoel nazareth illit"] = "hapoel nof hagalil",
            ["hapoel ironi nazareth illit"] = "hapoel nof hagalil",
            ["hapoel eilat"] = "eilat",
            ["ms dimona"] = "dimona",
            ["hapoel dimona"] = "dimona",
            ["hakoah ramat gan"] = "hakoah amidar ramat gan",
            ["hapoel ramat hasharon"] = "hapoel nir ramat hasharon",
            ["hapoel tirat hacarmel"] = "hapoel tirat carmel",
            ["maccabi ironi tirat hacarmel"] = "hapoel tirat carmel",
            ["hapoel umm al fahm"] = "hapoel umm el fahm",
            ["maccabi umm al fahm"] = "hapoel umm el fahm",
            ["shimshon tel aviv"] = "shimshon",
            ["hapoel kaukab abu al hija"] = "hapoel kaukab",
            // FM's short names for clubs the app / web call by their full name.
            ["kiryat shmona"] = "ironi kiryat shmona",
            ["hapoel ironi kiryat shmona"] = "ironi kiryat shmona",
            ["hapoel kiryat shmona"] = "ironi kiryat shmona",
            ["maccabi ironi petah tikva"] = "maccabi petah tikva",
            ["hapoel hadera givat olga shulem schwarz"] = "hapoel hadera",
            ["sport club ironi ashdod"] = "ashdod",
            ["ms ashdod"] = "ashdod",
        };

        private static readonly Regex NonWord = new(@"[^a-z0-9]+", RegexOptions.Compiled);

        public static string Of(string? name)
        {
            if (string.IsNullOrWhiteSpace(name)) return "";
            // FM's link code left in front of a name ("\u0001BAAAACAx…=\u0002Celtic") is never part of its key.
            name = LinkCode.Replace(name, "");
            if (string.IsNullOrWhiteSpace(name)) return "";
            var decomposed = name.Normalize(NormalizationForm.FormD);
            var sb = new StringBuilder(decomposed.Length);
            foreach (var ch in decomposed)
                if (CharUnicodeInfo.GetUnicodeCategory(ch) != UnicodeCategory.NonSpacingMark) sb.Append(ch);
            var s = sb.ToString().ToLowerInvariant()
                .Replace("'", "").Replace("’", "").Replace("`", "")
                .Replace("ø", "o").Replace("ł", "l").Replace("ß", "ss");
            // "S.C." / "F.C." read as one token before punctuation becomes spaces.
            s = Regex.Replace(s, @"\b([fs])\.\s?c\.", "$1c");
            s = NonWord.Replace(s, " ").Trim();
            // FM's link code left in front of a name ("BAAAACAx…=Celtic") — never part of a club's key.
            var words = s.Split(' ').Where(w => w.Length > 0 && w != "fc" && w != "sc")
                .Select(w => w == "petach" ? "petah" : w);
            var key = string.Join(" ", words);
            return SameClub.TryGetValue(key, out var same) ? same : key;
        }

        private static readonly Regex LinkCode = new(@"^[\u0001\s]*BAAAA[A-Za-z0-9+/]{24,}={0,2}\u0002?", RegexOptions.Compiled);

        /// <summary>A stored key made from a name with FM's link code in front (before 0.42.1): FM's blobs all begin "BAAAA".</summary>
        public static bool HasLinkCode(string key) => key.Split(' ')[0] is var w && w.Length >= 24 && w.StartsWith("baaaa", System.StringComparison.Ordinal);

        public static bool Same(string? a, string? b) => Of(a) == Of(b);
    }
}
