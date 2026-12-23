import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Stack,
  TextField,
  Typography
} from '@mui/material';
import PsychologyIcon from '@mui/icons-material/Psychology';
import api, { getApiErrorMessage } from '../api/client';

const QUICK_QUESTIONS = [
  'Who is the top scorer?',
  'What is the current score?',
  'How many wickets have fallen?',
  'What is the current run rate?',
  'How many runs were scored in the last over?'
];

export default function AskMatchPanel({ matchId }) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [history, setHistory] = useState([]);

  const ask = async (qText) => {
    const clean = qText.trim();
    if (!clean) return;
    setError('');
    setLoading(true);
    try {
      const res = await api.post(`/api/matches/${matchId}/ask`, { question: clean });
      setHistory((prev) => [{ question: clean, answer: res.data.answer }, ...prev]);
      setQuestion('');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to query Ask the Match right now.'));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    ask(question);
  };

  return (
    <Card>
      <CardContent>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
          <Typography variant="h6">Ask the Match AI</Typography>
          <Chip size="small" icon={<PsychologyIcon fontSize="small" />} label="DB Grounded" color="secondary" variant="outlined" />
        </Stack>

        <Typography variant="body2" sx={{ color: 'text.secondary', mb: 1.5 }}>
          Answers strictly from authoritative match stats stored in SQLite.
        </Typography>

        <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap sx={{ mb: 2 }}>
          {QUICK_QUESTIONS.map((q) => (
            <Chip
              key={q}
              label={q}
              size="small"
              clickable
              disabled={loading}
              onClick={() => ask(q)}
              sx={{ bgcolor: 'rgba(56, 189, 248, 0.1)', border: '1px solid rgba(56, 189, 248, 0.28)' }}
            />
          ))}
        </Stack>

        <Box component="form" onSubmit={handleSubmit} sx={{ display: 'flex', gap: 1, mb: 2 }}>
          <TextField
            size="small"
            fullWidth
            placeholder="Ask a stats question..."
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            inputProps={{ maxLength: 400, 'aria-label': 'Ask the match question' }}
            disabled={loading}
          />
          <Button type="submit" variant="contained" color="secondary" disabled={loading || !question.trim()}>
            {loading ? <CircularProgress size={20} color="inherit" /> : 'Ask'}
          </Button>
        </Box>

        {error && (
          <Alert severity="error" sx={{ mb: 1.5 }} onClose={() => setError('')}>
            {error}
          </Alert>
        )}

        {history.length > 0 && (
          <Stack spacing={1.2} sx={{ maxHeight: 240, overflowY: 'auto' }}>
            {history.map((item, idx) => (
              <Box
                key={idx}
                sx={{
                  p: 1.5,
                  borderRadius: 2,
                  bgcolor: 'rgba(7, 13, 25, 0.72)',
                  border: '1px solid rgba(56, 189, 248, 0.2)'
                }}
              >
                <Typography variant="caption" sx={{ color: 'secondary.main', fontWeight: 600 }}>
                  Q: {item.question}
                </Typography>
                <Typography variant="body2" sx={{ mt: 0.5 }}>
                  {item.answer}
                </Typography>
              </Box>
            ))}
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}
