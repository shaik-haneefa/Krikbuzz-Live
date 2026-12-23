import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Container,
  Grid,
  Skeleton,
  Stack,
  Typography
} from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import { Link as RouterLink } from 'react-router-dom';
import api, { getApiErrorMessage } from '../api/client';

export default function MatchesDashboard() {
  const [matches, setMatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchMatches = async () => {
    setError('');
    setLoading(true);
    try {
      const res = await api.get('/api/matches');
      setMatches(res.data.matches || []);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load matches.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMatches();
  }, []);

  return (
    <Container maxWidth="lg" sx={{ py: 4 }}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 3 }}>
        <Box>
          <Typography variant="h4">Live &amp; Active Matches</Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            Select a match to open the real-time WebSocket match centre.
          </Typography>
        </Box>
        <Button startIcon={<RefreshIcon />} variant="outlined" size="small" onClick={fetchMatches}>
          Refresh
        </Button>
      </Stack>

      {error && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {error}
        </Alert>
      )}

      {loading ? (
        <Grid container spacing={2.5}>
          {[1, 2].map((i) => (
            <Grid item xs={12} md={6} key={i}>
              <Skeleton variant="rectangular" height={190} sx={{ borderRadius: 3 }} />
            </Grid>
          ))}
        </Grid>
      ) : matches.length === 0 ? (
        <Alert severity="info">No matches available right now.</Alert>
      ) : (
        <Grid container spacing={2.5}>
          {matches.map((m) => (
            <Grid item xs={12} md={6} key={m.id}>
              <Card>
                <CardContent sx={{ p: 3 }}>
                  <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
                    <Typography variant="caption" sx={{ color: 'primary.main', fontWeight: 700 }}>
                      {m.format} • {m.venue}
                    </Typography>
                    <Chip
                      size="small"
                      label={m.status.toUpperCase()}
                      color={m.status === 'live' ? 'primary' : 'default'}
                      variant="outlined"
                    />
                  </Stack>

                  <Typography variant="h6" sx={{ mb: 1.5 }}>
                    {m.title}
                  </Typography>

                  <Stack
                    direction="row"
                    justifyContent="space-between"
                    alignItems="center"
                    sx={{ p: 1.5, borderRadius: 2, bgcolor: 'rgba(7, 13, 25, 0.65)', mb: 2 }}
                  >
                    <Box>
                      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                        {m.batting_team} (Innings {m.current_innings})
                      </Typography>
                      <Typography variant="h4" className="tabular-nums">
                        {m.score}/{m.wickets}{' '}
                        <Box component="span" sx={{ fontSize: '1rem', color: 'primary.main' }}>
                          ({m.overs} ov)
                        </Box>
                      </Typography>
                    </Box>
                    <Box sx={{ textAlign: 'right' }}>
                      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                        CRR
                      </Typography>
                      <Typography variant="h6" className="tabular-nums" color="secondary.main">
                        {Number(m.run_rate).toFixed(2)}
                      </Typography>
                    </Box>
                  </Stack>

                  <Button component={RouterLink} to={`/matches/${m.id}`} variant="contained" fullWidth>
                    Open Match Centre
                  </Button>
                </CardContent>
              </Card>
            </Grid>
          ))}
        </Grid>
      )}
    </Container>
  );
}
