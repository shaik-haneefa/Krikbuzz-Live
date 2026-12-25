import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  CircularProgress,
  Container,
  Grid,
  Stack,
  Tab,
  Tabs,
  useMediaQuery,
  useTheme
} from '@mui/material';
import { useParams } from 'react-router-dom';
import api, { getApiErrorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useMatchSocket } from '../hooks/useMatchSocket';
import Scoreboard from '../components/Scoreboard';
import BallFeed from '../components/BallFeed';
import PredictionsPanel from '../components/PredictionsPanel';
import Leaderboard from '../components/Leaderboard';
import FanChat from '../components/FanChat';
import AskMatchPanel from '../components/AskMatchPanel';

export default function MatchCentrePage() {
  const { id = 'demo' } = useParams();
  const { isAuthenticated } = useAuth();
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));

  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [myPredictions, setMyPredictions] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadedMatchId, setLoadedMatchId] = useState(null);
  const [error, setError] = useState('');
  const [mobileTab, setMobileTab] = useState(0);

  const loadLeaderboardAndPredictions = useCallback(async () => {
    try {
      const lbRes = await api.get(`/api/matches/${id}/leaderboard`);
      setLeaderboard(lbRes.data.leaderboard || []);
      if (isAuthenticated) {
        const myRes = await api.get(`/api/matches/${id}/predictions/me`);
        setMyPredictions(myRes.data.predictions || []);
      }
    } catch {
      // Non-fatal background refresh
    }
  }, [id, isAuthenticated]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');

    Promise.all([
      api.get(`/api/matches/${id}`),
      api.get(`/api/matches/${id}/balls?since=0&cycle=current&limit=180`),
      api.get(`/api/matches/${id}/leaderboard`),
      api.get(`/api/matches/${id}/chat?limit=50`),
      isAuthenticated ? api.get(`/api/matches/${id}/predictions/me`) : Promise.resolve({ data: { predictions: [] } })
    ])
      .then(([matchRes, ballsRes, lbRes, chatRes, myPredRes]) => {
        if (!active) return;
        setMatch(matchRes.data.match);
        const initialBalls = (ballsRes.data.balls || []).slice().reverse();
        setBalls(initialBalls);
        setLeaderboard(lbRes.data.leaderboard || []);
        setChatMessages(chatRes.data.messages || []);
        setMyPredictions(myPredRes.data.predictions || []);
        setLoadedMatchId(id);
      })
      .catch((err) => {
        if (active) setError(getApiErrorMessage(err, 'Failed to load match centre.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id, isAuthenticated]);

  const isMatchReady = loadedMatchId === id && !loading && !error;
  const highestLoadedSeq = isMatchReady
    ? balls.length > 0
      ? balls[0].seq
      : match?.last_seq || 0
    : 0;

  const { connectionState } = useMatchSocket(isMatchReady ? id : null, highestLoadedSeq, {
    onBall: (payload) => {
      if (payload.match) {
        setMatch(payload.match);
      }
      if (payload.ball) {
        setBalls((prev) => {
          if (prev.some((b) => b.seq === payload.ball.seq)) return prev;
          return [payload.ball, ...prev].slice(0, 180);
        });
      }
    },
    onCommentary: (payload) => {
      setBalls((prev) =>
        prev.map((b) =>
          b.seq === payload.seq
            ? { ...b, ai_commentary: payload.commentary, commentary_status: payload.status }
            : b
        )
      );
    },
    onChat: (payload) => {
      if (!payload.message) return;
      setChatMessages((prev) => {
        if (prev.some((m) => m.id === payload.message.id)) return prev;
        return [...prev, payload.message].slice(-100);
      });
    },
    onPredictionScored: () => {
      loadLeaderboardAndPredictions();
    },
    onSync: (payload) => {
      if (payload.match) {
        setMatch(payload.match);
      }
    }
  });

  if (loading) {
    return (
      <Container maxWidth="xl" sx={{ py: 8, textAlign: 'center' }}>
        <CircularProgress color="primary" />
      </Container>
    );
  }

  if (error) {
    return (
      <Container maxWidth="md" sx={{ py: 6 }}>
        <Alert severity="error">{error}</Alert>
      </Container>
    );
  }

  const currentCycleBalls = match
    ? balls.filter((b) => b.cycle === match.current_cycle)
    : balls;

  return (
    <Container maxWidth="xl" sx={{ py: { xs: 2, sm: 3 } }}>
      <Stack spacing={2.5}>
        <Scoreboard match={match} recentBalls={currentCycleBalls} connectionState={connectionState} />

        {isMobile ? (
          <Box>
            <Tabs
              value={mobileTab}
              onChange={(_, v) => setMobileTab(v)}
              variant="scrollable"
              scrollButtons="auto"
              sx={{ mb: 2, borderBottom: 1, borderColor: 'divider' }}
            >
              <Tab label="Feed" />
              <Tab label="Predict" />
              <Tab label="Leaderboard" />
              <Tab label="Fan Chat" />
              <Tab label="Ask AI" />
            </Tabs>

            {mobileTab === 0 && <BallFeed balls={currentCycleBalls} />}
            {mobileTab === 1 && (
              <PredictionsPanel
                match={match}
                recentBalls={currentCycleBalls}
                myPredictions={myPredictions}
                onSubmitted={loadLeaderboardAndPredictions}
              />
            )}
            {mobileTab === 2 && <Leaderboard entries={leaderboard} />}
            {mobileTab === 3 && (
              <FanChat
                matchId={id}
                messages={chatMessages}
                onMessagePosted={(msg) =>
                  setChatMessages((prev) =>
                    prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
                  )
                }
              />
            )}
            {mobileTab === 4 && <AskMatchPanel matchId={id} />}
          </Box>
        ) : (
          <Grid container spacing={2.5}>
            <Grid item md={5} lg={5}>
              <Stack spacing={2.5}>
                <BallFeed balls={currentCycleBalls} />
                <AskMatchPanel matchId={id} />
              </Stack>
            </Grid>

            <Grid item md={4} lg={4}>
              <Stack spacing={2.5}>
                <PredictionsPanel
                  match={match}
                  recentBalls={currentCycleBalls}
                  myPredictions={myPredictions}
                  onSubmitted={loadLeaderboardAndPredictions}
                />
                <Leaderboard entries={leaderboard} />
              </Stack>
            </Grid>

            <Grid item md={3} lg={3}>
              <FanChat
                matchId={id}
                messages={chatMessages}
                onMessagePosted={(msg) =>
                  setChatMessages((prev) =>
                    prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
                  )
                }
              />
            </Grid>
          </Grid>
        )}
      </Stack>
    </Container>
  );
}
