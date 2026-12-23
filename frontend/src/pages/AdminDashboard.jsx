import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Container,
  Grid,
  MenuItem,
  Stack,
  TextField,
  Typography
} from '@mui/material';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import StopIcon from '@mui/icons-material/Stop';
import SkipNextIcon from '@mui/icons-material/SkipNext';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import { Navigate } from 'react-router-dom';
import api, { getApiErrorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';

export default function AdminDashboard() {
  const { isAuthenticated, isAdmin, loading } = useAuth();
  const [matches, setMatches] = useState([]);
  const [selectedMatchId, setSelectedMatchId] = useState('demo');
  const [feedback, setFeedback] = useState(null);

  const [newMatch, setNewMatch] = useState({
    id: '',
    title: '',
    team_a: '',
    team_b: '',
    venue: 'National Cricket Stadium',
    overs_limit: 20
  });

  const loadMatches = async () => {
    try {
      const res = await api.get('/api/matches');
      setMatches(res.data.matches || []);
    } catch (err) {
      setFeedback({ type: 'error', text: getApiErrorMessage(err) });
    }
  };

  useEffect(() => {
    if (isAdmin) {
      loadMatches();
    }
  }, [isAdmin]);

  if (!loading && (!isAuthenticated || !isAdmin)) {
    return <Navigate to="/login" replace />;
  }

  const runSimulateAction = async (action, delivery = undefined) => {
    setFeedback(null);
    try {
      const res = await api.post(`/api/matches/${selectedMatchId}/simulate`, {
        action,
        delivery
      });
      setFeedback({
        type: 'success',
        text: `Action "${action}" succeeded on ${selectedMatchId}. Score: ${res.data.match.score}/${res.data.match.wickets} (${res.data.match.overs})`
      });
      loadMatches();
    } catch (err) {
      setFeedback({ type: 'error', text: getApiErrorMessage(err) });
    }
  };

  const handleCreateMatch = async (e) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await api.post('/api/matches', {
        ...newMatch,
        overs_limit: Number(newMatch.overs_limit)
      });
      setFeedback({ type: 'success', text: `Created match "${res.data.match.id}"` });
      setNewMatch({ id: '', title: '', team_a: '', team_b: '', venue: 'National Cricket Stadium', overs_limit: 20 });
      setSelectedMatchId(res.data.match.id);
      loadMatches();
    } catch (err) {
      setFeedback({ type: 'error', text: getApiErrorMessage(err) });
    }
  };

  return (
    <Container maxWidth="lg" sx={{ py: 4 }}>
      <Typography variant="h4" sx={{ mb: 0.5 }}>
        Admin Control Centre
      </Typography>
      <Typography variant="body2" sx={{ color: 'text.secondary', mb: 3 }}>
        Manage matches and control live ball simulation (server-verified admin role required).
      </Typography>

      {feedback && (
        <Alert severity={feedback.type} sx={{ mb: 3 }} onClose={() => setFeedback(null)}>
          {feedback.text}
        </Alert>
      )}

      <Grid container spacing={3}>
        <Grid item xs={12} md={6}>
          <Card>
            <CardContent sx={{ p: 3 }}>
              <Typography variant="h6" sx={{ mb: 2 }}>
                Simulator Controls
              </Typography>
              <Stack spacing={2}>
                <TextField
                  select
                  label="Select Match"
                  value={selectedMatchId}
                  onChange={(e) => setSelectedMatchId(e.target.value)}
                  fullWidth
                >
                  {matches.map((m) => (
                    <MenuItem key={m.id} value={m.id}>
                      {m.id} — {m.team_a} vs {m.team_b} ({m.score}/{m.wickets})
                    </MenuItem>
                  ))}
                </TextField>

                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                  <Button
                    variant="contained"
                    startIcon={<PlayArrowIcon />}
                    onClick={() => runSimulateAction('start')}
                  >
                    Start Loop
                  </Button>
                  <Button
                    variant="outlined"
                    color="warning"
                    startIcon={<StopIcon />}
                    onClick={() => runSimulateAction('stop')}
                  >
                    Stop Loop
                  </Button>
                  <Button
                    variant="outlined"
                    color="secondary"
                    startIcon={<SkipNextIcon />}
                    onClick={() => runSimulateAction('step')}
                  >
                    Step Random Ball
                  </Button>
                  <Button
                    variant="outlined"
                    color="inherit"
                    startIcon={<RestartAltIcon />}
                    onClick={() => runSimulateAction('reset_cycle')}
                  >
                    New Cycle
                  </Button>
                </Stack>

                <Typography variant="caption" sx={{ color: 'text.secondary', pt: 1 }}>
                  QUICK EVENT TRIGGERS
                </Typography>
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                  <Button size="small" variant="outlined" onClick={() => runSimulateAction('step', { batsman_runs: 4 })}>
                    Bowl 4
                  </Button>
                  <Button size="small" variant="outlined" onClick={() => runSimulateAction('step', { batsman_runs: 6 })}>
                    Bowl 6
                  </Button>
                  <Button size="small" variant="outlined" onClick={() => runSimulateAction('step', { extra_type: 'wide', extra_runs: 1 })}>
                    Wide
                  </Button>
                  <Button size="small" variant="outlined" onClick={() => runSimulateAction('step', { extra_type: 'noball', extra_runs: 1, batsman_runs: 0 })}>
                    No-Ball
                  </Button>
                  <Button
                    size="small"
                    variant="outlined"
                    color="error"
                    onClick={() => runSimulateAction('step', { batsman_runs: 0, is_wicket: true, wicket_type: 'bowled' })}
                  >
                    Wicket
                  </Button>
                </Stack>
              </Stack>
            </CardContent>
          </Card>
        </Grid>

        <Grid item xs={12} md={6}>
          <Card>
            <CardContent sx={{ p: 3 }}>
              <Typography variant="h6" sx={{ mb: 2 }}>
                Create New Match
              </Typography>
              <Box component="form" onSubmit={handleCreateMatch}>
                <Stack spacing={2}>
                  <TextField
                    label="Match ID (e.g. finals-2026)"
                    value={newMatch.id}
                    onChange={(e) => setNewMatch({ ...newMatch, id: e.target.value })}
                    required
                    size="small"
                  />
                  <TextField
                    label="Match Title"
                    value={newMatch.title}
                    onChange={(e) => setNewMatch({ ...newMatch, title: e.target.value })}
                    required
                    size="small"
                  />
                  <Stack direction="row" spacing={1.5}>
                    <TextField
                      label="Team A"
                      value={newMatch.team_a}
                      onChange={(e) => setNewMatch({ ...newMatch, team_a: e.target.value })}
                      required
                      fullWidth
                      size="small"
                    />
                    <TextField
                      label="Team B"
                      value={newMatch.team_b}
                      onChange={(e) => setNewMatch({ ...newMatch, team_b: e.target.value })}
                      required
                      fullWidth
                      size="small"
                    />
                  </Stack>
                  <Stack direction="row" spacing={1.5}>
                    <TextField
                      label="Venue"
                      value={newMatch.venue}
                      onChange={(e) => setNewMatch({ ...newMatch, venue: e.target.value })}
                      fullWidth
                      size="small"
                    />
                    <TextField
                      label="Overs"
                      type="number"
                      value={newMatch.overs_limit}
                      onChange={(e) => setNewMatch({ ...newMatch, overs_limit: e.target.value })}
                      inputProps={{ min: 1, max: 50 }}
                      sx={{ width: 120 }}
                      size="small"
                    />
                  </Stack>
                  <Button type="submit" variant="contained">
                    Create Match
                  </Button>
                </Stack>
              </Box>
            </CardContent>
          </Card>
        </Grid>
      </Grid>
    </Container>
  );
}
