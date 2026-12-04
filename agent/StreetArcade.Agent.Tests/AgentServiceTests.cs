using System.Net;
using System.Text;

namespace StreetArcade.Agent.Tests;

public class AgentServiceTests
{
    /// <summary>Backend de mentira: hello responde a config; 1ª conexão SSE entrega pacotes e cai; 2ª é 401.</summary>
    sealed class FakeBackend : HttpMessageHandler
    {
        public int SseCalls;
        public string Sse = "";
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken ct)
        {
            if (r.Method == HttpMethod.Post && r.RequestUri!.AbsolutePath == "/api/agent/hello")
                return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new StringContent("{\"totemId\":\"t1\",\"name\":\"PC do evento\",\"maxPlayers\":2,\"paused\":false}", Encoding.UTF8, "application/json"),
                });
            if (r.RequestUri!.AbsolutePath == "/api/agent/events")
                return Task.FromResult(++SseCalls == 1
                    ? new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(Sse, Encoding.UTF8, "text/event-stream") }
                    : new HttpResponseMessage(HttpStatusCode.Unauthorized));
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.NotFound));
        }
    }

    [Fact]
    public async Task HelloCriaOsControles_PacotesMexemNoControle_EQuedaDaConexaoZera()
    {
        var pads = new List<FakePad>();
        var backend = new FakeBackend
        {
            Sse = "data: {\"type\":\"hello\",\"maxPlayers\":2}\n\n" +
                  "data: {\"type\":\"player_join\",\"pid\":\"aaaa1111\"}\n\n" +
                  "data: {\"a\":\"btn_A\",\"pid\":\"aaaa1111\",\"s\":1}\n\n" +
                  "data: {\"a\":\"stick_L\",\"pid\":\"aaaa1111\",\"x\":1,\"y\":0}\n\n" +
                  "data: lixo que não é json\n\n",
        };
        var cfg = new AgentConfig { BackendUrl = "http://backend/", TotemId = Guid.NewGuid().ToString(), Key = "k" };
        var snapshots = new List<(bool A, short StickX)>();
        var states = new List<Connection>();
        var log = new List<string>();
        using var svc = new AgentService(cfg, n => Enumerable.Range(0, n).Select(_ => { var p = new FakePad(); pads.Add(p); return (IPadSink)p; }).ToArray(), backend);
        svc.StateChanged += s =>
        {
            states.Add(s);
            // No instante em que a conexão cai o estado do controle 1 é zerado (checado já dentro do evento de queda).
            if (s == Connection.Disconnected && pads.Count > 0) snapshots.Add((pads[0].Down.Contains(PadButton.A), pads[0].Sticks.TryGetValue(PadSide.Left, out var st) ? st.X : (short)0));
        };
        svc.Log += log.Add;
        svc.Start();

        var deadline = DateTime.UtcNow.AddSeconds(5);
        while (svc.State != Connection.Unauthorized && DateTime.UtcNow < deadline) await Task.Delay(20);

        Assert.Equal(Connection.Unauthorized, svc.State);
        Assert.Equal(2, pads.Count);                       // 2 controles criados de uma vez
        Assert.Contains(Connection.Connected, states);
        Assert.Single(snapshots);
        Assert.Equal((false, (short)0), snapshots[0]);     // a queda zerou o botão e o stick
        Assert.Contains(log, l => l.Contains("aaaa1111 → controle 1"));   // o pacote chegou antes da queda
        Assert.True(pads[0].Resets > 0);
    }
}
