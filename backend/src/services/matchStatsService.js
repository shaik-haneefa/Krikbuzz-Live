const { getDb } = require('../db');
const { AppError } = require('../middleware/errorHandler');
const { formatMatchScoreboard, formatOvers } = require('./matchFormatter');

function computeAuthoritativeMatchStats(matchId) {
  const db = getDb();
  const matchRow = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
  if (!matchRow) {
    throw new AppError(404, `Match '${matchId}' not found`, 'MATCH_NOT_FOUND');
  }

  const match = formatMatchScoreboard(matchRow);
  const balls = db
    .prepare('SELECT * FROM balls WHERE match_id = ? AND cycle = ? ORDER BY seq ASC')
    .all(matchRow.id, matchRow.current_cycle);

  const battersMap = new Map();
  const bowlersMap = new Map();
  const oversMap = new Map();

  let fours = 0;
  let sixes = 0;
  let wides = 0;
  let noballs = 0;
  let byes = 0;
  let legbyes = 0;

  for (const ball of balls) {
    // Batting stats (wide does not count as ball faced)
    const batKey = `${ball.innings}:${ball.batsman}`;
    if (!battersMap.has(batKey)) {
      battersMap.set(batKey, {
        name: ball.batsman,
        innings: ball.innings,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0
      });
    }
    const bat = battersMap.get(batKey);
    bat.runs += ball.batsman_runs;
    if (ball.extra_type !== 'wide') {
      bat.balls += 1;
    }
    if (ball.is_four) {
      bat.fours += 1;
      fours += 1;
    }
    if (ball.is_six) {
      bat.sixes += 1;
      sixes += 1;
    }

    // Extras breakdown
    if (ball.extra_type === 'wide') wides += ball.extra_runs;
    else if (ball.extra_type === 'noball') noballs += ball.extra_runs;
    else if (ball.extra_type === 'bye') byes += ball.extra_runs;
    else if (ball.extra_type === 'legbye') legbyes += ball.extra_runs;

    // Bowling stats (byes & leg-byes are not charged as runs conceded by bowler; run out is not credited to bowler)
    const bowlKey = `${ball.innings}:${ball.bowler}`;
    if (!bowlersMap.has(bowlKey)) {
      bowlersMap.set(bowlKey, {
        name: ball.bowler,
        innings: ball.innings,
        legal_balls: 0,
        runs_conceded: 0,
        wickets: 0
      });
    }
    const bowl = bowlersMap.get(bowlKey);
    if (ball.is_legal) {
      bowl.legal_balls += 1;
    }
    if (ball.extra_type !== 'bye' && ball.extra_type !== 'legbye') {
      bowl.runs_conceded += ball.total_runs;
    }
    if (ball.is_wicket && ball.wicket_type !== 'run out') {
      bowl.wickets += 1;
    }

    // Over aggregation
    const overKey = `${ball.innings}:${ball.over_number}`;
    if (!oversMap.has(overKey)) {
      oversMap.set(overKey, {
        innings: ball.innings,
        over_number: ball.over_number,
        runs: 0,
        wickets: 0,
        legal_balls: 0
      });
    }
    const overEntry = oversMap.get(overKey);
    overEntry.runs += ball.total_runs;
    overEntry.wickets += ball.is_wicket;
    overEntry.legal_balls += ball.is_legal;
  }

  const batsmenLeaderboard = Array.from(battersMap.values())
    .map((b) => ({
      ...b,
      strike_rate: b.balls > 0 ? Number(((b.runs * 100) / b.balls).toFixed(2)) : 0
    }))
    .sort((a, b) => b.runs - a.runs || a.balls - b.balls);

  const bowlersLeaderboard = Array.from(bowlersMap.values())
    .map((b) => ({
      name: b.name,
      innings: b.innings,
      overs: formatOvers(b.legal_balls),
      runs_conceded: b.runs_conceded,
      wickets: b.wickets,
      economy:
        b.legal_balls > 0 ? Number(((b.runs_conceded * 6) / b.legal_balls).toFixed(2)) : 0
    }))
    .sort((a, b) => b.wickets - a.wickets || a.runs_conceded - b.runs_conceded);

  const oversList = Array.from(oversMap.values());
  const completedOvers = oversList.filter((o) => o.legal_balls >= 6);
  const lastCompletedOver =
    completedOvers.length > 0 ? completedOvers[completedOvers.length - 1] : null;
  const currentOver = oversList.length > 0 ? oversList[oversList.length - 1] : null;

  return {
    match: {
      id: match.id,
      title: match.title,
      status: match.status,
      team_a: match.team_a,
      team_b: match.team_b,
      current_innings: match.current_innings,
      batting_team: match.batting_team,
      bowling_team: match.bowling_team,
      score: match.score,
      wickets: match.wickets,
      overs: match.overs,
      run_rate: match.run_rate,
      target: match.target,
      result_text: match.result_text,
      striker: match.striker,
      non_striker: match.non_striker,
      current_bowler: match.current_bowler,
      innings1: match.innings1,
      innings2: match.innings2
    },
    total_balls_recorded: balls.length,
    top_scorer: batsmenLeaderboard[0] || null,
    batsmen_leaderboard: batsmenLeaderboard.slice(0, 10),
    top_bowler: bowlersLeaderboard[0] || null,
    bowlers_leaderboard: bowlersLeaderboard.slice(0, 8),
    last_completed_over: lastCompletedOver,
    current_over: currentOver,
    boundaries: {
      fours,
      sixes
    },
    extras: {
      total: wides + noballs + byes + legbyes,
      wides,
      noballs,
      byes,
      legbyes
    }
  };
}

module.exports = {
  computeAuthoritativeMatchStats
};
