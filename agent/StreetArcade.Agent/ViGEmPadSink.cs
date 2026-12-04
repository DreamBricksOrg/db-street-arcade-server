using Nefarius.ViGEm.Client;
using Nefarius.ViGEm.Client.Targets;
using Nefarius.ViGEm.Client.Targets.Xbox360;

namespace StreetArcade.Agent;

/// <summary>Um controle de Xbox 360 virtual (driver ViGEmBus).</summary>
public sealed class ViGEmPadSink : IPadSink
{
    readonly IXbox360Controller _pad;

    public ViGEmPadSink(ViGEmClient client)
    {
        _pad = client.CreateXbox360Controller();
        _pad.AutoSubmitReport = true;
        _pad.Connect();
    }

    static Xbox360Button Map(PadButton b) => b switch
    {
        PadButton.DpadUp => Xbox360Button.Up, PadButton.DpadDown => Xbox360Button.Down,
        PadButton.DpadLeft => Xbox360Button.Left, PadButton.DpadRight => Xbox360Button.Right,
        PadButton.A => Xbox360Button.A, PadButton.B => Xbox360Button.B, PadButton.X => Xbox360Button.X, PadButton.Y => Xbox360Button.Y,
        PadButton.LeftShoulder => Xbox360Button.LeftShoulder, PadButton.RightShoulder => Xbox360Button.RightShoulder,
        PadButton.LeftThumb => Xbox360Button.LeftThumb, PadButton.RightThumb => Xbox360Button.RightThumb,
        PadButton.Start => Xbox360Button.Start, PadButton.Back => Xbox360Button.Back,
        _ => throw new ArgumentOutOfRangeException(nameof(b)),
    };

    public void SetButton(PadButton button, bool down) => _pad.SetButtonState(Map(button), down);

    public void SetStick(PadSide side, short x, short y)
    {
        _pad.SetAxisValue(side == PadSide.Left ? Xbox360Axis.LeftThumbX : Xbox360Axis.RightThumbX, x);
        _pad.SetAxisValue(side == PadSide.Left ? Xbox360Axis.LeftThumbY : Xbox360Axis.RightThumbY, y);
    }

    public void SetTrigger(PadSide side, byte value) =>
        _pad.SetSliderValue(side == PadSide.Left ? Xbox360Slider.LeftTrigger : Xbox360Slider.RightTrigger, value);

    public void Reset() => _pad.ResetReport();

    public void Dispose()
    {
        try { _pad.Disconnect(); } catch { /* driver já foi embora */ }
    }
}
