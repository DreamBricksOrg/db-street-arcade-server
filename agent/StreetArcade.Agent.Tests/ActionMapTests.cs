namespace StreetArcade.Agent.Tests;

public class ActionMapTests
{
    [Theory]
    [InlineData("dpad_up", PadButton.DpadUp)] [InlineData("dpad_right", PadButton.DpadRight)]
    [InlineData("btn_A", PadButton.A)] [InlineData("btn_Y", PadButton.Y)]
    [InlineData("btn_LB", PadButton.LeftShoulder)] [InlineData("btn_RB", PadButton.RightShoulder)]
    [InlineData("btn_L3", PadButton.LeftThumb)] [InlineData("btn_R3", PadButton.RightThumb)]
    [InlineData("btn_start", PadButton.Start)] [InlineData("btn_back", PadButton.Back)]
    public void Botoes(string action, PadButton expected)
    {
        Assert.True(ActionMap.TryButton(action, out var b));
        Assert.Equal(expected, b);
    }

    [Theory] [InlineData("btn_Z")] [InlineData("stick_L")] [InlineData("")] [InlineData(null)]
    public void NaoEBotao(string? action) => Assert.False(ActionMap.TryButton(action, out _));

    [Fact]
    public void SticksEGatilhos()
    {
        Assert.True(ActionMap.TryStick("stick_R", out var s)); Assert.Equal(PadSide.Right, s);
        Assert.True(ActionMap.TryStick("stick_L", out s)); Assert.Equal(PadSide.Left, s);
        Assert.False(ActionMap.TryStick("trig_L", out _));
        Assert.True(ActionMap.TryTrigger("trig_R", out s)); Assert.Equal(PadSide.Right, s);
        Assert.False(ActionMap.TryTrigger("btn_A", out _));
    }

    [Theory]
    [InlineData(0, 0)] [InlineData(1, 32767)] [InlineData(-1, -32767)] [InlineData(0.5, 16384)] [InlineData(7, 32767)] [InlineData(-9, -32767)]
    public void Eixo(double v, short expected) => Assert.Equal(expected, ActionMap.Axis(v));

    [Fact]
    public void YDoCelularContaParaBaixoEOXInputParaCima()
    {
        Assert.Equal(-32767, ActionMap.StickY(1));    // dedo para baixo → eixo negativo
        Assert.Equal(32767, ActionMap.StickY(-1));    // dedo para cima → eixo positivo
        Assert.Equal(0, ActionMap.StickY(0));
    }

    [Theory] [InlineData(0, 0)] [InlineData(1, 255)] [InlineData(0.5, 128)] [InlineData(3, 255)] [InlineData(-1, 0)]
    public void Gatilho(double v, byte expected) => Assert.Equal(expected, ActionMap.Trigger(v));
}
