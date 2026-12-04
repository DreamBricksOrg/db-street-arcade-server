using System.Drawing;
using System.Windows.Forms;

namespace StreetArcade.Agent;

/// <summary>Primeira execução: URL do backend, ID do totem e chave (o admin cria o totem Windows no painel e copia).</summary>
public sealed class SetupForm : Form
{
    readonly TextBox _url = new() { Width = 360 }, _id = new() { Width = 360 }, _key = new() { Width = 360 };
    public AgentConfig Result { get; private set; }

    public SetupForm(AgentConfig? current)
    {
        Result = current ?? new AgentConfig();
        Text = "Street Arcade Agent — configuração";
        FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = false; MinimizeBox = false; StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(400, 270);
        _url.Text = Result.BackendUrl; _id.Text = Result.TotemId; _key.Text = Result.Key;

        var note = new Label { Left = 20, Top = 12, Width = 360, Height = 44, Text = "No painel, crie um totem do tipo Windows e copie o ID e a chave (Editar → Chave do jogo)." };
        var ok = new Button { Text = "Salvar e conectar", Left = 20, Top = 220, Width = 150, DialogResult = DialogResult.None };
        var cancel = new Button { Text = "Cancelar", Left = 180, Top = 220, Width = 100, DialogResult = DialogResult.Cancel };
        Controls.AddRange(new Control[] {
            note,
            new Label { Left = 20, Top = 62, Text = "Endereço do backend (ex.: https://arcade.exemplo.com)", AutoSize = true }, At(_url, 82),
            new Label { Left = 20, Top = 110, Text = "ID do totem", AutoSize = true }, At(_id, 130),
            new Label { Left = 20, Top = 158, Text = "Chave do totem", AutoSize = true }, At(_key, 178),
            ok, cancel });
        _key.UseSystemPasswordChar = true;
        AcceptButton = ok; CancelButton = cancel;

        ok.Click += (_, _) =>
        {
            var cfg = new AgentConfig { BackendUrl = _url.Text.Trim(), TotemId = _id.Text.Trim(), Key = _key.Text.Trim(), QrCorner = Result.QrCorner, QrVisible = Result.QrVisible };
            if (cfg.Validate() is { } problem) { MessageBox.Show(this, problem, Text, MessageBoxButtons.OK, MessageBoxIcon.Warning); return; }
            Result = cfg; DialogResult = DialogResult.OK; Close();
        };
    }

    static TextBox At(TextBox t, int top) { t.Left = 20; t.Top = top; return t; }
}
