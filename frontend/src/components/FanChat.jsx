import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  IconButton,
  Stack,
  TextField,
  Typography
} from '@mui/material';
import SendIcon from '@mui/icons-material/Send';
import ShieldIcon from '@mui/icons-material/Shield';
import { Link as RouterLink } from 'react-router-dom';
import api, { getApiErrorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';

export default function FanChat({ matchId, messages = [], onMessagePosted }) {
  const { isAuthenticated } = useAuth();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const clean = text.trim();
    if (!clean) return;
    setError('');
    setSending(true);
    try {
      const res = await api.post(`/api/matches/${matchId}/chat`, { text: clean });
      setText('');
      onMessagePosted?.(res.data.message);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to send message.'));
    } finally {
      setSending(false);
    }
  };

  return (
    <Card>
      <CardContent>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
          <Typography variant="h6">Live Fan Chat</Typography>
          <Chip size="small" icon={<ShieldIcon fontSize="small" />} label="AI Moderated" variant="outlined" />
        </Stack>

        <Box
          sx={{
            height: 260,
            overflowY: 'auto',
            p: 1.5,
            mb: 1.5,
            borderRadius: 2,
            bgcolor: 'rgba(7, 13, 25, 0.7)',
            border: '1px solid rgba(148, 163, 184, 0.12)'
          }}
        >
          {messages.length === 0 ? (
            <Typography variant="body2" sx={{ color: 'text.secondary', textAlign: 'center', mt: 10 }}>
              No messages yet. Start the stadium roar!
            </Typography>
          ) : (
            <Stack spacing={1}>
              {messages.map((m) => (
                <Box key={m.id}>
                  <Typography variant="caption" sx={{ color: 'primary.main', fontWeight: 600 }}>
                    {m.user_name}
                  </Typography>
                  <Typography variant="body2" sx={{ color: 'text.primary', wordBreak: 'break-word' }}>
                    {m.text}
                  </Typography>
                </Box>
              ))}
              <div ref={endRef} />
            </Stack>
          )}
        </Box>

        {error && (
          <Alert severity="error" sx={{ mb: 1.5 }} onClose={() => setError('')}>
            {error}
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
            Log in to join the fan chat (max 5 msgs / 10s).
          </Alert>
        ) : (
          <Box component="form" onSubmit={handleSubmit} sx={{ display: 'flex', gap: 1 }}>
            <TextField
              size="small"
              fullWidth
              placeholder="Cheer for your team..."
              value={text}
              onChange={(e) => setText(e.target.value)}
              inputProps={{ maxLength: 500, 'aria-label': 'Chat message' }}
              disabled={sending}
            />
            <IconButton
              type="submit"
              color="primary"
              disabled={sending || !text.trim()}
              aria-label="Send chat message"
              sx={{ bgcolor: 'rgba(0, 230, 118, 0.14)' }}
            >
              <SendIcon />
            </IconButton>
          </Box>
        )}
      </CardContent>
    </Card>
  );
}
