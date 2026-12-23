import { useState } from 'react';
import {
  AppBar,
  Box,
  Button,
  Chip,
  Container,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemText,
  Toolbar,
  Typography
} from '@mui/material';
import MenuIcon from '@mui/icons-material/Menu';
import SportsCricketIcon from '@mui/icons-material/SportsCricket';
import AdminPanelSettingsIcon from '@mui/icons-material/AdminPanelSettings';
import LogoutIcon from '@mui/icons-material/Logout';
import { Link as RouterLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function Navbar() {
  const { user, isAuthenticated, isAdmin, logout } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const navItems = [
    { label: 'Home', to: '/' },
    { label: 'Matches', to: '/matches' },
    { label: 'Demo Live', to: '/matches/demo' }
  ];
  if (isAdmin) {
    navItems.push({ label: 'Admin', to: '/admin' });
  }

  const handleLogout = () => {
    logout();
    setDrawerOpen(false);
    navigate('/');
  };

  return (
    <AppBar
      position="sticky"
      elevation={0}
      sx={{
        backgroundColor: 'rgba(7, 13, 25, 0.88)',
        backdropFilter: 'blur(12px)',
        borderBottom: '1px solid rgba(148, 163, 184, 0.14)'
      }}
    >
      <Container maxWidth="xl">
        <Toolbar disableGutters sx={{ gap: 2, minHeight: 64 }}>
          <Box
            component={RouterLink}
            to="/"
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 1.2,
              textDecoration: 'none',
              color: 'inherit',
              mr: 2
            }}
          >
            <Box
              sx={{
                width: 36,
                height: 36,
                borderRadius: 2,
                display: 'grid',
                placeItems: 'center',
                bgcolor: 'rgba(0, 230, 118, 0.16)',
                border: '1px solid rgba(0, 230, 118, 0.45)',
                color: 'primary.main'
              }}
            >
              <SportsCricketIcon fontSize="small" />
            </Box>
            <Box>
              <Typography variant="h6" sx={{ lineHeight: 1.1, letterSpacing: '-0.02em' }}>
                Krikbuzz <Box component="span" sx={{ color: 'primary.main' }}>Live</Box>
              </Typography>
              <Typography variant="caption" sx={{ color: 'text.secondary', display: { xs: 'none', sm: 'block' } }}>
                Real-Time AI Match Centre
              </Typography>
            </Box>
          </Box>

          <Box sx={{ display: { xs: 'none', md: 'flex' }, gap: 1, flexGrow: 1 }} component="nav" aria-label="Main navigation">
            {navItems.map((item) => {
              const active = location.pathname === item.to;
              return (
                <Button
                  key={item.to}
                  component={RouterLink}
                  to={item.to}
                  color={active ? 'primary' : 'inherit'}
                  variant={active ? 'outlined' : 'text'}
                  size="small"
                  startIcon={item.to === '/admin' ? <AdminPanelSettingsIcon fontSize="small" /> : null}
                >
                  {item.label}
                </Button>
              );
            })}
          </Box>

          <Box sx={{ flexGrow: { xs: 1, md: 0 } }} />

          <Box sx={{ display: { xs: 'none', md: 'flex' }, alignItems: 'center', gap: 1.5 }}>
            {isAuthenticated ? (
              <>
                <Chip
                  size="small"
                  label={`${user.name} (${user.role})`}
                  color={isAdmin ? 'secondary' : 'primary'}
                  variant="outlined"
                />
                <Button
                  size="small"
                  color="inherit"
                  startIcon={<LogoutIcon fontSize="small" />}
                  onClick={handleLogout}
                >
                  Logout
                </Button>
              </>
            ) : (
              <>
                <Button component={RouterLink} to="/login" color="inherit" size="small">
                  Log in
                </Button>
                <Button component={RouterLink} to="/signup" variant="contained" size="small">
                  Sign up
                </Button>
              </>
            )}
          </Box>

          <IconButton
            aria-label="Open navigation menu"
            onClick={() => setDrawerOpen(true)}
            sx={{ display: { xs: 'inline-flex', md: 'none' } }}
          >
            <MenuIcon />
          </IconButton>
        </Toolbar>
      </Container>

      <Drawer anchor="right" open={drawerOpen} onClose={() => setDrawerOpen(false)}>
        <Box sx={{ width: 260, p: 2, bgcolor: 'background.default', height: '100%' }}>
          <Typography variant="h6" sx={{ mb: 2 }}>
            Krikbuzz <Box component="span" sx={{ color: 'primary.main' }}>Live</Box>
          </Typography>
          <List>
            {navItems.map((item) => (
              <ListItemButton
                key={item.to}
                component={RouterLink}
                to={item.to}
                selected={location.pathname === item.to}
                onClick={() => setDrawerOpen(false)}
              >
                <ListItemText primary={item.label} />
              </ListItemButton>
            ))}
            {isAuthenticated ? (
              <ListItemButton onClick={handleLogout}>
                <ListItemText primary={`Logout (${user.name})`} />
              </ListItemButton>
            ) : (
              <>
                <ListItemButton component={RouterLink} to="/login" onClick={() => setDrawerOpen(false)}>
                  <ListItemText primary="Log in" />
                </ListItemButton>
                <ListItemButton component={RouterLink} to="/signup" onClick={() => setDrawerOpen(false)}>
                  <ListItemText primary="Sign up" />
                </ListItemButton>
              </>
            )}
          </List>
        </Box>
      </Drawer>
    </AppBar>
  );
}
