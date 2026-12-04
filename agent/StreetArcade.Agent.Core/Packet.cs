using System.Text.Json;
using System.Text.Json.Serialization;

namespace StreetArcade.Agent;

/// <summary>Pacote do backend (SSE): hello, player_join, player_leave ou input (digital, stick ou gatilho).</summary>
public sealed class Packet
{
    [JsonPropertyName("type")] public string? Type { get; set; }
    [JsonPropertyName("pid")] public string? Pid { get; set; }
    [JsonPropertyName("nm")] public string? Nickname { get; set; }
    [JsonPropertyName("a")] public string? Action { get; set; }
    [JsonPropertyName("s")] public int? State { get; set; }       // 1 = pressionado, 0 = solto
    [JsonPropertyName("x")] public double? X { get; set; }        // stick: −1…1
    [JsonPropertyName("y")] public double? Y { get; set; }        // stick: −1…1, positivo = para baixo
    [JsonPropertyName("v")] public double? Value { get; set; }    // gatilho: 0…1
    [JsonPropertyName("maxPlayers")] public int? MaxPlayers { get; set; }   // hello
    [JsonPropertyName("totemId")] public string? TotemId { get; set; }      // hello

    /// <summary>JSON inválido ou que não é objeto vira null (o agente ignora o pacote).</summary>
    public static Packet? Parse(string json)
    {
        try { return JsonSerializer.Deserialize<Packet>(json); }
        catch (JsonException) { return null; }
    }
}
