import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  Alert,
  Avatar,
  Box,
  Button,
  CircularProgress,
  CssBaseline,
  Divider,
  Paper,
  Stack,
  TextField,
  ThemeProvider,
  Typography,
} from "@mui/material";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import MeetingRoomOutlinedIcon from "@mui/icons-material/MeetingRoomOutlined";
import { fetchRetry } from "../services/retry";
import { theme } from "../theme";
import { CyclingMascot } from "./LayerMascot";

// Shows the dashboard only after the organiser password, when one is set on the server.
export function LoginGate({ children }: { children: ReactNode }) {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchRetry("/api/auth/status")
      .then((r) => r.json())
      .then((s) => setSignedIn(Boolean(s.signed_in)))
      .catch((e: Error) => setError(`${e.message} Reload the page.`));
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const res = await fetchRetry(
        "/api/auth/login",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password }),
        },
        { tries: 2 },
      );
      if (!res.ok)
        throw new Error(
          (await res.json().catch(() => ({}))).detail || `HTTP ${res.status}`,
        );
      setSignedIn(true);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }

  if (signedIn) return <>{children}</>;

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Box
        sx={{
          position: "relative",
          overflow: "hidden",
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          p: 2,
          bgcolor: "#090d16",
          backgroundImage:
            "radial-gradient(ellipse 80% 50% at 50% -20%, rgba(124, 58, 237, 0.2), transparent), radial-gradient(ellipse 60% 40% at 100% 100%, rgba(14, 165, 233, 0.1), transparent)",
        }}
      >
        <CyclingMascot size={360} />

        <Paper
          component="form"
          onSubmit={submit}
          elevation={0}
          sx={{
            position: "relative",
            zIndex: 1,
            p: { xs: 3, sm: 4 },
            width: "100%",
            maxWidth: 420,
            borderRadius: 4,
            bgcolor: "rgba(17, 24, 39, 0.86)",
            backdropFilter: "blur(16px)",
            border: "1px solid rgba(148, 163, 184, 0.16)",
            boxShadow: "0 24px 64px -20px rgba(0, 0, 0, 0.8)",
          }}
        >
          <Stack spacing={2.5}>
            <Stack direction="row" spacing={1.5} alignItems="center">
              <Box
                sx={{
                  p: 0.5,
                  borderRadius: "50%",
                  background:
                    "linear-gradient(135deg, #7c3aed 0%, #38bdf8 100%)",
                }}
              >
                <Avatar
                  src="/mascot/idle.png"
                  alt="DSA"
                  sx={{
                    width: 68,
                    height: 68,
                    bgcolor: "#0f172a",
                    "& img": {
                      objectFit: "contain",
                      transform: "scale(1.16)",
                    },
                  }}
                />
              </Box>
              <Box>
                <Typography
                  variant="h6"
                  fontWeight={700}
                  sx={{ lineHeight: 1.2 }}
                >
                  Organiser sign in
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  DSA Daily Standup Assistant
                </Typography>
              </Box>
            </Stack>

            {error && <Alert severity="error">{error}</Alert>}

            {signedIn === null && !error && (
              <Stack
                direction="row"
                spacing={1.25}
                alignItems="center"
                justifyContent="center"
                py={2}
              >
                <CircularProgress size={18} />
                <Typography variant="body2" color="text.secondary">
                  Checking session…
                </Typography>
              </Stack>
            )}

            {signedIn === false && (
              <>
                <TextField
                  fullWidth
                  type="password"
                  label="Organiser password"
                  autoComplete="current-password"
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <Button
                  type="submit"
                  variant="contained"
                  size="large"
                  startIcon={<LockOutlinedIcon />}
                  loading={busy}
                  loadingPosition="start"
                  disabled={!password}
                  sx={{ py: 1.2, fontWeight: 700 }}
                >
                  {busy ? "Signing in…" : "Sign in"}
                </Button>
                <Divider sx={{ my: 0.5 }}>
                  <Typography variant="caption" color="text.disabled">
                    or
                  </Typography>
                </Divider>
                <Button
                  href="/#portal"
                  variant="outlined"
                  color="inherit"
                  size="large"
                  startIcon={<MeetingRoomOutlinedIcon />}
                  sx={{ py: 1.1 }}
                >
                  Go to the meeting room
                </Button>
              </>
            )}
          </Stack>
        </Paper>
      </Box>
    </ThemeProvider>
  );
}
