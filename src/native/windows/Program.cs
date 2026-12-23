// Starts the app. Only one instance runs per user: later launches (for example from the Explorer
// context menu, which starts one process per file) hand their files to the first one.

using System;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Threading;

namespace CFDrop;

internal sealed record Launch(string[] Args, string Cwd);

internal static class Program
{
    private const int AnyProcess = -1;

    /// <summary>Names are per user, so two people signed in to one computer do not collide.</summary>
    private static readonly string InstanceName = $"CFDrop.{WindowsIdentity.GetCurrent().User?.Value}";

    [DllImport("user32.dll")]
    private static extern bool AllowSetForegroundWindow(int processId);

    [STAThread]
    public static int Main(string[] args)
    {
        if (Environment.GetEnvironmentVariable("CFDROP_TRACE") is { } trace)
        {
            var gate = new object();
            void Log(string kind, object? error)
            {
                lock (gate) File.AppendAllText(trace, $"[{DateTime.Now:HH:mm:ss.fff}] {kind}: {error}\n\n");
            }
            AppDomain.CurrentDomain.FirstChanceException += (_, e) => Log("first chance", e.Exception + "\n  at: " + new System.Diagnostics.StackTrace(1, false));
            AppDomain.CurrentDomain.UnhandledException += (_, e) => Log("UNHANDLED", e.ExceptionObject);
            TaskScheduler.UnobservedTaskException += (_, e) => Log("unobserved task", e.Exception);
        }
        var launch = new Launch(args, Environment.CurrentDirectory);
        using var mutex = new Mutex(initiallyOwned: true, $@"Local\{InstanceName}", out var first);
        if (!first) return SendToRunningApp(launch) ? 0 : 1;
        return new App(launch).Run();
    }

    private static bool SendToRunningApp(Launch launch)
    {
        try
        {
            // Windows only lets the program the user just started pass on the right to come forward.
            AllowSetForegroundWindow(AnyProcess);
            using var pipe = new NamedPipeClientStream(".", InstanceName, PipeDirection.Out, PipeOptions.CurrentUserOnly);
            pipe.Connect(10_000);
            JsonSerializer.Serialize(pipe, launch);
            return true;
        }
        catch (Exception error) when (error is IOException or TimeoutException or UnauthorizedAccessException)
        {
            return false;
        }
    }

    /// <summary>Receives the launches of later instances for as long as the app runs.</summary>
    public static async Task Listen(Action<Launch> received)
    {
        while (true)
        {
            try
            {
                await using var pipe = new NamedPipeServerStream(
                    InstanceName, PipeDirection.In, NamedPipeServerStream.MaxAllowedServerInstances,
                    PipeTransmissionMode.Byte, PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly);
                await pipe.WaitForConnectionAsync().ConfigureAwait(false);
                if (await JsonSerializer.DeserializeAsync<Launch>(pipe).ConfigureAwait(false) is { } launch) received(launch);
            }
            catch (Exception error) when (error is IOException or JsonException or UnauthorizedAccessException)
            {
                await Task.Delay(200).ConfigureAwait(false);
            }
        }
    }
}

internal sealed class App : Application
{
    private readonly Launch _launch;
    private AppModel _model = null!;
    private MainWindow? _main;
    private ShareWindow? _share;
    private bool _failed;
    private System.Windows.Forms.NotifyIcon? _tray;
    private readonly DispatcherTimer _hideTray = new() { Interval = TimeSpan.FromSeconds(8) };

    public App(Launch launch)
    {
        _launch = launch;
        ShutdownMode = ShutdownMode.OnExplicitShutdown;
        Resources = new ResourceDictionary
        {
            MergedDictionaries = { new ResourceDictionary { Source = new Uri("pack://application:,,,/Styles.xaml") } },
        };
    }

    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);
        DispatcherUnhandledException += ShowFatalError;
        Theme.Start();
        _model = new AppModel();
        _model.Listen(SyncExplorerMenu, Topic.Language);
        _model.SignedInFromBrowser += ShowMain;
        _model.ShareIdle += QuitIfDone;
        _model.ShareCompleted += Notify;
        _hideTray.Tick += (_, _) => HideTray();
        _ = Task.Run(() => Program.Listen(launch => Dispatcher.BeginInvoke(() => Open(launch))));
        Open(_launch);
    }

    protected override void OnExit(ExitEventArgs e)
    {
        _tray?.Dispose();
        _model.Host.Stop();
        base.OnExit(e);
    }

    private async void Open(Launch launch)
    {
        if (launch.Args.Length == 0)
        {
            ShowMain();
            return;
        }
        LaunchRequest request;
        try
        {
            request = await _model.Host.Call<LaunchRequest>("parseLaunchArgs", new { args = launch.Args });
        }
        catch (HostException)
        {
            ShowMain(); // Shows what is wrong with the helper.
            await _model.Ready();
            return;
        }
        if (request.Share.Count > 0)
        {
            _model.Share(request.Share, launch.Cwd);
            ShowShare();
            return;
        }
        ShowMain();
        _model.AddFiles(request.Open, openedFromOs: true, launch.Cwd);
    }

    private static void BringForward(Window window)
    {
        window.Show();
        if (window.WindowState == WindowState.Minimized) SystemCommands.RestoreWindow(window);
        window.Activate();
    }

    private void ShowMain()
    {
        if (_main == null)
        {
            _main = new MainWindow(_model);
            _main.Closed += (_, _) =>
            {
                _main = null;
                QuitIfDone();
            };
            MainWindow = _main;
            LoadModel();
        }
        BringForward(_main);
    }

    /// <summary>`async void` on purpose: an unexpected error ends in ShowFatalError, not in a blank window.</summary>
    private async void LoadModel() => await _model.Ready();

    private void ShowFatalError(object sender, DispatcherUnhandledExceptionEventArgs failure)
    {
        failure.Handled = true;
        if (_failed) return;
        _failed = true;
        MessageBox.Show(failure.Exception.Message, "CF Drop", MessageBoxButton.OK, MessageBoxImage.Error);
        Shutdown(1);
    }

    private void ShowShare()
    {
        if (_share == null)
        {
            _share = new ShareWindow(_model, ShowMain);
            _share.Closed += (_, _) =>
            {
                _share = null;
                QuitIfDone();
            };
        }
        BringForward(_share);
    }

    /// <summary>The app ends with its last window, but not during a quick share or its message.</summary>
    private void QuitIfDone()
    {
        if (_main == null && _share == null && !_model.ShareBusy && !_hideTray.IsEnabled) Shutdown();
    }

    private void Notify(ShareFinished result)
    {
        if (_tray == null)
        {
            using var stream = GetResourceStream(new Uri("pack://application:,,,/icon.ico")).Stream;
            _tray = new System.Windows.Forms.NotifyIcon { Icon = new System.Drawing.Icon(stream), Text = "CF Drop" };
            _tray.BalloonTipClicked += (_, _) => ShowMain();
        }
        // The icon only appears together with a message.
        _tray.Visible = true;
        var icon = result.Failed ? System.Windows.Forms.ToolTipIcon.Warning : System.Windows.Forms.ToolTipIcon.None;
        _tray.ShowBalloonTip(5000, result.Title, result.Body.Length > 0 ? result.Body : "CF Drop", icon);
        _hideTray.Stop();
        _hideTray.Start();
    }

    private void HideTray()
    {
        _hideTray.Stop();
        if (_tray != null) _tray.Visible = false;
        QuitIfDone();
    }

    /// <summary>Adds "Share with CF Drop" to the Explorer context menu (installed app only).</summary>
    private async void SyncExplorerMenu()
    {
        if (_model.Config == null || !File.Exists(Path.Combine(AppContext.BaseDirectory, "unins000.exe"))) return;
        try
        {
            await _model.Host.Call("syncShellIntegration", new { executablePath = Environment.ProcessPath });
        }
        catch (HostException)
        {
            // The app works without the menu entries.
        }
    }
}
