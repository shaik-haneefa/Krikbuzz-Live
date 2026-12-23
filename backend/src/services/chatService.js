const { getDb } = require('../db');
const { AppError } = require('../middleware/errorHandler');
const { moderateChatMessage } = require('./geminiService');
const { getActiveHub } = require('../ws/hub');

async function postChatMessage({ matchId, user, text }) {
  const cleanText = typeof text === 'string' ? text.trim() : '';
  if (!cleanText || cleanText.length > 500) {
    throw new AppError(400, 'Message text must be between 1 and 500 characters', 'VALIDATION_ERROR');
  }

  const db = getDb();
  const match = db.prepare('SELECT id FROM matches WHERE id = ?').get(matchId);
  if (!match) {
    throw new AppError(404, `Match '${matchId}' not found`, 'MATCH_NOT_FOUND');
  }

  const moderation = await moderateChatMessage(cleanText);
  if (!moderation.allowed) {
    throw new AppError(
      422,
      `Message blocked by moderation: ${moderation.reason}`,
      'MODERATION_BLOCKED'
    );
  }

  const info = db
    .prepare(`
      INSERT INTO chat_messages (match_id, user_id, user_name, user_role, text, moderation_status)
      VALUES (?, ?, ?, ?, ?, 'approved')
    `)
    .run(matchId, user.id, user.name, user.role, cleanText);

  const message = db.prepare('SELECT * FROM chat_messages WHERE id = ?').get(info.lastInsertRowid);

  const hub = getActiveHub();
  if (hub) {
    hub.broadcastToMatch(matchId, {
      type: 'chat',
      matchId,
      message
    });
  }

  return message;
}

function getRecentChatMessages(matchId, limit = 50) {
  const db = getDb();
  const match = db.prepare('SELECT id FROM matches WHERE id = ?').get(matchId);
  if (!match) {
    throw new AppError(404, `Match '${matchId}' not found`, 'MATCH_NOT_FOUND');
  }

  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
  const rows = db
    .prepare('SELECT * FROM chat_messages WHERE match_id = ? ORDER BY id DESC LIMIT ?')
    .all(matchId, safeLimit);

  return rows.reverse();
}

module.exports = {
  postChatMessage,
  getRecentChatMessages
};
