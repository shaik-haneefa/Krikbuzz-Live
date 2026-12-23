function formatOvers(legalBalls) {
  const safeBalls = Math.max(0, Number(legalBalls) || 0);
  return `${Math.floor(safeBalls / 6)}.${safeBalls % 6}`;
}

function calculateRunRate(runs, legalBalls) {
  const safeRuns = Math.max(0, Number(runs) || 0);
  const safeBalls = Math.max(0, Number(legalBalls) || 0);
  if (safeBalls === 0) return 0;
  return Number(((safeRuns * 6) / safeBalls).toFixed(2));
}

function formatMatchScoreboard(matchRow) {
  if (!matchRow) return null;

  const isInnings1 = matchRow.current_innings === 1;
  const activeRuns = isInnings1 ? matchRow.innings1_runs : matchRow.innings2_runs;
  const activeWickets = isInnings1 ? matchRow.innings1_wickets : matchRow.innings2_wickets;
  const activeLegalBalls = isInnings1
    ? matchRow.innings1_legal_balls
    : matchRow.innings2_legal_balls;

  const completedOvers = Math.floor(activeLegalBalls / 6);
  const ballsInCurrentOver = activeLegalBalls % 6;
  const currentOverNumber = completedOvers + 1;

  return {
    id: matchRow.id,
    title: matchRow.title,
    format: matchRow.format,
    overs_limit: matchRow.overs_limit,
    team_a: matchRow.team_a,
    team_b: matchRow.team_b,
    team_a_short: matchRow.team_a_short,
    team_b_short: matchRow.team_b_short,
    venue: matchRow.venue,
    status: matchRow.status,
    current_cycle: matchRow.current_cycle,
    current_innings: matchRow.current_innings,
    batting_team: matchRow.batting_team,
    bowling_team: matchRow.bowling_team,
    score: activeRuns,
    wickets: activeWickets,
    legal_balls: activeLegalBalls,
    overs: formatOvers(activeLegalBalls),
    run_rate: calculateRunRate(activeRuns, activeLegalBalls),
    current_over: currentOverNumber,
    balls_in_current_over: ballsInCurrentOver,
    innings1: {
      team: matchRow.team_a,
      short: matchRow.team_a_short,
      runs: matchRow.innings1_runs,
      wickets: matchRow.innings1_wickets,
      legal_balls: matchRow.innings1_legal_balls,
      overs: formatOvers(matchRow.innings1_legal_balls),
      run_rate: calculateRunRate(matchRow.innings1_runs, matchRow.innings1_legal_balls)
    },
    innings2: {
      team: matchRow.team_b,
      short: matchRow.team_b_short,
      runs: matchRow.innings2_runs,
      wickets: matchRow.innings2_wickets,
      legal_balls: matchRow.innings2_legal_balls,
      overs: formatOvers(matchRow.innings2_legal_balls),
      run_rate: calculateRunRate(matchRow.innings2_runs, matchRow.innings2_legal_balls)
    },
    target: matchRow.target,
    result_text: matchRow.result_text,
    striker: matchRow.striker,
    non_striker: matchRow.non_striker,
    current_bowler: matchRow.current_bowler,
    last_seq: matchRow.last_seq,
    is_demo: Boolean(matchRow.is_demo),
    updated_at: matchRow.updated_at
  };
}

module.exports = {
  formatOvers,
  calculateRunRate,
  formatMatchScoreboard
};
