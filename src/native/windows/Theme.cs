// Fills the color resources from the generated design tokens, following the Windows app mode
// unless the user chose light or dark.

using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using Microsoft.Win32;

namespace CFDrop;

internal static class Theme
{
    public static readonly string[] Preferences = ["system", "light", "dark"];

    private static readonly string SettingsFile = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "CF Drop", "desktop.json");

    private sealed record Settings(string? Theme);

    public static string Preference { get; private set; } = Load();

    public static bool IsDark => Preference == "dark" || (Preference == "system" && SystemIsDark());

    public static string LabelKey(string preference) => preference switch
    {
        "light" => "settings.themeLight",
        "dark" => "settings.themeDark",
        _ => "settings.themeSystem",
    };

    public static Icon IconFor(string preference) =>
        preference switch { "light" => Icon.Sun, "dark" => Icon.Moon, _ => Icon.Monitor };

    public static void Start()
    {
        Apply();
        SystemEvents.UserPreferenceChanged += (_, change) =>
        {
            if (change.Category == UserPreferenceCategory.General) Application.Current?.Dispatcher.BeginInvoke(Apply);
        };
    }

    public static void Select(string preference)
    {
        Preference = preference;
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(SettingsFile)!);
            File.WriteAllText(SettingsFile, JsonSerializer.Serialize(new Settings(preference)));
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            // The choice still applies until the app is closed.
        }
        Apply();
    }

    private static string Load()
    {
        try
        {
            var saved = JsonSerializer.Deserialize<Settings>(File.ReadAllText(SettingsFile))?.Theme;
            return Array.IndexOf(Preferences, saved) >= 0 ? saved! : "system";
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or JsonException)
        {
            return "system";
        }
    }

    private static void Apply()
    {
        var dark = IsDark;
        foreach (var (name, light, darkValue) in Tokens.All)
        {
            var value = dark ? darkValue : light;
            var brush = new SolidColorBrush(Color.FromArgb(
                (byte)(value >> 24), (byte)(value >> 16), (byte)(value >> 8), (byte)value));
            brush.Freeze();
            Application.Current.Resources[name] = brush;
        }
        foreach (Window window in Application.Current.Windows) ApplyFrame(window);
    }

    /// <summary>Dark window border and title bar.</summary>
    public static void ApplyFrame(Window window)
    {
        var handle = new WindowInteropHelper(window).Handle;
        if (handle == IntPtr.Zero) return;
        var dark = IsDark ? 1 : 0;
        _ = DwmSetWindowAttribute(handle, UseImmersiveDarkMode, ref dark, sizeof(int));
    }

    private static bool SystemIsDark() =>
        Registry.GetValue(
            @"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "AppsUseLightTheme", 1)
            is 0;

    private const int UseImmersiveDarkMode = 20;

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);
}
