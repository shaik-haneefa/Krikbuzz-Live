import { Box, Card, CardContent, Chip, Divider, Grid, Stack, Typography } from '@mui/material';
import WifiIcon from '@mui/icons-material/Wifi';
import SyncIcon from '@mui/icons-material/Sync';

export default function Scoreboard({ match, recentBalls = [], connectionState = 'connected' }) {
  if (!match) return null;

  const isLive = match.status === 'live';
  const latestSixBalls = recentBalls.slice(0, 8).reverse();

  return (
    <Card
      aria-live="polite"
      aria-label="Live Match Scoreboard"
      sx={{
        background:
          'linear-gradient(135deg, rgba(16, 29, 54, 0.98) 0%, rgba(10, 18, 34, 0.98) 65%, rgba(0, 230, 118, 0.08) 100%)',
        border: '1px solid rgba(0, 230, 118, 0.25)'
      }}
    >
      <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          justifyContent="space-between"
          alignItems={{ xs: 'flex-start', sm: 'center' }}
          spacing={1}
          sx={{ mb: 2 }}
        >
          <Box>
            <Typography variant="overline" sx={{ color: 'primary.main', letterSpacing: 1.2 }}>
              {match.format} • {match.venue}
            </Typography>
            <Typography variant="h5" sx={{ fontSize: { xs: '1.15rem', sm: '1.45rem' } }}>
              {match.team_a} vs {match.team_b}
            </Typography>
          </Box>

          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
            <Chip
              size="small"
              icon={isLive ? <span className="live-dot" style={{ marginLeft: 8 }} /> : undefined}
              label={match.status.toUpperCase()}
              color={isLive ? 'primary' : 'default'}
              variant={isLive ? 'outlined' : 'filled'}
            />
            <Chip
              size="small"
              icon={connectionState === 'connected' ? <WifiIcon fontSize="small" /> : <SyncIcon fontSize="small" />}
              label={
                connectionState === 'connected'
                  ? 'WS Live'
                  : connectionState === 'reconnecting'
                    ? 'Reconnecting...'
                    : 'Connecting...'
              }
              color={connectionState === 'connected' ? 'success' : 'warning'}
              variant="outlined"
            />
          </Stack>
        </Stack>

        <Grid container spacing={2} alignItems="center">
          <Grid item xs={12} md={7}>
            <Box
              sx={{
                p: 2,
                borderRadius: 2.5,
                bgcolor: 'rgba(7, 13, 25, 0.65)',
                border: '1px solid rgba(148, 163, 184, 0.14)'
              }}
            >
              <Stack direction="row" justifyContent="space-between" alignItems="baseline" flexWrap="wrap" gap={1}>
                <Box>
                  <Typography variant="subtitle2" sx={{ color: 'text.secondary' }}>
                    Innings {match.current_innings} • Batting: {match.batting_team}
                  </Typography>
                  <Typography
                    variant="h2"
                    className="tabular-nums"
                    sx={{
                      fontSize: { xs: '2.2rem', sm: '3rem' },
                      color: '#FFFFFF',
                      lineHeight: 1.05,
                      mt: 0.5
                    }}
                  >
                    {match.score}/{match.wickets}
                    <Box
                      component="span"
                      sx={{ fontSize: { xs: '1.1rem', sm: '1.4rem' }, color: 'primary.main', ml: 1.5 }}
                    >
                      ({match.overs} ov)
                    </Box>
                  </Typography>
                </Box>

                <Box sx={{ textAlign: { xs: 'left', sm: 'right' } }}>
                  <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
                    RUN RATE
                  </Typography>
                  <Typography variant="h5" className="tabular-nums" sx={{ color: 'secondary.main' }}>
                    {Number(match.run_rate).toFixed(2)}
                  </Typography>
                </Box>
              </Stack>

              <Stack direction="row" spacing={2} sx={{ mt: 1.5 }} flexWrap="wrap" useFlexGap>
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                  Current Over: <strong style={{ color: '#F8FAFC' }}>{match.current_over}</strong>
                </Typography>
                {match.target && (
                  <Typography variant="body2" sx={{ color: 'warning.main', fontWeight: 600 }}>
                    Target: {match.target} (Need {Math.max(0, match.target - match.score)} runs)
                  </Typography>
                )}
                {match.result_text && (
                  <Typography variant="body2" sx={{ color: 'primary.main', fontWeight: 700 }}>
                    {match.result_text}
                  </Typography>
                )}
              </Stack>
            </Box>
          </Grid>

          <Grid item xs={12} md={5}>
            <Stack spacing={1.2}>
              <Box
                sx={{
                  p: 1.5,
                  borderRadius: 2,
                  bgcolor: 'rgba(15, 23, 42, 0.7)',
                  border: '1px solid rgba(148, 163, 184, 0.12)'
                }}
              >
                <Stack direction="row" justifyContent="space-between" sx={{ mb: 0.5 }}>
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {match.innings1.team} (1st)
                  </Typography>
                  <Typography variant="body2" className="tabular-nums" fontWeight={700}>
                    {match.innings1.runs}/{match.innings1.wickets} ({match.innings1.overs})
                  </Typography>
                </Stack>
                <Stack direction="row" justifyContent="space-between">
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {match.innings2.team} (2nd)
                  </Typography>
                  <Typography variant="body2" className="tabular-nums" fontWeight={700}>
                    {match.innings2.runs}/{match.innings2.wickets} ({match.innings2.overs})
                  </Typography>
                </Stack>
              </Box>

              <Box
                sx={{
                  p: 1.5,
                  borderRadius: 2,
                  bgcolor: 'rgba(15, 23, 42, 0.7)',
                  border: '1px solid rgba(148, 163, 184, 0.12)'
                }}
              >
                <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 0.5 }}>
                  ON FIELD
                </Typography>
                <Typography variant="body2">
                  Batters: <strong>{match.striker}*</strong> &amp; {match.non_striker}
                </Typography>
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                  Bowler: <strong style={{ color: '#E2E8F0' }}>{match.current_bowler}</strong>
                </Typography>
              </Box>
            </Stack>
          </Grid>
        </Grid>

        {latestSixBalls.length > 0 && (
          <>
            <Divider sx={{ my: 2 }} />
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
              <Typography variant="caption" sx={{ color: 'text.secondary', mr: 1 }}>
                RECENT BALLS:
              </Typography>
              {latestSixBalls.map((b) => {
                const isBoundary = b.is_four || b.is_six;
                const isWicket = Boolean(b.is_wicket);
                return (
                  <Chip
                    key={b.seq}
                    size="small"
                    label={b.event_label}
                    sx={{
                      fontFamily: "'JetBrains Mono', monospace",
                      fontWeight: 700,
                      bgcolor: isWicket
                        ? 'rgba(255, 82, 82, 0.22)'
                        : isBoundary
                          ? 'rgba(0, 230, 118, 0.2)'
                          : 'rgba(148, 163, 184, 0.14)',
                      color: isWicket ? '#FF8A80' : isBoundary ? '#00E676' : '#E2E8F0',
                      border: isWicket
                        ? '1px solid rgba(255, 82, 82, 0.5)'
                        : isBoundary
                          ? '1px solid rgba(0, 230, 118, 0.5)'
                          : '1px solid rgba(148, 163, 184, 0.2)'
                    }}
                  />
                );
              })}
            </Stack>
          </>
        )}
      </CardContent>
    </Card>
  );
}
