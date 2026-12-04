using System.Net.Http.Json;
using System.Text.Json;

namespace DsaTeamsBot;

public sealed record UtteranceReply(string? Say, string State, string? CurrentSpeaker, bool Ignored, bool Complete);

/// <summary>Talks to the Python DSA backend. Authenticates with the shared X-Adapter-Key secret.</summary>
public sealed class BackendClient
{
    private static readonly JsonSerializerOptions Json = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower,
        PropertyNameCaseInsensitive = true,
    };

    private readonly HttpClient _http;

    public BackendClient(HttpClient http) => _http = http;

    /// <summary>Send recognised speech to the conversation engine and get back what the bot should say.</summary>
    public async Task<UtteranceReply?> PostUtteranceAsync(string meetingId, string? speaker, string text, CancellationToken ct)
    {
        var response = await _http.PostAsJsonAsync($"/api/meetings/{meetingId}/utterances", new { speaker, text }, Json, ct);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<UtteranceReply>(Json, ct);
    }

    /// <summary>Report call lifecycle events: joined | left | error.</summary>
    public async Task PostEventAsync(string meetingId, string type, string? callId, string? detail, CancellationToken ct)
    {
        var response = await _http.PostAsJsonAsync($"/api/meetings/{meetingId}/adapter-events", new { type, call_id = callId, detail }, Json, ct);
        response.EnsureSuccessStatusCode();
    }
}
