import {
  Box,
  Card,
  CardContent,
  Chip,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography
} from '@mui/material';
import LeaderboardIcon from '@mui/icons-material/Leaderboard';

export default function Leaderboard({ entries = [] }) {
  return (
    <Card>
      <CardContent>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
          <Typography variant="h6">Prediction Leaderboard</Typography>
          <LeaderboardIcon color="primary" fontSize="small" />
        </Stack>

        {entries.length === 0 ? (
          <Box sx={{ py: 4, textAlign: 'center', color: 'text.secondary' }}>
            <Typography variant="body2">No predictions scored yet. Be the first on the board!</Typography>
          </Box>
        ) : (
          <Table size="small" aria-label="Match prediction leaderboard">
            <TableHead>
              <TableRow>
                <TableCell>#</TableCell>
                <TableCell>Fan</TableCell>
                <TableCell align="right">Exact</TableCell>
                <TableCell align="right">Pts</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {entries.map((row) => (
                <TableRow key={row.user_id}>
                  <TableCell>
                    <Chip
                      size="small"
                      label={row.rank}
                      color={row.rank === 1 ? 'primary' : 'default'}
                      variant={row.rank === 1 ? 'filled' : 'outlined'}
                    />
                  </TableCell>
                  <TableCell>{row.name}</TableCell>
                  <TableCell align="right" className="tabular-nums">
                    {row.exact_hits}
                  </TableCell>
                  <TableCell align="right" className="tabular-nums" sx={{ fontWeight: 700, color: 'primary.main' }}>
                    {row.total_points}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
