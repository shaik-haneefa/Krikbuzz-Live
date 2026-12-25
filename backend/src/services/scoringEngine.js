const { runInTransaction } = require('../db');
const { formatOvers, calculateRunRate, formatMatchScoreboard } = require('./matchFormatter');
const {
  scoreCompletedOverInTx,
  settleUnplayedOversInInningsTx
} = require('./predictionService');
const { AppError } = require('../middleware/errorHandler');

const TEAM_ROSTERS = {
  'Mumbai Strikers': {
    batters: [
      'Aarav Sharma',
      'Rohan Verma',
      'Ishan Kulkarni',
      'Devansh Patel',
      'Karan Deshmukh',
      'Kabir Nair',
      'Siddharth Joshi',
      'Pranav Iyer',
      'Arjun Malhotra',
      'Yashwant Rao',
      'Nikhil Kapoor'
    ],
    bowlers: [
      'Arjun Malhotra',
      'Yashwant Rao',
      'Nikhil Kapoor',
      'Pranav Iyer',
      'Siddharth Joshi'
    ]
  },
  'Bengaluru Royals': {
    batters: [
      'Vihaan Reddy',
      'Aditya Menon',
      'Shaurya Gowda',
      'Rishabh Hegde',
      'Tanmay Bhat',
      'Dhruv Shetty',
      'Anirudh Krishnan',
      'Vikram Nair',
      'Harshavardhan Gill',
      'Manish Chawla',
      'Tejas Sundar'
    ],
    bowlers: [
      'Vikram Nair',
      'Harshavardhan Gill',
      'Manish Chawla',
      'Tejas Sundar',
      'Anirudh Krishnan'
    ]
  }
};

const WICKET_TYPES = ['bowled', 'caught', 'lbw', 'caught', 'run out', 'stumped'];
const VALID_WICKET_TYPES = ['bowled', 'caught', 'lbw', 'run out', 'stumped'];
const ALLOWED_WICKETS_BY_EXTRA = {
  none: VALID_WICKET_TYPES,
  wide: ['stumped', 'run out'],
  noball: ['run out'],
  bye: ['run out'],
  legbye: ['run out']
};

function getRoster(teamName) {
  if (TEAM_ROSTERS[teamName]) return TEAM_ROSTERS[teamName];
  return {
    batters: Array.from({ length: 11 }, (_, i) => `${teamName} Batter ${i + 1}`),
    bowlers: Array.from({ length: 5 }, (_, i) => `${teamName} Bowler ${i + 1}`)
  };
}

function generateRandomDelivery(match) {
  const roll = Math.random();
  const isInnings2Chase = match.current_innings === 2 && match.target;

  // Slightly realistic T20 delivery distribution
  if (roll < 0.045) {
    return { extra_type: 'wide', extra_runs: 1, batsman_runs: 0, is_wicket: false };
  }
  if (roll < 0.065) {
    const nbBatRuns = Math.random() < 0.35 ? 1 : Math.random() < 0.15 ? 4 : 0;
    return { extra_type: 'noball', extra_runs: 1, batsman_runs: nbBatRuns, is_wicket: false };
  }
  if (roll < 0.08) {
    return { extra_type: 'legbye', extra_runs: Math.random() < 0.7 ? 1 : 2, batsman_runs: 0, is_wicket: false };
  }
  if (roll < 0.09) {
    return { extra_type: 'bye', extra_runs: 1, batsman_runs: 0, is_wicket: false };
  }
  if (roll < 0.145) {
    const wicketType = WICKET_TYPES[Math.floor(Math.random() * WICKET_TYPES.length)];
    return { extra_type: null, extra_runs: 0, batsman_runs: 0, is_wicket: true, wicket_type: wicketType };
  }
  if (roll < 0.42) {
    return { extra_type: null, extra_runs: 0, batsman_runs: 0, is_wicket: false };
  }
  if (roll < 0.73) {
    return { extra_type: null, extra_runs: 0, batsman_runs: 1, is_wicket: false };
  }
  if (roll < 0.82) {
    return { extra_type: null, extra_runs: 0, batsman_runs: 2, is_wicket: false };
  }
  if (roll < 0.84) {
    return { extra_type: null, extra_runs: 0, batsman_runs: 3, is_wicket: false };
  }
  if (roll < 0.94 || (isInnings2Chase && roll < 0.95)) {
    return { extra_type: null, extra_runs: 0, batsman_runs: 4, is_wicket: false };
  }
  return { extra_type: null, extra_runs: 0, batsman_runs: 6, is_wicket: false };
}

function normalizeDelivery(match, customDelivery = null) {
  const raw = customDelivery || generateRandomDelivery(match);

  const extraType = raw.extra_type || null;
  if (extraType && !['wide', 'noball', 'bye', 'legbye'].includes(extraType)) {
    throw new AppError(400, `Unsupported extra_type: ${extraType}`, 'VALIDATION_ERROR');
  }

  let batsmanRuns = Number(raw.batsman_runs ?? 0);
  let extraRuns = Number(raw.extra_runs ?? 0);
  const isWicket = Boolean(raw.is_wicket);

  if (!Number.isInteger(batsmanRuns) || batsmanRuns < 0 || batsmanRuns > 6) {
    throw new AppError(400, 'batsman_runs must be an integer between 0 and 6', 'VALIDATION_ERROR');
  }
  if (!Number.isInteger(extraRuns) || extraRuns < 0 || extraRuns > 6) {
    throw new AppError(400, 'extra_runs must be an integer between 0 and 6', 'VALIDATION_ERROR');
  }

  // Enforce cricket rules on extras
  if (extraType === 'wide') {
    batsmanRuns = 0;
    extraRuns = Math.max(1, extraRuns);
  } else if (extraType === 'noball') {
    extraRuns = Math.max(1, extraRuns);
  } else if (extraType === 'bye' || extraType === 'legbye') {
    batsmanRuns = 0;
    extraRuns = Math.max(1, extraRuns);
  }

  const isLegal = extraType === 'wide' || extraType === 'noball' ? 0 : 1;
  const totalRuns = batsmanRuns + extraRuns;
  const isFour = batsmanRuns === 4 ? 1 : 0;
  const isSix = batsmanRuns === 6 ? 1 : 0;

  let wicketType = null;
  if (!isWicket) {
    if (raw.wicket_type !== undefined && raw.wicket_type !== null && raw.wicket_type !== '') {
      throw new AppError(400, 'wicket_type cannot be set when is_wicket is false', 'VALIDATION_ERROR');
    }
  } else {
    if (raw.wicket_type !== undefined && raw.wicket_type !== null && raw.wicket_type !== '') {
      if (typeof raw.wicket_type !== 'string' || !VALID_WICKET_TYPES.includes(raw.wicket_type)) {
        throw new AppError(
          400,
          `Unsupported wicket_type: ${raw.wicket_type}. Must be one of: ${VALID_WICKET_TYPES.join(', ')}`,
          'VALIDATION_ERROR'
        );
      }
      wicketType = raw.wicket_type;
    } else if (extraType === 'wide') {
      wicketType = 'stumped';
    } else if (extraType === 'noball' || extraType === 'bye' || extraType === 'legbye') {
      wicketType = 'run out';
    } else {
      wicketType = 'caught';
    }

    const allowedForExtra = ALLOWED_WICKETS_BY_EXTRA[extraType || 'none'];
    if (!allowedForExtra.includes(wicketType)) {
      throw new AppError(
        400,
        `Wicket type '${wicketType}' is not valid on '${extraType || 'legal'}' delivery`,
        'VALIDATION_ERROR'
      );
    }
  }

  let eventLabel = String(totalRuns);
  if (isWicket && totalRuns === 0) eventLabel = 'W';
  else if (isWicket) eventLabel = `W+${totalRuns}`;
  else if (extraType === 'wide') eventLabel = `${extraRuns}wd`;
  else if (extraType === 'noball') eventLabel = batsmanRuns > 0 ? `${batsmanRuns}+nb` : `${extraRuns}nb`;
  else if (extraType === 'bye') eventLabel = `${extraRuns}b`;
  else if (extraType === 'legbye') eventLabel = `${extraRuns}lb`;

  return {
    extraType,
    batsmanRuns,
    extraRuns,
    totalRuns,
    isLegal,
    isFour,
    isSix,
    isWicket: isWicket ? 1 : 0,
    wicketType,
    eventLabel
  };
}

function resetDemoMatchForNewCycle(db, match) {
  const newCycle = match.current_cycle + 1;
  const battingRoster = getRoster(match.team_a);
  const bowlingRoster = getRoster(match.team_b);

  db.prepare(`
    UPDATE matches SET
      status = 'live',
      current_cycle = ?,
      current_innings = 1,
      batting_team = ?,
      bowling_team = ?,
      innings1_runs = 0,
      innings1_wickets = 0,
      innings1_legal_balls = 0,
      innings2_runs = 0,
      innings2_wickets = 0,
      innings2_legal_balls = 0,
      target = NULL,
      result_text = NULL,
      striker = ?,
      non_striker = ?,
      current_bowler = ?,
      updated_at = datetime('now')
    WHERE id = ?
  `).run(
    newCycle,
    match.team_a,
    match.team_b,
    battingRoster.batters[0],
    battingRoster.batters[1],
    bowlingRoster.bowlers[0],
    match.id
  );

  return db.prepare('SELECT * FROM matches WHERE id = ?').get(match.id);
}

function recordNextDelivery(matchId, customDelivery = null) {
  return runInTransaction((db) => {
    let match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
    if (!match) {
      throw new AppError(404, `Match '${matchId}' not found`, 'MATCH_NOT_FOUND');
    }

    if (match.status === 'completed') {
      if (match.is_demo === 1) {
        match = resetDemoMatchForNewCycle(db, match);
      } else {
        throw new AppError(409, 'Match is already completed', 'MATCH_COMPLETED');
      }
    }

    const innings = match.current_innings;
    const isInnings1 = innings === 1;
    const prevRuns = isInnings1 ? match.innings1_runs : match.innings2_runs;
    const prevWickets = isInnings1 ? match.innings1_wickets : match.innings2_wickets;
    const prevLegalBalls = isInnings1 ? match.innings1_legal_balls : match.innings2_legal_balls;

    const maxBalls = match.overs_limit * 6;
    if (prevWickets >= 10 || prevLegalBalls >= maxBalls) {
      throw new AppError(409, 'Current innings has already concluded', 'INNINGS_CONCLUDED');
    }

    const delivery = normalizeDelivery(match, customDelivery);

    const battingRoster = getRoster(match.batting_team);
    const bowlingRoster = getRoster(match.bowling_team);

    const striker = match.striker || battingRoster.batters[0];
    const nonStriker = match.non_striker || battingRoster.batters[1];
    const bowler = match.current_bowler || bowlingRoster.bowlers[0];

    const overNumber = Math.floor(prevLegalBalls / 6) + 1;
    const ballInOver = (prevLegalBalls % 6) + 1;
    const overDisplay = `${overNumber - 1}.${ballInOver}`;

    const newRuns = prevRuns + delivery.totalRuns;
    const newWickets = Math.min(10, prevWickets + delivery.isWicket);
    const newLegalBalls = prevLegalBalls + delivery.isLegal;
    const teamOvers = formatOvers(newLegalBalls);
    const runRate = calculateRunRate(newRuns, newLegalBalls);

    // Determine sequence strictly monotonically per match
    const maxRow = db
      .prepare('SELECT COALESCE(MAX(seq), 0) AS max_seq FROM balls WHERE match_id = ?')
      .get(match.id);
    const nextSeq = Math.max(match.last_seq, maxRow.max_seq) + 1;

    const dismissedPlayer = delivery.isWicket ? striker : null;

    const insertResult = db
      .prepare(`
        INSERT INTO balls (
          match_id, cycle, seq, innings, over_number, ball_in_over, over_display,
          batsman, non_striker, bowler, batsman_runs, extra_runs, total_runs,
          extra_type, is_legal, is_four, is_six, is_wicket, wicket_type,
          dismissed_player, team_runs, team_wickets, team_overs, run_rate,
          event_label, commentary_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
      `)
      .run(
        match.id,
        match.current_cycle,
        nextSeq,
        innings,
        overNumber,
        ballInOver,
        overDisplay,
        striker,
        nonStriker,
        bowler,
        delivery.batsmanRuns,
        delivery.extraRuns,
        delivery.totalRuns,
        delivery.extraType,
        delivery.isLegal,
        delivery.isFour,
        delivery.isSix,
        delivery.isWicket,
        delivery.wicketType,
        dismissedPlayer,
        newRuns,
        newWickets,
        teamOvers,
        runRate,
        delivery.eventLabel
      );

    // Compute next striker/non-striker/bowler
    let nextStriker = striker;
    let nextNonStriker = nonStriker;
    let nextBowler = bowler;

    if (delivery.isWicket && newWickets < 10) {
      const nextBatterIdx = Math.min(battingRoster.batters.length - 1, newWickets + 1);
      nextStriker = battingRoster.batters[nextBatterIdx] || `${match.batting_team} Batter ${newWickets + 2}`;
      if (nextStriker === nextNonStriker) {
        nextStriker = `${match.batting_team} Batter ${newWickets + 2}`;
      }
    }

    // Rotate strike on odd running runs (batsman_runs or bye/legbye runs)
    const runningRuns =
      delivery.extraType === 'bye' || delivery.extraType === 'legbye'
        ? delivery.extraRuns
        : delivery.extraType === 'wide'
          ? Math.max(0, delivery.extraRuns - 1)
          : delivery.batsmanRuns;
    if (runningRuns % 2 === 1) {
      [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
    }

    const overCompleted = delivery.isLegal === 1 && newLegalBalls % 6 === 0;
    if (overCompleted) {
      [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
      const completedOvers = Math.floor(newLegalBalls / 6);
      nextBowler = bowlingRoster.bowlers[completedOvers % bowlingRoster.bowlers.length];
    }

    // Check innings / match completion
    let nextStatus = 'live';
    let nextInnings = innings;
    let nextBattingTeam = match.batting_team;
    let nextBowlingTeam = match.bowling_team;
    let nextTarget = match.target;
    let nextResultText = match.result_text;
    let inningsEnded = false;

    if (isInnings1) {
      const innings1Done = newWickets >= 10 || newLegalBalls >= maxBalls;
      if (innings1Done) {
        inningsEnded = true;
        nextTarget = newRuns + 1;
        nextInnings = 2;
        nextBattingTeam = match.team_b;
        nextBowlingTeam = match.team_a;
        const inn2Batters = getRoster(nextBattingTeam).batters;
        const inn2Bowlers = getRoster(nextBowlingTeam).bowlers;
        nextStriker = inn2Batters[0];
        nextNonStriker = inn2Batters[1];
        nextBowler = inn2Bowlers[0];
      }
    } else {
      const targetReached = match.target !== null && newRuns >= match.target;
      const innings2Done = targetReached || newWickets >= 10 || newLegalBalls >= maxBalls;
      if (innings2Done) {
        inningsEnded = true;
        nextStatus = 'completed';
        if (match.target !== null && newRuns >= match.target) {
          const wicketsLeft = Math.max(1, 10 - newWickets);
          nextResultText = `${match.team_b} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
        } else if (match.target !== null && newRuns === match.target - 1) {
          nextResultText = 'Match Tied';
        } else {
          const runMargin = (match.innings1_runs || 0) - newRuns;
          nextResultText = `${match.team_a} won by ${runMargin} run${runMargin === 1 ? '' : 's'}`;
        }
      }
    }

    if (isInnings1) {
      db.prepare(`
        UPDATE matches SET
          innings1_runs = ?,
          innings1_wickets = ?,
          innings1_legal_balls = ?,
          current_innings = ?,
          batting_team = ?,
          bowling_team = ?,
          target = ?,
          status = ?,
          result_text = ?,
          striker = ?,
          non_striker = ?,
          current_bowler = ?,
          last_seq = ?,
          updated_at = datetime('now')
        WHERE id = ?
      `).run(
        newRuns,
        newWickets,
        newLegalBalls,
        nextInnings,
        nextBattingTeam,
        nextBowlingTeam,
        nextTarget,
        nextStatus,
        nextResultText,
        nextStriker,
        nextNonStriker,
        nextBowler,
        nextSeq,
        match.id
      );
    } else {
      db.prepare(`
        UPDATE matches SET
          innings2_runs = ?,
          innings2_wickets = ?,
          innings2_legal_balls = ?,
          status = ?,
          result_text = ?,
          striker = ?,
          non_striker = ?,
          current_bowler = ?,
          last_seq = ?,
          updated_at = datetime('now')
        WHERE id = ?
      `).run(
        newRuns,
        newWickets,
        newLegalBalls,
        nextStatus,
        nextResultText,
        nextStriker,
        nextNonStriker,
        nextBowler,
        nextSeq,
        match.id
      );
    }

    const savedBall = db.prepare('SELECT * FROM balls WHERE id = ?').get(insertResult.lastInsertRowid);
    const updatedMatchRow = db.prepare('SELECT * FROM matches WHERE id = ?').get(match.id);

    let predictionScoring = null;
    if (overCompleted || inningsEnded) {
      predictionScoring = scoreCompletedOverInTx(db, {
        matchId: match.id,
        cycle: match.current_cycle,
        innings,
        overNumber
      });
    }
    if (inningsEnded) {
      const voidSettlement = settleUnplayedOversInInningsTx(db, {
        matchId: match.id,
        cycle: match.current_cycle,
        innings,
        afterOverNumber: overNumber
      });
      if (predictionScoring) {
        predictionScoring.voidedCount = voidSettlement.voidedCount;
      }
    }

    return {
      ball: savedBall,
      matchRow: updatedMatchRow,
      match: formatMatchScoreboard(updatedMatchRow),
      overCompleted,
      completedOverNumber: overNumber,
      completedInnings: innings,
      completedCycle: match.current_cycle,
      predictionScoring,
      inningsEnded
    };
  });
}

module.exports = {
  recordNextDelivery,
  resetDemoMatchForNewCycle,
  generateRandomDelivery,
  normalizeDelivery,
  getRoster
};
