import { Box, Card, CardContent, Chip, Stack, Typography } from '@mui/material';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';

export default function BallFeed({ balls = [] }) {
  return (
    <Card>
      <CardContent>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
          <Typography variant="h6">Ball-by-Ball Commentary</Typography>
          <Chip size="small" icon={<AutoAwesomeIcon fontSize="small" />} label="Live AI Feed" color="primary" variant="outlined" />
        </Stack>

        {balls.length === 0 ? (
          <Box sx={{ py: 5, textAlign: 'center', color: 'text.secondary' }}>
            <Typography variant="body2">Waiting for the next delivery...</Typography>
          </Box>
        ) : (
          <Stack spacing={1.5} sx={{ maxHeight: 520, overflowY: 'auto', pr: 0.5 }}>
            {balls.map((ball) => {
              const isWicket = Boolean(ball.is_wicket);
              const isBoundary = Boolean(ball.is_four || ball.is_six);

              return (
                <Box
                  key={ball.seq}
                  className="ball-enter"
                  sx={{
                    p: 1.5,
                    borderRadius: 2,
                    bgcolor: 'rgba(7, 13, 25, 0.65)',
                    border: isWicket
                      ? '1px solid rgba(255, 82, 82, 0.45)'
                      : isBoundary
                        ? '1px solid rgba(0, 230, 118, 0.35)'
                        : '1px solid rgba(148, 163, 184, 0.12)'
                  }}
                >
                  <Stack direction="row" spacing={1.5} alignItems="flex-start">
                    <Box
                      sx={{
                        minWidth: 48,
                        height: 36,
                        px: 1,
                        borderRadius: 1.5,
                        display: 'grid',
                        placeItems: 'center',
                        fontFamily: "'JetBrains Mono', monospace",
                        fontWeight: 700,
                        fontSize: '0.85rem',
                        bgcolor: isWicket
                          ? '#FF5252'
                          : isBoundary
                            ? '#00E676'
                            : 'rgba(148, 163, 184, 0.18)',
                        color: isWicket || isBoundary ? '#04120B' : '#F8FAFC'
                      }}
                    >
                      {ball.event_label}
                    </Box>

                    <Box sx={{ flex: 1 }}>
                      <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
                        <Typography variant="subtitle2" className="tabular-nums">
                          Over {ball.over_display} • {ball.bowler} to {ball.batsman}
                        </Typography>
                        <Typography variant="caption" className="tabular-nums" sx={{ color: 'text.secondary' }}>
                          Inn {ball.innings} • {ball.team_runs}/{ball.team_wickets} ({ball.team_overs}) • #{ball.seq}
                        </Typography>
                      </Stack>

                      <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.6 }}>
                        {ball.ai_commentary
                          ? ball.ai_commentary
                          : `${ball.bowler} to ${ball.batsman}, ${ball.total_runs} run${ball.total_runs === 1 ? '' : 's'}...`}
                      </Typography>
                    </Box>
                  </Stack>
                </Box>
              );
            })}
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}
