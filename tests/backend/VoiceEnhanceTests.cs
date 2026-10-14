using Circulo.Api;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Circulo.Api.Tests;

// Deliberadamente NÃO instancia DeepFilterNet3Processor/SileroVadProcessor
// (eles carregam os .onnx reais via InferenceSession) nesta suíte — manter a
// CI rápida é prioridade; validar o modelo de verdade é um smoke test manual
// arquivo->arquivo, fora de `npm test`/`dotnet test` (ver ordem de execução
// em twinkling-tinkering-emerson.md). Só VoiceEnhanceDsp (puro, sem ONNX) e a
// camada de ticket/capacidade (sem WebSocket real) são exercitados aqui.
public class VoiceEnhanceTests
{
    private static AppUser Usuario(string nome = "Fulano") =>
        new(Guid.NewGuid(), nome, $"{nome.ToLowerInvariant()}@exemplo.com", "member", "approved", DateTimeOffset.UtcNow);

    private static async Task<(VoiceSignalingRegistry Signaling, InMemoryVoiceRealtimeBackplane Backplane, Guid RoomId, Guid UserId, Guid SessionId)> SalaComSessaoAtivaAsync()
    {
        var backplane = new InMemoryVoiceRealtimeBackplane();
        var signaling = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance, backplane);
        var roomId = Guid.NewGuid();
        var userId = Guid.NewGuid();
        var sessionId = Guid.NewGuid();
        var record = new VoiceSessionRecord(
            roomId, sessionId, userId, "instancia-de-teste", "Fulano", null, "#68806e",
            false, false, false, false, false, DateTimeOffset.UtcNow, DateTimeOffset.UtcNow,
            "active", DateTimeOffset.UtcNow.AddMinutes(1), 0);
        await backplane.RegisterSessionAsync(record, TimeSpan.FromMinutes(1), CancellationToken.None);
        return (signaling, backplane, roomId, userId, sessionId);
    }

    private static VoiceEnhanceRegistry NovoRegistro(VoiceSignalingRegistry signaling, int maxSessions = 8) =>
        new(signaling, new VoiceEnhanceCapacityLimiter(maxSessions), NullLogger<VoiceEnhanceRegistry>.Instance);

    // ---- Ticket ----

    [Fact]
    public async Task Emite_token_hexadecimal_minusculo_de_256_bits_quando_sessao_esta_ativa()
    {
        var (signaling, _, roomId, userId, sessionId) = await SalaComSessaoAtivaAsync();
        var registro = NovoRegistro(signaling);
        var resultado = await registro.CreateTicketAsync(roomId, sessionId, userId, CancellationToken.None);
        Assert.Equal(VoiceEnhanceRegistry.TicketOutcome.Issued, resultado.Outcome);
        Assert.NotNull(resultado.Token);
        Assert.Equal(64, resultado.Token!.Length);
        Assert.Matches("^[0-9a-f]{64}$", resultado.Token);
        Assert.True(resultado.ExpiresInMs > 0);
    }

    [Fact]
    public async Task Nao_repete_token_entre_emissoes()
    {
        var (signaling, _, roomId, userId, sessionId) = await SalaComSessaoAtivaAsync();
        var registro = NovoRegistro(signaling, maxSessions: 500);
        var tokens = new List<string>();
        for (var i = 0; i < 300; i++)
        {
            var resultado = await registro.CreateTicketAsync(roomId, sessionId, userId, CancellationToken.None);
            Assert.Equal(VoiceEnhanceRegistry.TicketOutcome.Issued, resultado.Outcome);
            tokens.Add(resultado.Token!);
        }
        Assert.Equal(300, tokens.Distinct().Count());
    }

    [Fact]
    public async Task Rejeita_sessionId_que_nao_esta_ativo_na_sala()
    {
        var (signaling, _, roomId, userId, _) = await SalaComSessaoAtivaAsync();
        var registro = NovoRegistro(signaling);
        var sessionIdInventada = Guid.NewGuid();
        var resultado = await registro.CreateTicketAsync(roomId, sessionIdInventada, userId, CancellationToken.None);
        Assert.Equal(VoiceEnhanceRegistry.TicketOutcome.SessionNaoAtiva, resultado.Outcome);
        Assert.Null(resultado.Token);
    }

    [Fact]
    public async Task Rejeita_sessionId_ativo_em_outra_sala()
    {
        var (signaling, _, _, userId, sessionId) = await SalaComSessaoAtivaAsync();
        var registro = NovoRegistro(signaling);
        var outraSala = Guid.NewGuid();
        var resultado = await registro.CreateTicketAsync(outraSala, sessionId, userId, CancellationToken.None);
        Assert.Equal(VoiceEnhanceRegistry.TicketOutcome.SessionNaoAtiva, resultado.Outcome);
    }

    [Fact]
    public async Task Rejeita_sessionId_de_outro_usuario()
    {
        var (signaling, _, roomId, _, sessionId) = await SalaComSessaoAtivaAsync();
        var registro = NovoRegistro(signaling);
        var outroUsuario = Guid.NewGuid();
        var resultado = await registro.CreateTicketAsync(roomId, sessionId, outroUsuario, CancellationToken.None);
        Assert.Equal(VoiceEnhanceRegistry.TicketOutcome.SessionNaoAtiva, resultado.Outcome);
    }

    [Fact]
    public async Task Ticket_expirado_nao_e_consumido_e_libera_a_capacidade_reservada()
    {
        var (signaling, _, roomId, userId, sessionId) = await SalaComSessaoAtivaAsync();
        var limiter = new VoiceEnhanceCapacityLimiter(1);
        var registro = new VoiceEnhanceRegistry(signaling, limiter, NullLogger<VoiceEnhanceRegistry>.Instance)
        {
            TicketTtlOverrideForTests = TimeSpan.FromMilliseconds(20), // encolhe o TTL de 20s pro teste não esperar de verdade
        };
        var resultado = await registro.CreateTicketAsync(roomId, sessionId, userId, CancellationToken.None);
        Assert.Equal(VoiceEnhanceRegistry.TicketOutcome.Issued, resultado.Outcome);
        Assert.Equal(1, limiter.Reserved); // a vaga já foi reservada na emissão, antes de qualquer WebSocket conectar

        // A reserva feita na emissão acima precisa ser devolvida por
        // PruneExpiredTickets (chamado no início de qualquer
        // CreateTicketAsync/TryConsumeTicket subsequente) — nunca deixar a
        // vaga presa pra sempre por um ticket nunca resgatado.
        await Task.Delay(100);
        var segundaReserva = await registro.CreateTicketAsync(roomId, sessionId, userId, CancellationToken.None);
        Assert.Equal(VoiceEnhanceRegistry.TicketOutcome.Issued, segundaReserva.Outcome); // só coube porque a vaga antiga foi liberada
        Assert.False(registro.TryConsumeTicket(resultado.Token!, roomId, out _)); // o token expirado nunca é resgatável
    }

    [Fact]
    public async Task Capacidade_esgotada_nao_emite_ticket()
    {
        var (signaling, backplane, roomId, userId, _) = await SalaComSessaoAtivaAsync();
        var limiter = new VoiceEnhanceCapacityLimiter(1);
        var registro = new VoiceEnhanceRegistry(signaling, limiter, NullLogger<VoiceEnhanceRegistry>.Instance);

        var sessionId2 = Guid.NewGuid();
        await backplane.RegisterSessionAsync(
            new VoiceSessionRecord(roomId, sessionId2, userId, "instancia-de-teste", "Fulano", null, "#68806e", false, false, false, false, false, DateTimeOffset.UtcNow, DateTimeOffset.UtcNow, "active", DateTimeOffset.UtcNow.AddMinutes(1), 0),
            TimeSpan.FromMinutes(1), CancellationToken.None);

        var primeira = await registro.CreateTicketAsync(roomId, sessionId2, userId, CancellationToken.None);
        Assert.Equal(VoiceEnhanceRegistry.TicketOutcome.Issued, primeira.Outcome);

        var segunda = await registro.CreateTicketAsync(roomId, sessionId2, userId, CancellationToken.None);
        Assert.Equal(VoiceEnhanceRegistry.TicketOutcome.CapacidadeEsgotada, segunda.Outcome);
        Assert.Null(segunda.Token);
    }

    [Fact]
    public async Task TryConsumeTicket_e_de_uso_unico()
    {
        var (signaling, _, roomId, userId, sessionId) = await SalaComSessaoAtivaAsync();
        var registro = NovoRegistro(signaling);
        var resultado = await registro.CreateTicketAsync(roomId, sessionId, userId, CancellationToken.None);
        Assert.True(registro.TryConsumeTicket(resultado.Token!, roomId, out var sessionIdConsumida));
        Assert.Equal(sessionId, sessionIdConsumida);
        Assert.False(registro.TryConsumeTicket(resultado.Token!, roomId, out _)); // a segunda tentativa com o mesmo token falha
    }

    [Fact]
    public async Task TryConsumeTicket_rejeita_sala_diferente_da_emissao()
    {
        var (signaling, _, roomId, userId, sessionId) = await SalaComSessaoAtivaAsync();
        var registro = NovoRegistro(signaling);
        var resultado = await registro.CreateTicketAsync(roomId, sessionId, userId, CancellationToken.None);
        Assert.False(registro.TryConsumeTicket(resultado.Token!, Guid.NewGuid(), out _));
    }

    // ---- VoiceEnhanceCapacityLimiter isolado ----

    [Fact]
    public void No_teto_a_proxima_reserva_falha()
    {
        var limiter = new VoiceEnhanceCapacityLimiter(2);
        Assert.True(limiter.TryReserve());
        Assert.True(limiter.TryReserve());
        Assert.False(limiter.TryReserve());
        Assert.Equal(2, limiter.Reserved);
    }

    [Fact]
    public void Liberar_reabre_vaga()
    {
        var limiter = new VoiceEnhanceCapacityLimiter(1);
        Assert.True(limiter.TryReserve());
        Assert.False(limiter.TryReserve());
        limiter.Release();
        Assert.Equal(0, limiter.Reserved);
        Assert.True(limiter.TryReserve());
    }

    [Fact]
    public void Release_nunca_fica_negativo_mesmo_chamado_sem_reserva_correspondente()
    {
        var limiter = new VoiceEnhanceCapacityLimiter(2);
        limiter.Release();
        limiter.Release();
        Assert.Equal(0, limiter.Reserved);
        Assert.True(limiter.TryReserve());
        Assert.True(limiter.TryReserve());
        Assert.False(limiter.TryReserve());
    }

    // ---- VoiceEnhanceDsp (puro, sem ONNX) ----

    [Fact]
    public void Janela_de_analise_tem_960_amostras_e_e_simetrica()
    {
        var janela = VoiceEnhanceDsp.AnalysisWindow;
        Assert.Equal(960, janela.Length);
        for (var i = 0; i < janela.Length; i++)
            Assert.Equal(janela[i], janela[^(i + 1)], 5);
    }

    [Fact]
    public void Janela_de_analise_tem_platô_em_1_0_no_centro_e_minimo_perto_das_bordas()
    {
        var janela = VoiceEnhanceDsp.AnalysisWindow;
        Assert.Equal(1.0, janela[479], 3);
        Assert.Equal(1.0, janela[480], 3);
        Assert.True(janela[0] < 1e-3);
        Assert.True(janela[^1] < 1e-3);
    }

    // Layout real confirmado por inspeção direta dos bytes de
    // deepfilter-auxiliary.bin (ver comentário no cabeçalho de
    // VoiceEnhanceDsp.cs) — ErbForwardMatrix é [bin * ErbBands + banda] (soma
    // por COLUNA, banda fixa, ~1.0) e ErbInverseMatrix é [banda * FreqBins +
    // bin] (exatamente um peso 1.0 por COLUNA, bin fixo).
    [Fact]
    public void Matriz_erb_direta_tem_cada_banda_somando_aproximadamente_1_sobre_todos_os_bins()
    {
        const int bandas = VoiceEnhanceDsp.ErbBands;
        const int bins = VoiceEnhanceDsp.FreqBins;
        for (var banda = 0; banda < bandas; banda++)
        {
            double soma = 0;
            for (var bin = 0; bin < bins; bin++) soma += VoiceEnhanceDsp.ErbForwardMatrix[bin * bandas + banda];
            Assert.Equal(1.0, soma, 2);
        }
    }

    [Fact]
    public void Matriz_erb_inversa_tem_exatamente_um_peso_1_por_bin()
    {
        const int bandas = VoiceEnhanceDsp.ErbBands;
        const int bins = VoiceEnhanceDsp.FreqBins;
        for (var bin = 0; bin < bins; bin++)
        {
            var unsNoBin = 0;
            double soma = 0;
            for (var banda = 0; banda < bandas; banda++)
            {
                var peso = VoiceEnhanceDsp.ErbInverseMatrix[banda * bins + bin];
                soma += peso;
                if (Math.Abs(peso - 1.0) < 1e-6) unsNoBin++;
            }
            Assert.Equal(1, unsNoBin);
            Assert.Equal(1.0, soma, 3);
        }
    }

    [Fact]
    public void Framing_do_transporte_bate_com_960_amostras_1920_bytes_e_2_hops_de_480()
    {
        Assert.Equal(960, VoiceEnhanceDsp.FrameSamples);
        Assert.Equal(1920, VoiceEnhanceDsp.FramePcmBytes);
        Assert.Equal(1928, VoiceEnhanceDsp.FrameTotalBytes); // 8 bytes de cabeçalho + 1920 de PCM
        Assert.Equal(VoiceEnhanceDsp.FrameSamples, VoiceEnhanceDsp.HopSize * 2);
        Assert.Equal(VoiceEnhanceDsp.FramePcmBytes, VoiceEnhanceDsp.FrameSamples * 2); // PCM16LE = 2 bytes/amostra
    }

    [Fact]
    public void DecodePcm16_e_EncodePcm16_fazem_ida_e_volta_sem_perda_perceptivel()
    {
        var amostras = new float[] { 0f, 0.5f, -0.5f, 0.999f, -1f, 0.25f };
        var pcm = new byte[amostras.Length * 2];
        VoiceEnhanceDsp.EncodePcm16(amostras, pcm);
        var decodificado = new float[amostras.Length];
        VoiceEnhanceDsp.DecodePcm16(pcm, decodificado);
        for (var i = 0; i < amostras.Length; i++)
            Assert.Equal(amostras[i], decodificado[i], 2);
    }

    [Fact]
    public void Analyze_e_Synthesize_preservam_o_numero_de_amostras_e_bins()
    {
        var frame = new float[VoiceEnhanceDsp.FftSize];
        for (var i = 0; i < frame.Length; i++) frame[i] = (float)Math.Sin(2 * Math.PI * 440 * i / VoiceEnhanceDsp.SampleRate);
        var espectro = VoiceEnhanceDsp.Analyze(frame);
        Assert.Equal(VoiceEnhanceDsp.FreqBins, espectro.Length);
        var reconstruido = VoiceEnhanceDsp.Synthesize(espectro);
        Assert.Equal(VoiceEnhanceDsp.FftSize, reconstruido.Length);
    }

    [Fact]
    public void ExpandErbGainToBins_com_ganho_uniforme_devolve_ganho_uniforme_por_bin()
    {
        var ganhoPorBanda = new float[VoiceEnhanceDsp.ErbBands];
        for (var i = 0; i < ganhoPorBanda.Length; i++) ganhoPorBanda[i] = 0.5f;
        var ganhoPorBin = VoiceEnhanceDsp.ExpandErbGainToBins(ganhoPorBanda);
        Assert.Equal(VoiceEnhanceDsp.FreqBins, ganhoPorBin.Length);
        foreach (var ganho in ganhoPorBin) Assert.Equal(0.5, ganho, 3);
    }
}
