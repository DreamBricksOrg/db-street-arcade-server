using System.Drawing;
using System.Windows.Forms;
using Microsoft.Win32;

namespace StreetArcade.Agent;

/// <summary>Ícone na bandeja + janela do QR + registro de eventos. É o "aplicativo" depois da configuração.</summary>
public sealed class TrayApp : ApplicationContext
{
    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run", RunName = "StreetArcadeAgent";

    readonly AgentConfig _cfg;
    readonly AgentService _service;
    readonly NotifyIcon _tray;
    readonly QrWindow _qr;
    readonly Form _logForm = new() { Text = "Street Arcade Agent — registro", Width = 640, Height = 360, StartPosition = FormStartPosition.CenterScreen, ShowInTaskbar = true };
    readonly TextBox _log = new() { Dock = DockStyle.Fill, Multiline = true, ReadOnly = true, ScrollBars = ScrollBars.Vertical, Font = new Font("Consolas", 9) };
    readonly ToolStripMenuItem _startup = new("Iniciar com o Windows") { CheckOnClick = true };

    public TrayApp(AgentConfig cfg, AgentService service, Func<AgentConfig?> reconfigure)
    {
        _cfg = cfg; _service = service;
        _logForm.Controls.Add(_log);
        _logForm.FormClosing += (_, e) => { e.Cancel = true; _logForm.Hide(); };

        _qr = new QrWindow(service, service.Backend, cfg);
        if (cfg.QrVisible) _qr.Show();

        _startup.Checked = Registry.CurrentUser.OpenSubKey(RunKey)?.GetValue(RunName) is not null;
        _startup.Click += (_, _) => SetStartup(_startup.Checked);

        var menu = new ContextMenuStrip();
        menu.Items.Add("Mostrar/ocultar QR (Ctrl+Alt+Q)", null, (_, _) => _qr.Toggle());
        menu.Items.Add("Ver registro", null, (_, _) => { _logForm.Show(); _logForm.BringToFront(); });
        menu.Items.Add(_startup);
        menu.Items.Add("Configurar…", null, (_, _) =>
        {
            if (reconfigure() is { } newCfg) { newCfg.Save(); Restart(); }
        });
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Sair", null, (_, _) => ExitThread());

        _tray = new NotifyIcon { Icon = MakeIcon(Color.Gray), Visible = true, ContextMenuStrip = menu, Text = "Street Arcade Agent" };
        _tray.DoubleClick += (_, _) => _qr.Toggle();

        service.Log += Append;
        service.StateChanged += s =>
        {
            _tray.Icon = MakeIcon(s == Connection.Connected ? Color.LimeGreen : s == Connection.Unauthorized ? Color.Red : Color.Orange);
            _tray.Text = $"Street Arcade Agent — {(s == Connection.Connected ? "online" : s == Connection.Unauthorized ? "chave recusada" : "sem conexão")}";
        };
        service.Start();
    }

    void Append(string line)
    {
        void Do() => _log.AppendText($"{DateTime.Now:HH:mm:ss}  {line}{Environment.NewLine}");
        if (_log.IsHandleCreated && _log.InvokeRequired) _log.BeginInvoke(Do); else Do();
    }

    static void SetStartup(bool on)
    {
        using var key = Registry.CurrentUser.OpenSubKey(RunKey, writable: true);
        if (key is null) return;
        if (on) key.SetValue(RunName, $"\"{Environment.ProcessPath}\"");
        else key.DeleteValue(RunName, throwOnMissingValue: false);
    }

    static void Restart()
    {
        System.Diagnostics.Process.Start(Environment.ProcessPath!);
        Application.Exit();
    }

    static Icon MakeIcon(Color dot)
    {
        using var bmp = new Bitmap(32, 32);
        using (var g = Graphics.FromImage(bmp))
        {
            g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            g.FillRectangle(new SolidBrush(Color.FromArgb(0xFF, 0x57, 0x22)), 2, 2, 28, 28);
            g.FillEllipse(new SolidBrush(dot), 16, 16, 14, 14);
        }
        var h = bmp.GetHicon();
        try { return (Icon)Icon.FromHandle(h).Clone(); } finally { DestroyIcon(h); }
    }

    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr h);

    protected override void ExitThreadCore()
    {
        _cfg.Save();     // lembra se o QR estava visível
        _tray.Visible = false;
        _qr.Dispose();
        _service.Dispose();    // zera e desconecta os controles virtuais
        _tray.Dispose();
        base.ExitThreadCore();
    }
}
