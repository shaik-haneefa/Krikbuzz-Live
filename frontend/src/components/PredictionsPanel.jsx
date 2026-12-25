import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography
} from '@mui/material';
import LockIcon from '@mui/icons-material/Lock';
import EmojiEventsIcon from '@mui/icons-material/EmojiEvents';
import { Link as RouterLink } from 'react-router-dom';
import api, { getApiErrorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';

const BUCKETS = [
  { value: '0-5', label: '0–5 Runs' },
  { value: '6-10', label: '6–10 Runs' },
  { value: '11+', label: '11+ Runs' }
];

export default function PredictionsPanel({ match, recentBalls = [], myPredictions = [], onSubmitted }) {
  const { isAuthenticated } = useAuth();
  const [selectedBucket, setSelectedBucket] = useState('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  if (!match) return null;

  const ballsInOver = match.balls_in_current_over || 0;
  const overHasStarted =
    ballsInOver > 0 ||
    recentBalls.some(
      (b) => b.innings === match.current_innings && b.over_number === match.current_over
    );
  let targetInnings = match.current_innings;
  let nextOpenOver = match.current_over + (overHasStarted ? 1 : 0);
  let predictionsClosed = match.status === 'completed';

  if (nextOpenOver > match.overs_limit) {
    if (match.current_innings === 1) {
      targetInnings = 2;
      nextOpenOver = 1;
    } else {
      predictionsClosed = true;
      nextOpenOver = match.overs_limit;
    }
  }
  const alreadyPredicted = myPredictions.find(
    (p) => p.innings === targetInnings && p.over_number === nextOpenOver
  );

  const handleSubmit = async () => {
    setFeedback(null);
    setSubmitting(true);
    try {
      await api.post(`/api/matches/${match.id}/predictions`, {
        innings: targetInnings,
        over: nextOpenOver,
        bucket: selectedBucket
      });
      setFeedback({ type: 'success', text: `Prediction locked in for Over ${nextOpenOver}: ${selectedBucket} runs` });
      onSubmitted?.();
    } catch (err) {
      setFeedback({ type: 'error', text: getApiErrorMessage(err) });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card>
      <CardContent>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
          <Typography variant="h6">Predict Next Over</Typography>
          <Chip
            size="small"
            icon={<EmojiEventsIcon fontSize="small" />}
            label={`Inn ${targetInnings} • Over ${nextOpenOver}`}
            color="primary"
            variant="outlined"
          />
        </Stack>

        <Typography variant="body2" sx={{ color: 'text.secondary', mb: 2 }}>
          Exact bucket: <strong>10 pts</strong> • Adjacent bucket: <strong>3 pts</strong>. Predictions lock the instant an over starts.
        </Typography>

        {feedback && (
          <Alert severity={feedback.type} sx={{ mb: 2 }} onClose={() => setFeedback(null)}>
            {feedback.text}
          </Alert>
        )}

        {!isAuthenticated ? (
          <Alert
            severity="info"
            action={
              <Button component={RouterLink} to="/login" size="small" color="inherit">
                Log in
              </Button>
            }
          >
            Sign in to submit over predictions and climb the leaderboard.
          </Alert>
        ) : predictionsClosed ? (
          <Alert severity="warning" icon={<LockIcon fontSize="small" />}>
            {match.status === 'completed'
              ? 'Match is completed. Predictions are closed for this cycle.'
              : 'Final over has already started. Predictions are closed for this innings.'}
          </Alert>
        ) : alreadyPredicted ? (
          <Alert severity="success">
            Your prediction for Over {nextOpenOver} is <strong>{alreadyPredicted.bucket}</strong>. Waiting for over completion!
          </Alert>
        ) : (
          <Stack spacing={2}>
            <ToggleButtonGroup
              exclusive
              fullWidth
              value={selectedBucket}
              onChange={(_, val) => val && setSelectedBucket(val)}
              aria-label="Run prediction bucket"
            >
              {BUCKETS.map((b) => (
                <ToggleButton key={b.value} value={b.value} color="primary">
                  {b.label}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>

            <Button
              variant="contained"
              fullWidth
              disabled={submitting}
              onClick={handleSubmit}
            >
              {submitting ? 'Submitting...' : `Lock Prediction (${selectedBucket})`}
            </Button>
          </Stack>
        )}

        {myPredictions.length > 0 && (
          <Box sx={{ mt: 2.5 }}>
            <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 1 }}>
              YOUR PREDICTIONS
            </Typography>
            <Stack spacing={1} sx={{ maxHeight: 180, overflowY: 'auto' }}>
              {myPredictions.slice(0, 6).map((p) => (
                <Stack
                  key={p.id}
                  direction="row"
                  justifyContent="space-between"
                  alignItems="center"
                  sx={{
                    px: 1.5,
                    py: 0.75,
                    borderRadius: 1.5,
                    bgcolor: 'rgba(7, 13, 25, 0.55)'
                  }}
                >
                  <Typography variant="body2">
                    Inn {p.innings} • Ov {p.over_number}: <strong>{p.bucket}</strong>
                  </Typography>
                  {p.points_awarded === null ? (
                    <Chip size="small" label="Pending" variant="outlined" />
                  ) : p.actual_bucket === null ? (
                    <Chip size="small" label="Void – 0 points" variant="outlined" />
                  ) : (
                    <Chip
                      size="small"
                      label={`+${p.points_awarded} pts (${p.actual_runs}r)`}
                      color={p.points_awarded === 10 ? 'primary' : p.points_awarded === 3 ? 'secondary' : 'default'}
                    />
                  )}
                </Stack>
              ))}
            </Stack>
          </Box>
        )}
      </CardContent>
    </Card>
  );
}
