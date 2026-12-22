// Runs cfdrop-host, the helper process with CF Drop's shared core, and talks to it over
// stdin/stdout: one JSON object per line (see src/native/host/protocol.ts).

using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Threading.Tasks;
using System.Windows.Threading;

namespace CFDrop;

/// <summary>An error message from the core, ready to be shown.</summary>
internal sealed class HostException(string message) : Exception(message);

/// <summary>All members are used on the UI thread only.</summary>
internal sealed class HostClient(Action<string, JsonElement> onEvent)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    private readonly Dispatcher _dispatcher = Dispatcher.CurrentDispatcher;
    private readonly Dictionary<int, TaskCompletionSource<JsonElement>> _pending = [];
    private Process? _process;
    private int _nextId = 1;

    /// <summary>Shown when the helper stops in the middle of a call.</summary>
    public string StoppedMessage { get; set; } = "CF Drop's helper process stopped. Please try again.";

    /// <summary>`CFDROP_HOST` overrides the installed helper during development.</summary>
    private static string HostPath =>
        Environment.GetEnvironmentVariable("CFDROP_HOST") ?? Path.Combine(AppContext.BaseDirectory, "cfdrop-host.exe");

    public static T Parse<T>(JsonElement data) =>
        data.Deserialize<T>(Json) ?? throw new HostException("Unexpected reply.");

    public async Task<T> Call<T>(string method, object? parameters = null)
    {
        var data = await Send(method, parameters);
        return Parse<T>(data);
    }

    public Task Call(string method, object? parameters = null) => Send(method, parameters);

    /// <summary>Like <see cref="Call{T}"/>, for methods that may answer null.</summary>
    public async Task<T?> CallOptional<T>(string method, object? parameters = null) where T : class =>
        (await Send(method, parameters)).Deserialize<T>(Json);

    private Task<JsonElement> Send(string method, object? parameters)
    {
        var id = _nextId++;
        var reply = new TaskCompletionSource<JsonElement>(TaskCreationOptions.RunContinuationsAsynchronously);
        var line = JsonSerializer.Serialize(new { id, method, @params = parameters ?? new { } }, Json);
        try
        {
            // Starts the helper on first use, and again if it stopped.
            _process ??= Start();
            _pending[id] = reply;
            _process.StandardInput.WriteLine(line);
            _process.StandardInput.Flush();
        }
        catch (Exception error) when (error is IOException or Win32Exception or InvalidOperationException)
        {
            _pending.Remove(id);
            reply.SetException(new HostException(StoppedMessage));
        }
        return reply.Task;
    }

    /// <summary>Closing stdin makes the helper exit.</summary>
    public void Stop()
    {
        try
        {
            _process?.StandardInput.Close();
        }
        catch (Exception error) when (error is IOException or InvalidOperationException)
        {
            // It has already stopped.
        }
    }

    private Process Start()
    {
        var utf8 = new UTF8Encoding(encoderShouldEmitUTF8Identifier: false);
        var process = new Process
        {
            StartInfo = new ProcessStartInfo(HostPath)
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                StandardInputEncoding = utf8,
                StandardOutputEncoding = utf8,
            },
        };
        process.Start();
        _ = Task.Run(() => Read(process));
        return process;
    }

    private async Task Read(Process process)
    {
        try
        {
            while (await process.StandardOutput.ReadLineAsync().ConfigureAwait(false) is { } line)
            {
                JsonElement message;
                try
                {
                    using var document = JsonDocument.Parse(line);
                    message = document.RootElement.Clone();
                }
                catch (JsonException)
                {
                    continue;
                }
                _ = _dispatcher.BeginInvoke(() => Receive(message));
            }
        }
        catch (IOException)
        {
            // The pipe broke: handled like the end of the output.
        }
        _ = _dispatcher.BeginInvoke(() => Stopped(process));
    }

    private void Stopped(Process process)
    {
        if (process != _process) return;
        _process = null;
        var waiting = _pending.Values.ToList();
        _pending.Clear();
        foreach (var reply in waiting) reply.SetException(new HostException(StoppedMessage));
    }

    private void Receive(JsonElement message)
    {
        var data = message.TryGetProperty("data", out var value) ? value : default;
        if (message.TryGetProperty("event", out var name))
        {
            onEvent(name.GetString() ?? "", data);
            return;
        }
        if (!message.TryGetProperty("id", out var id) || !_pending.Remove(id.GetInt32(), out var reply)) return;
        if (message.TryGetProperty("ok", out var ok) && ok.GetBoolean()) reply.SetResult(data);
        else
        {
            var error = message.TryGetProperty("error", out var text) ? text.GetString() : null;
            reply.SetException(new HostException(error ?? StoppedMessage));
        }
    }
}
