using System.Collections.Concurrent;

namespace DsaTeamsBot;

/// <summary>Everything the adapter needs from the meeting platform. Teams specifics live behind this seam.</summary>
public interface IMediaPlatform
{
    /// <summary>Join an existing, explicitly supplied meeting. Returns a call id.</summary>
    Task<string> JoinAsync(string meetingId, string joinUrl, CancellationToken ct);

    /// <summary>Speak text into the meeting (text-to-speech played into the call).</summary>
    Task SpeakAsync(string callId, string text, CancellationToken ct);

    Task LeaveAsync(string callId, CancellationToken ct);
}

/// <summary>
/// Local development platform: no Teams involved. Joining just allocates a call id and "speech" is
/// written to the log. Combine with POST /api/dev/utterance to rehearse the adapter-to-backend loop.
/// </summary>
public sealed class ConsoleMediaPlatform : IMediaPlatform
{
    private readonly ILogger<ConsoleMediaPlatform> _log;
    private readonly ConcurrentDictionary<string, string> _calls = new();

    public ConsoleMediaPlatform(ILogger<ConsoleMediaPlatform> log) => _log = log;

    public Task<string> JoinAsync(string meetingId, string joinUrl, CancellationToken ct)
    {
        var callId = Guid.NewGuid().ToString("N");
        _calls[callId] = meetingId;
        _log.LogInformation("[console] joined meeting {MeetingId} as call {CallId}", meetingId, callId);
        return Task.FromResult(callId);
    }

    public Task SpeakAsync(string callId, string text, CancellationToken ct)
    {
        _log.LogInformation("[console] DSA says: {Text}", text);
        return Task.CompletedTask;
    }

    public Task LeaveAsync(string callId, CancellationToken ct)
    {
        _calls.TryRemove(callId, out _);
        _log.LogInformation("[console] left call {CallId}", callId);
        return Task.CompletedTask;
    }
}
