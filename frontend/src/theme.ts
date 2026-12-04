import { alpha, createTheme } from '@mui/material/styles';

export const MONO_FONT = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

export const theme = createTheme({
  palette: {
    mode: 'dark',
    primary: {
      main: '#6366F1',
      light: '#818CF8',
      dark: '#4F46E5',
      contrastText: '#FFFFFF',
    },
    secondary: {
      main: '#38BDF8',
      light: '#7DD3FC',
      dark: '#0284C7',
    },
    success: {
      main: '#10B981',
      light: '#34D399',
      dark: '#059669',
    },
    warning: {
      main: '#F59E0B',
      light: '#FBBF24',
      dark: '#D97706',
    },
    error: {
      main: '#F43F5E',
      light: '#FB7185',
      dark: '#E11D48',
    },
    info: {
      main: '#38BDF8',
      light: '#7DD3FC',
      dark: '#0284C7',
    },
    background: {
      default: '#090D16',
      paper: '#111827',
    },
    text: {
      primary: '#F8FAFC',
      secondary: '#94A3B8',
      disabled: '#64748B',
    },
    divider: 'rgba(148, 163, 184, 0.12)',
  },
  shape: {
    borderRadius: 10,
  },
  typography: {
    fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    h4: {
      fontWeight: 700,
      letterSpacing: '-0.025em',
    },
    h5: {
      fontWeight: 700,
      letterSpacing: '-0.02em',
      fontSize: '1.375rem',
    },
    h6: {
      fontWeight: 600,
      letterSpacing: '-0.015em',
      fontSize: '1.05rem',
    },
    subtitle1: {
      fontWeight: 600,
      fontSize: '0.95rem',
    },
    subtitle2: {
      fontWeight: 600,
      fontSize: '0.825rem',
    },
    body2: {
      fontSize: '0.85rem',
      lineHeight: 1.55,
    },
    caption: {
      fontSize: '0.75rem',
      letterSpacing: '0.01em',
    },
    button: {
      textTransform: 'none',
      fontWeight: 600,
      fontSize: '0.85rem',
    },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: {
          backgroundColor: '#090D16',
          color: '#F8FAFC',
          WebkitFontSmoothing: 'antialiased',
          MozOsxFontSmoothing: 'grayscale',
        },
        '*::-webkit-scrollbar': {
          width: 7,
          height: 7,
        },
        '*::-webkit-scrollbar-track': {
          background: 'transparent',
        },
        '*::-webkit-scrollbar-thumb': {
          backgroundColor: 'rgba(148, 163, 184, 0.2)',
          borderRadius: 999,
        },
        '*::-webkit-scrollbar-thumb:hover': {
          backgroundColor: 'rgba(148, 163, 184, 0.35)',
        },
        code: {
          fontFamily: MONO_FONT,
          fontSize: '0.82em',
          backgroundColor: 'rgba(148, 163, 184, 0.14)',
          padding: '2px 6px',
          borderRadius: 5,
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: {
          backgroundImage: 'none',
        },
      },
    },
    MuiCard: {
      defaultProps: {
        elevation: 0,
      },
      styleOverrides: {
        root: {
          backgroundColor: '#111827',
          border: '1px solid rgba(148, 163, 184, 0.12)',
          borderRadius: 14,
          boxShadow: '0 1px 2px rgba(0, 0, 0, 0.28), 0 8px 24px -12px rgba(0, 0, 0, 0.45)',
        },
      },
    },
    MuiCardContent: {
      styleOverrides: {
        root: {
          padding: 20,
          '&:last-child': {
            paddingBottom: 20,
          },
        },
      },
    },
    MuiButton: {
      defaultProps: {
        disableElevation: true,
      },
      styleOverrides: {
        root: {
          borderRadius: 8,
          paddingInline: 14,
          transition: 'all 150ms cubic-bezier(0.4, 0, 0.2, 1)',
        },
        containedPrimary: {
          background: 'linear-gradient(180deg, #6366F1 0%, #4F46E5 100%)',
          border: '1px solid rgba(129, 140, 248, 0.35)',
          '&:hover': {
            background: 'linear-gradient(180deg, #818CF8 0%, #6366F1 100%)',
          },
        },
        containedSuccess: {
          background: 'linear-gradient(180deg, #10B981 0%, #059669 100%)',
          border: '1px solid rgba(52, 211, 153, 0.35)',
          '&:hover': {
            background: 'linear-gradient(180deg, #34D399 0%, #10B981 100%)',
          },
        },
        outlined: {
          borderColor: 'rgba(148, 163, 184, 0.24)',
          '&:hover': {
            borderColor: 'rgba(148, 163, 184, 0.45)',
            backgroundColor: 'rgba(148, 163, 184, 0.06)',
          },
        },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 8,
          backgroundColor: 'rgba(9, 13, 22, 0.55)',
          '& .MuiOutlinedInput-notchedOutline': {
            borderColor: 'rgba(148, 163, 184, 0.18)',
          },
          '&:hover .MuiOutlinedInput-notchedOutline': {
            borderColor: 'rgba(148, 163, 184, 0.36)',
          },
          '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
            borderColor: '#6366F1',
            borderWidth: 1.5,
          },
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: {
          fontWeight: 500,
          borderRadius: 7,
          fontSize: '0.75rem',
        },
        sizeSmall: {
          height: 24,
        },
      },
    },
    MuiTableCell: {
      styleOverrides: {
        head: {
          fontSize: '0.7rem',
          fontWeight: 600,
          textTransform: 'uppercase',
          letterSpacing: '0.07em',
          color: '#94A3B8',
          backgroundColor: 'rgba(15, 23, 42, 0.6)',
          borderBottom: '1px solid rgba(148, 163, 184, 0.14)',
          paddingTop: 11,
          paddingBottom: 11,
        },
        body: {
          fontSize: '0.84rem',
          borderBottom: '1px solid rgba(148, 163, 184, 0.08)',
          paddingTop: 12,
          paddingBottom: 12,
        },
      },
    },
    MuiTableRow: {
      styleOverrides: {
        root: {
          '&:last-child td': {
            borderBottom: 0,
          },
          '&.MuiTableRow-hover:hover': {
            backgroundColor: 'rgba(148, 163, 184, 0.04)',
          },
        },
      },
    },
    MuiAlert: {
      styleOverrides: {
        root: {
          borderRadius: 10,
          border: '1px solid',
        },
        standardInfo: {
          backgroundColor: alpha('#38BDF8', 0.08),
          borderColor: alpha('#38BDF8', 0.22),
          color: '#E0F2FE',
        },
        standardSuccess: {
          backgroundColor: alpha('#10B981', 0.08),
          borderColor: alpha('#10B981', 0.22),
          color: '#D1FAE5',
        },
        standardWarning: {
          backgroundColor: alpha('#F59E0B', 0.08),
          borderColor: alpha('#F59E0B', 0.22),
          color: '#FEF3C7',
        },
        standardError: {
          backgroundColor: alpha('#F43F5E', 0.08),
          borderColor: alpha('#F43F5E', 0.22),
          color: '#FFE4E6',
        },
      },
    },
    MuiLinearProgress: {
      styleOverrides: {
        root: {
          height: 6,
          borderRadius: 999,
          backgroundColor: 'rgba(148, 163, 184, 0.14)',
        },
        bar: {
          borderRadius: 999,
          background: 'linear-gradient(90deg, #6366F1 0%, #38BDF8 100%)',
        },
      },
    },
    MuiDivider: {
      styleOverrides: {
        root: {
          borderColor: 'rgba(148, 163, 184, 0.12)',
        },
      },
    },
    MuiMenu: {
      styleOverrides: {
        paper: {
          backgroundColor: '#151E2E',
          border: '1px solid rgba(148, 163, 184, 0.16)',
          borderRadius: 10,
          boxShadow: '0 12px 32px rgba(0, 0, 0, 0.5)',
        },
      },
    },
  },
});
