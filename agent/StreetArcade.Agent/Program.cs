using System.Windows.Forms;
using Nefarius.ViGEm.Client;
using Nefarius.ViGEm.Client.Exceptions;

namespace StreetArcade.Agent;

static class Program
{
    const string DriverPage = "https://github.com/nefarius/ViGEmBus/releases";

    [STAThread]
    static void Main()
    {
        ApplicationConfiguration.Initialize();
        using var mutex = new Mutex(true, "Global\\StreetArcadeAgent", out bool first);
        if (!first) { MessageBox.Show("O Street Arcade Agent já está rodando (veja o ícone perto do relógio).", "Street Arcade Agent"); return; }

        ViGEmClient client;
        try { client = new ViGEmClient(); }
        catch (VigemBusNotFoundException)
        {
            if (MessageBox.Show("O driver ViGEmBus não está instalado. Ele cria os controles virtuais de Xbox.\n\nAbrir a página do instalador?",
                "Street Arcade Agent", MessageBoxButtons.YesNo, MessageBoxIcon.Warning) == DialogResult.Yes)
                System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(DriverPage) { UseShellExecute = true });
            return;
        }

        var cfg = AgentConfig.Load();
        if (cfg is null || cfg.Validate() is not null)
        {
            using var setup = new SetupForm(cfg);
            if (setup.ShowDialog() != DialogResult.OK) return;
            cfg = setup.Result;
            cfg.Save();
        }

        var service = new AgentService(cfg, n => Enumerable.Range(0, n).Select(_ => (IPadSink)new ViGEmPadSink(client)).ToArray());
        Application.Run(new TrayApp(cfg, service, () =>
        {
            using var setup = new SetupForm(cfg);
            return setup.ShowDialog() == DialogResult.OK ? setup.Result : null;
        }));
        client.Dispose();
    }
}
