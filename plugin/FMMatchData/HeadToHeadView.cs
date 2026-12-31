using System;
using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core;
using FMTrackerBridge;

namespace FMMatchData
{
    /// <summary>
    /// Draws the Head to Head panel in the Tracker's look: the fixture in the header over a band of the
    /// club's colour, then one card per section of Core.PanelModel, in the model's order. It decides
    /// nothing about the numbers — what they count, and what is missing, is the model's wording.
    /// </summary>
    internal static class HeadToHeadView
    {
        // The Tracker's plum (TrackerWindow keeps its own copies private).
        internal static readonly uint Plum = GameUi.Rgb(20, 13, 26), PlumCard = GameUi.Rgb(38, 26, 48), PlumLine = GameUi.Rgb(70, 52, 84), PlumAccent = GameUi.Rgb(204, 128, 216);

        /// <summary>Under this width the tiles stand two to a row and the header's buttons leave the title more room.</summary>
        private const float NarrowUnder = 600;
        private const float Side = 18;

        internal static void Draw(object panel, PanelModel? model, float width, string club, string opponent, bool allSaves,
            Action? toggle, Action close, string missing, Action? retry)
        {
            var narrow = width < NarrowUnder;
            GameUi.Add(panel, Header(model?.Fixture, club, opponent, allSaves, narrow, toggle, close));

            var scroll = GameUi.El("UnityEngine.UIElements.ScrollView");
            GameUi.Grow(scroll, 1);
            GameUi.Shrink(scroll, 1);
            GameUi.Add(panel, scroll);
            var body = GameUi.El();
            GameUi.Pad(body, 4, Side);
            GameUi.Px(body, "paddingBottom", 18);
            GameUi.Add(scroll, body);

            if (model == null)
            {
                var l = Text(missing, 13, Tones.Muted);
                GameUi.Wrap(l);
                GameUi.Px(l, "marginTop", 12);
                GameUi.Add(body, l);
                if (retry != null)
                {
                    var again = GameUi.FmButton("Try again", retry, out _);
                    GameUi.Px(again, "marginTop", 12);
                    GameUi.Add(body, again);
                }
                return;
            }
            foreach (var s in model.Sections) GameUi.Add(body, Card(s, width, narrow));
        }

        // ── the header ──────────────────────────────────────────────────

        private static object Header(PanelFixture? f, string club, string opponent, bool allSaves, bool narrow, Action? toggle, Action close)
        {
            var head = GameUi.El();
            GameUi.Row(head); GameUi.Center(head); GameUi.SpaceBetween(head);
            GameUi.Pad(head, 14, Side);
            GameUi.Shrink(head, 0);
            GameUi.Bg(head, Plum);
            GameUi.Px(head, "borderTopLeftRadius", 13); GameUi.Px(head, "borderTopRightRadius", 13);
            if (club.Length > 0) GameUi.BorderBottom(head, 3, GameUi.Hex(ClubColors.Of(club)));
            else GameUi.BorderBottom(head, 1, PlumLine);

            var titles = GameUi.El();
            // Takes what the buttons leave and wraps inside it, so a long name never pushes Close out.
            GameUi.Grow(titles, 1); GameUi.Shrink(titles, 1);
            GameUi.Px(titles, "flexBasis", 0); GameUi.Px(titles, "minWidth", 0); GameUi.Px(titles, "marginRight", 12);
            GameUi.Add(titles, Text(allSaves ? "HEAD TO HEAD · ALL SAVES" : "HEAD TO HEAD · THIS SAVE", 10, PlumAccent, true, "sitext label-sm content-no-wrap"));
            if (f != null)
            {
                GameUi.Add(titles, Clubs(f.Home, f.Away, "v", 26, narrow ? 17 : 20, true));
                var meta = Text(string.Join(" · ", f.Meta), 12, Tones.Muted);
                GameUi.Wrap(meta);
                GameUi.Px(meta, "marginTop", 2);
                GameUi.Add(titles, meta);
            }
            else
            {
                var title = Text(opponent.Length > 0 ? "Against " + opponent : "Opponent not named yet", 20, Tones.Ink, true, "sitext thematic-lg");
                GameUi.Wrap(title);
                GameUi.Add(titles, title);
            }
            GameUi.Add(head, titles);

            var buttons = GameUi.El();
            GameUi.Shrink(buttons, 0);
            // Narrow: one above the other, Close first, so the names keep their room.
            if (!narrow) { GameUi.Row(buttons); GameUi.Center(buttons); }
            var shut = GameUi.FmButton("Close", close, out _);
            if (toggle != null)
            {
                var other = GameUi.FmButton(allSaves ? "This save" : "All saves", toggle, out _);
                if (narrow) { GameUi.Add(buttons, shut); GameUi.Px(other, "marginTop", 6); GameUi.Add(buttons, other); }
                else { GameUi.Px(other, "marginRight", 8); GameUi.Add(buttons, other); GameUi.Add(buttons, shut); }
            }
            else GameUi.Add(buttons, shut);
            GameUi.Add(head, buttons);
            return head;
        }

        /// <summary>Two clubs in one line, each beside its crest, a word (or a score) between them; a long name wraps beside its own crest.</summary>
        private static object Clubs(string home, string away, string between, float crest, float font, bool bold)
        {
            var row = GameUi.El();
            GameUi.Row(row); GameUi.Center(row);
            GameUi.Enum(row, "flexWrap", "Wrap", 1);
            var classes = bold ? "sitext thematic-lg" : "sitext label-md";
            for (var i = 0; i < 2; i++)
            {
                var one = GameUi.El();
                GameUi.Row(one); GameUi.Center(one);
                GameUi.Shrink(one, 1);
                GameUi.Px(one, "minWidth", 0); GameUi.Px(one, "marginRight", 8);
                GameUi.Px(one, "marginTop", 1); GameUi.Px(one, "marginBottom", 1);
                if (i == 1)
                {
                    // Kept with the second club, so a wrapped line reads "2–1 Hapoel Haifa", never a score alone.
                    var word = Text(between, font, bold ? Tones.Muted : Tones.Ink, true, classes + " content-no-wrap");
                    GameUi.Px(word, "marginRight", 8);
                    GameUi.Shrink(word, 0);
                    GameUi.Add(one, word);
                }
                var name = i == 0 ? home : away;
                if (ClubMark(name, crest) is { } mark) { GameUi.Px(mark, "marginRight", 7); GameUi.Add(one, mark); }
                var label = Text(name, font, Tones.Ink, bold, classes);
                GameUi.Wrap(label);
                GameUi.Shrink(label, 1);
                GameUi.Add(one, label);
                GameUi.Add(row, one);
            }
            return row;
        }

        // ── a section ───────────────────────────────────────────────────

        private static object Card(PanelSection s, float width, bool narrow)
        {
            var card = GameUi.El();
            GameUi.Radius(card, 12);
            GameUi.Bg(card, PlumCard);
            GameUi.Border(card, 1, PlumLine);
            GameUi.Px(card, "marginTop", 12);

            var head = GameUi.El();
            GameUi.Row(head); GameUi.Center(head); GameUi.SpaceBetween(head);
            GameUi.Enum(head, "flexWrap", "Wrap", 1);
            GameUi.Pad(head, 10, 14);
            GameUi.BorderBottom(head, 1, PlumLine);
            var title = Text(s.Title, 16, Tones.Ink, true, "sitext thematic-md");
            GameUi.Wrap(title); GameUi.Shrink(title, 1);
            GameUi.Px(title, "marginRight", 12);
            GameUi.Add(head, title);
            if (!string.IsNullOrEmpty(s.Source))
            {
                var source = Text(s.Source!, 11, Tones.Muted, false, "sitext label-sm");
                GameUi.Wrap(source); GameUi.Shrink(source, 1);
                GameUi.Add(head, source);
            }
            GameUi.Add(card, head);

            if (s.Tiles.Count > 0) GameUi.Add(card, Tiles(s.Tiles, width, narrow));
            for (var i = 0; i < s.Rows.Count; i++) GameUi.Add(card, Row(s.Rows[i], i < s.Rows.Count - 1, narrow));
            if (!string.IsNullOrEmpty(s.Note))
            {
                var note = Text(s.Note!, 11, Tones.Muted, false, "sitext label-sm");
                GameUi.Wrap(note);
                GameUi.Px(note, "marginLeft", 14); GameUi.Px(note, "marginRight", 14);
                GameUi.Px(note, "marginTop", 6); GameUi.Px(note, "marginBottom", 11);
                GameUi.Add(card, note);
            }
            return card;
        }

        private static object Tiles(List<PanelTile> tiles, float width, bool narrow)
        {
            const float Gap = 8;
            var strip = GameUi.El();
            GameUi.Row(strip);
            GameUi.Enum(strip, "flexWrap", "Wrap", 1);
            GameUi.Pad(strip, 4, 14);
            GameUi.Px(strip, "paddingRight", 14 - Gap);
            GameUi.Px(strip, "paddingBottom", 12);
            foreach (var t in tiles)
            {
                var tile = GameUi.El();
                GameUi.Radius(tile, 10);
                GameUi.Bg(tile, Plum);
                GameUi.Border(tile, 1, PlumLine);
                GameUi.Pad(tile, 8, 12);
                // Narrow: a little under half the card, so two fit and a third never does.
                GameUi.Px(tile, "flexBasis", narrow ? (width - 2 * Side - 28) / 2 - 24 : 110);
                GameUi.Grow(tile, 1); GameUi.Shrink(tile, 1);
                GameUi.Px(tile, "minWidth", 0);
                GameUi.Px(tile, "marginRight", Gap); GameUi.Px(tile, "marginTop", Gap);
                GameUi.Add(tile, Text(t.Value, 22, t.Tone != null ? Tones.Of(t.Tone) : Tones.Ink, true, "sitext thematic-lg content-no-wrap"));
                GameUi.Add(tile, Text(t.Label.ToUpperInvariant(), 10, Tones.Muted, true, "sitext label-sm content-no-wrap"));
                if (!string.IsNullOrEmpty(t.Sub))
                {
                    var sub = Text(t.Sub!, 11, Tones.Muted, false, "sitext label-sm");
                    GameUi.Wrap(sub);
                    GameUi.Add(tile, sub);
                }
                GameUi.Add(strip, tile);
            }
            return strip;
        }

        private static object Row(PanelRow r, bool ruled, bool narrow)
        {
            var row = GameUi.El();
            GameUi.Row(row); GameUi.Center(row); GameUi.SpaceBetween(row);
            GameUi.Pad(row, 8, 0);
            GameUi.Px(row, "marginLeft", 14); GameUi.Px(row, "marginRight", 14);
            if (ruled) GameUi.BorderBottom(row, 1, PlumLine);

            if (r.Player)
            {
                var face = Avatar(r.FmId, r.Text, 26);
                GameUi.Px(face, "marginRight", 8);
                GameUi.Add(row, face);
                if (FlagEl(r.Nation) is { } flag) GameUi.Add(row, flag);
            }
            else if (!string.IsNullOrEmpty(r.Club) && ClubMark(r.Club!, 26) is { } crest)
            {
                GameUi.Px(crest, "marginRight", 9);
                GameUi.Add(row, crest);
            }

            var words = GameUi.El();
            GameUi.Grow(words, 1); GameUi.Shrink(words, 1);
            GameUi.Px(words, "flexBasis", 0); GameUi.Px(words, "minWidth", 0);
            if (r.Home != null && r.Away != null) GameUi.Add(words, Clubs(r.Home, r.Away, r.Score ?? "v", 18, 14, false));
            else
            {
                // A row with no value is a sentence (what is missing, a first meeting): its tone colours the words.
                var text = Text(r.Text, 14, r.Value == null && r.Tone != null ? Tones.Of(r.Tone) : Tones.Ink, r.Club != null, "sitext label-md");
                GameUi.Wrap(text);
                GameUi.Add(words, text);
            }
            if (!string.IsNullOrEmpty(r.Sub))
            {
                var sub = Text(r.Sub!, 11, Tones.Muted, false, "sitext label-sm");
                GameUi.Wrap(sub);
                GameUi.Px(sub, "marginTop", 2);
                GameUi.Add(words, sub);
            }
            GameUi.Add(row, words);

            if (!string.IsNullOrEmpty(r.Form))
            {
                var chips = GameUi.El();
                GameUi.Row(chips);
                GameUi.Shrink(chips, 0);
                GameUi.Px(chips, "marginLeft", 12);
                foreach (var c in r.Form!) GameUi.Add(chips, ResultChip(c, narrow ? 22 : 26));
                GameUi.Add(row, chips);
            }
            else if (r.Value != null)
            {
                var value = Text(r.Value, 14, r.Tone != null ? Tones.Of(r.Tone) : Tones.Ink, true, "sitext label-md");
                // A long value (a milestone's words) wraps in its half instead of squeezing the name out.
                if (r.Value.Length > 12) { GameUi.Wrap(value); GameUi.Shrink(value, 1); GameUi.Px(value, "maxWidth", narrow ? 170 : 300); GameUi.Enum(value, "unityTextAlign", "UnityEngine.TextAnchor", 5); }
                else GameUi.Shrink(value, 0);
                GameUi.Px(value, "marginLeft", 12);
                GameUi.Add(row, value);
            }
            return row;
        }

        // ── small pieces ────────────────────────────────────────────────

        private static object Text(string text, float size, uint colour, bool bold = false, string classes = "sitext label-md global-text-primary")
        {
            var l = GameUi.Label(text, classes);
            GameUi.Px(l, "fontSize", size);
            GameUi.Color(l, colour);
            if (bold) GameUi.Bold(l);
            return l;
        }

        private static object ResultChip(char c, float size)
        {
            var chip = GameUi.El();
            GameUi.Center(chip); GameUi.JustifyCenter(chip);
            GameUi.Px(chip, "width", size); GameUi.Px(chip, "height", size);
            GameUi.Px(chip, "marginLeft", 4);
            GameUi.Radius(chip, 6);
            GameUi.Shrink(chip, 0);
            GameUi.Bg(chip, c == 'W' ? Tones.Pos : c == 'L' ? Tones.Neg : Tones.Muted, 0.85f);
            GameUi.Add(chip, Text(c.ToString(), 12, GameUi.Rgb(16, 20, 32), true, "sitext label-md content-no-wrap"));
            return chip;
        }

        /// <summary>A club's crest, else a dot of its colour; nothing for a club that has no name yet.</summary>
        private static object? ClubMark(string club, float size)
        {
            if (club == PanelBuilder.NoOpponent || club == PanelBuilder.NoClub) return null;
            var v = Data.Visual(null, club);
            if (v.Crest != null && GameUi.Image(v.Crest, size) is { } crest) { GameUi.Shrink(crest, 0); return crest; }
            if (v.Color == null) return null;
            var dot = GameUi.El();
            GameUi.Px(dot, "width", 12); GameUi.Px(dot, "height", 12);
            GameUi.Px(dot, "marginLeft", 3);
            GameUi.Radius(dot, 6);
            GameUi.Bg(dot, GameUi.Hex(v.Color));
            GameUi.Shrink(dot, 0);
            return dot;
        }

        /// <summary>A player's picture when the PC has one, else his initials in a ring.</summary>
        private static object Avatar(long? fmId, string name, float size)
        {
            if (Data.FaceFile(fmId) is { } file && GameUi.Image(file, size) is { } face) { GameUi.Shrink(face, 0); return face; }
            var ring = GameUi.El();
            GameUi.Row(ring); GameUi.Center(ring); GameUi.JustifyCenter(ring);
            GameUi.Px(ring, "width", size); GameUi.Px(ring, "height", size);
            GameUi.Radius(ring, size / 2);
            GameUi.Bg(ring, PlumAccent, 0.14f);
            GameUi.Border(ring, 1, PlumLine);
            GameUi.Shrink(ring, 0);
            var words = name.Split(new[] { ' ', '.', '-' }, StringSplitOptions.RemoveEmptyEntries).Where(w => char.IsLetter(w[0])).ToArray();
            var initials = words.Length == 0 ? "?" : words.Length == 1 ? words[0].Substring(0, Math.Min(2, words[0].Length)) : $"{words[0][0]}{words[words.Length - 1][0]}";
            GameUi.Add(ring, Text(initials.ToUpperInvariant(), size * 0.36f, Tones.Muted, true, "sitext label-sm content-no-wrap"));
            return ring;
        }

        private static object? FlagEl(string? nation)
        {
            if (WorldMap.FlagIso(nation) is not { } iso || GameUi.EmbeddedTexture($"FMMatchData.flag.{iso}.png") is not { } tex) return null;
            var img = GameUi.El("UnityEngine.UIElements.Image");
            GameUi.Set(img, "image", tex);
            GameUi.Set(img, "scaleMode", System.Enum.ToObject(Refl.FindType("UnityEngine.ScaleMode")!, 0)); // StretchToFill
            GameUi.Px(img, "width", 16); GameUi.Px(img, "height", 12);
            GameUi.Px(img, "marginRight", 8);
            GameUi.Radius(img, 2);
            GameUi.Shrink(img, 0);
            return img;
        }
    }
}
