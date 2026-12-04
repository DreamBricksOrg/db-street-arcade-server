using System.Net;
using System.Text;

namespace StreetArcade.Agent.Tests;

public class SseClientTests
{
    /// <summary>Respostas roteirizadas, uma por tentativa de conexão.</summary>
    sealed class Script : HttpMessageHandler
    {
        readonly Queue<Func<HttpResponseMessage>> _steps;
        public List<string?> Keys { get; } = new();
        public Script(params Func<HttpResponseMessage>[] steps) => _steps = new(steps);
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken ct)
        {
            Keys.Add(r.Headers.TryGetValues("X-Totem-Key", out var v) ? v.Single() : null);
            if (_steps.Count == 0) throw new HttpRequestException("sem mais respostas");
            return Task.FromResult(_steps.Dequeue()());
        }
    }

    static HttpResponseMessage Stream(string body) => new(HttpStatusCode.OK) { Content = new StringContent(body, Encoding.UTF8, "text/event-stream") };
    static HttpResponseMessage Status(HttpStatusCode c) => new(c);

    static SseClient Make(Script s, List<string> data, List<Connection> states, TimeSpan? idle = null) =>
        new(new HttpClient(s), new Uri("http://x/api/agent/events"), "chave-1", data.Add, states.Add)
        { MinBackoff = TimeSpan.FromMilliseconds(5), MaxBackoff = TimeSpan.FromMilliseconds(20), IdleTimeout = idle ?? TimeSpan.FromSeconds(5) };

    [Fact]
    public async Task EntregaSoAsLinhasData_ComAChaveNoCabecalho_EParaNo401()
    {
        var script = new Script(
            () => Stream("data: {\"type\":\"hello\"}\n\n: ping\n\ndata: {\"a\":\"btn_A\"}\n\n"),
            () => Status(HttpStatusCode.Unauthorized));
        var data = new List<string>(); var states = new List<Connection>();
        await Make(script, data, states).RunAsync(CancellationToken.None);

        Assert.Equal(new[] { "{\"type\":\"hello\"}", "{\"a\":\"btn_A\"}" }, data);
        Assert.Equal(new[] { "chave-1", "chave-1" }, script.Keys);
        Assert.Equal(new[] { Connection.Connecting, Connection.Connected, Connection.Disconnected, Connection.Connecting, Connection.Unauthorized }, states);
    }

    [Fact]
    public async Task ReconectaDepoisDeFalhaDeRede()
    {
        var script = new Script(
            () => throw new HttpRequestException("rede caiu"),
            () => Status(HttpStatusCode.BadGateway),
            () => Stream("data: um\n\n"),
            () => Status(HttpStatusCode.Unauthorized));
        var data = new List<string>(); var states = new List<Connection>();
        await Make(script, data, states).RunAsync(CancellationToken.None);
        Assert.Equal(new[] { "um" }, data);
        Assert.Equal(4, script.Keys.Count);
        Assert.Equal(Connection.Unauthorized, states[^1]);
    }

    [Fact]
    public async Task CancelamentoEncerraSemExcecao()
    {
        var script = new Script(() => Stream("data: a\n\n"), () => Stream("data: b\n\n"), () => Stream("data: c\n\n"));
        using var cts = new CancellationTokenSource();
        var data = new List<string>(); var states = new List<Connection>();
        var client = new SseClient(new HttpClient(script), new Uri("http://x/"), "k", d => { data.Add(d); cts.Cancel(); }, states.Add)
        { MinBackoff = TimeSpan.FromMilliseconds(5) };
        await client.RunAsync(cts.Token);
        Assert.Single(data);
    }

    [Fact]
    public async Task ConexaoMudaSemNenhumaLinhaPorMuitoTempoEConsideradaMorta()
    {
        // Corpo que nunca termina e nunca manda nada: o IdleTimeout derruba e o cliente reconecta.
        var script = new Script(
            () => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StreamContent(new BlockingStream()) },
            () => Status(HttpStatusCode.Unauthorized));
        var data = new List<string>(); var states = new List<Connection>();
        await Make(script, data, states, idle: TimeSpan.FromMilliseconds(100)).RunAsync(CancellationToken.None);
        Assert.Equal(2, script.Keys.Count);
        Assert.Contains(Connection.Disconnected, states);
    }

    sealed class BlockingStream : Stream
    {
        public override bool CanRead => true; public override bool CanSeek => false; public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
        public override void Flush() { }
        public override int Read(byte[] buffer, int offset, int count) { Thread.Sleep(Timeout.Infinite); return 0; }
        public override async ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken ct = default) { await Task.Delay(Timeout.Infinite, ct); return 0; }
        public override long Seek(long o, SeekOrigin s) => throw new NotSupportedException();
        public override void SetLength(long v) => throw new NotSupportedException();
        public override void Write(byte[] b, int o, int c) => throw new NotSupportedException();
    }
}
