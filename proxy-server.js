// ============================================
// PROXY SERVER - Fetches real data from FotMob API
// ============================================

import express from 'express';
import cors from 'cors';
import axios from 'axios';

const app = express();
const PORT = process.env.PORT || 3001;

// Enable CORS for all origins
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

app.use(express.json());

// Cache for storing fetched data
const cache = {
  standings: {},
  matches: {},
  lastFetch: 0
};

const CACHE_DURATION = 60000; // 1 minute

// ============================================
// FOTMOB PROXY ENDPOINTS
// ============================================

// League ID mappings
const FOTMOB_LEAGUE_IDS = {
  'Premier League': 47,
  'La Liga': 87,
  'Serie A': 55,
  'Bundesliga': 54,
  'Champions League': 42,
  'Brasileirão': 268,
  'Eliteserien': 133
};

// Fetch league standings from FotMob
app.get('/api/standings/:league', async (req, res) => {
  try {
    const leagueName = req.params.league;
    const leagueId = FOTMOB_LEAGUE_IDS[leagueName];
    
    if (!leagueId) {
      return res.status(404).json({ error: 'League not found' });
    }
    
    // Check cache
    if (cache.standings[leagueName] && Date.now() - cache.lastFetch < CACHE_DURATION) {
      console.log(`[CACHE] Returning cached standings for ${leagueName}`);
      return res.json(cache.standings[leagueName]);
    }
    
    console.log(`[FETCH] Fetching standings for ${leagueName} from FotMob...`);
    
    // Fetch from FotMob
    const response = await axios.get(`https://www.fotmob.com/api/leagues?id=${leagueId}`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'application/json'
      },
      timeout: 15000
    });
    
    const data = response.data;
    
    // Parse table data - FotMob structure: table[0].data.table.all
    const tableData = data.table?.[0] || {};
    const table = tableData.data?.table?.all || 
                  tableData.data?.table || 
                  tableData.table || 
                  [];
    
    // Get teamForm data (separate object with team IDs as keys)
    const teamFormData = tableData.teamForm || {};
    
    const standings = table.map((team, index) => {
      // Get form from teamForm using team ID
      const teamId = team.id?.toString();
      const formMatches = teamId ? teamFormData[teamId] : null;
      const form = formMatches?.slice(0, 5).map(m => m.resultString || 'D') || 
                   ['D', 'D', 'D', 'D', 'D'];
      
      return {
        name: team.name || team.shortName,
        position: index + 1,
        played: team.played || (team.wins + team.draws + team.losses) || 0,
        won: team.wins || 0,
        drawn: team.draws || 0,
        lost: team.losses || 0,
        goalsFor: team.scoresStr ? parseInt(team.scoresStr.split('-')[0]) || 0 : 0,
        goalsAgainst: team.scoresStr ? parseInt(team.scoresStr.split('-')[1]) || 0 : 0,
        points: team.pts || 0,
        form: form
      };
    });
    
    // Update cache
    cache.standings[leagueName] = standings;
    cache.lastFetch = Date.now();
    
    console.log(`[SUCCESS] Fetched ${standings.length} teams for ${leagueName}`);
    res.json(standings);
  } catch (error) {
    console.error('[ERROR] Error fetching standings:', error.message);
    res.status(500).json({ 
      error: 'Failed to fetch standings',
      message: error.message
    });
  }
});

// Fetch all leagues standings
app.get('/api/standings', async (req, res) => {
  try {
    console.log('[FETCH] Fetching all leagues standings...');
    const results = {};
    
    for (const [leagueName, leagueId] of Object.entries(FOTMOB_LEAGUE_IDS)) {
      try {
        const response = await axios.get(`https://www.fotmob.com/api/leagues?id=${leagueId}`, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            'Accept': 'application/json'
          },
          timeout: 15000
        });
        
        const data = response.data;
        const tableData = data.table?.[0] || {};
        const table = tableData.data?.table?.all || 
                      tableData.data?.table || 
                      tableData.table || 
                      [];
        
        // Get teamForm data
        const teamFormData = tableData.teamForm || {};
        
        results[leagueName] = table.map((team, index) => {
          const teamId = team.id?.toString();
          const formMatches = teamId ? teamFormData[teamId] : null;
          const form = formMatches?.slice(0, 5).map(m => m.resultString || 'D') || 
                       ['D', 'D', 'D', 'D', 'D'];
          
          return {
            name: team.name || team.shortName,
            position: index + 1,
            played: team.played || (team.wins + team.draws + team.losses) || 0,
            won: team.wins || 0,
            drawn: team.draws || 0,
            lost: team.losses || 0,
            goalsFor: team.scoresStr ? parseInt(team.scoresStr.split('-')[0]) || 0 : 0,
            goalsAgainst: team.scoresStr ? parseInt(team.scoresStr.split('-')[1]) || 0 : 0,
            points: team.pts || 0,
            form: form
          };
        });
        
        console.log(`[SUCCESS] ${leagueName}: ${results[leagueName].length} teams`);
      } catch (err) {
        console.error(`[ERROR] Error fetching ${leagueName}:`, err.message);
        results[leagueName] = [];
      }
    }
    
    res.json(results);
  } catch (error) {
    console.error('[ERROR] Error fetching all standings:', error.message);
    res.status(500).json({ error: 'Failed to fetch standings' });
  }
});

// ============================================
// MATCH DATA ENDPOINTS
// ============================================

// Fetch matches for a league
app.get('/api/matches/:league', async (req, res) => {
  try {
    const leagueName = req.params.league;
    const leagueId = FOTMOB_LEAGUE_IDS[leagueName];
    
    if (!leagueId) {
      return res.status(404).json({ error: 'League not found' });
    }
    
    const today = new Date().toISOString().split('T')[0];
    
    console.log(`[FETCH] Fetching matches for ${leagueName} on ${today}...`);
    
    const response = await axios.get(`https://www.fotmob.com/api/matches?date=${today}&id=${leagueId}`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'application/json'
      },
      timeout: 15000
    });
    
    const matches = (response.data.matches || []).map(match => ({
      id: match.id?.toString() || '',
      homeTeam: match.home?.name || '',
      awayTeam: match.away?.name || '',
      date: match.status?.utcTime?.split('T')[0] || '',
      time: match.status?.utcTime?.split('T')[1]?.slice(0, 5) || '',
      status: match.status?.finished ? 'finished' : match.status?.started ? 'live' : 'scheduled',
      score: match.status?.scoreStr ? {
        home: parseInt(match.status.scoreStr.split('-')[0]),
        away: parseInt(match.status.scoreStr.split('-')[1])
      } : null
    }));
    
    console.log(`[SUCCESS] Fetched ${matches.length} matches for ${leagueName}`);
    res.json(matches);
  } catch (error) {
    console.error('[ERROR] Error fetching matches:', error.message);
    res.status(500).json({ error: 'Failed to fetch matches' });
  }
});

// ============================================
// HEALTH CHECK
// ============================================

app.get('/api/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    timestamp: new Date().toISOString(),
    cachedLeagues: Object.keys(cache.standings),
    uptime: process.uptime()
  });
});

// Root endpoint
app.get('/', (req, res) => {
  res.json({
    name: 'SoccerBet AI Backend',
    version: '1.0.0',
    endpoints: {
      '/api/standings/:league': 'Get league standings (Premier League, La Liga, Serie A, Bundesliga, Champions League, Brasileirão, Eliteserien)',
      '/api/standings': 'Get all leagues standings',
      '/api/matches/:league': 'Get matches for a league',
      '/api/health': 'Health check'
    }
  });
});

// ============================================
// START SERVER
// ============================================

app.listen(PORT, () => {
  console.log('='.repeat(50));
  console.log('  SoccerBet AI Backend Server');
  console.log('='.repeat(50));
  console.log(`Server running on port ${PORT}`);
  console.log(`Health check: http://localhost:${PORT}/api/health`);
  console.log(`\nSupported leagues:`);
  Object.keys(FOTMOB_LEAGUE_IDS).forEach(l => console.log(`  - ${l}`));
  console.log('='.repeat(50));
});

export default app;
