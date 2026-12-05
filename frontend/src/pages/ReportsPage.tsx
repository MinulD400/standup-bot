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
  Stack,
  Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import VerifiedOutlinedIcon from '@mui/icons-material/VerifiedOutlined';
import RadioButtonCheckedIcon from '@mui/icons-material/RadioButtonChecked';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import AutoFixHighOutlinedIcon from '@mui/icons-material/AutoFixHighOutlined';
import AssignmentTurnedInOutlinedIcon from '@mui/icons-material/AssignmentTurnedInOutlined';
import { api } from '../services/api';
import { IssueKeyBadge, StatusPill, UserAvatar } from '../components/StatusChip';
import type { ApprovedReport, ReportListItem } from '../types';

interface Props {
  initialReportId: string | null;
}

function reportToMarkdown(r: ApprovedReport): string {
  // With an AI summary, share that rather than the line-by-line notes.
  if (r.summary_document) {
    const parts = [`# ${r.title} — ${r.date}`, `Approved by **${r.approved_by}**`, r.summary_document];
    if (r.organiser_notes) parts.push('## Organiser Notes', r.organiser_notes);
    return parts.join('\n\n');
  }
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
    if (p.notes?.length) lines.push('- **Notes:** ' + p.notes.join('; '));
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

const when = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

export function ReportsPage({ initialReportId }: Props) {
  const [reports, setReports] = useState<ReportListItem[]>([]);
  const [selected, setSelected] = useState<ApprovedReport | null>(null);
  const [copied, setCopied] = useState(false);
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
    setCopied(false);
    try {
      setSelected(await api.getReport(id));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const copyMarkdown = async () => {
    if (!selected) return;
    await navigator.clipboard.writeText(reportToMarkdown(selected));
    setCopied(true);
    setNotice('Approved report copied to clipboard as Markdown.');
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Stack spacing={2.5}>
      {error && (
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      {notice && (
        <Alert severity="success" onClose={() => setNotice(null)}>
          {notice}
        </Alert>
      )}

      <Grid container spacing={3} alignItems="flex-start">
        {/* Left Column: Approved Reports Archive */}
        <Grid size={{ xs: 12, lg: 4 }}>
          <Card>
            <CardContent sx={{ p: 0, '&:last-child': { pb: 0 } }}>
              <Stack
                direction="row"
                justifyContent="space-between"
                alignItems="center"
                sx={{ px: 2.25, py: 2, borderBottom: '1px solid rgba(148, 163, 184, 0.1)' }}
              >
                <Typography variant="subtitle1" fontWeight={700}>
                  Standup Reports
                </Typography>
                <Chip
                  size="small"
                  label={reports.length}
                  sx={{ bgcolor: 'rgba(148, 163, 184, 0.12)', color: 'text.secondary' }}
                />
              </Stack>

              {reports.length === 0 ? (
                <Box sx={{ p: 3.5, textAlign: 'center' }}>
                  <DescriptionOutlinedIcon sx={{ fontSize: 34, color: 'text.disabled', mb: 1 }} />
                  <Typography variant="body2" color="text.secondary">
                    No reports yet. Each standup appears here.
                  </Typography>
                </Box>
              ) : (
                <List sx={{ p: 1.25, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                  {reports.map((r) => {
                    const isSelected = selected?.id === r.id;
                    return (
                      <ListItemButton
                        key={r.id}
                        selected={isSelected}
                        onClick={() => void openReport(r.id)}
                        sx={{
                          borderRadius: 2,
                          p: 1.5,
                          border: '1px solid',
                          borderColor: isSelected ? alpha('#6366F1', 0.38) : 'transparent',
                          bgcolor: isSelected ? alpha('#6366F1', 0.12) : 'transparent',
                          '&:hover': {
                            bgcolor: isSelected ? alpha('#6366F1', 0.16) : 'rgba(148, 163, 184, 0.06)',
                          },
                          '&.Mui-selected': {
                            bgcolor: alpha('#6366F1', 0.12),
                          },
                        }}
                      >
                        <Stack direction="row" spacing={1.5} alignItems="center" width="100%" minWidth={0}>
                          <Box
                            sx={{
                              width: 34,
                              height: 34,
                              borderRadius: 1.75,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              bgcolor: isSelected ? alpha('#6366F1', 0.22) : 'rgba(148, 163, 184, 0.1)',
                              color: isSelected ? '#A5B4FC' : 'text.secondary',
                              flexShrink: 0,
                            }}
                          >
                            <DescriptionOutlinedIcon fontSize="small" />
                          </Box>
                          <Box minWidth={0} flexGrow={1}>
                            <Typography variant="body2" fontWeight={600} noWrap>
                              {r.title}
                            </Typography>
                            <Typography variant="caption" color="text.secondary" noWrap display="block">
                              {when(r.approved_at)} · {r.approved_by}
                            </Typography>
                          </Box>
                        </Stack>
                      </ListItemButton>
                    );
                  })}
                </List>
              )}
            </CardContent>
          </Card>
        </Grid>

        {/* Right Column: Report Inspector */}
        <Grid size={{ xs: 12, lg: 8 }}>
          {!selected ? (
            <Card>
              <CardContent sx={{ py: 8, textAlign: 'center' }}>
                <AssignmentTurnedInOutlinedIcon sx={{ fontSize: 42, color: 'text.disabled', mb: 1.5 }} />
                <Typography variant="h6" gutterBottom>
                  Select a Standup Report
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Choose an approved standup report from the left list to inspect participant summaries and export Markdown.
                </Typography>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardContent>
                {/* Report Header */}
                <Stack
                  direction={{ xs: 'column', sm: 'row' }}
                  justifyContent="space-between"
                  alignItems={{ xs: 'flex-start', sm: 'center' }}
                  spacing={2}
                >
                  <Box>
                    <Typography variant="h5" fontWeight={700}>
                      {selected.title}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {when(selected.approved_at)} · <strong>{selected.approved_by}</strong>
                    </Typography>
                  </Box>
                  <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                    <StatusPill
                      label={selected.persisted ? 'Persisted in DB' : 'In-Memory Only'}
                      tone={selected.persisted ? 'success' : 'neutral'}
                    />
                    <Button
                      size="small"
                      variant="outlined"
                      startIcon={copied ? <CheckRoundedIcon /> : <ContentCopyRoundedIcon />}
                      onClick={copyMarkdown}
                    >
                      {copied ? 'Copied' : 'Copy Markdown'}
                    </Button>
                  </Stack>
                </Stack>

                {/* Executive Summary Callout */}
                <Box
                  sx={{
                    my: 2.5,
                    p: 2,
                    borderRadius: 2.5,
                    bgcolor: alpha('#38BDF8', 0.08),
                    border: `1px solid ${alpha('#38BDF8', 0.22)}`,
                    borderLeft: '3px solid #38BDF8',
                  }}
                >
                  <Typography
                    variant="caption"
                    sx={{
                      display: 'block',
                      mb: 0.5,
                      fontWeight: 700,
                      letterSpacing: '0.07em',
                      textTransform: 'uppercase',
                      color: '#7DD3FC',
                      fontSize: '0.68rem',
                    }}
                  >
                    Executive Summary
                  </Typography>
                  <Typography variant="body2" color="text.primary">
                    {selected.executive_summary}
                  </Typography>
                </Box>

                {/* Participant Summaries */}
                <Stack spacing={2}>
                  {selected.summary_document && (
                    <Box sx={{ p: 2, border: '1px solid', borderColor: 'primary.main', borderRadius: 1 }}>
                      <Typography variant="subtitle1" fontWeight={600} gutterBottom>
                        Summary (AI-written, check before sharing)
                      </Typography>
                      <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
                        {selected.summary_document}
                      </Typography>
                    </Box>
                  )}
                  {/* Detailed notes are only needed when there is no summary. */}
                  {!selected.summary_document && selected.participants.map((p) => (
                    <Box
                      key={p.participant}
                      sx={{
                        p: 2,
                        borderRadius: 2.5,
                        bgcolor: 'rgba(9, 13, 22, 0.45)',
                        border: '1px solid rgba(148, 163, 184, 0.12)',
                      }}
                    >
                      <Stack direction="row" justifyContent="space-between" alignItems="center" mb={1.25}>
                        <Stack direction="row" spacing={1.25} alignItems="center">
                          <UserAvatar name={p.participant} size={28} />
                          <Typography variant="subtitle1" fontWeight={700}>
                            {p.participant}
                          </Typography>
                        </Stack>
                        <StatusPill
                          label={p.status}
                          tone={p.status === 'completed' ? 'success' : p.status === 'skipped' ? 'warning' : 'neutral'}
                        />
                      </Stack>

                      <Stack spacing={0.75}>
                        {p.verified.map((line, i) => (
                          <Stack key={`v${i}`} direction="row" spacing={1} alignItems="flex-start">
                            <VerifiedOutlinedIcon sx={{ fontSize: 16, color: 'success.main', mt: 0.25, flexShrink: 0 }} />
                            <Typography variant="body2" color="success.light">
                              <strong>Verified:</strong> {line}
                            </Typography>
                          </Stack>
                        ))}
                        {p.reported.map((line, i) => (
                          <Stack key={`r${i}`} direction="row" spacing={1} alignItems="flex-start">
                            <RadioButtonCheckedIcon sx={{ fontSize: 16, color: 'text.secondary', mt: 0.25, flexShrink: 0 }} />
                            <Typography variant="body2">
                              <strong>Reported:</strong> {line}
                            </Typography>
                          </Stack>
                        ))}
                        {p.needs_confirmation.map((line, i) => (
                          <Stack key={`n${i}`} direction="row" spacing={1} alignItems="flex-start">
                            <WarningAmberRoundedIcon sx={{ fontSize: 16, color: 'warning.main', mt: 0.25, flexShrink: 0 }} />
                            <Typography variant="body2" color="warning.light">
                              <strong>Needs confirmation:</strong> {line}
                            </Typography>
                          </Stack>
                        ))}
                        {p.today_plan.map((line, i) => (
                          <Stack key={`t${i}`} direction="row" spacing={1} alignItems="flex-start">
                            <ArrowForwardRoundedIcon sx={{ fontSize: 16, color: 'primary.light', mt: 0.25, flexShrink: 0 }} />
                            <Typography variant="body2" color="text.secondary">
                              <strong>Today:</strong> {line}
                            </Typography>
                          </Stack>
                        ))}
                        {p.blockers.map((b, i) => (
                          <Stack key={`b${i}`} direction="row" spacing={1} alignItems="flex-start">
                            <WarningAmberRoundedIcon sx={{ fontSize: 16, color: 'error.main', mt: 0.25, flexShrink: 0 }} />
                            <Typography variant="body2" color="error.light">
                              <strong>Blocker:</strong> {b.description}
                              {b.related_team ? ` (${b.related_team})` : ''}
                            </Typography>
                          </Stack>
                        ))}
                        {p.suggested_jira_updates.map((s, i) => (
                          <Stack key={`s${i}`} direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                            <AutoFixHighOutlinedIcon sx={{ fontSize: 16, color: 'info.main', flexShrink: 0 }} />
                            <IssueKeyBadge issueKey={s.issue_key} />
                            <Typography variant="body2" color="info.light">
                              {s.current_status ?? '?'} → <strong>{s.suggested_status}</strong>
                            </Typography>
                          </Stack>
                        ))}
                      </Stack>
                    </Box>
                  ))}

                  {/* Their own words are not part of the AI summary, so they are always listed. */}
                  {selected.participants.some((p) => p.notes?.length) && (
                    <Box>
                      <Typography variant="subtitle1" fontWeight={700} gutterBottom>
                        Notes
                      </Typography>
                      {selected.participants.flatMap((p) =>
                        (p.notes ?? []).map((note, i) => (
                          <Typography key={`${p.participant}${i}`} variant="body2">
                            <strong>{p.participant}</strong> · {note}
                          </Typography>
                        ))
                      )}
                    </Box>
                  )}

                  {selected.action_items.length > 0 && (
                    <>
                      <Divider />
                      <Box>
                        <Typography variant="subtitle1" fontWeight={700} gutterBottom>
                          Action Items
                        </Typography>
                        <Stack spacing={0.6}>
                          {selected.action_items.map((a, i) => (
                            <Typography key={i} variant="body2" color="text.primary">
                              • {a}
                            </Typography>
                          ))}
                        </Stack>
                      </Box>
                    </>
                  )}

                  {selected.organiser_notes && (
                    <>
                      <Divider />
                      <Box>
                        <Typography variant="subtitle1" fontWeight={700} gutterBottom>
                          Organiser Notes
                        </Typography>
                        <Typography variant="body2" color="text.secondary">
                          {selected.organiser_notes}
                        </Typography>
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
