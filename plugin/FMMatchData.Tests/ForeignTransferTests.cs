using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core;
using FMMatchData.Core.Screens;
using Xunit;

/// <summary>FM27's Transfer History names no club: another club's list must not be stored as ours.</summary>
public class ForeignTransferTests
{
    private static History Ours()
    {
        var h = new History { Saves = { new SaveInfo { Key = "s1", Name = "Maccabi", GameVersion = "FM27", Club = "Maccabi Haifa" } } };
        var squad = new StoredSquad { SaveKey = "s1" };
        for (var i = 0; i < 20; i++) squad.Players.Add(new StoredSquadPlayer { Name = $"Ours Player{i}", FmId = 100 + i });
        h.Squads.Add(squad);
        h.Matches.Add(new StoredMatch { Id = "m1", SaveKey = "s1", Club = "Maccabi Haifa", Players = { new StoredPlayer { Name = "Glazer" } } });
        return h;
    }

    private static ScreenTransfer T(string name, string dir, string club) => new() { Direction = dir, Type = dir == "in" ? "Bought" : "Sold", Name = name, Club = club };

    [Fact]
    public void Another_clubs_list_is_not_stored()
    {
        var h = Ours();
        var theirs = new TransferHistory { Season = "2026/27", Transfers = { T("Noam Levi", "in", "Ashdod"), T("Kristijan Belić", "in", "AZ"), T("Yoav Gerafi", "out", "Netanya"), T("Heitor", "out", "Sakhnin") } };
        var r = Squads.ApplyTransfers(h, "s1", theirs, "2026-09-16");
        Assert.Equal("unchanged", r.Status);
        Assert.Empty(h.Transfers);
        Assert.Contains("another club", r.Log);
    }

    [Fact]
    public void A_list_with_a_move_to_or_from_our_club_is_the_other_clubs()
    {
        var h = Ours();
        // He was ours — but "from Maccabi Haifa" can only stand in the buying club's list.
        var theirs = new TransferHistory { Season = "2026/27", Transfers = { T("Ours Player3", "in", "Maccabi Haifa") } };
        Squads.ApplyTransfers(h, "s1", theirs, "2026-09-16");
        Assert.Empty(h.Transfers);
    }

    [Fact]
    public void Our_own_list_is_stored_also_by_a_reports_surname()
    {
        var h = Ours();
        var ours = new TransferHistory { Season = "2026/27", Transfers = { T("Ours Player1", "out", "AEK"), T("Omri Glazer", "in", "Crvena"), T("New Signing", "in", "Lecce"), T("Another New", "in", "Albacete") } };
        Assert.Equal("done", Squads.ApplyTransfers(h, "s1", ours, "2026-09-16").Status);
        Assert.Equal(4, h.Transfers.Count);
    }

    [Fact]
    public void A_save_that_knows_nobody_keeps_the_list_and_the_repair_drops_whole_foreign_reads()
    {
        var fresh = new History { Saves = { new SaveInfo { Key = "s1", Club = "Maccabi Haifa" } } };
        Assert.Equal("done", Squads.ApplyTransfers(fresh, "s1", new TransferHistory { Transfers = { T("Anyone", "in", "X") } }, null).Status);

        var h = Ours();
        h.Transfers.Add(new StoredTransfer { SaveKey = "s1", Name = "Ours Player2", Direction = "out", Club = "AEK", ReadAt = "2026-11-20T10:00:00.0000000Z" });
        h.Transfers.Add(new StoredTransfer { SaveKey = "s1", Name = "Noam Levi", Direction = "in", Club = "Ashdod", ReadAt = "2026-11-20T11:00:00.1000000Z" });
        h.Transfers.Add(new StoredTransfer { SaveKey = "s1", Name = "Heitor", Direction = "out", Club = "Sakhnin", ReadAt = "2026-11-20T11:00:00.2000000Z" });
        h.Transfers.Add(new StoredTransfer { SaveKey = "s1", Name = "Imported", Direction = "in", Club = "Y" });
        Assert.Equal(2, Squads.DropForeignTransfers(h));
        Assert.Equal(new[] { "Ours Player2", "Imported" }, h.Transfers.Select(t => t.Name));
    }
}
