namespace StreetArcade.Agent;

public enum PadButton { DpadUp, DpadDown, DpadLeft, DpadRight, A, B, X, Y, LeftShoulder, RightShoulder, LeftThumb, RightThumb, Start, Back }
public enum PadSide { Left, Right }

/// <summary>UM controle virtual. O driver (ViGEmBus) fica atrás dela: trocar de driver = trocar uma classe.</summary>
public interface IPadSink : IDisposable
{
    void SetButton(PadButton button, bool down);
    /// <summary>Eixos de 16 bits (−32768…32767); y positivo = para cima, como no XInput.</summary>
    void SetStick(PadSide side, short x, short y);
    void SetTrigger(PadSide side, byte value);
    /// <summary>Tudo neutro (nenhum botão, sticks no centro, gatilhos soltos).</summary>
    void Reset();
}
