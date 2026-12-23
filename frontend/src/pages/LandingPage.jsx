import { useEffect, useState } from 'react';
import {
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
import BoltIcon from '@mui/icons-material/Bolt';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import EmojiEventsIcon from '@mui/icons-material/EmojiEvents';
import ForumIcon from '@mui/icons-material/Forum';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import { Link as RouterLink } from 'react-router-dom';
import api from '../api/client';

const FEATURES = [
  {
    icon: <BoltIcon color="primary" />,
    title: 'Sub-Second WebSocket Feed',
    description: 'Every ball is persisted in SQLite and pushed in under a second with monotonic sequence replay.'
  },
  {
    icon: <EmojiEventsIcon color="primary" />,
    title: 'Over Predictions & Leaderboard',
    description: 'Predict 0-5, 6-10, or 11+ runs before each over begins. Automatic locking and 10/3/0 scoring.'
  },
  {
    icon: <AutoAwesomeIcon color="secondary" />,
    title: 'Grounded Gemini AI',
    description: 'Async ball-by-ball commentary and Ask the Match powered strictly by authoritative match stats.'
  },
  {
    icon: <ForumIcon color="secondary" />,
    title: 'AI-Moderated Fan Chat',
    description: 'Real-time stadium chat protected by a 5 msg / 10s rate limit and Gemini toxicity filtering.'
  }
];

export default function LandingPage() {
  const [demoMatch, setDemoMatch] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    api
      .get('/api/matches/demo')
      .then((res) => {
        if (active) setDemoMatch(res.data.match);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <Container maxWidth="lg" sx={{ py: { xs: 4, md: 7 } }}>
      <Grid container spacing={4} alignItems="center">
        <Grid item xs={12} md={7}>
          <Chip
            size="small"
            icon={<span className="live-dot" style={{ marginLeft: 8 }} />}
            label="ALWAYS-LIVE DEMO MATCH STREAMING"
            color="primary"
            variant="outlined"
            sx={{ mb: 2 }}
          />
          <Typography
            variant="h1"
            sx={{
              fontSize: { xs: '2.2rem', sm: '3rem', md: '3.4rem' },
              lineHeight: 1.08,
              letterSpacing: '-0.03em',
              mb: 2
            }}
          >
            Every Ball.{' '}
            <Box component="span" sx={{ color: 'primary.main' }}>
              Sub-Second.
            </Box>{' '}
            Never Miss a Moment.
          </Typography>
          <Typography variant="body1" sx={{ color: 'text.secondary', fontSize: '1.08rem', mb: 3.5, maxWidth: 560 }}>
            Krikbuzz Live is a real-time cricket match centre engineered for mobile fans — combining sequence-safe WebSocket replay, live over predictions, moderated fan chat, and grounded Gemini AI insights.
          </Typography>

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <Button
              component={RouterLink}
              to="/matches/demo"
              variant="contained"
              size="large"
              endIcon={<ArrowForwardIcon />}
            >
              Open Live Demo Match
            </Button>
            <Button component={RouterLink} to="/matches" variant="outlined" size="large">
              Browse Matches
            </Button>
          </Stack>
        </Grid>

        <Grid item xs={12} md={5}>
          <Card
            sx={{
              border: '1px solid rgba(0, 230, 118, 0.3)',
              background: 'linear-gradient(155deg, rgba(19, 32, 58, 0.95), rgba(7, 13, 25, 0.98))'
            }}
          >
            <CardContent sx={{ p: 3 }}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
                <Typography variant="overline" sx={{ color: 'primary.main' }}>
                  FEATURED LIVE MATCH
                </Typography>
                <Chip size="small" label="DEMO" color="primary" />
              </Stack>

              {loading ? (
                <Stack spacing={1.5}>
                  <Skeleton variant="text" height={32} />
                  <Skeleton variant="rectangular" height={68} sx={{ borderRadius: 2 }} />
                </Stack>
              ) : demoMatch ? (
                <>
                  <Typography variant="h6" sx={{ mb: 0.5 }}>
                    {demoMatch.team_a} vs {demoMatch.team_b}
                  </Typography>
                  <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 2 }}>
                    {demoMatch.venue} • Innings {demoMatch.current_innings}
                  </Typography>
                  <Box
                    sx={{
                      p: 2,
                      borderRadius: 2,
                      bgcolor: 'rgba(7, 13, 25, 0.72)',
                      mb: 2
                    }}
                  >
                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                      {demoMatch.batting_team}
                    </Typography>
                    <Typography variant="h3" className="tabular-nums" sx={{ color: 'primary.main' }}>
                      {demoMatch.score}/{demoMatch.wickets}{' '}
                      <Box component="span" sx={{ fontSize: '1.1rem', color: 'text.primary' }}>
                        ({demoMatch.overs} ov)
                      </Box>
                    </Typography>
                    <Typography variant="caption" sx={{ color: 'secondary.main' }}>
                      Run Rate: {Number(demoMatch.run_rate).toFixed(2)}
                    </Typography>
                  </Box>
                  <Button component={RouterLink} to="/matches/demo" variant="outlined" fullWidth>
                    Enter Match Centre
                  </Button>
                </>
              ) : (
                <Typography variant="body2" color="text.secondary">
                  Live demo match ready inside the Match Centre.
                </Typography>
              )}
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      <Grid container spacing={2.5} sx={{ mt: { xs: 4, md: 7 } }}>
        {FEATURES.map((f) => (
          <Grid item xs={12} sm={6} md={3} key={f.title}>
            <Card sx={{ height: '100%' }}>
              <CardContent>
                <Box sx={{ mb: 1.5 }}>{f.icon}</Box>
                <Typography variant="h6" sx={{ fontSize: '1rem', mb: 0.75 }}>
                  {f.title}
                </Typography>
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                  {f.description}
                </Typography>
              </CardContent>
            </Card>
          </Grid>
        ))}
      </Grid>
    </Container>
  );
}
