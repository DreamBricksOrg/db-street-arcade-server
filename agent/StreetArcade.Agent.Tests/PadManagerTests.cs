namespace StreetArcade.Agent.Tests;

public class PadManagerTests
{
    static Packet Join(string pid) => new() { Type = "player_join", Pid = pid };
    static Packet Leave(string pid) => new() { Type = "player_leave", Pid = pid };
    static Packet Btn(string pid, string a, int s) => new() { Pid = pid, Action = a, State = s };

    static (PadManager m, FakePad[] pads, Clock clock) Make(int n = 2)
    {
        var pads = Enumerable.Range(0, n).Select(_ => new FakePad()).ToArray();
        var clock = new Clock();
        return (new PadManager(pads, clock.Now, TimeSpan.FromSeconds(10)), pads, clock);
    }

    sealed class Clock { public DateTime T = new(2026, 1, 1); public DateTime Now() => T; }

    [Fact]
    public void CadaJogadorFicaComOPrimeiroControleLivre()
    {
        var (m, pads, _) = Make();
        m.Handle(Join("aaaa")); m.Handle(Join("bbbb"));
        Assert.Equal(0, m.PadOf("aaaa")); Assert.Equal(1, m.PadOf("bbbb"));
        m.Handle(Btn("bbbb", "btn_A", 1));
        Assert.Contains(PadButton.A, pads[1].Down);
        Assert.Empty(pads[0].Down);
    }

    [Fact]
    public void JoinRepetidoNaoGastaOutroControle()
    {
        var (m, _, _) = Make();
        m.Handle(Join("aaaa")); m.Handle(Join("aaaa"));
        Assert.Equal(1, m.InUse);
    }

    [Fact]
    public void SemControleLivreOJogadorExtraEIgnorado()
    {
        var (m, pads, _) = Make(1);
        m.Handle(Join("aaaa")); m.Handle(Join("bbbb"));
        m.Handle(Btn("bbbb", "btn_A", 1));
        Assert.Equal(-1, m.PadOf("bbbb"));
        Assert.Empty(pads[0].Down);
    }

    [Fact]
    public void LeaveNeutralizaELiberaOControleParaOProximo()
    {
        var (m, pads, _) = Make();
        m.Handle(Join("aaaa")); m.Handle(Btn("aaaa", "btn_B", 1)); m.Handle(Btn("aaaa", "trig_R", 1));
        m.Handle(new Packet { Pid = "aaaa", Action = "stick_L", X = 1, Y = 0 });
        m.Handle(Leave("aaaa"));
        Assert.Empty(pads[0].Down); Assert.Empty(pads[0].Sticks); Assert.Empty(pads[0].Triggers);
        Assert.Equal(-1, m.PadOf("aaaa"));
        m.Handle(Join("cccc"));
        Assert.Equal(0, m.PadOf("cccc"));
    }

    [Fact]
    public void InputSemJoinReservaOControle()
    {
        var (m, pads, _) = Make();
        m.Handle(Btn("zzzz", "dpad_left", 1));
        Assert.Equal(0, m.PadOf("zzzz"));
        Assert.Contains(PadButton.DpadLeft, pads[0].Down);
    }

    [Fact]
    public void StickEGatilhoViramEixosDoXInput()
    {
        var (m, pads, _) = Make();
        m.Handle(Join("aaaa"));
        m.Handle(new Packet { Pid = "aaaa", Action = "stick_R", X = 0.5, Y = 1 });
        m.Handle(new Packet { Pid = "aaaa", Action = "trig_L", Value = 1 });
        Assert.Equal(((short)16384, (short)-32767), pads[0].Sticks[PadSide.Right]);
        Assert.Equal(255, pads[0].Triggers[PadSide.Left]);
    }

    [Fact]
    public void PacoteSemDadosOuDeTipoDesconhecidoNaoFazNada()
    {
        var (m, pads, _) = Make();
        m.Handle(Join("aaaa"));
        m.Handle(new Packet { Type = "hello", MaxPlayers = 2 });
        m.Handle(new Packet { Pid = "aaaa", Action = "stick_L" });          // sem x/y
        m.Handle(new Packet { Pid = "aaaa", Action = "btn_nope", State = 1 });
        m.Handle(new Packet { Pid = "aaaa" });
        Assert.Empty(pads[0].Down); Assert.Empty(pads[0].Sticks);
    }

    [Fact]
    public void QuedaDaConexaoZeraTodosOsControles()
    {
        var (m, pads, _) = Make();
        m.Handle(Join("aaaa")); m.Handle(Join("bbbb"));
        m.Handle(Btn("aaaa", "btn_A", 1)); m.Handle(Btn("bbbb", "btn_X", 1));
        m.ResetAll();
        Assert.All(pads, p => Assert.Empty(p.Down));
    }

    [Fact]
    public void WatchdogSoltaBotaoDeQuemParouDeMandarPacotes()
    {
        var (m, pads, clock) = Make();
        m.Handle(Join("aaaa")); m.Handle(Btn("aaaa", "btn_A", 1));
        clock.T += TimeSpan.FromSeconds(9); m.Tick();
        Assert.Contains(PadButton.A, pads[0].Down);
        clock.T += TimeSpan.FromSeconds(2); m.Tick();
        Assert.Empty(pads[0].Down);
        Assert.Equal(0, m.PadOf("aaaa"));        // continua dono do controle; só soltou os botões
    }

    [Fact]
    public void WatchdogNaoMexeEmQuemEstaMandandoPacotes()
    {
        var (m, pads, clock) = Make();
        m.Handle(Join("aaaa")); m.Handle(Btn("aaaa", "btn_A", 1));
        for (int i = 0; i < 5; i++) { clock.T += TimeSpan.FromSeconds(8); m.Handle(new Packet { Pid = "aaaa", Action = "stick_L", X = 0.2, Y = 0 }); m.Tick(); }
        Assert.Contains(PadButton.A, pads[0].Down);
    }

    [Fact]
    public void DisposeNeutralizaEDescartaOsControles()
    {
        var (m, pads, _) = Make();
        m.Handle(Join("aaaa")); m.Handle(Btn("aaaa", "btn_A", 1));
        m.Dispose();
        Assert.All(pads, p => { Assert.Empty(p.Down); Assert.True(p.Disposed); });
    }
}
