namespace StreetArcade.Agent.Tests;

public class PacketAndConfigTests
{
    [Fact]
    public void LePacotesDoBackend()
    {
        var p = Packet.Parse("{\"sid\":\"s\",\"pid\":\"abcd1234\",\"a\":\"stick_L\",\"x\":0.5,\"y\":-1,\"ts\":123}")!;
        Assert.Equal("abcd1234", p.Pid); Assert.Equal("stick_L", p.Action); Assert.Equal(0.5, p.X); Assert.Equal(-1, p.Y);
        Assert.Equal(1, Packet.Parse("{\"a\":\"btn_A\",\"s\":1}")!.State);
        Assert.Equal(0.0, Packet.Parse("{\"a\":\"trig_R\",\"v\":0}")!.Value);
        var join = Packet.Parse("{\"type\":\"player_join\",\"pid\":\"p\",\"nm\":\"Capivara Veloz\"}")!;
        Assert.Equal("player_join", join.Type); Assert.Equal("Capivara Veloz", join.Nickname);
        Assert.Equal(2, Packet.Parse("{\"type\":\"hello\",\"maxPlayers\":2}")!.MaxPlayers);
    }

    [Theory] [InlineData("nada")] [InlineData("[1,2]")] [InlineData("")] [InlineData("{\"a\":5}")]
    public void LixoViraNullEmVezDeExcecao(string json) => Assert.Null(Packet.Parse(json));

    [Fact]
    public void ConfigValida()
    {
        var c = new AgentConfig { BackendUrl = "https://arcade.exemplo.com/", TotemId = Guid.NewGuid().ToString(), Key = "abc" };
        Assert.Null(c.Validate());
        Assert.Equal("https://arcade.exemplo.com/api/x", new Uri(c.BackendUri, "api/x").ToString());
        Assert.NotNull(new AgentConfig { BackendUrl = "arcade.exemplo.com", TotemId = c.TotemId, Key = "k" }.Validate());
        Assert.NotNull(new AgentConfig { BackendUrl = "ftp://x", TotemId = c.TotemId, Key = "k" }.Validate());
        Assert.NotNull(new AgentConfig { BackendUrl = c.BackendUrl, TotemId = "123", Key = "k" }.Validate());
        Assert.NotNull(new AgentConfig { BackendUrl = c.BackendUrl, TotemId = c.TotemId, Key = " " }.Validate());
    }

    [Fact]
    public void ConfigGravaELe()
    {
        var path = Path.Combine(Path.GetTempPath(), $"sa-agent-{Guid.NewGuid()}", "agent.json");
        try
        {
            Assert.Null(AgentConfig.Load(path));
            new AgentConfig { BackendUrl = "http://localhost:3000", TotemId = Guid.NewGuid().ToString(), Key = "k", QrCorner = "tl" }.Save(path);
            var back = AgentConfig.Load(path)!;
            Assert.Equal("tl", back.QrCorner); Assert.Equal("http://localhost:3000", back.BackendUrl);
            File.WriteAllText(path, "{ isto não é json");
            Assert.Null(AgentConfig.Load(path));
        }
        finally { Directory.Delete(Path.GetDirectoryName(path)!, true); }
    }
}
