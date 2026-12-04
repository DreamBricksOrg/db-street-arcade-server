namespace StreetArcade.Agent;

/// <summary>
/// Distribui os pacotes entre os controles virtuais (um por jogador) e nunca deixa nada preso:
/// leave, queda da conexão e silêncio de um jogador com botão apertado zeram o controle.
/// </summary>
public sealed class PadManager : IDisposable
{
    readonly IPadSink[] _pads;
    readonly string?[] _owner;          // pid dono de cada controle (null = livre)
    readonly DateTime[] _lastPacket;
    readonly bool[] _dirty;             // algum botão/eixo fora do neutro
    readonly Func<DateTime> _now;
    readonly TimeSpan _watchdog;
    readonly object _lock = new();

    public event Action<string>? Log;

    public PadManager(IEnumerable<IPadSink> pads, Func<DateTime>? now = null, TimeSpan? watchdog = null)
    {
        _pads = pads.ToArray();
        _owner = new string?[_pads.Length];
        _lastPacket = new DateTime[_pads.Length];
        _dirty = new bool[_pads.Length];
        _now = now ?? (() => DateTime.UtcNow);
        _watchdog = watchdog ?? TimeSpan.FromSeconds(10);
    }

    public int Count => _pads.Length;

    /// <summary>Quantos controles têm dono (para a janela de status).</summary>
    public int InUse { get { lock (_lock) return _owner.Count(o => o is not null); } }

    /// <summary>Índice (0-based) do controle de um jogador, ou -1.</summary>
    public int PadOf(string pid) { lock (_lock) return Array.IndexOf(_owner, pid); }

    public void Handle(Packet p)
    {
        lock (_lock)
        {
            switch (p.Type)
            {
                case "player_join": if (p.Pid is not null) Assign(p.Pid); break;
                case "player_leave": if (p.Pid is not null) Release(p.Pid); break;
                case null or "": ApplyInput(p); break;
            }
        }
    }

    int Assign(string pid)
    {
        int i = Array.IndexOf(_owner, pid);
        if (i >= 0) return i;
        i = Array.IndexOf(_owner, null);
        if (i < 0) { Log?.Invoke($"Sem controle livre para {pid}"); return -1; }
        _owner[i] = pid;
        _lastPacket[i] = _now();
        Log?.Invoke($"Jogador {pid} → controle {i + 1}");
        return i;
    }

    void Release(string pid)
    {
        int i = Array.IndexOf(_owner, pid);
        if (i < 0) return;
        _owner[i] = null;
        Neutralize(i);
        Log?.Invoke($"Controle {i + 1} livre");
    }

    void ApplyInput(Packet p)
    {
        if (p.Pid is null || p.Action is null) return;
        int i = Assign(p.Pid);           // se o player_join se perdeu, o primeiro input já reserva o controle
        if (i < 0) return;
        var pad = _pads[i];
        _lastPacket[i] = _now();

        if (ActionMap.TryButton(p.Action, out var button))
        {
            bool down = p.State == 1;
            pad.SetButton(button, down);
            if (down) _dirty[i] = true;
        }
        else if (ActionMap.TryStick(p.Action, out var stick) && p.X is double x && p.Y is double y)
        {
            pad.SetStick(stick, ActionMap.Axis(x), ActionMap.StickY(y));
            if (x != 0 || y != 0) _dirty[i] = true;
        }
        else if (ActionMap.TryTrigger(p.Action, out var trig) && p.Value is double v)
        {
            pad.SetTrigger(trig, ActionMap.Trigger(v));
            if (v > 0) _dirty[i] = true;
        }
    }

    void Neutralize(int i)
    {
        _pads[i].Reset();
        _dirty[i] = false;
    }

    /// <summary>Conexão com o backend caiu: ninguém controla nada até voltar.</summary>
    public void ResetAll()
    {
        lock (_lock) for (int i = 0; i < _pads.Length; i++) { Neutralize(i); }
    }

    /// <summary>Solta o que ficou apertado por quem parou de mandar pacotes (celular travado, sem rede).</summary>
    public void Tick()
    {
        lock (_lock)
        {
            var now = _now();
            for (int i = 0; i < _pads.Length; i++)
            {
                if (!_dirty[i] || now - _lastPacket[i] <= _watchdog) continue;
                Neutralize(i);
                Log?.Invoke($"Controle {i + 1}: sem sinal do jogador, soltei os botões");
            }
        }
    }

    public void Dispose()
    {
        ResetAll();
        foreach (var p in _pads) p.Dispose();
    }
}
