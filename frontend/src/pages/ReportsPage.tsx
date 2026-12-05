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
import ForumOutlinedIcon from '@mui/icons-material/ForumOutlined';
import PictureAsPdfRoundedIcon from '@mui/icons-material/PictureAsPdfRounded';
import { api } from '../services/api';
import { IssueKeyBadge, StatusPill, UserAvatar } from '../components/StatusChip';
import type { ApprovedReport, ReportListItem } from '../types';

function parseNote(raw: string): { issueKey: string | null; label: string | null; body: string } {
  const colon = raw.indexOf(':');
  if (colon > 0 && colon <= 48) {
    const prefix = raw.slice(0, colon).trim();
    const body = raw.slice(colon + 1).trim();
    const keyMatch = /^([A-Z][A-Z0-9]+-\d+)\b(.*)$/i.exec(prefix);
    if (keyMatch) {
      return {
        issueKey: keyMatch[1].toUpperCase(),
        label: keyMatch[2].trim() || null,
        body: body || raw,
      };
    }
    return { issueKey: null, label: prefix, body: body || raw };
  }
  return { issueKey: null, label: null, body: raw };
}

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

function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildReportPrintHtml(r: ApprovedReport): string {
  const logoUrl = `${window.location.origin}/mascot/idle.png`;

  const participantsHtml = r.summary_document
    ? `
      <section class="section card">
        <div class="section-label">Summary (AI-written)</div>
        <div class="pre-text">${esc(r.summary_document)}</div>
      </section>`
    : r.participants
        .map((p) => {
          const rows: string[] = [];
          p.verified.forEach((line) =>
            rows.push(`<div class="row row-success"><strong>Verified:</strong> ${esc(line)}</div>`)
          );
          p.reported.forEach((line) =>
            rows.push(`<div class="row row-neutral"><strong>Reported:</strong> ${esc(line)}</div>`)
          );
          p.needs_confirmation.forEach((line) =>
            rows.push(`<div class="row row-warn"><strong>Needs confirmation:</strong> ${esc(line)}</div>`)
          );
          p.today_plan.forEach((line) =>
            rows.push(`<div class="row row-primary"><strong>Today:</strong> ${esc(line)}</div>`)
          );
          p.blockers.forEach((b) =>
            rows.push(
              `<div class="row row-error"><strong>Blocker:</strong> ${esc(b.description)}${
                b.related_team ? ` (${esc(b.related_team)})` : ''
              }</div>`
            )
          );
          p.suggested_jira_updates.forEach((s) =>
            rows.push(
              `<div class="row row-info"><span class="badge">${esc(s.issue_key)}</span> ${esc(
                s.current_status ?? '?'
              )} &rarr; <strong>${esc(s.suggested_status)}</strong></div>`
            )
          );
          return `
            <section class="card participant-card">
              <div class="card-head">
                <div class="participant-name">${esc(p.participant)}</div>
                <span class="status-pill">${esc(p.status)}</span>
              </div>
              <div class="rows">${rows.join('') || '<div class="muted">No items recorded.</div>'}</div>
            </section>`;
        })
        .join('');

  const notesParticipants = r.participants.filter((p) => p.notes?.length);
  const notesHtml = notesParticipants.length
    ? `
      <section class="section">
        <h2 class="section-title">Participant Notes &amp; Captions</h2>
        ${notesParticipants
          .map(
            (p) => `
          <div class="notes-group">
            <div class="notes-speaker">${esc(p.participant)}</div>
            ${(p.notes ?? [])
              .map((raw) => {
                const { issueKey, label, body } = parseNote(raw);
                const tags = [
                  issueKey ? `<span class="badge">${esc(issueKey)}</span>` : '',
                  label ? `<span class="tag">${esc(label)}</span>` : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                return `
                  <div class="note-card${issueKey ? ' has-key' : ''}">
                    ${tags ? `<div class="note-tags">${tags}</div>` : ''}
                    <div class="note-body">${esc(body)}</div>
                  </div>`;
              })
              .join('')}
          </div>`
          )
          .join('')}
      </section>`
    : '';

  const actionsHtml = r.action_items.length
    ? `
      <section class="section card">
        <h2 class="section-title">Action Items</h2>
        <ul class="action-list">${r.action_items.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>
      </section>`
    : '';

  const organiserHtml = r.organiser_notes
    ? `
      <section class="section card">
        <h2 class="section-title">Organiser Notes</h2>
        <div class="pre-text">${esc(r.organiser_notes)}</div>
      </section>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${esc(r.title)} — ${esc(r.date)}</title>
  <style>
    @page { size: A4; margin: 16mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
      color: #0f172a;
      background: #ffffff;
      font-size: 13px;
      line-height: 1.55;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding-bottom: 14px;
      margin-bottom: 18px;
      border-bottom: 2px solid #e2e8f0;
    }
    .brand { display: flex; align-items: center; gap: 12px; }
    .brand img { width: 38px; height: 38px; border-radius: 8px; object-fit: contain; }
    h1 { margin: 0; font-size: 20px; font-weight: 700; color: #0f172a; }
    .meta { margin-top: 3px; font-size: 12px; color: #475569; }
    .date-pill {
      font-size: 11px;
      font-weight: 600;
      color: #4f46e5;
      background: #eef2ff;
      border: 1px solid #c7d2fe;
      padding: 4px 10px;
      border-radius: 999px;
      white-space: nowrap;
    }
    .summary-box {
      padding: 14px 16px;
      margin-bottom: 18px;
      border-radius: 10px;
      background: #f0f9ff;
      border: 1px solid #bae6fd;
      border-left: 4px solid #0284c7;
    }
    .section-label {
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #0369a1;
      margin-bottom: 4px;
    }
    .section { margin-top: 18px; }
    .section-title { margin: 0 0 10px; font-size: 15px; font-weight: 700; color: #0f172a; }
    .card {
      padding: 14px 16px;
      border-radius: 10px;
      border: 1px solid #e2e8f0;
      background: #ffffff;
      margin-bottom: 12px;
      break-inside: avoid;
    }
    .card-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 10px;
    }
    .participant-name { font-size: 14px; font-weight: 700; }
    .status-pill {
      font-size: 11px;
      font-weight: 600;
      padding: 2px 9px;
      border-radius: 999px;
      background: #f1f5f9;
      color: #334155;
      text-transform: capitalize;
    }
    .rows { display: flex; flex-direction: column; gap: 7px; }
    .row { padding: 7px 10px; border-radius: 7px; font-size: 12.5px; }
    .row-success { background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; }
    .row-neutral { background: #f8fafc; border: 1px solid #e2e8f0; color: #334155; }
    .row-warn { background: #fffbeb; border: 1px solid #fde68a; color: #92400e; }
    .row-primary { background: #eef2ff; border: 1px solid #c7d2fe; color: #3730a3; }
    .row-error { background: #fff1f2; border: 1px solid #fecdd3; color: #9f1239; }
    .row-info { background: #f0f9ff; border: 1px solid #bae6fd; color: #075985; }
    .badge {
      display: inline-block;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 11px;
      font-weight: 700;
      padding: 1px 7px;
      border-radius: 5px;
      background: #e0e7ff;
      color: #3730a3;
      border: 1px solid #c7d2fe;
    }
    .tag {
      display: inline-block;
      font-size: 11px;
      font-weight: 600;
      padding: 1px 8px;
      border-radius: 999px;
      background: #f1f5f9;
      color: #475569;
    }
    .notes-group { margin-bottom: 14px; }
    .notes-speaker { font-size: 13px; font-weight: 700; margin-bottom: 8px; color: #1e293b; }
    .note-card {
      padding: 10px 12px;
      margin-bottom: 8px;
      border-radius: 8px;
      border: 1px solid #e2e8f0;
      border-left: 3px solid #94a3b8;
      background: #f8fafc;
      break-inside: avoid;
    }
    .note-card.has-key { border-left-color: #6366f1; }
    .note-tags { margin-bottom: 6px; display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
    .note-body { white-space: pre-wrap; color: #1e293b; line-height: 1.6; }
    .pre-text { white-space: pre-wrap; color: #1e293b; line-height: 1.65; }
    .action-list { margin: 0; padding-left: 18px; }
    .action-list li { margin-bottom: 4px; }
    .muted { color: #64748b; font-size: 12px; }
  </style>
</head>
<body>
  <header class="header">
    <div class="brand">
      <img src="${esc(logoUrl)}" alt="DSA" />
      <div>
        <h1>${esc(r.title)}</h1>
        <div class="meta">${esc(when(r.approved_at))} &middot; Approved by <strong>${esc(r.approved_by)}</strong></div>
      </div>
    </div>
    <span class="date-pill">${esc(r.date)}</span>
  </header>

  <div class="summary-box">
    <div class="section-label">Executive Summary</div>
    <div>${esc(r.executive_summary)}</div>
  </div>

  ${participantsHtml}
  ${notesHtml}
  ${actionsHtml}
  ${organiserHtml}
</body>
</html>`;
}

function exportReportPdf(r: ApprovedReport): void {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument;
  const win = iframe.contentWindow;
  if (!doc || !win) {
    iframe.remove();
    return;
  }

  doc.open();
  doc.write(buildReportPrintHtml(r));
  doc.close();

  const cleanup = () => {
    window.setTimeout(() => iframe.remove(), 500);
  };
  win.addEventListener('afterprint', cleanup, { once: true });

  const triggerPrint = () => {
    win.focus();
    win.print();
  };
  const img = doc.querySelector('img');
  if (img && !img.complete) {
    img.addEventListener('load', triggerPrint, { once: true });
    img.addEventListener('error', triggerPrint, { once: true });
  } else {
    window.setTimeout(triggerPrint, 80);
  }
}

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
                    <Button
                      size="small"
                      variant="contained"
                      startIcon={<PictureAsPdfRoundedIcon />}
                      onClick={() => exportReportPdf(selected)}
                    >
                      Export PDF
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
                <Stack spacing={2.5}>
                  {selected.summary_document && (
                    <Box
                      sx={{
                        p: 2.5,
                        borderRadius: 2.5,
                        bgcolor: alpha('#6366F1', 0.08),
                        border: `1px solid ${alpha('#6366F1', 0.28)}`,
                      }}
                    >
                      <Typography variant="subtitle1" fontWeight={700} gutterBottom>
                        Summary (AI-written, check before sharing)
                      </Typography>
                      <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', fontSize: '0.9rem', lineHeight: 1.75, color: '#e2e8f0' }}>
                        {selected.summary_document}
                      </Typography>
                    </Box>
                  )}
                  {/* Detailed notes are only needed when there is no summary. */}
                  {!selected.summary_document && selected.participants.map((p) => (
                    <Box
                      key={p.participant}
                      sx={{
                        p: 2.25,
                        borderRadius: 3,
                        bgcolor: 'rgba(9, 13, 22, 0.5)',
                        border: '1px solid rgba(148, 163, 184, 0.14)',
                      }}
                    >
                      <Stack direction="row" justifyContent="space-between" alignItems="center" mb={1.75}>
                        <Stack direction="row" spacing={1.25} alignItems="center">
                          <UserAvatar name={p.participant} size={32} />
                          <Typography variant="subtitle1" fontWeight={700}>
                            {p.participant}
                          </Typography>
                        </Stack>
                        <StatusPill
                          label={p.status}
                          tone={p.status === 'completed' ? 'success' : p.status === 'skipped' ? 'warning' : 'neutral'}
                        />
                      </Stack>

                      <Stack spacing={1.1}>
                        {p.verified.map((line, i) => (
                          <Stack
                            key={`v${i}`}
                            direction="row"
                            spacing={1.25}
                            alignItems="flex-start"
                            sx={{
                              px: 1.5,
                              py: 1,
                              borderRadius: 2,
                              bgcolor: alpha('#10B981', 0.08),
                              border: `1px solid ${alpha('#10B981', 0.2)}`,
                            }}
                          >
                            <VerifiedOutlinedIcon sx={{ fontSize: 17, color: 'success.main', mt: 0.2, flexShrink: 0 }} />
                            <Typography variant="body2" color="success.light" sx={{ lineHeight: 1.55 }}>
                              <strong>Verified:</strong> {line}
                            </Typography>
                          </Stack>
                        ))}
                        {p.reported.map((line, i) => (
                          <Stack
                            key={`r${i}`}
                            direction="row"
                            spacing={1.25}
                            alignItems="flex-start"
                            sx={{
                              px: 1.5,
                              py: 1,
                              borderRadius: 2,
                              bgcolor: 'rgba(148, 163, 184, 0.06)',
                              border: '1px solid rgba(148, 163, 184, 0.12)',
                            }}
                          >
                            <RadioButtonCheckedIcon sx={{ fontSize: 17, color: 'text.secondary', mt: 0.2, flexShrink: 0 }} />
                            <Typography variant="body2" sx={{ lineHeight: 1.55 }}>
                              <strong>Reported:</strong> {line}
                            </Typography>
                          </Stack>
                        ))}
                        {p.needs_confirmation.map((line, i) => (
                          <Stack
                            key={`n${i}`}
                            direction="row"
                            spacing={1.25}
                            alignItems="flex-start"
                            sx={{
                              px: 1.5,
                              py: 1,
                              borderRadius: 2,
                              bgcolor: alpha('#F59E0B', 0.08),
                              border: `1px solid ${alpha('#F59E0B', 0.24)}`,
                            }}
                          >
                            <WarningAmberRoundedIcon sx={{ fontSize: 17, color: 'warning.main', mt: 0.2, flexShrink: 0 }} />
                            <Typography variant="body2" color="warning.light" sx={{ lineHeight: 1.55 }}>
                              <strong>Needs confirmation:</strong> {line}
                            </Typography>
                          </Stack>
                        ))}
                        {p.today_plan.map((line, i) => (
                          <Stack
                            key={`t${i}`}
                            direction="row"
                            spacing={1.25}
                            alignItems="flex-start"
                            sx={{
                              px: 1.5,
                              py: 1,
                              borderRadius: 2,
                              bgcolor: alpha('#6366F1', 0.08),
                              border: `1px solid ${alpha('#6366F1', 0.2)}`,
                            }}
                          >
                            <ArrowForwardRoundedIcon sx={{ fontSize: 17, color: 'primary.light', mt: 0.2, flexShrink: 0 }} />
                            <Typography variant="body2" sx={{ color: '#e2e8f0', lineHeight: 1.55 }}>
                              <strong>Today:</strong> {line}
                            </Typography>
                          </Stack>
                        ))}
                        {p.blockers.map((b, i) => (
                          <Stack
                            key={`b${i}`}
                            direction="row"
                            spacing={1.25}
                            alignItems="flex-start"
                            sx={{
                              px: 1.5,
                              py: 1,
                              borderRadius: 2,
                              bgcolor: alpha('#F43F5E', 0.09),
                              border: `1px solid ${alpha('#F43F5E', 0.25)}`,
                            }}
                          >
                            <WarningAmberRoundedIcon sx={{ fontSize: 17, color: 'error.main', mt: 0.2, flexShrink: 0 }} />
                            <Typography variant="body2" color="error.light" sx={{ lineHeight: 1.55 }}>
                              <strong>Blocker:</strong> {b.description}
                              {b.related_team ? ` (${b.related_team})` : ''}
                            </Typography>
                          </Stack>
                        ))}
                        {p.suggested_jira_updates.map((s, i) => (
                          <Stack
                            key={`s${i}`}
                            direction="row"
                            spacing={1}
                            alignItems="center"
                            flexWrap="wrap"
                            useFlexGap
                            sx={{
                              px: 1.5,
                              py: 1,
                              borderRadius: 2,
                              bgcolor: alpha('#38BDF8', 0.08),
                              border: `1px solid ${alpha('#38BDF8', 0.2)}`,
                            }}
                          >
                            <AutoFixHighOutlinedIcon sx={{ fontSize: 17, color: 'info.main', flexShrink: 0 }} />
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
                    <Box
                      sx={{
                        p: 2.25,
                        borderRadius: 3,
                        bgcolor: 'rgba(9, 13, 22, 0.55)',
                        border: '1px solid rgba(148, 163, 184, 0.14)',
                      }}
                    >
                      <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between" mb={2}>
                        <Stack direction="row" spacing={1} alignItems="center">
                          <ForumOutlinedIcon sx={{ fontSize: 19, color: '#a78bfa' }} />
                          <Typography variant="subtitle1" fontWeight={700}>
                            Participant Notes &amp; Captions
                          </Typography>
                        </Stack>
                        <Chip
                          size="small"
                          label={`${selected.participants.reduce((sum, p) => sum + (p.notes?.length ?? 0), 0)} entries`}
                          sx={{ bgcolor: 'rgba(148, 163, 184, 0.12)', color: 'text.secondary' }}
                        />
                      </Stack>

                      <Stack spacing={2.25}>
                        {selected.participants
                          .filter((p) => p.notes?.length)
                          .map((p) => (
                            <Box key={`notes-${p.participant}`}>
                              <Stack direction="row" spacing={1} alignItems="center" mb={1.25}>
                                <UserAvatar name={p.participant} size={26} />
                                <Typography variant="subtitle2" fontWeight={700} sx={{ color: '#f8fafc' }}>
                                  {p.participant}
                                </Typography>
                              </Stack>

                              <Stack spacing={1.25}>
                                {(p.notes ?? []).map((raw, i) => {
                                  const { issueKey, label, body } = parseNote(raw);
                                  return (
                                    <Box
                                      key={`${p.participant}-${i}`}
                                      sx={{
                                        p: 1.75,
                                        borderRadius: 2.5,
                                        bgcolor: 'rgba(17, 24, 39, 0.85)',
                                        border: '1px solid rgba(148, 163, 184, 0.14)',
                                        borderLeft: `3px solid ${issueKey ? '#6366f1' : '#94a3b8'}`,
                                      }}
                                    >
                                      {(issueKey || label) && (
                                        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap mb={0.9}>
                                          {issueKey && <IssueKeyBadge issueKey={issueKey} />}
                                          {label && (
                                            <Chip
                                              size="small"
                                              label={label}
                                              sx={{
                                                height: 22,
                                                fontSize: '0.72rem',
                                                fontWeight: 600,
                                                bgcolor: 'rgba(148, 163, 184, 0.14)',
                                                color: '#cbd5e1',
                                              }}
                                            />
                                          )}
                                        </Stack>
                                      )}
                                      <Typography
                                        variant="body2"
                                        sx={{
                                          fontSize: '0.9rem',
                                          lineHeight: 1.7,
                                          color: '#e2e8f0',
                                          whiteSpace: 'pre-wrap',
                                        }}
                                      >
                                        {body}
                                      </Typography>
                                    </Box>
                                  );
                                })}
                              </Stack>
                            </Box>
                          ))}
                      </Stack>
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
