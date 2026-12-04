namespace StreetArcade.Agent.Tests;

public sealed class FakePad : IPadSink
{
    public HashSet<PadButton> Down { get; } = new();
    public Dictionary<PadSide, (short X, short Y)> Sticks { get; } = new();
    public Dictionary<PadSide, byte> Triggers { get; } = new();
    public int Resets { get; private set; }
    public bool Disposed { get; private set; }

    public void SetButton(PadButton b, bool down) { if (down) Down.Add(b); else Down.Remove(b); }
    public void SetStick(PadSide s, short x, short y) => Sticks[s] = (x, y);
    public void SetTrigger(PadSide s, byte v) => Triggers[s] = v;
    public void Reset() { Down.Clear(); Sticks.Clear(); Triggers.Clear(); Resets++; }
    public void Dispose() => Disposed = true;
}
