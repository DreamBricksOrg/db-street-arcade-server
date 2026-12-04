namespace StreetArcade.Agent;

public enum Connection { Connecting, Connected, Disconnected, Unauthorized }

/// <summary>
/// Conexão SSE de SAÍDA com o backend (funciona atrás de NAT, sem abrir porta). Reconecta com
/// backoff (1 s → 30 s); sem nenhuma linha (nem o ping de 15 s do servidor) por IdleTimeout,
/// considera a conexão morta. 401 = chave inválida ou totem removido: para de tentar.
/// </summary>
public sealed class SseClient
{
    readonly HttpClient _http;
    readonly Uri _url;
    readonly string _key;
    readonly Action<string> _onData;
    readonly Action<Connection> _onState;

    public TimeSpan MinBackoff { get; init; } = TimeSpan.FromSeconds(1);
    public TimeSpan MaxBackoff { get; init; } = TimeSpan.FromSeconds(30);
    public TimeSpan IdleTimeout { get; init; } = TimeSpan.FromSeconds(45);

    public SseClient(HttpClient http, Uri url, string key, Action<string> onData, Action<Connection> onState)
    {
        _http = http; _url = url; _key = key; _onData = onData; _onState = onState;
    }

    public async Task RunAsync(CancellationToken ct)
    {
        var delay = MinBackoff;
        while (!ct.IsCancellationRequested)
        {
            _onState(Connection.Connecting);
            try
            {
                using var req = new HttpRequestMessage(HttpMethod.Get, _url);
                req.Headers.Add("X-Totem-Key", _key);
                req.Headers.Accept.ParseAdd("text/event-stream");
                using var res = await _http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct).ConfigureAwait(false);
                if (res.StatusCode == System.Net.HttpStatusCode.Unauthorized)
                {
                    _onState(Connection.Unauthorized);
                    return;
                }
                res.EnsureSuccessStatusCode();
                _onState(Connection.Connected);
                delay = MinBackoff;
                await ReadAsync(await res.Content.ReadAsStreamAsync(ct).ConfigureAwait(false), ct).ConfigureAwait(false);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { break; }
            catch (Exception) { /* rede caiu, servidor reiniciou, ocioso demais: reconecta */ }

            _onState(Connection.Disconnected);
            try { await Task.Delay(delay, ct).ConfigureAwait(false); }
            catch (OperationCanceledException) { break; }
            delay = TimeSpan.FromTicks(Math.Min(MaxBackoff.Ticks, delay.Ticks * 2));
        }
    }

    async Task ReadAsync(Stream stream, CancellationToken ct)
    {
        using var reader = new StreamReader(stream);
        while (true)
        {
            using var idle = CancellationTokenSource.CreateLinkedTokenSource(ct);
            idle.CancelAfter(IdleTimeout);
            var line = await reader.ReadLineAsync(idle.Token).ConfigureAwait(false);
            if (line is null) return;                       // servidor fechou (ex.: chave trocada)
            if (line.StartsWith("data:", StringComparison.Ordinal)) _onData(line[5..].TrimStart());
        }
    }
}
