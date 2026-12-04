namespace DsaTeamsBot;

/// <summary>
/// Placeholder for the real Microsoft Teams application-hosted media bot.
///
/// NOT IMPLEMENTED. It requires, outside of this repository:
///   1. An Azure Bot / Entra app registration with the Graph calling permissions (for example
///      Calls.JoinGroupCall.All and Calls.AccessMedia.All) and *tenant admin consent*.
///   2. A Windows host (Azure VM or Cloud Service) with a public IP, DNS name and TLS certificate.
///   3. The Microsoft.Graph.Communications.* and Microsoft.Skype.Bots.Media packages.
///   4. Tenant approval of what may be processed and retained (see the privacy notes in the README).
///
/// Implementation outline:
///   JoinAsync  -> ICommunicationsClient.Calls().AddAsync(JoinMeetingParameters) with the meeting's
///                 join URL, an AudioSocket and the "bot is an AI assistant" disclosure in the meeting chat.
///   Audio in   -> AudioSocket.AudioMediaReceived -> stream to speech-to-text -> AudioHandler.OnRecognizedSpeechAsync.
///   SpeakAsync -> synthesize speech and push PCM frames with AudioSocket.Send.
///   LeaveAsync -> call.DeleteAsync().
/// </summary>
public sealed class GraphMediaPlatform : IMediaPlatform
{
    private static NotSupportedException NotReady() =>
        new("GraphMediaPlatform is not implemented yet. Set Adapter:MediaPlatform to 'console' for local development.");

    public Task<string> JoinAsync(string meetingId, string joinUrl, CancellationToken ct) => throw NotReady();

    public Task SpeakAsync(string callId, string text, CancellationToken ct) => throw NotReady();

    public Task LeaveAsync(string callId, CancellationToken ct) => throw NotReady();
}
