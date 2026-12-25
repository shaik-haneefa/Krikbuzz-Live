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

const openedWsUrls = [];

class MockWebSocket {
  constructor(url) {
    this.url = url;
    openedWsUrls.push(url);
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
    openedWsUrls.length = 0;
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

  test('SignupPage enforces 8-char, complexity, and 72-byte UTF-8 password validation', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SignupPage />, ['/signup']);

    await user.type(screen.getByLabelText(/full name/i), 'Test Fan');
    await user.type(screen.getByLabelText(/email address/i), 'fan@example.com');
    await user.type(screen.getByLabelText(/password/i), 'Pass12');
    await user.click(screen.getByRole('button', { name: /sign up/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/at least 8 characters/i);

    const pwInput = screen.getByLabelText(/password/i);
    await user.clear(pwInput);
    await user.type(pwInput, 'lowercase123');
    await user.click(screen.getByRole('button', { name: /sign up/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/uppercase, lowercase, and a number/i);

    await user.clear(pwInput);
    await user.type(pwInput, 'Aa1' + '😀'.repeat(18));
    await user.click(screen.getByRole('button', { name: /sign up/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/72 UTF-8 bytes/i);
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
        myPredictions={[
          { id: 1, innings: 1, over_number: 1, bucket: '6-10', points_awarded: 10, actual_runs: 8, actual_bucket: '6-10' },
          { id: 2, innings: 1, over_number: 2, bucket: '11+', points_awarded: 0, actual_runs: null, actual_bucket: null }
        ]}
      />
    );
    expect(screen.getByText(/Inn 2 • Over 1/i)).toBeInTheDocument();
    expect(screen.getByText(/\+10 pts \(8r\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Void – 0 points/i)).toBeInTheDocument();
  });

  test('MatchCentrePage loads current cycle balls and resets WebSocket lastSeqRef when switching from high-seq to low-seq match', async () => {
    const { Link } = require('react-router-dom');
    const user = userEvent.setup();
    const requestedBallUrls = [];

    api.get.mockImplementation((url) => {
      if (url === '/api/matches/high-match') {
        return Promise.resolve({
          data: { match: { ...SAMPLE_MATCH, id: 'high-match', last_seq: 500, current_cycle: 3 } }
        });
      }
      if (url === '/api/matches/low-match') {
        return Promise.resolve({
          data: { match: { ...SAMPLE_MATCH, id: 'low-match', last_seq: 12, current_cycle: 1 } }
        });
      }
      if (url.includes('/balls')) {
        requestedBallUrls.push(url);
        if (url.includes('high-match')) {
          return Promise.resolve({ data: { balls: [{ seq: 500, cycle: 3, event_label: '4', over_display: '1.1', bowler: 'B', batsman: 'A', team_runs: 4, team_wickets: 0, team_overs: '0.1', innings: 1, total_runs: 4 }] } });
        }
        return Promise.resolve({ data: { balls: [{ seq: 12, cycle: 1, event_label: '1', over_display: '2.0', bowler: 'B', batsman: 'A', team_runs: 12, team_wickets: 0, team_overs: '2.0', innings: 1, total_runs: 1 }] } });
      }
      if (url.includes('/leaderboard')) return Promise.resolve({ data: { leaderboard: [] } });
      if (url.includes('/chat')) return Promise.resolve({ data: { messages: [] } });
      return Promise.resolve({ data: {} });
    });

    renderWithProviders(
      <Routes>
        <Route
          path="/matches/:id"
          element={
            <>
              <Link to="/matches/low-match">Switch Low</Link>
              <MatchCentrePage />
            </>
          }
        />
      </Routes>,
      ['/matches/high-match']
    );

    await waitFor(() => {
      expect(openedWsUrls.some((u) => u.includes('matchId=high-match&since=500'))).toBe(true);
    });
    expect(requestedBallUrls[0]).toContain('cycle=current');

    await user.click(screen.getByRole('link', { name: 'Switch Low' }));

    await waitFor(() => {
      expect(openedWsUrls.some((u) => u.includes('matchId=low-match&since=12'))).toBe(true);
    });
    expect(openedWsUrls.some((u) => u.includes('matchId=low-match&since=500'))).toBe(false);
  });

  test('API client uses relative Vite proxy locally and configured Render backend URLs in production', () => {
    jest.isolateModules(() => {
      jest.dontMock('../api/client');
      jest.doMock('../api/env', () => ({
        getEnv: () => ({ VITE_API_URL: '', VITE_WS_URL: '' })
      }));
      const localClient = require('../api/client');
      expect(localClient.default.defaults.baseURL).toBe('');
      expect(localClient.default.defaults.timeout).toBe(45000);
      expect(localClient.buildWsUrl('demo', 5)).toBe('ws://localhost/ws?matchId=demo&since=5');
    });

    jest.isolateModules(() => {
      jest.dontMock('../api/client');
      jest.doMock('../api/env', () => ({
        getEnv: () => ({
          VITE_API_URL: 'https://krikbuzz-live-0wxr.onrender.com/',
          VITE_WS_URL: 'wss://krikbuzz-live-0wxr.onrender.com/'
        })
      }));
      const prodClient = require('../api/client');
      expect(prodClient.default.defaults.baseURL).toBe('https://krikbuzz-live-0wxr.onrender.com');
      expect(prodClient.buildWsUrl('demo', 5)).toBe('wss://krikbuzz-live-0wxr.onrender.com/ws?matchId=demo&since=5');
    });

    jest.isolateModules(() => {
      jest.dontMock('../api/client');
      jest.doMock('../api/env', () => ({
        getEnv: () => ({
          VITE_API_URL: 'https://krikbuzz-live-0wxr.onrender.com',
          VITE_WS_URL: ''
        })
      }));
      const derivedWsClient = require('../api/client');
      expect(derivedWsClient.buildWsUrl('demo', 7)).toBe('wss://krikbuzz-live-0wxr.onrender.com/ws?matchId=demo&since=7');
    });
  });
});
