namespace StreetArcade.Agent;

/// <summary>Ação do celular → botão/eixo do Xbox 360.</summary>
public static class ActionMap
{
    static readonly Dictionary<string, PadButton> Buttons = new()
    {
        ["dpad_up"] = PadButton.DpadUp, ["dpad_down"] = PadButton.DpadDown,
        ["dpad_left"] = PadButton.DpadLeft, ["dpad_right"] = PadButton.DpadRight,
        ["btn_A"] = PadButton.A, ["btn_B"] = PadButton.B, ["btn_X"] = PadButton.X, ["btn_Y"] = PadButton.Y,
        ["btn_LB"] = PadButton.LeftShoulder, ["btn_RB"] = PadButton.RightShoulder,
        ["btn_L3"] = PadButton.LeftThumb, ["btn_R3"] = PadButton.RightThumb,
        ["btn_start"] = PadButton.Start, ["btn_back"] = PadButton.Back,
    };

    public static bool TryButton(string? action, out PadButton button)
    {
        button = default;
        return action is not null && Buttons.TryGetValue(action, out button);
    }

    public static bool TryStick(string? action, out PadSide side)
    {
        side = action == "stick_R" ? PadSide.Right : PadSide.Left;
        return action is "stick_L" or "stick_R";
    }

    public static bool TryTrigger(string? action, out PadSide side)
    {
        side = action == "trig_R" ? PadSide.Right : PadSide.Left;
        return action is "trig_L" or "trig_R";
    }

    /// <summary>−1…1 → eixo de 16 bits; clamp para não estourar com um valor fora da faixa.</summary>
    public static short Axis(double v) => (short)Math.Round(Math.Clamp(v, -1, 1) * 32767);

    /// <summary>O celular conta y para BAIXO; o XInput conta para CIMA.</summary>
    public static short StickY(double y) => Axis(-y);

    public static byte Trigger(double v) => (byte)Math.Round(Math.Clamp(v, 0, 1) * 255);
}
