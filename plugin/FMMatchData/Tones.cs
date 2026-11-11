namespace FMMatchData
{
    /// <summary>The panel's tones (Core.PanelRow.Tone) as colours.</summary>
    internal static class Tones
    {
        public static readonly uint Pos = GameUi.Rgb(62, 207, 142);
        public static readonly uint Neg = GameUi.Rgb(240, 96, 93);
        public static readonly uint Muted = GameUi.Rgb(154, 163, 181);
        public static readonly uint Gold = GameUi.Rgb(245, 196, 81);
        public static readonly uint Ink = GameUi.Rgb(236, 239, 245);
        public static readonly uint Accent = GameUi.Rgb(94, 162, 255);

        public static uint Of(string? tone) => tone switch
        {
            "pos" => Pos,
            "neg" => Neg,
            "muted" => Muted,
            "gold" => Gold,
            _ => Ink,
        };
    }
}
