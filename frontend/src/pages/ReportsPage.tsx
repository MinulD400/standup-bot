import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Divider,
  Grid2 as Grid,
  List,
  ListItemButton,
  ListItemText,
  Stack,
  Typography,
} from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import { api } from '../services/api';
import type { ApprovedReport, ReportListItem } from '../types';

interface Props {
  initialReportId: string | null;
}

function reportToMarkdown(r: ApprovedReport): string {
  const lines = [
    `# ${r.title} — ${r.date}`,
    `Approved by **${r.approved_by}**`,
    '',
    '## Executive Summary',
    r.executive_summary,
    '',
    '## Participant Updates',
  ];
  for (const p of r.participants) {
    lines.push(`### ${p.participant} (${p.status})`);
    if (p.verified.length) lines.push('- **Verified:** ' + p.verified.join('; '));
    if (p.reported.length) lines.push('- **Reported:** ' + p.reported.join('; '));
    if (p.needs_confirmation.length) lines.push('- **Needs confirmation:** ' + p.needs_confirmation.join('; '));
    if (p.today_plan.length) lines.push('- **Today:** ' + p.today_plan.join('; '));
    if (p.blockers.length) lines.push('- **Blockers:** ' + p.blockers.map((b) => b.description).join('; '));
    lines.push('');
  }
  if (r.action_items.length) {
    lines.push('## Action Items', ...r.action_items.map((a) => `- ${a}`), '');
  }
  if (r.organiser_notes) {
    lines.push('## Organiser Notes', r.organiser_notes, '');
  }
  return lines.join('\n');
}

export function ReportsPage({ initialReportId }: Props) {
  const [reports, setReports] = useState<ReportListItem[]>([]);
  const [selected, setSelected] = useState<ApprovedReport | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .listReports()
      .then((list) => {
        setReports(list);
        const target = initialReportId || list[0]?.id;
        if (target) {
          void api.getReport(target).then(setSelected).catch((e: Error) => setError(e.message));
        }
      })
      .catch((e: Error) => setError(e.message));
  }, [initialReportId]);

  const openReport = async (id: string) => {
    setError(null);
    try {
      setSelected(await api.getReport(id));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const copyMarkdown = async () => {
    if (!selected) return;
    await navigator.clipboard.writeText(reportToMarkdown(selected));
    setNotice('Approved report copied as Markdown.');
  };

  return (
    <Stack spacing={2}>
      <Typography variant="h5" fontWeight={700}>
        Standup Reports
      </Typography>
      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      {notice && <Alert severity="success" onClose={() => setNotice(null)}>{notice}</Alert>}

      <Grid container spacing={3}>
        <Grid size={{ xs: 12, md: 4 }}>
          <Card>
            <CardContent>
              <Typography variant="subtitle1" fontWeight={600} gutterBottom>
                Approved Reports ({reports.length})
              </Typography>
              {reports.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  No approved reports yet. Approve a standup session on the Live Standup screen.
                </Typography>
              ) : (
                <List dense>
                  {reports.map((r) => (
                    <ListItemButton key={r.id} selected={selected?.id === r.id} onClick={() => void openReport(r.id)}>
                      <ListItemText primary={`${r.title} · ${r.date}`} secondary={`Approved by ${r.approved_by}`} />
                    </ListItemButton>
                  ))}
                </List>
              )}
            </CardContent>
          </Card>
        </Grid>

        <Grid size={{ xs: 12, md: 8 }}>
          {!selected ? (
            <Card>
              <CardContent>
                <Typography color="text.secondary">Select an approved report to inspect.</Typography>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardContent>
                <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
                  <Box>
                    <Typography variant="h6">
                      {selected.title} — {selected.date}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      Approved by {selected.approved_by}
                    </Typography>
                  </Box>
                  <Stack direction="row" spacing={1}>
                    <Chip
                      size="small"
                      label={selected.persisted ? 'Persisted in DB' : 'In-Memory Only'}
                      color={selected.persisted ? 'success' : 'default'}
                    />
                    <Button size="small" variant="outlined" startIcon={<ContentCopyIcon />} onClick={copyMarkdown}>
                      Copy Markdown
                    </Button>
                  </Stack>
                </Stack>

                <Alert severity="info" sx={{ my: 2 }}>
                  {selected.executive_summary}
                </Alert>

                <Stack spacing={2}>
                  {selected.participants.map((p) => (
                    <Box key={p.participant} sx={{ p: 1.5, border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
                      <Stack direction="row" justifyContent="space-between" mb={0.5}>
                        <Typography fontWeight={600}>{p.participant}</Typography>
                        <Chip size="small" label={p.status} />
                      </Stack>
                      {p.verified.map((line, i) => (
                        <Typography key={`v${i}`} variant="body2" color="success.main">✓ Verified: {line}</Typography>
                      ))}
                      {p.reported.map((line, i) => (
                        <Typography key={`r${i}`} variant="body2">• Reported: {line}</Typography>
                      ))}
                      {p.needs_confirmation.map((line, i) => (
                        <Typography key={`n${i}`} variant="body2" color="warning.main">⚠ Needs confirmation: {line}</Typography>
                      ))}
                      {p.today_plan.map((line, i) => (
                        <Typography key={`t${i}`} variant="body2" color="text.secondary">→ Today: {line}</Typography>
                      ))}
                      {p.suggested_jira_updates.map((s, i) => (
                        <Typography key={`s${i}`} variant="body2" color="info.main">
                          Jira suggestion: {s.issue_key} ({s.current_status ?? '?'} → {s.suggested_status})
                        </Typography>
                      ))}
                    </Box>
                  ))}

                  {selected.action_items.length > 0 && (
                    <>
                      <Divider />
                      <Box>
                        <Typography variant="subtitle1" fontWeight={600}>Action Items</Typography>
                        {selected.action_items.map((a, i) => (
                          <Typography key={i} variant="body2">• {a}</Typography>
                        ))}
                      </Box>
                    </>
                  )}

                  {selected.organiser_notes && (
                    <>
                      <Divider />
                      <Box>
                        <Typography variant="subtitle1" fontWeight={600}>Organiser Notes</Typography>
                        <Typography variant="body2">{selected.organiser_notes}</Typography>
                      </Box>
                    </>
                  )}
                </Stack>
              </CardContent>
            </Card>
          )}
        </Grid>
      </Grid>
    </Stack>
  );
}
