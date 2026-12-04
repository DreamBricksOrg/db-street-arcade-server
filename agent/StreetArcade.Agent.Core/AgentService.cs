namespace StreetArcade.Agent;

/// <summary>Liga tudo: hello → controles virtuais → SSE do backend → PadManager. Sem nenhuma tela.</summary>
public sealed class AgentService : IDisposable
{
    public const string Version = "1.0.0";

    readonly AgentConfig _cfg;
    readonly Func<int, IPadSink[]> _makePads;
    readonly HttpClient _http;
    readonly CancellationTokenSource _cts = new();
    readonly object _lock = new();
    PadManager? _manager;
    Task? _run;

    public BackendClient Backend { get; }
    public Connection State { get; private set; } = Connection.Connecting;
    public int Pads => _manager?.Count ?? 0;
    public int InUse => _manager?.InUse ?? 0;

    public event Action<string>? Log;
    public event Action<Connection>? StateChanged;

    public AgentService(AgentConfig cfg, Func<int, IPadSink[]> makePads, HttpMessageHandler? handler = null)
    {
        _cfg = cfg; _makePads = makePads;
        _http = handler is null ? new HttpClient { Timeout = Timeout.InfiniteTimeSpan } : new HttpClient(handler) { Timeout = Timeout.InfiniteTimeSpan };
        Backend = new BackendClient(handler is null ? new HttpClient { Timeout = TimeSpan.FromSeconds(10) } : new HttpClient(handler, false) { Timeout = TimeSpan.FromSeconds(10) }, cfg);
    }

    public void Start() => _run = Task.Run(RunAsync);

    async Task RunAsync()
    {
        var ct = _cts.Token;
        _ = TickAsync(ct);

        // Sem rede no boot do PC: tenta de novo até conseguir (ou até a chave ser recusada).
        TotemInfo info;
        while (true)
        {
            try { info = await Backend.HelloAsync(Version, ct); break; }
            catch (InvalidOperationException ex) { Log?.Invoke(ex.Message); SetState(Connection.Unauthorized); return; }
            catch (OperationCanceledException) { return; }
            catch (Exception ex)
            {
                Log?.Invoke($"Backend inacessível ({ex.Message}); tentando de novo em 5 s");
                try { await Task.Delay(5000, ct); } catch (OperationCanceledException) { return; }
            }
        }
        Log?.Invoke($"Totem \"{info.Name}\" · {info.MaxPlayers} controle(s)");
        Rebuild(info.MaxPlayers);

        var sse = new SseClient(_http, new Uri(_cfg.BackendUri, "api/agent/events"), _cfg.Key, OnData, s =>
        {
            if (s != Connection.Connected) _manager?.ResetAll();   // sem conexão ninguém controla nada
            SetState(s);
        });
        await sse.RunAsync(ct);
    }

    void OnData(string json)
    {
        var p = Packet.Parse(json);
        if (p is null) return;
        lock (_lock)
        {
            if (p.Type == "hello" && p.MaxPlayers is int n && n != _manager?.Count) { Rebuild(n); return; }
            _manager?.Handle(p);
        }
    }

    /// <summary>Cria N controles de uma vez e os mantém: o índice do XInput (jogador 1…4) não muda quando alguém sai.</summary>
    void Rebuild(int count)
    {
        count = Math.Clamp(count, 1, 4);
        lock (_lock)
        {
            _manager?.Dispose();
            var m = new PadManager(_makePads(count));
            m.Log += s => Log?.Invoke(s);
            _manager = m;
        }
    }

    async Task TickAsync(CancellationToken ct)
    {
        try { while (true) { await Task.Delay(1000, ct); lock (_lock) _manager?.Tick(); } }
        catch (OperationCanceledException) { }
    }

    void SetState(Connection s)
    {
        if (State == s) return;
        State = s;
        Log?.Invoke(s switch
        {
            Connection.Connected => "Conectado ao backend",
            Connection.Disconnected => "Conexão perdida; controles zerados, reconectando…",
            Connection.Unauthorized => "Chave recusada: o totem foi removido ou a chave trocada. Reconfigure o agente.",
            _ => "Conectando…",
        });
        StateChanged?.Invoke(s);
    }

    public void Dispose()
    {
        _cts.Cancel();
        try { _run?.Wait(2000); } catch { /* cancelado */ }
        lock (_lock) { _manager?.Dispose(); _manager = null; }
        _http.Dispose();
    }
}
