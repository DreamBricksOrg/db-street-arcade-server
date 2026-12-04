using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

namespace StreetArcade.Agent;

/// <summary>QR do totem por cima do jogo: sem borda, sempre no topo e SEM roubar o foco do jogo.</summary>
public sealed class QrWindow : Form
{
    const int WM_HOTKEY = 0x0312, HOTKEY_ID = 1, MOD_CTRL_ALT = 0x0003, VK_Q = 0x51;
    const int WS_EX_NOACTIVATE = 0x08000000, WS_EX_TOOLWINDOW = 0x00000080;

    readonly BackendClient _backend;
    readonly AgentConfig _cfg;
    readonly AgentService _service;
    readonly PictureBox _qr = new() { SizeMode = PictureBoxSizeMode.Zoom, Size = new Size(216, 216), Location = new Point(12, 40), BackColor = Color.White };
    readonly Label _title = new() { Text = "Jogue pelo celular", ForeColor = Color.White, Font = new Font("Segoe UI", 12, FontStyle.Bold), AutoSize = false, Location = new Point(12, 8), Size = new Size(216, 26), TextAlign = ContentAlignment.MiddleCenter };
    readonly Label _status = new() { ForeColor = Color.FromArgb(0xFF, 0x9E, 0x6B), Font = new Font("Segoe UI", 10), AutoSize = false, Location = new Point(12, 262), Size = new Size(216, 24), TextAlign = ContentAlignment.MiddleCenter };
    readonly System.Windows.Forms.Timer _timer = new() { Interval = 5000 };
    int _qrAge;

    public QrWindow(AgentService service, BackendClient backend, AgentConfig cfg)
    {
        _service = service; _backend = backend; _cfg = cfg;
        FormBorderStyle = FormBorderStyle.None;
        TopMost = true; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual;
        BackColor = Color.FromArgb(0x10, 0x14, 0x1C);
        ClientSize = new Size(240, 296);
        Controls.AddRange(new Control[] { _title, _qr, _status });
        Paint += (_, e) => { using var pen = new Pen(Color.FromArgb(0xFF, 0x57, 0x22), 2); e.Graphics.DrawRectangle(pen, 1, 1, Width - 3, Height - 3); };
        Place();
        _timer.Tick += async (_, _) => await RefreshAsync();
        Shown += async (_, _) => { await RefreshAsync(); _timer.Start(); };
        _ = Handle;   // cria o handle já, para o atalho funcionar mesmo com a janela oculta
    }

    protected override bool ShowWithoutActivation => true;

    protected override CreateParams CreateParams
    {
        get { var cp = base.CreateParams; cp.ExStyle |= WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW; return cp; }
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        RegisterHotKey(Handle, HOTKEY_ID, MOD_CTRL_ALT, VK_Q);   // Ctrl+Alt+Q
    }

    protected override void OnHandleDestroyed(EventArgs e)
    {
        UnregisterHotKey(Handle, HOTKEY_ID);
        base.OnHandleDestroyed(e);
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WM_HOTKEY && m.WParam == HOTKEY_ID) Toggle();
        else base.WndProc(ref m);
    }

    public void Toggle()
    {
        if (Visible) Hide(); else { Place(); Show(); }
        _cfg.QrVisible = Visible;
    }

    void Place()
    {
        var area = Screen.PrimaryScreen!.WorkingArea;
        const int margin = 16;
        int x = _cfg.QrCorner.EndsWith('l') ? area.Left + margin : area.Right - Width - margin;
        int y = _cfg.QrCorner.StartsWith('t') ? area.Top + margin : area.Bottom - Height - margin;
        Location = new Point(x, y);
    }

    async Task RefreshAsync()
    {
        try
        {
            if (_qr.Image is null || ++_qrAge % 12 == 0)
            {
                using var ms = new MemoryStream(await _backend.QrAsync());
                var old = _qr.Image;
                _qr.Image = new Bitmap(ms);
                old?.Dispose();
            }
            var q = await _backend.QueueAsync();
            int free = Math.Max(0, q.MaxPlayers - q.Sessions);
            _status.Text = _service.State != Connection.Connected ? "Reconectando…"
                : q.Paused ? "Em pausa, volta já"
                : free > 0 && q.Waiting == 0 ? (free == 1 ? "1 vaga livre" : $"{free} vagas livres")
                : q.Waiting == 0 ? "Partida cheia" : $"{q.Waiting} na fila";
        }
        catch { _status.Text = "Sem contato com o servidor"; }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) { _timer.Dispose(); _qr.Image?.Dispose(); }
        base.Dispose(disposing);
    }

    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr hWnd, int id, int fsModifiers, int vk);
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr hWnd, int id);
}
