using System.Collections.Generic;
using System.Text.Json.Serialization;

namespace FMTrackerBridge
{
    // Wire format for POST /api/plugin/matches. Field names mirror the
    // server's extract_match_stats schema (server.ts) one-to-one, so a match
    // read from the game and a match read from a screenshot are the same
    // object by the time they reach the database. Keep them in sync with
    // src/pluginApi.ts → normalizePluginMatch.

    public sealed class MatchBatch
    {
        /// <summary>Stable id for this upload; a resend with the same id is ignored server-side.</summary>
        [JsonPropertyName("eventId")] public string EventId { get; set; } = "";
        /// <summary>Save name or id in the web app. Empty = the only live save.</summary>
        [JsonPropertyName("save")] public string? Save { get; set; }
        [JsonPropertyName("seasonId")] public int? SeasonId { get; set; }
        /// <summary>When the game produced it (UTC) — the server's timing measures the wait from here.</summary>
        [JsonPropertyName("capturedAt")] public string? CapturedAt { get; set; }
        [JsonPropertyName("matches")] public List<MatchDto> Matches { get; set; } = new();
    }

    public sealed class MatchDto
    {
        /// <summary>FM's own match id — the server dedupes on it.</summary>
        [JsonPropertyName("fm_match_id")] public string? FmMatchId { get; set; }
        /// <summary>FM's competition type (e.g. "DomesticLeague"); the server maps a
        /// league match to the season's league when Competition is empty.</summary>
        [JsonPropertyName("competition_type")] public string? CompetitionType { get; set; }
        /// <summary>FM's competition id (0.9.6+) — FM27 doesn't name the
        /// competition at the whistle, so the server names it from the ids it
        /// has seen with a name (a report, a table) when Competition is empty.</summary>
        [JsonPropertyName("competition_id")] public long? CompetitionId { get; set; }
        [JsonPropertyName("opponent")] public string Opponent { get; set; } = "";
        [JsonPropertyName("competition")] public string Competition { get; set; } = "";
        /// <summary>YYYY-MM-DD (in-game date).</summary>
        [JsonPropertyName("match_date")] public string? MatchDate { get; set; }
        [JsonPropertyName("goals_for")] public int GoalsFor { get; set; }
        [JsonPropertyName("goals_against")] public int GoalsAgainst { get; set; }
        /// <summary>"home" | "away" | "neutral"</summary>
        [JsonPropertyName("venue")] public string Venue { get; set; } = "home";
        [JsonPropertyName("stadium")] public string? Stadium { get; set; }
        [JsonPropertyName("opponent_manager")] public string? OpponentManager { get; set; }
        [JsonPropertyName("opponent_formation")] public string? OpponentFormation { get; set; }

        [JsonPropertyName("possession")] public double? Possession { get; set; }
        [JsonPropertyName("xg")] public double? Xg { get; set; }
        [JsonPropertyName("oppda")] public double? Oppda { get; set; }
        [JsonPropertyName("shot_conversion")] public double? ShotConversion { get; set; }
        [JsonPropertyName("pass_accuracy")] public double? PassAccuracy { get; set; }
        [JsonPropertyName("shots_on_target")] public int? ShotsOnTarget { get; set; }
        [JsonPropertyName("total_shots")] public int? TotalShots { get; set; }
        [JsonPropertyName("penalties_won")] public int? PenaltiesWon { get; set; }
        [JsonPropertyName("penalties_scored")] public int? PenaltiesScored { get; set; }
        [JsonPropertyName("corners")] public int? Corners { get; set; }
        [JsonPropertyName("fouls")] public int? Fouls { get; set; }
        [JsonPropertyName("crosses_completed")] public int? CrossesCompleted { get; set; }
        [JsonPropertyName("crosses_total")] public int? CrossesTotal { get; set; }
        [JsonPropertyName("clear_cut_chances")] public int? ClearCutChances { get; set; }
        [JsonPropertyName("woodwork")] public int? Woodwork { get; set; }
        [JsonPropertyName("final_third_passes")] public int? FinalThirdPasses { get; set; }
        [JsonPropertyName("offsides")] public int? Offsides { get; set; }

        /// <summary>Only players who actually played (starters + used subs).</summary>
        [JsonPropertyName("players")] public List<PlayerLineDto> Players { get; set; } = new();
        [JsonPropertyName("goal_events")] public List<GoalEventDto> GoalEvents { get; set; } = new();
        [JsonPropertyName("opposition_goal_events")] public List<OppositionGoalDto> OppositionGoalEvents { get; set; } = new();
        /// <summary>FM moments worth a push (injury, first goal for the club, …) — our players only.</summary>
        [JsonPropertyName("fm_events")] public List<FmEventDto> FmEvents { get; set; } = new();
        [JsonPropertyName("attendance")] public int? Attendance { get; set; }
        /// <summary>Every commentary event of the match, compact — the server reads goal
        /// types and per-player counts from it (src/matchEventStats.ts).</summary>
        [JsonPropertyName("match_events")] public MatchEventsDto? MatchEvents { get; set; }
    }

    /// <summary>{ kinds: ["EventGoalScored", …], rows: [[timeSlice, minute, side (0 home / 1 away / -1), kindIndex, fmId…], …] }</summary>
    public sealed class MatchEventsDto
    {
        [JsonPropertyName("kinds")] public List<string> Kinds { get; set; } = new();
        [JsonPropertyName("rows")] public List<int[]> Rows { get; set; } = new();
    }

    public sealed class FmEventDto
    {
        [JsonPropertyName("kind")] public string Kind { get; set; } = "";
        [JsonPropertyName("minute")] public int Minute { get; set; }
        [JsonPropertyName("fm_id")] public int FmId { get; set; }
    }

    public sealed class PlayerLineDto
    {
        /// <summary>The name exactly as the web app already stores it (usually FM's short/common name).</summary>
        [JsonPropertyName("name")] public string Name { get; set; } = "";
        [JsonPropertyName("position")] public string? Position { get; set; }
        [JsonPropertyName("goals")] public int Goals { get; set; }
        [JsonPropertyName("assists")] public int Assists { get; set; }
        [JsonPropertyName("rating")] public double Rating { get; set; }
        [JsonPropertyName("yellow_cards")] public int YellowCards { get; set; }
        [JsonPropertyName("red_cards")] public int RedCards { get; set; }
        /// <summary>FM's unique person id — the app's players.fm_id.</summary>
        [JsonPropertyName("fm_id")] public int? FmId { get; set; }
        [JsonPropertyName("started")] public bool? Started { get; set; }
        [JsonPropertyName("sub_on_minute")] public int? SubOnMinute { get; set; }
        [JsonPropertyName("sub_off_minute")] public int? SubOffMinute { get; set; }
        [JsonPropertyName("minutes_played")] public int? MinutesPlayed { get; set; }
    }

    public sealed class GoalEventDto
    {
        [JsonPropertyName("player_name")] public string PlayerName { get; set; } = "";
        [JsonPropertyName("assist_player_name")] public string? AssistPlayerName { get; set; }
        [JsonPropertyName("minute")] public int Minute { get; set; }
        [JsonPropertyName("is_own_goal")] public bool IsOwnGoal { get; set; }
        [JsonPropertyName("is_penalty")] public bool IsPenalty { get; set; }
        [JsonPropertyName("is_penalty_missed")] public bool IsPenaltyMissed { get; set; }
    }

    public sealed class OppositionGoalDto
    {
        [JsonPropertyName("scorer_name")] public string ScorerName { get; set; } = "";
        [JsonPropertyName("minute")] public int Minute { get; set; }
        [JsonPropertyName("is_penalty")] public bool IsPenalty { get; set; }
    }
}
