import { createTheme } from '@mui/material/styles';

const theme = createTheme({
  palette: {
    mode: 'dark',
    primary: {
      main: '#00E676',
      dark: '#00C853',
      contrastText: '#04120B'
    },
    secondary: {
      main: '#38BDF8',
      contrastText: '#06131F'
    },
    error: {
      main: '#FF5252'
    },
    warning: {
      main: '#FFB300'
    },
    background: {
      default: '#070D19',
      paper: '#0E172A'
    },
    text: {
      primary: '#F8FAFC',
      secondary: '#94A3B8'
    },
    divider: 'rgba(148, 163, 184, 0.14)'
  },
  shape: {
    borderRadius: 12
  },
  typography: {
    fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    h1: { fontFamily: "'Space Grotesk', 'Inter', sans-serif", fontWeight: 700 },
    h2: { fontFamily: "'Space Grotesk', 'Inter', sans-serif", fontWeight: 700 },
    h3: { fontFamily: "'Space Grotesk', 'Inter', sans-serif", fontWeight: 700 },
    h4: { fontFamily: "'Space Grotesk', 'Inter', sans-serif", fontWeight: 700 },
    h5: { fontFamily: "'Space Grotesk', 'Inter', sans-serif", fontWeight: 700 },
    h6: { fontFamily: "'Space Grotesk', 'Inter', sans-serif", fontWeight: 600 }
  },
  components: {
    MuiCard: {
      styleOverrides: {
        root: {
          backgroundImage: 'none',
          backgroundColor: 'rgba(14, 23, 42, 0.92)',
          border: '1px solid rgba(148, 163, 184, 0.14)',
          boxShadow: '0 10px 30px rgba(2, 6, 23, 0.35)'
        }
      }
    },
    MuiButton: {
      styleOverrides: {
        root: {
          textTransform: 'none',
          fontWeight: 600,
          borderRadius: 10
        }
      }
    }
  }
});

export default theme;
