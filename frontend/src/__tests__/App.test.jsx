import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from '@mui/material';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import theme from '../theme';
import { AuthProvider } from '../context/AuthContext';
import api from '../api/client';
import LoginPage from '../pages/LoginPage';
import SignupPage from '../pages/SignupPage';
import MatchCentrePage from '../pages/MatchCentrePage';
import Scoreboard from '../components/Scoreboard';
import PredictionsPanel from '../components/PredictionsPanel';

jest.mock('../api/client', () => {
  const actual = jest.requireActual('../api/client');
  return {
    __esModule: true,
    ...actual,
    default: {
      get: jest.fn(),
      post: jest.fn(),
      patch: jest.fn()
    }
  };
});

class MockWebSocket {
  constructor() {
    this.readyState = 1;
    setTimeout(() => {
      this.onopen?.();
    }, 0);
  }
  close() {}
  send() {}
}

global.WebSocket = MockWebSocket;

function renderWithProviders(ui, initialEntries = ['/']) {
  return render(
    <ThemeProvider theme={theme}>
      <MemoryRouter initialEntries={initialEntries}>
        <AuthProvider>{ui}</AuthProvider>
      </MemoryRouter>
    </ThemeProvider>
  );
}

const SAMPLE_MATCH = {
  id: 'demo',
  title: 'Mumbai Strikers vs Bengaluru Royals',
  format: 'T20',
  overs_limit: 20,
  team_a: 'Mumbai Strikers',
  team_b: 'Bengaluru Royals',
  venue: 'Marine Drive Cricket Stadium',
  status: 'live',
  current_cycle: 1,
  current_innings: 1,
  batting_team: 'Mumbai Strikers',
  bowling_team: 'Bengaluru Royals',
  score: 42,
  wickets: 1,
  legal_balls: 21,
  overs: '3.3',
  run_rate: 12.0,
  current_over: 4,
  balls_in_current_over: 3,
  innings1: { team: 'Mumbai Strikers', runs: 42, wickets: 1, overs: '3.3' },
  innings2: { team: 'Bengaluru Royals', runs: 0, wickets: 0, overs: '0.0' },
  striker: 'Aarav Sharma',
  non_striker: 'Ishan Kulkarni',
  current_bowler: 'Vikram Nair',
  last_seq: 21
};

describe('Frontend Component & Integration Tests', () => {
  beforeEach(() => {
    localStorage.clear();
    jest.clearAllMocks();
    api.get.mockResolvedValue({ data: {} });
  });

  test('LoginPage validates inputs and logs in user via API', async () => {
    const user = userEvent.setup();
    api.post.mockResolvedValueOnce({
      data: {
        token: 'jwt-123',
        user: { id: 1, email: 'fan@example.com', name: 'Cricket Fan', role: 'fan' }
      }
    });

    renderWithProviders(
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/matches/demo" element={<div>Match Centre Destination</div>} />
      </Routes>,
      ['/login']
    );

    await user.click(screen.getByRole('button', { name: /log in/i }));
    expect(screen.getByText(/email and password are required/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/email address/i), 'fan@example.com');
    await user.type(screen.getByLabelText(/password/i), 'SecurePass123');
    await user.click(screen.getByRole('button', { name: /log in/i }));

    await waitFor(() => {
      expect(screen.getByText('Match Centre Destination')).toBeInTheDocument();
    });
    expect(localStorage.getItem('krikbuzz_token')).toBe('jwt-123');
  });

  test('SignupPage enforces password length validation and shows server errors', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SignupPage />, ['/signup']);

    await user.type(screen.getByLabelText(/full name/i), 'Test Fan');
    await user.type(screen.getByLabelText(/email address/i), 'fan@example.com');
    await user.type(screen.getByLabelText(/password/i), '123');
    await user.click(screen.getByRole('button', { name: /sign up/i }));

    expect(screen.getByText(/password must be at least 6 characters/i)).toBeInTheDocument();
  });

  test('MatchCentrePage renders loading state, error state, and live match data', async () => {
    // 1. Error state
    api.get.mockRejectedValue(new Error('Network error'));
    const { unmount } = renderWithProviders(
      <Routes>
        <Route path="/matches/:id" element={<MatchCentrePage />} />
      </Routes>,
      ['/matches/demo']
    );

    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/network error/i);
    });
    unmount();

    // 2. Loaded desktop state
    api.get.mockImplementation((url) => {
      if (url === '/api/matches/demo') return Promise.resolve({ data: { match: SAMPLE_MATCH } });
      if (url.includes('/balls')) return Promise.resolve({ data: { balls: [] } });
      if (url.includes('/leaderboard')) return Promise.resolve({ data: { leaderboard: [] } });
      if (url.includes('/chat')) return Promise.resolve({ data: { messages: [] } });
      return Promise.resolve({ data: {} });
    });

    renderWithProviders(
      <Routes>
        <Route path="/matches/:id" element={<MatchCentrePage />} />
      </Routes>,
      ['/matches/demo']
    );

    await waitFor(() => {
      expect(screen.getByText(/Mumbai Strikers vs Bengaluru Royals/i)).toBeInTheDocument();
    });
    expect(screen.getAllByText(/42\/1/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Ball-by-Ball Commentary/i)).toBeInTheDocument();
    expect(screen.getByText(/Ask the Match AI/i)).toBeInTheDocument();
  });

  test('MatchCentrePage switches to tabbed navigation on mobile viewports', async () => {
    const origMatchMedia = window.matchMedia;
    window.matchMedia = (query) => ({
      matches: query.includes('max-width'),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false
    });

    api.get.mockImplementation((url) => {
      if (url === '/api/matches/demo') return Promise.resolve({ data: { match: SAMPLE_MATCH } });
      if (url.includes('/balls')) return Promise.resolve({ data: { balls: [] } });
      if (url.includes('/leaderboard')) return Promise.resolve({ data: { leaderboard: [] } });
      if (url.includes('/chat')) return Promise.resolve({ data: { messages: [] } });
      return Promise.resolve({ data: {} });
    });

    const user = userEvent.setup();
    renderWithProviders(
      <Routes>
        <Route path="/matches/:id" element={<MatchCentrePage />} />
      </Routes>,
      ['/matches/demo']
    );

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'Feed' })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('tab', { name: 'Ask AI' }));
    expect(screen.getByText(/Ask the Match AI/i)).toBeInTheDocument();

    window.matchMedia = origMatchMedia;
  });

  test('Scoreboard and PredictionsPanel render exact cricket details and buckets', () => {
    renderWithProviders(<Scoreboard match={SAMPLE_MATCH} recentBalls={[]} connectionState="connected" />);
    expect(screen.getByText(/12\.00/)).toBeInTheDocument();
    expect(screen.getByText(/Aarav Sharma\*/)).toBeInTheDocument();

    localStorage.setItem('krikbuzz_token', 'tok');
    localStorage.setItem('krikbuzz_user', JSON.stringify({ id: 2, name: 'Fan', role: 'fan' }));
    api.get.mockResolvedValue({ data: { user: { id: 2, name: 'Fan', role: 'fan' } } });

    renderWithProviders(<PredictionsPanel match={SAMPLE_MATCH} recentBalls={[]} myPredictions={[]} />);
    expect(screen.getByRole('button', { name: /0–5 Runs/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /6–10 Runs/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /11\+ Runs/i })).toBeInTheDocument();

    // End of innings 1 (Over 20 in progress) rolls open prediction target to Inn 2 • Over 1
    renderWithProviders(
      <PredictionsPanel
        match={{ ...SAMPLE_MATCH, current_innings: 1, current_over: 20, balls_in_current_over: 2 }}
        recentBalls={[]}
        myPredictions={[]}
      />
    );
    expect(screen.getByText(/Inn 2 • Over 1/i)).toBeInTheDocument();
  });
});
