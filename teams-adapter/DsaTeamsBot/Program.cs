using System.Security.Cryptography;
using System.Text;
using DsaTeamsBot;

var builder = WebApplication.CreateBuilder(args);

var backendUrl = builder.Configuration["Backend:BaseUrl"] ?? "http://localhost:8000";
var backendSecret = builder.Configuration["Backend:SharedSecret"] ?? "";
var adapterSecret = builder.Configuration["Adapter:SharedSecret"] ?? "";
var platformName = (builder.Configuration["Adapter:MediaPlatform"] ?? "console").ToLowerInvariant();

builder.Services.AddHttpClient<BackendClient>(http =>
{
    http.BaseAddress = new Uri(backendUrl);
    if (backendSecret.Length > 0) http.DefaultRequestHeaders.Add("X-Adapter-Key", backendSecret);
});

if (platformName == "teams") builder.Services.AddSingleton<IMediaPlatform, GraphMediaPlatform>();
else builder.Services.AddSingleton<IMediaPlatform, ConsoleMediaPlatform>();
builder.Services.AddSingleton<CallHandler>();
builder.Services.AddSingleton<AudioHandler>();

var app = builder.Build();

// The backend authenticates to this adapter with a shared secret (when configured).
app.Use(async (context, next) =>
{
    if (adapterSecret.Length > 0 && context.Request.Path.StartsWithSegments("/api"))
    {
        var supplied = context.Request.Headers["X-Adapter-Key"].ToString();
        var ok = CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(supplied), Encoding.UTF8.GetBytes(adapterSecret));
        if (!ok)
        {
            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
            return;
        }
    }
    await next();
});

app.MapGet("/health", () => Results.Ok(new { status = "ok", mediaPlatform = platformName }));

app.MapPost("/api/calls/join", async (JoinRequest request, CallHandler calls, CancellationToken ct) =>
{
    try
    {
        var callId = await calls.JoinAsync(request.MeetingId, request.JoinUrl, ct);
        return Results.Ok(new { callId });
    }
    catch (ArgumentException ex) { return Results.BadRequest(new { detail = ex.Message }); }
    catch (NotSupportedException ex) { return Results.Json(new { detail = ex.Message }, statusCode: StatusCodes.Status501NotImplemented); }
});

app.MapPost("/api/calls/{callId}/say", async (string callId, SayRequest request, CallHandler calls, CancellationToken ct) =>
{
    try { await calls.SayAsync(callId, request.Text, ct); return Results.NoContent(); }
    catch (KeyNotFoundException) { return Results.NotFound(); }
});

app.MapPost("/api/calls/{callId}/leave", async (string callId, CallHandler calls, CancellationToken ct) =>
{
    try { await calls.LeaveAsync(callId, ct); return Results.NoContent(); }
    catch (KeyNotFoundException) { return Results.NotFound(); }
});

// Development only: pretend speech was recognised, exactly as the Teams media pipeline would deliver it.
if (platformName == "console")
{
    app.MapPost("/api/dev/utterance", async (DevUtterance request, AudioHandler audio, CancellationToken ct) =>
    {
        await audio.OnRecognizedSpeechAsync(request.CallId, request.Speaker, request.Text, ct);
        return Results.NoContent();
    });
}

app.Run();

public sealed record JoinRequest(string MeetingId, string JoinUrl);
public sealed record SayRequest(string Text);
public sealed record DevUtterance(string CallId, string? Speaker, string Text);
