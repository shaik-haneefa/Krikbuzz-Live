const express = require('express');
const { getDb } = require('../db');

const router = express.Router();

router.get('/health', (_req, res) => {
  // Verify DB connectivity cleanly
  getDb().prepare('SELECT 1 AS ok').get();
  res.status(200).json({ status: 'ok' });
});

module.exports = router;
