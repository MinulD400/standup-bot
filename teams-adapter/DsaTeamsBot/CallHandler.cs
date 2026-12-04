using System.Collections.Concurrent;

namespace DsaTeamsBot;

/// <summary>Tracks active calls and reports their lifecycle to the backend.</summary>
public sealed class CallHandler
{
    private readonly IMediaPlatform _platform;
    private readonly BackendClient _backend;
    private readonly ILogger<CallHandler> _log;
    private readonly ConcurrentDictionary<string, string> _callToMeeting = new();

    public CallHandler(IMediaPlatform platform, BackendClient backend, ILogger<CallHandler> log)
    {
        _platform = platform;
        _backend = backend;
        _log = log;
    }

    public bool TryGetMeeting(string callId, out string meetingId) => _callToMeeting.TryGetValue(callId, out meetingId!);

    public async Task<string> JoinAsync(string meetingId, string joinUrl, CancellationToken ct)
    {
        if (!Uri.TryCreate(joinUrl, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps)
            throw new ArgumentException("joinUrl must be an https Teams meeting link.");

        var callId = await _platform.JoinAsync(meetingId, joinUrl, ct);
        _callToMeeting[callId] = meetingId;
        await SafeEventAsync(meetingId, "joined", callId, null, ct);
        return callId;
    }

    public async Task SayAsync(string callId, string text, CancellationToken ct)
    {
        if (!_callToMeeting.ContainsKey(callId)) throw new KeyNotFoundException("Unknown call.");
        await _platform.SpeakAsync(callId, text, ct);
    }

    public async Task LeaveAsync(string callId, CancellationToken ct)
    {
        if (!_callToMeeting.TryRemove(callId, out var meetingId)) throw new KeyNotFoundException("Unknown call.");
        await _platform.LeaveAsync(callId, ct);
        await SafeEventAsync(meetingId, "left", callId, null, ct);
    }

    public Task ReportErrorAsync(string callId, string detail, CancellationToken ct) =>
        TryGetMeeting(callId, out var meetingId) ? SafeEventAsync(meetingId, "error", callId, detail, ct) : Task.CompletedTask;

    private async Task SafeEventAsync(string meetingId, string type, string? callId, string? detail, CancellationToken ct)
    {
        try { await _backend.PostEventAsync(meetingId, type, callId, detail, ct); }
        catch (Exception ex) { _log.LogWarning(ex, "Could not report '{Type}' event for meeting {MeetingId}", type, meetingId); }
    }
}
