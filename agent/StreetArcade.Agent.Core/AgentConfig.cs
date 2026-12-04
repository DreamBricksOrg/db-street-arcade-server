using System.Text.Json;

namespace StreetArcade.Agent;

/// <summary>%APPDATA%\StreetArcadeAgent\agent.json — o admin cria o totem Windows no painel e cola aqui URL, ID e chave.</summary>
public sealed class AgentConfig
{
    public string BackendUrl { get; set; } = "";
    public string TotemId { get; set; } = "";
    public string Key { get; set; } = "";
    /// <summary>Canto da janela do QR: br, bl, tr ou tl.</summary>
    public string QrCorner { get; set; } = "br";
    public bool QrVisible { get; set; } = true;

    public Uri BackendUri => new(BackendUrl.TrimEnd('/') + "/");

    public static string DefaultPath => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "StreetArcadeAgent", "agent.json");

    /// <returns>null se válida; senão o motivo, em português, para mostrar ao operador.</returns>
    public string? Validate()
    {
        if (!Uri.TryCreate(BackendUrl, UriKind.Absolute, out var u) || (u.Scheme != "http" && u.Scheme != "https"))
            return "Endereço do backend inválido (use http:// ou https://).";
        if (!Guid.TryParse(TotemId, out _)) return "ID do totem inválido (é um UUID, copie do painel).";
        if (string.IsNullOrWhiteSpace(Key)) return "Informe a chave do totem.";
        return null;
    }

    public static AgentConfig? Load(string? path = null)
    {
        path ??= DefaultPath;
        if (!File.Exists(path)) return null;
        try { return JsonSerializer.Deserialize<AgentConfig>(File.ReadAllText(path)); }
        catch (JsonException) { return null; }
    }

    public void Save(string? path = null)
    {
        path ??= DefaultPath;
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, JsonSerializer.Serialize(this, new JsonSerializerOptions { WriteIndented = true }));
    }
}
