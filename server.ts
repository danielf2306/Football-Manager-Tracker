import express from 'express';
import { createServer as createViteServer } from 'vite';
import db from './src/db.ts';
import Anthropic from '@anthropic-ai/sdk';

const app = express();
const PORT = 3000;

// Map FM position abbreviation to category
function mapFmPosition(fmPos: string): string | null {
  const pos = fmPos.toUpperCase().trim().replace(/[()]/g, '').replace(/\s+/g, '');
  if (pos === 'GK') return 'Goalkeeper';
  if (['CB', 'LB', 'RB', 'LWB', 'RWB', 'WB', 'DC', 'DL', 'DR', 'SW'].includes(pos)) return 'Defender';
  if (['CDM', 'DM', 'CM', 'CAM', 'AM', 'LM', 'RM', 'MC', 'ML', 'MR', 'AMC', 'AML', 'AMR'].includes(pos)) return 'Midfielder';
  if (['LW', 'RW', 'ST', 'CF', 'SS', 'FW', 'SC', 'STC'].includes(pos)) return 'Attacker';
  return null;
}

app.use(express.json({ limit: '50mb' }));

// Initialize Anthropic
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY || '' });

// --- API Routes ---

// Get all seasons
app.get('/api/seasons', (req, res) => {
  const seasons = db.prepare('SELECT * FROM seasons ORDER BY created_at DESC').all();
  res.json(seasons);
});

// Create a new season
app.post('/api/seasons', (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: 'Name is required' });
  
  try {
    const result = db.prepare('INSERT INTO seasons (name) VALUES (?)').run(name);
    res.json({ id: result.lastInsertRowid, name });
  } catch (error: any) {
    console.error('Error creating season in DB:', error);
    res.status(500).json({ error: `Failed to create season: ${error.message}` });
  }
});

// Get stats for a specific season
app.get('/api/seasons/:id/stats', (req, res) => {
  const seasonId = req.params.id;
  const competition = req.query.competition as string;
  
  let matchesQuery = 'SELECT * FROM matches WHERE season_id = ?';
  let matchParams: any[] = [seasonId];
  
  if (competition && competition !== 'All') {
    matchesQuery += ' AND competition = ?';
    matchParams.push(competition);
  }
  matchesQuery += ' ORDER BY id ASC';
  
  const matches = db.prepare(matchesQuery).all(...matchParams);
  
  // ... rest of the stats calculation ...
  // (We'll just insert the DELETE endpoint right before the POST /api/upload-stats)

  
  let mpsQuery = `
    SELECT mps.*, p.name, p.position, m.competition
    FROM match_player_stats mps
    JOIN players p ON mps.player_id = p.id
    JOIN matches m ON mps.match_id = m.id
    WHERE m.season_id = ?
  `;
  let mpsParams: any[] = [seasonId];
  
  if (competition && competition !== 'All') {
    mpsQuery += ' AND m.competition = ?';
    mpsParams.push(competition);
  }
  mpsQuery += ' ORDER BY m.id ASC';
  
  const matchPlayerStats = db.prepare(mpsQuery).all(...mpsParams);

  // Calculate overall team stats
  let totalPossession = 0, totalXg = 0, totalOppda = 0, totalShotConv = 0;
  let goalsFor = 0, goalsAgainst = 0;
  
  matches.forEach((m: any) => {
    totalPossession += m.possession;
    totalXg += m.xg;
    totalOppda += m.oppda;
    totalShotConv += m.shot_conversion;
    goalsFor += m.goals_for;
    goalsAgainst += m.goals_against;
  });

  const matchCount = matches.length;
  const teamStats = matchCount > 0 ? {
    average_possession: (totalPossession / matchCount).toFixed(1),
    xg: (totalXg / matchCount).toFixed(2),
    oppda: (totalOppda / matchCount).toFixed(2),
    shot_conversion: (totalShotConv / matchCount).toFixed(1),
    goals_for: goalsFor,
    goals_against: goalsAgainst,
    matches_played: matchCount
  } : null;

  // Calculate player totals
  const playerTotalsMap = new Map();
  matchPlayerStats.forEach((mps: any) => {
    if (!playerTotalsMap.has(mps.player_id)) {
      playerTotalsMap.set(mps.player_id, { id: mps.player_id, name: mps.name, position: mps.position || null, goals: 0, assists: 0, matches_played: 0 });
    }
    const p = playerTotalsMap.get(mps.player_id);
    p.goals += mps.goals;
    p.assists += mps.assists;
    p.matches_played += 1;
  });
  const playerStats = Array.from(playerTotalsMap.values());

  // Fetch all matches for streaks
  const allMatches = db.prepare('SELECT * FROM matches WHERE season_id = ? ORDER BY id ASC').all(seasonId);
  const allMatchPlayerStats = db.prepare(`
    SELECT mps.*, p.name, m.competition
    FROM match_player_stats mps
    JOIN players p ON mps.player_id = p.id
    JOIN matches m ON mps.match_id = m.id
    WHERE m.season_id = ?
    ORDER BY m.id ASC
  `).all(seasonId);

  // Calculate Streaks
  let overallWinStreak = 0;
  let currentOverallWinStreak = 0;
  let leagueWinStreak = 0;
  let currentLeagueWinStreak = 0;
  let cleanSheetStreak = 0;
  let currentCleanSheetStreak = 0;

  allMatches.forEach((m: any) => {
    if (m.goals_for > m.goals_against) {
      currentOverallWinStreak++;
      overallWinStreak = Math.max(overallWinStreak, currentOverallWinStreak);
    } else {
      currentOverallWinStreak = 0;
    }

    if (m.competition === 'ליגת העל') {
      if (m.goals_for > m.goals_against) {
        currentLeagueWinStreak++;
        leagueWinStreak = Math.max(leagueWinStreak, currentLeagueWinStreak);
      } else {
        currentLeagueWinStreak = 0;
      }
    }

    if (m.goals_against === 0) {
      currentCleanSheetStreak++;
      cleanSheetStreak = Math.max(cleanSheetStreak, currentCleanSheetStreak);
    } else {
      currentCleanSheetStreak = 0;
    }
  });

  // Player Streaks
  const playerScoringStreaks = new Map();
  const playerAssistStreaks = new Map();
  const allPlayerTotalsMap = new Map();

  allMatchPlayerStats.forEach((mps: any) => {
    if (!allPlayerTotalsMap.has(mps.player_id)) {
      allPlayerTotalsMap.set(mps.player_id, { id: mps.player_id, name: mps.name });
    }
  });

  allMatches.forEach((m: any) => {
    const playersInMatch = allMatchPlayerStats.filter((mps: any) => mps.match_id === m.id);
    
    allPlayerTotalsMap.forEach((_, playerId) => {
      const stat = playersInMatch.find((mps: any) => mps.player_id === playerId);
      if (!playerScoringStreaks.has(playerId)) {
        playerScoringStreaks.set(playerId, { currentMatches: 0, currentGoals: 0, maxMatches: 0, maxGoals: 0, name: allPlayerTotalsMap.get(playerId).name });
      }
      const streak = playerScoringStreaks.get(playerId);
      
      if (stat && stat.goals > 0) {
        streak.currentMatches++;
        streak.currentGoals += stat.goals;
        if (streak.currentMatches > streak.maxMatches) {
          streak.maxMatches = streak.currentMatches;
          streak.maxGoals = streak.currentGoals;
        }
      } else {
        streak.currentMatches = 0;
        streak.currentGoals = 0;
      }
    });

    allPlayerTotalsMap.forEach((_, playerId) => {
      const stat = playersInMatch.find((mps: any) => mps.player_id === playerId);
      if (!playerAssistStreaks.has(playerId)) {
        playerAssistStreaks.set(playerId, { currentMatches: 0, currentAssists: 0, maxMatches: 0, maxAssists: 0, name: allPlayerTotalsMap.get(playerId).name });
      }
      const streak = playerAssistStreaks.get(playerId);
      
      if (stat && stat.assists > 0) {
        streak.currentMatches++;
        streak.currentAssists += stat.assists;
        if (streak.currentMatches > streak.maxMatches) {
          streak.maxMatches = streak.currentMatches;
          streak.maxAssists = streak.currentAssists;
        }
      } else {
        streak.currentMatches = 0;
        streak.currentAssists = 0;
      }
    });
  });

  const topScoringStreak = Array.from(playerScoringStreaks.values()).sort((a: any, b: any) => b.maxMatches - a.maxMatches)[0] || null;
  const topAssistStreak = Array.from(playerAssistStreaks.values()).sort((a: any, b: any) => b.maxMatches - a.maxMatches)[0] || null;

  // Last Match and All Matches
  const lastMatch = allMatches.length > 0 ? allMatches[allMatches.length - 1] : null;
  
  const matchesWithScorers = allMatches.map((match: any) => {
    const player_stats = allMatchPlayerStats
      .filter((mps: any) => mps.match_id === match.id)
      .map((mps: any) => ({ player_id: mps.player_id, name: mps.name, goals: mps.goals, assists: mps.assists }));
    const scorers = player_stats.filter((p: any) => p.goals > 0);
    return { ...match, scorers, player_stats };
  });

  const lastMatchScorers = lastMatch ? matchesWithScorers[matchesWithScorers.length - 1].scorers : [];

  res.json({
    teamStats,
    playerStats,
    streaks: {
      overallWinStreak: currentOverallWinStreak,
      leagueWinStreak: currentLeagueWinStreak,
      cleanSheetStreak: currentCleanSheetStreak,
      topScoringStreak,
      topAssistStreak
    },
    lastMatch: lastMatch ? {
      ...lastMatch,
      scorers: lastMatchScorers
    } : null,
    matches: matchesWithScorers
  });
});

// Delete matches for a specific season and competition
app.delete('/api/seasons/:id/stats', (req, res) => {
  const seasonId = req.params.id;
  const competition = req.query.competition as string;
  
  try {
    db.transaction(() => {
      let matchesQuery = 'SELECT id FROM matches WHERE season_id = ?';
      let matchParams: any[] = [seasonId];
      
      if (competition && competition !== 'All') {
        matchesQuery += ' AND competition = ?';
        matchParams.push(competition);
      }
      
      const matchesToDelete = db.prepare(matchesQuery).all(...matchParams) as { id: number }[];
      const matchIds = matchesToDelete.map(m => m.id);
      
      if (matchIds.length > 0) {
        // Delete player stats for these matches
        const placeholders = matchIds.map(() => '?').join(',');
        db.prepare(`DELETE FROM match_player_stats WHERE match_id IN (${placeholders})`).run(...matchIds);
        
        // Delete the matches
        db.prepare(`DELETE FROM matches WHERE id IN (${placeholders})`).run(...matchIds);
      }
    })();
    
    res.json({ success: true, deletedCount: 1 }); // We just return success
  } catch (error) {
    console.error('Error deleting matches:', error);
    res.status(500).json({ error: 'Failed to delete matches' });
  }
});

// Update a specific match
app.put('/api/matches/:id', (req, res) => {
  const matchId = req.params.id;
  const { opponent, competition, match_date, goals_for, goals_against, possession, xg, oppda, shot_conversion, player_stats } = req.body;
  
  try {
    db.transaction(() => {
      db.prepare(`
        UPDATE matches 
        SET opponent = ?, competition = ?, match_date = ?, goals_for = ?, goals_against = ?, possession = ?, xg = ?, oppda = ?, shot_conversion = ?
        WHERE id = ?
      `).run(opponent, competition, match_date, goals_for, goals_against, possession, xg, oppda, shot_conversion, matchId);
      
      if (player_stats && Array.isArray(player_stats)) {
        const updatePlayerStat = db.prepare(`
          UPDATE match_player_stats 
          SET goals = ?, assists = ?
          WHERE match_id = ? AND player_id = ?
        `);
        for (const stat of player_stats) {
          updatePlayerStat.run(stat.goals, stat.assists, matchId, stat.player_id);
        }
      }
    })();
    
    res.json({ success: true });
  } catch (error) {
    console.error('Error updating match:', error);
    res.status(500).json({ error: 'Failed to update match' });
  }
});

// Delete a specific match
app.delete('/api/matches/:id', (req, res) => {
  const matchId = req.params.id;
  
  try {
    db.transaction(() => {
      db.prepare('DELETE FROM match_player_stats WHERE match_id = ?').run(matchId);
      db.prepare('DELETE FROM matches WHERE id = ?').run(matchId);
    })();
    
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting match:', error);
    res.status(500).json({ error: 'Failed to delete match' });
  }
});

// Process natural language input and images with Claude to extract stats
app.post('/api/upload-stats', async (req, res) => {
  const { seasonId, text, images } = req.body;

  if (!seasonId) {
    return res.status(400).json({ error: 'seasonId is required' });
  }

  if (!text && (!images || images.length === 0)) {
    return res.status(400).json({ error: 'text or images are required' });
  }

  try {
    const contentParts: Anthropic.MessageParam['content'] = [];

    const promptText = `Extract Football Manager match statistics from the provided input.
      The competition must be one of: 'מוקדמות ליגת האלופות', 'ליגת האלופות', 'גביע הטוטו', 'אלוף האלופים', 'ליגת העל', 'גביע המדינה'.

      CRITICAL INSTRUCTIONS FOR PLAYER NAMES (OCR ACCURACY IS PARAMOUNT):
      1. You are acting as a high-precision OCR engine. Read the letters EXACTLY as they appear in the image pixel by pixel.
      2. DO NOT use language models to "guess", "autocorrect", or "fix" names based on real-world football players. This is a video game with regens (fictional players).
      3. For example, if the pixels say 'Faingezicht', output 'Faingezicht' (NOT 'Faingslicht').
      4. If the pixels say 'Alajbegovic', output 'Alajbegovic' (NOT 'Alshagbevic').
      5. If the pixels say 'Gonstad', output 'Gonstad' (NOT 'Gorostidi').
      6. If the pixels say 'Gannon Doak', output 'Gannon Doak' (NOT 'Ganon').
      7. Extract ONLY the last name (or the main recognizable name). Remove any first name initials and dots (e.g., 'M. Jaber' -> 'Jaber').
      8. Pay extreme attention to the exact spelling to avoid creating duplicate players in the database.
      9. SPECIFIC FIXES: 'assadi' MUST NOT be 'assad', 'elisha' MUST NOT be 'elish', 'tsofin' MUST NOT be 'trofin'.
      10. Make sure the total number of goals assigned to players exactly matches the goals_for value. If Maccabi Haifa scored 3 goals, there must be exactly 3 goals distributed among the players.
      11. Extract ALL players visible in the match stats (starters and substitutes), not just goalscorers or assisters. Set goals=0 and assists=0 for players who did not score or assist.
      12. For each player, extract their position abbreviation exactly as shown (e.g. GK, CB, LB, RB, LWB, RWB, CDM, DM, CM, CAM, LM, RM, LW, RW, ST, CF). Omit if not visible.

      ${text ? `Additional Context: "${text}"` : ''}`;

    contentParts.push({ type: 'text', text: promptText });

    if (images && images.length > 0) {
      for (const img of images) {
        const match = img.match(/^data:(image\/\w+);base64,(.+)$/);
        if (match) {
          contentParts.push({
            type: 'image',
            source: {
              type: 'base64',
              media_type: match[1] as 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp',
              data: match[2]
            }
          });
        }
      }
    }

    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 1024,
      tools: [{
        name: 'extract_match_stats',
        description: 'Extract Football Manager match statistics from the input',
        input_schema: {
          type: 'object',
          properties: {
            opponent: { type: 'string', description: 'Opponent team name' },
            competition: { type: 'string', description: "One of: 'מוקדמות ליגת האלופות', 'ליגת האלופות', 'גביע הטוטו', 'אלוף האלופים', 'ליגת העל', 'גביע המדינה'" },
            match_date: { type: 'string', description: 'Date of the match in YYYY-MM-DD format if visible, otherwise omit' },
            goals_for: { type: 'integer', description: 'Goals scored by Maccabi Haifa' },
            goals_against: { type: 'integer', description: 'Goals scored by the opponent' },
            possession: { type: 'number', description: 'Possession percentage (e.g., 55.5)' },
            xg: { type: 'number', description: 'Expected goals (xG)' },
            oppda: { type: 'number', description: 'Passes Per Defensive Action (OPPDA)' },
            shot_conversion: { type: 'number', description: 'Shot conversion rate percentage' },
            players: {
              type: 'array',
              description: 'ALL players visible in the match stats (starters + substitutes)',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string', description: "Player's last name" },
                  position: { type: 'string', description: "FM position abbreviation (GK, CB, LB, RB, LWB, RWB, CDM, DM, CM, CAM, LM, RM, LW, RW, ST, CF). Omit if not visible." },
                  goals: { type: 'integer', description: 'Goals scored in this match (0 if none)' },
                  assists: { type: 'integer', description: 'Assists in this match (0 if none)' }
                },
                required: ['name']
              }
            }
          },
          required: ['opponent', 'competition', 'goals_for', 'goals_against']
        }
      }],
      tool_choice: { type: 'tool', name: 'extract_match_stats' },
      messages: [{ role: 'user', content: contentParts }]
    });

    const toolUse = response.content.find((c): c is Anthropic.ToolUseBlock => c.type === 'tool_use');
    const data = toolUse ? toolUse.input as any : {};
    
    db.transaction(() => {
      const insertMatch = db.prepare(`
        INSERT INTO matches (season_id, opponent, competition, match_date, goals_for, goals_against, possession, xg, oppda, shot_conversion)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      
      const matchResult = insertMatch.run(
        seasonId,
        data.opponent || 'Unknown',
        data.competition || 'ליגת העל',
        data.match_date || new Date().toISOString().split('T')[0],
        data.goals_for || 0,
        data.goals_against || 0,
        data.possession || 0,
        data.xg || 0,
        data.oppda || 0,
        data.shot_conversion || 0
      );
      
      const matchId = matchResult.lastInsertRowid;

      const insertPlayer = db.prepare('INSERT OR IGNORE INTO players (name) VALUES (?)');
      const getPlayerId = db.prepare('SELECT id FROM players WHERE name = ?');
      const updatePlayerPosition = db.prepare('UPDATE players SET position = ? WHERE id = ? AND position IS NULL');
      const insertMatchPlayer = db.prepare(`
        INSERT INTO match_player_stats (match_id, player_id, goals, assists)
        VALUES (?, ?, ?, ?)
      `);

      if (data.players && Array.isArray(data.players)) {
        for (const player of data.players) {
          if (!player.name) continue;
          insertPlayer.run(player.name);
          const { id: playerId } = getPlayerId.get(player.name) as { id: number };
          // Save position detected from screenshot (only if not already set manually)
          if (player.position) {
            const mapped = mapFmPosition(player.position);
            if (mapped) updatePlayerPosition.run(mapped, playerId);
          }
          insertMatchPlayer.run(matchId, playerId, player.goals || 0, player.assists || 0);
        }
      }
    })();

    res.json({ success: true, data });
  } catch (error: any) {
    console.error('Error processing stats:', error);
    res.status(500).json({ error: `Failed to process stats: ${error.message || 'Unknown error'}` });
  }
});

// Update player name and/or position
app.put('/api/players/:id', (req, res) => {
  const playerId = req.params.id;
  const { name, position } = req.body;

  if (!name) return res.status(400).json({ error: 'Name is required' });

  try {
    db.prepare('UPDATE players SET name = ?, position = ? WHERE id = ?').run(name, position || null, playerId);
    res.json({ success: true });
  } catch (error) {
    console.error('Error updating player:', error);
    res.status(500).json({ error: 'Failed to update player' });
  }
});

// Vite middleware setup
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static('dist'));
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
