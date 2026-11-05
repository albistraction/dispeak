using System.IO;
using System.Net.Http;

namespace Concord.Desktop.Updates;

/// <summary>Etapas mostradas na tela de início (<see cref="Shell.SplashWindow"/>).</summary>
public enum StartupStage { Checking, Downloading, Installing, Failed, Starting }

/// <param name="Percent">0–100 durante <see cref="StartupStage.Downloading"/>; nulo nas demais.</param>
public sealed record StartupStatus(StartupStage Stage, int? Percent = null, string? Version = null);

/// <summary>O que a tela de início precisa do atualizador (o Velopack em produção, um fake nos testes).</summary>
public interface IStartupUpdater
{
    /// <summary>Falso numa build de desenvolvimento (<c>dotnet run</c>), que o Velopack não gerencia.</summary>
    bool CanUpdate(UpdateManifest manifest);

    /// <summary>Verdadeiro se esta versão já foi baixada e validada numa sessão anterior.</summary>
    bool HasDownloaded(UpdateManifest manifest);

    Task<bool> DownloadAndVerifyAsync(UpdateManifest manifest, Action<int> progress, CancellationToken ct);

    /// <summary>Arma a troca dos arquivos com reinício, em silêncio (o progresso é o da tela de início).
    /// Quem chama encerra o processo: a troca só começa depois que ele sai.</summary>
    void ApplyAndRestart();
}

/// <summary>
/// A atualização na abertura do app, como no Discord: antes de mostrar a janela
/// principal, procura uma versão nova; se houver, baixa com progresso, instala e
/// reabre já atualizado. Na abertura nunca há chamada nem captura em andamento,
/// então é o momento seguro para trocar o executável — antes, a troca só
/// acontecia ao sair pela bandeja, e quem só fechava no X nunca atualizava.
/// Nada aqui pode impedir o app de abrir: sem rede, backend fora, feed inválido
/// ou falha no download, o fluxo termina em <see cref="StartupStage.Starting"/>
/// e o app abre na versão atual (a checagem periódica tenta de novo depois).
/// </summary>
public static class StartupUpdateFlow
{
    /// <returns>Verdadeiro se o app está sendo reiniciado para aplicar a atualização
    /// (o chamador não deve abrir a janela principal).</returns>
    public static async Task<bool> RunAsync(
        IUpdateHttpClient http,
        IStartupUpdater updater,
        string installedVersion,
        IProgress<StartupStatus> report,
        TimeSpan checkTimeout,
        TimeSpan downloadTimeout,
        CancellationToken ct = default)
    {
        report.Report(new StartupStatus(StartupStage.Checking));

        UpdateManifest? manifest;
        using (var check = CancellationTokenSource.CreateLinkedTokenSource(ct))
        {
            check.CancelAfter(checkTimeout);
            try { manifest = await http.GetNativeManifestAsync(check.Token).ConfigureAwait(false); }
            catch (OperationCanceledException) { manifest = null; /* demorou: abre sem esperar a rede */ }
        }

        if (manifest is null || !manifest.IsNewerThan(installedVersion) || !manifest.IsValidSha256() || !updater.CanUpdate(manifest))
        {
            report.Report(new StartupStatus(StartupStage.Starting));
            return false;
        }

        if (!updater.HasDownloaded(manifest))
        {
            report.Report(new StartupStatus(StartupStage.Downloading, 0, manifest.Version));
            bool downloaded;
            using (var download = CancellationTokenSource.CreateLinkedTokenSource(ct))
            {
                download.CancelAfter(downloadTimeout);
                try
                {
                    downloaded = await updater.DownloadAndVerifyAsync(
                        manifest,
                        percent => report.Report(new StartupStatus(StartupStage.Downloading, Math.Clamp(percent, 0, 100), manifest.Version)),
                        download.Token).ConfigureAwait(false);
                }
                catch (Exception ex) when (ex is OperationCanceledException or HttpRequestException or IOException or InvalidOperationException)
                {
                    downloaded = false; // rede caiu, disco cheio, feed trocado no meio: tenta na próxima abertura
                }
            }
            if (!downloaded)
            {
                report.Report(new StartupStatus(StartupStage.Failed, null, manifest.Version));
                report.Report(new StartupStatus(StartupStage.Starting));
                return false;
            }
        }

        report.Report(new StartupStatus(StartupStage.Installing, null, manifest.Version));
        updater.ApplyAndRestart();
        return true;
    }
}
