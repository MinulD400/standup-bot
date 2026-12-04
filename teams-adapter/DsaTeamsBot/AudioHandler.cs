namespace DsaTeamsBot;

/// <summary>
/// Speech pipeline: recognised text in, spoken reply out.
///
/// Privacy: this class never writes audio or text to disk or a database. Recognised text is forwarded
/// to the backend for the live conversation and then dropped. Microsoft's Cloud Communications API terms
/// restrict recording or persisting meeting media and data derived from it, so keep it that way unless
/// your Microsoft 365 administrator has approved something different.
/// </summary>
public sealed class AudioHandler
{
    private readonly CallHandler _calls;
    private readonly BackendClient _backend;
    private readonly IMediaPlatform _platform;
    private readonly ILogger<AudioHandler> _log;

    public AudioHandler(CallHandler calls, BackendClient backend, IMediaPlatform platform, ILogger<AudioHandler> log)
    {
        _calls = calls;
        _backend = backend;
        _platform = platform;
        _log = log;
    }

    /// <summary>Called by the media platform whenever speech-to-text finalises an utterance.</summary>
    public async Task OnRecognizedSpeechAsync(string callId, string? speaker, string text, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(text) || !_calls.TryGetMeeting(callId, out var meetingId)) return;

        try
        {
            var reply = await _backend.PostUtteranceAsync(meetingId, speaker, text, ct);
            if (reply is { Ignored: false, Say: { Length: > 0 } say })
                await _platform.SpeakAsync(callId, say, ct);
        }
        catch (Exception ex)
        {
            _log.LogError(ex, "Failed to process speech for call {CallId}", callId);
            await _calls.ReportErrorAsync(callId, "Speech processing failed.", ct);
        }
    }
}
