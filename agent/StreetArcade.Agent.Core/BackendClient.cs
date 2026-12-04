using System.Net.Http.Json;
using System.Text.Json;

namespace StreetArcade.Agent;

public sealed record TotemInfo(string TotemId, string Name, int MaxPlayers, bool Paused);
public sealed record QueueInfo(int Sessions, int Waiting, int MaxPlayers, bool Paused);

/// <summary>Chamadas REST do agente (hello, QR e fila), sempre com a chave do totem.</summary>
public sealed class BackendClient
{
    readonly HttpClient _http;
    readonly AgentConfig _cfg;

    public BackendClient(HttpClient http, AgentConfig cfg) { _http = http; _cfg = cfg; }

    HttpRequestMessage Req(HttpMethod m, string path)
    {
        var r = new HttpRequestMessage(m, new Uri(_cfg.BackendUri, path));
        r.Headers.Add("X-Totem-Key", _cfg.Key);
        return r;
    }

    /// <summary>Registra a versão e devolve a config do totem. 401 → InvalidOperationException.</summary>
    public async Task<TotemInfo> HelloAsync(string version, CancellationToken ct = default)
    {
        using var r = Req(HttpMethod.Post, "api/agent/hello");
        r.Content = JsonContent.Create(new { version });
        using var res = await _http.SendAsync(r, ct).ConfigureAwait(false);
        if (res.StatusCode == System.Net.HttpStatusCode.Unauthorized)
            throw new InvalidOperationException("Chave inválida ou totem removido: cadastre o agente de novo.");
        res.EnsureSuccessStatusCode();
        using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync(ct).ConfigureAwait(false));
        var j = doc.RootElement;
        return new TotemInfo(j.GetProperty("totemId").GetString()!, j.GetProperty("name").GetString() ?? "",
            j.GetProperty("maxPlayers").GetInt32(), j.TryGetProperty("paused", out var p) && p.GetBoolean());
    }

    public async Task<byte[]> QrAsync(CancellationToken ct = default)
    {
        using var res = await _http.GetAsync(new Uri(_cfg.BackendUri, $"api/totems/{_cfg.TotemId}/qr"), ct).ConfigureAwait(false);
        res.EnsureSuccessStatusCode();
        return await res.Content.ReadAsByteArrayAsync(ct).ConfigureAwait(false);
    }

    public async Task<QueueInfo> QueueAsync(CancellationToken ct = default)
    {
        using var r = Req(HttpMethod.Get, $"api/totems/{_cfg.TotemId}/queue");
        using var res = await _http.SendAsync(r, ct).ConfigureAwait(false);
        res.EnsureSuccessStatusCode();
        using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync(ct).ConfigureAwait(false));
        var j = doc.RootElement;
        return new QueueInfo(
            j.TryGetProperty("sessions", out var s) ? s.GetArrayLength() : 0,
            j.TryGetProperty("queue", out var q) ? q.GetArrayLength() : 0,
            j.TryGetProperty("maxPlayers", out var m) ? m.GetInt32() : 0,
            j.TryGetProperty("paused", out var p) && p.GetBoolean());
    }
}
