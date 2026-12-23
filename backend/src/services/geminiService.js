const { GoogleGenAI } = require('@google/genai');
const config = require('../config/env');

let customAiClient = null;

function setAiClientForTests(client) {
  customAiClient = client;
}

function getAiClient() {
  if (customAiClient) return customAiClient;
  const apiKey = process.env.GEMINI_API_KEY || config.geminiApiKey;
  if (!apiKey) return null;
  return new GoogleGenAI({ apiKey });
}

function withTimeout(promise, timeoutMs, label) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    clearTimeout(timer);
  });
}

// Local deterministic safety pre-filter + fallback for obvious abuse/profanity/threats
const ABUSIVE_PATTERNS = [
  /\b(fuck|fucking|motherfucker|bitch|asshole|bastard|dickhead|slut|whore|cunt)\b/i,
  /\b(kill yourself|kys|i will kill you|die you|go die)\b/i,
  /\b(chutiya|madarchod|behenchod|bhosdike|harami|randi|gandu)\b/i,
  /\b(nigger|faggot|retard)\b/i
];

function localModerationCheck(text) {
  for (const pattern of ABUSIVE_PATTERNS) {
    if (pattern.test(text)) {
      return {
        allowed: false,
        reason: 'Message contains abusive or inappropriate language',
        source: 'policy_filter'
      };
    }
  }
  return { allowed: true, reason: 'Clean', source: 'policy_filter' };
}

async function moderateChatMessage(text, { timeoutMs = 4000 } = {}) {
  const preCheck = localModerationCheck(text);
  if (!preCheck.allowed) {
    return preCheck;
  }

  const client = getAiClient();
  if (!client) {
    return { allowed: true, reason: 'Clean', source: 'fallback' };
  }

  try {
    const interaction = await withTimeout(
      client.interactions.create({
        model: process.env.GEMINI_MODEL || config.geminiModel,
        store: false,
        system_instruction:
          'You are a strict live sports chat moderator. Classify whether the fan message contains hate speech, slurs, profanity, harassment, threats, sexual toxicity, or severe personal abuse. Normal cricket banter (e.g., "Great six!", "What a collapse!", "Come on bowlers!") must be allowed. Return JSON only with boolean "allowed" and short "reason".',
        input: `Message to moderate: ${JSON.stringify(text)}`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              allowed: { type: 'boolean' },
              reason: { type: 'string' }
            },
            required: ['allowed', 'reason']
          }
        },
        generation_config: {
          temperature: 0,
          max_output_tokens: 100
        }
      }),
      timeoutMs,
      'Gemini moderation'
    );

    const rawText = interaction?.output_text || '';
    const parsed = JSON.parse(rawText);
    return {
      allowed: Boolean(parsed.allowed),
      reason: String(parsed.reason || (parsed.allowed ? 'Approved' : 'Inappropriate content')),
      source: 'gemini'
    };
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.warn('[Gemini Moderation fallback]:', err.message);
    }
    return { allowed: true, reason: 'Approved via fallback', source: 'fallback' };
  }
}

function buildFallbackCommentary(ball) {
  const overBall = ball.over_display;
  if (ball.is_wicket) {
    return `${overBall}: OUT! ${ball.dismissed_player || ball.batsman} is ${ball.wicket_type || 'dismissed'} off ${ball.bowler}, ${ball.team_runs}/${ball.team_wickets}.`;
  }
  if (ball.extra_type === 'wide') {
    return `${overBall}: Wide delivery from ${ball.bowler} to ${ball.batsman}, ${ball.extra_runs} extra run${ball.extra_runs > 1 ? 's' : ''}.`;
  }
  if (ball.extra_type === 'noball') {
    return `${overBall}: No-ball by ${ball.bowler}! ${ball.total_runs} run${ball.total_runs > 1 ? 's' : ''} added to the total.`;
  }
  if (ball.extra_type === 'bye' || ball.extra_type === 'legbye') {
    return `${overBall}: ${ball.extra_runs} ${ball.extra_type} run${ball.extra_runs > 1 ? 's' : ''} taken off ${ball.bowler}.`;
  }
  if (ball.is_six) {
    return `${overBall}: SIX! ${ball.batsman} launches ${ball.bowler} over the ropes!`;
  }
  if (ball.is_four) {
    return `${overBall}: FOUR! ${ball.batsman} finds the boundary off ${ball.bowler}.`;
  }
  if (ball.total_runs === 0) {
    return `${overBall}: Dot ball by ${ball.bowler} to ${ball.batsman}.`;
  }
  return `${overBall}: ${ball.batsman} takes ${ball.batsman_runs} run${ball.batsman_runs > 1 ? 's' : ''} off ${ball.bowler}.`;
}

async function generateBallCommentary(ball, { timeoutMs = 5000 } = {}) {
  const client = getAiClient();
  if (!client) {
    return {
      commentary: buildFallbackCommentary(ball),
      status: 'fallback'
    };
  }

  const factPayload = {
    over_ball: ball.over_display,
    innings: ball.innings,
    batsman: ball.batsman,
    bowler: ball.bowler,
    batsman_runs: ball.batsman_runs,
    extra_runs: ball.extra_runs,
    total_runs: ball.total_runs,
    extra_type: ball.extra_type,
    is_wicket: Boolean(ball.is_wicket),
    wicket_type: ball.wicket_type,
    dismissed_player: ball.dismissed_player,
    team_score: `${ball.team_runs}/${ball.team_wickets}`,
    team_overs: ball.team_overs
  };

  try {
    const interaction = await withTimeout(
      client.interactions.create({
        model: process.env.GEMINI_MODEL || config.geminiModel,
        store: false,
        system_instruction:
          'You are a concise cricket commentator. Write ONE exciting single-sentence commentary line strictly using ONLY the JSON ball facts provided. Never invent players, shots not implied, stadiums, or scores not present in the facts.',
        input: `Ball facts: ${JSON.stringify(factPayload)}`,
        generation_config: {
          temperature: 0.3,
          max_output_tokens: 90
        }
      }),
      timeoutMs,
      'Gemini commentary'
    );

    const text = (interaction?.output_text || '').trim().replace(/\s+/g, ' ');
    if (!text) {
      throw new Error('Empty commentary response from Gemini');
    }

    return {
      commentary: text,
      status: 'completed'
    };
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.warn('[Gemini Commentary fallback]:', err.message);
    }
    return {
      commentary: buildFallbackCommentary(ball),
      status: 'fallback'
    };
  }
}

async function answerMatchQuestion(question, matchStats, { timeoutMs = 6000 } = {}) {
  const client = getAiClient();
  if (!client) {
    return buildGroundedFallbackAnswer(question, matchStats);
  }

  try {
    const interaction = await withTimeout(
      client.interactions.create({
        model: process.env.GEMINI_MODEL || config.geminiModel,
        store: false,
        system_instruction: [
          'You are Krikbuzz Live AI Match Assistant.',
          'You MUST answer strictly from the provided authoritative JSON match statistics.',
          'NEVER invent numbers, players, overs, or historical facts outside the JSON.',
          'If the question cannot be answered from the provided JSON match data (for example, questions about other matches, weather, future predictions, toss quotes, or players not in the data), explicitly refuse and state that the stored match data does not contain that information.',
          'Keep answers concise, clear, and exact.'
        ].join(' '),
        input: `Question: ${question}\n\nAuthoritative Match Data JSON:\n${JSON.stringify(matchStats)}`,
        generation_config: {
          temperature: 0,
          max_output_tokens: 220
        }
      }),
      timeoutMs,
      'Gemini Ask Match'
    );

    const answer = (interaction?.output_text || '').trim();
    if (!answer) {
      throw new Error('Empty response from Gemini Ask Match');
    }
    return answer;
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.warn('[Gemini Ask Match fallback]:', err.message);
    }
    return buildGroundedFallbackAnswer(question, matchStats);
  }
}

function buildGroundedFallbackAnswer(question, stats) {
  const q = question.toLowerCase();

  if (q.includes('top scorer') || q.includes('highest run') || q.includes('most runs')) {
    if (!stats.top_scorer) {
      return 'No batting runs have been recorded yet in this match.';
    }
    return `The top scorer is ${stats.top_scorer.name} with ${stats.top_scorer.runs} runs off ${stats.top_scorer.balls} balls (${stats.top_scorer.fours} fours, ${stats.top_scorer.sixes} sixes).`;
  }

  if (q.includes('last over')) {
    if (!stats.last_completed_over) {
      return 'No over has been completed yet in the current innings.';
    }
    return `${stats.last_completed_over.runs} run${stats.last_completed_over.runs === 1 ? ' was' : 's were'} scored in the last completed over (Over ${stats.last_completed_over.over_number}, Innings ${stats.last_completed_over.innings}).`;
  }

  if (q.includes('current score') || q.includes('what is the score') || /\bscore\b/.test(q)) {
    return `${stats.match.batting_team} are ${stats.match.score}/${stats.match.wickets} in ${stats.match.overs} overs (Innings ${stats.match.current_innings}).`;
  }

  if (q.includes('wicket')) {
    return `${stats.match.wickets} wicket${stats.match.wickets === 1 ? ' has' : 's have'} fallen in the current innings (${stats.match.batting_team} ${stats.match.score}/${stats.match.wickets}).`;
  }

  if (q.includes('run rate')) {
    return `The current run rate is ${stats.match.run_rate} runs per over.`;
  }

  if (q.includes('top bowler') || q.includes('most wickets') || q.includes('best bowler')) {
    if (!stats.top_bowler) {
      return 'No bowling figures have been recorded yet in this match.';
    }
    return `The leading bowler is ${stats.top_bowler.name} with ${stats.top_bowler.wickets} wicket${stats.top_bowler.wickets === 1 ? '' : 's'} for ${stats.top_bowler.runs_conceded} runs in ${stats.top_bowler.overs} overs.`;
  }

  if (q.includes('target')) {
    if (!stats.match.target) {
      return 'No target has been set yet because the first innings is still in progress.';
    }
    return `The target is ${stats.match.target} runs.`;
  }

  if (q.includes('four') || q.includes('six') || q.includes('boundar')) {
    return `There have been ${stats.boundaries.fours} fours and ${stats.boundaries.sixes} sixes so far in this match.`;
  }

  if (q.includes('extra') || q.includes('wide') || q.includes('no-ball') || q.includes('noball')) {
    return `Total extras are ${stats.extras.total} (wides: ${stats.extras.wides}, no-balls: ${stats.extras.noballs}, byes: ${stats.extras.byes}, leg-byes: ${stats.extras.legbyes}).`;
  }

  return 'I cannot answer that question because that information is not available in the stored match data. You can ask about the current score, wickets fallen, run rate, top scorer, leading bowler, or runs in the last over.';
}

module.exports = {
  setAiClientForTests,
  localModerationCheck,
  moderateChatMessage,
  generateBallCommentary,
  buildFallbackCommentary,
  answerMatchQuestion,
  buildGroundedFallbackAnswer
};
