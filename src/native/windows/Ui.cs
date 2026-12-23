// The building blocks of every screen: the WPF counterparts of src/ui/src/components/ui.

using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Documents;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;

namespace CFDrop;

/// <summary>Places children in a row or column with a gap; children with Grow share the rest.</summary>
internal sealed class Stack : Panel
{
    public static readonly DependencyProperty GrowProperty =
        DependencyProperty.RegisterAttached("Grow", typeof(bool), typeof(Stack));

    public static bool GetGrow(DependencyObject target) => (bool)target.GetValue(GrowProperty);
    public static void SetGrow(DependencyObject target, bool value) => target.SetValue(GrowProperty, value);

    private bool _vertical;

    public bool Vertical
    {
        get => _vertical;
        set
        {
            _vertical = value;
            InvalidateMeasure();
        }
    }

    public double Gap { get; init; } = 8;

    /// <summary>In a row: every child gets the same width.</summary>
    public bool Equal { get; init; }

    private List<UIElement> Shown =>
        InternalChildren.Cast<UIElement>().Where(child => child.Visibility != Visibility.Collapsed).ToList();

    protected override Size MeasureOverride(Size available)
    {
        var children = Shown;
        var gaps = Gap * Math.Max(0, children.Count - 1);
        double along = gaps, across = 0;
        if (Vertical)
        {
            foreach (var child in children)
            {
                child.Measure(new Size(available.Width, double.PositiveInfinity));
                along += child.DesiredSize.Height;
                across = Math.Max(across, child.DesiredSize.Width);
            }
            return new Size(across, along);
        }
        if (Equal && !double.IsInfinity(available.Width))
        {
            var width = Math.Max(0, (available.Width - gaps) / Math.Max(1, children.Count));
            foreach (var child in children)
            {
                child.Measure(new Size(width, available.Height));
                across = Math.Max(across, child.DesiredSize.Height);
            }
            return new Size(available.Width, across);
        }
        // Fixed children first; the growing ones wrap or shorten their text in what is left.
        foreach (var child in children.OrderBy(GetGrow))
        {
            child.Measure(new Size(Math.Max(0, available.Width - along), available.Height));
            along += child.DesiredSize.Width;
            across = Math.Max(across, child.DesiredSize.Height);
        }
        return new Size(along, across);
    }

    protected override Size ArrangeOverride(Size final)
    {
        var children = Shown;
        var gaps = Gap * Math.Max(0, children.Count - 1);
        var growing = children.Count(GetGrow);
        var spare = Math.Max(0, final.Width - gaps - children.Sum(child => child.DesiredSize.Width));
        double position = 0;
        foreach (var child in children)
        {
            if (Vertical)
            {
                child.Arrange(new Rect(0, position, final.Width, child.DesiredSize.Height));
                position += child.DesiredSize.Height + Gap;
                continue;
            }
            var width = Equal ? Math.Max(0, (final.Width - gaps) / children.Count) : child.DesiredSize.Width;
            if (!Equal && GetGrow(child)) width += spare / growing;
            child.Arrange(new Rect(position, 0, width, final.Height));
            position += width + Gap;
        }
        return final;
    }
}

/// <summary>Lays children out in rows, wrapping like text.</summary>
internal sealed class Flow : Panel
{
    public double Gap { get; init; } = 8;
    public double RowGap { get; init; } = 8;

    protected override Size MeasureOverride(Size available)
    {
        foreach (UIElement child in InternalChildren) child.Measure(new Size(available.Width, double.PositiveInfinity));
        return Place(available.Width, arrange: false);
    }

    protected override Size ArrangeOverride(Size final)
    {
        Place(final.Width, arrange: true);
        return final;
    }

    private Size Place(double limit, bool arrange)
    {
        double y = 0, widest = 0;
        var children = InternalChildren.Cast<UIElement>().Where(child => child.Visibility != Visibility.Collapsed).ToList();
        for (var start = 0; start < children.Count;)
        {
            double width = 0, height = 0;
            var end = start;
            while (end < children.Count)
            {
                var size = children[end].DesiredSize;
                var next = width + (end > start ? Gap : 0) + size.Width;
                if (end > start && next > limit + 0.5) break;
                (width, height) = (next, Math.Max(height, size.Height));
                end++;
            }
            if (arrange)
            {
                double x = 0;
                foreach (var child in children.GetRange(start, end - start))
                {
                    var size = child.DesiredSize;
                    child.Arrange(new Rect(x, y + (height - size.Height) / 2, size.Width, size.Height));
                    x += size.Width + Gap;
                }
            }
            widest = Math.Max(widest, width);
            y += height + (end < children.Count ? RowGap : 0);
            start = end;
        }
        return new Size(widest, y);
    }
}

internal enum Tone { Neutral, Accent, Success, Warning, Danger }

internal enum ButtonSize { Small, Medium, Large, Icon }

internal static class Ui
{
    // Attached properties used by the templates in Styles.xaml

    public static readonly DependencyProperty RadiusProperty =
        DependencyProperty.RegisterAttached("Radius", typeof(CornerRadius), typeof(Ui), new(new CornerRadius(10)));
    public static CornerRadius GetRadius(DependencyObject target) => (CornerRadius)target.GetValue(RadiusProperty);
    public static void SetRadius(DependencyObject target, CornerRadius value) => target.SetValue(RadiusProperty, value);

    public static readonly DependencyProperty PlaceholderProperty =
        DependencyProperty.RegisterAttached("Placeholder", typeof(string), typeof(Ui), new(""));
    public static string GetPlaceholder(DependencyObject target) => (string)target.GetValue(PlaceholderProperty);
    public static void SetPlaceholder(DependencyObject target, string value) => target.SetValue(PlaceholderProperty, value);

    public static readonly DependencyProperty IsEmptyProperty =
        DependencyProperty.RegisterAttached("IsEmpty", typeof(bool), typeof(Ui), new(true));
    public static bool GetIsEmpty(DependencyObject target) => (bool)target.GetValue(IsEmptyProperty);
    public static void SetIsEmpty(DependencyObject target, bool value) => target.SetValue(IsEmptyProperty, value);

    public static readonly DependencyProperty InvalidProperty =
        DependencyProperty.RegisterAttached("Invalid", typeof(bool), typeof(Ui), new(false));
    public static bool GetInvalid(DependencyObject target) => (bool)target.GetValue(InvalidProperty);
    public static void SetInvalid(DependencyObject target, bool value) => target.SetValue(InvalidProperty, value);

    public static readonly DependencyProperty ReadOnlyLookProperty =
        DependencyProperty.RegisterAttached("ReadOnlyLook", typeof(bool), typeof(Ui), new(false));
    public static bool GetReadOnlyLook(DependencyObject target) => (bool)target.GetValue(ReadOnlyLookProperty);
    public static void SetReadOnlyLook(DependencyObject target, bool value) => target.SetValue(ReadOnlyLookProperty, value);

    // Small helpers

    /// <summary>A style from Styles.xaml by its name without the "Style" ending, for example "Primary".</summary>
    public static Style StyleOf(string name) => (Style)Application.Current.FindResource(name + "Style");
    private static FontFamily Mono => (FontFamily)Application.Current.FindResource("MonoFont");

    /// <summary>Uses a design token for a brush property; it follows theme changes.</summary>
    public static T Paint<T>(this T element, DependencyProperty property, string token) where T : FrameworkElement
    {
        element.SetResourceReference(property, token);
        return element;
    }

    public static T Grow<T>(this T element) where T : FrameworkElement
    {
        Stack.SetGrow(element, true);
        return element;
    }

    public static T Named<T>(this T element, string name) where T : FrameworkElement
    {
        AutomationProperties.SetName(element, name);
        return element;
    }

    public static void Show(this UIElement element, bool visible) =>
        element.Visibility = visible ? Visibility.Visible : Visibility.Collapsed;

    public static void Fill(this Panel panel, params IEnumerable<UIElement?> children)
    {
        panel.Children.Clear();
        foreach (var child in children)
        {
            if (child != null) panel.Children.Add(child);
        }
    }

    public static Stack Row(double gap, params UIElement?[] children)
    {
        var stack = new Stack { Gap = gap };
        stack.Fill(children);
        return stack;
    }

    public static Stack Column(double gap, params UIElement?[] children)
    {
        var stack = new Stack { Gap = gap, Vertical = true };
        stack.Fill(children);
        return stack;
    }

    public static Flow Wrap(double gap, double rowGap, params UIElement?[] children)
    {
        var flow = new Flow { Gap = gap, RowGap = rowGap };
        flow.Fill(children);
        return flow;
    }

    public static FrameworkElement Spacer() => new Border().Grow();

    public static FrameworkElement Line() => new Border { Height = 1 }.Paint(Border.BackgroundProperty, "Border");

    // Text

    public static TextBlock Text(
        string content, double size = 14, FontWeight? weight = null, string color = "Foreground", bool mono = false,
        bool wrap = false)
    {
        var text = new TextBlock
        {
            Text = content,
            FontSize = size,
            FontWeight = weight ?? FontWeights.Normal,
            VerticalAlignment = VerticalAlignment.Center,
            TextWrapping = wrap ? TextWrapping.Wrap : TextWrapping.NoWrap,
            TextTrimming = wrap ? TextTrimming.None : TextTrimming.CharacterEllipsis,
        };
        if (mono) text.FontFamily = Mono;
        return text.Paint(TextBlock.ForegroundProperty, color);
    }

    /// <summary>Text in the color of the control around it, such as a button label.</summary>
    public static TextBlock Label(string content) =>
        new() { Text = content, VerticalAlignment = VerticalAlignment.Center, TextTrimming = TextTrimming.CharacterEllipsis };

    public static TextBlock Centered(this TextBlock text)
    {
        text.TextAlignment = TextAlignment.Center;
        text.HorizontalAlignment = HorizontalAlignment.Center;
        return text;
    }

    public static TextBlock Heading(string content) => Text(content, 17, FontWeights.Bold);
    public static TextBlock Strong(string content) => Text(content, 13.5, FontWeights.SemiBold);
    public static TextBlock FieldLabel(string content) => Text(content, 13, FontWeights.SemiBold);
    public static TextBlock Hint(string content) => Text(content, 12, color: "FaintForeground", wrap: true);
    public static TextBlock Error(string content) => Text(content, 12, FontWeights.Medium, "Danger", wrap: true);
    public static TextBlock Section(string content) => Text(content.ToUpper(), 11.5, FontWeights.Bold, "FaintForeground");

    /// <summary>Text that can be selected and copied.</summary>
    public static TextBox Selectable(string content, double size = 14, string color = "Foreground", bool mono = false)
    {
        var text = new TextBox { Style = StyleOf("PlainText"), Text = content, FontSize = size };
        if (mono) text.FontFamily = Mono;
        return text.Paint(Control.ForegroundProperty, color);
    }

    // Icons

    /// <summary>`color` is a design token; without one the icon takes the color of the text around it.</summary>
    public static FrameworkElement Glyph(Icon icon, double size = 16, string? color = null)
    {
        // An even-odd fill keeps the cut-out of the logo.
        var path = new System.Windows.Shapes.Path { Data = Geometry.Parse("F0 " + icon.Path) };
        var brush = icon.Stroke > 0 ? Shape.StrokeProperty : Shape.FillProperty;
        if (color != null) path.SetResourceReference(brush, color);
        else
        {
            path.SetBinding(brush, new System.Windows.Data.Binding
            {
                Path = new PropertyPath(TextElement.ForegroundProperty),
                RelativeSource = System.Windows.Data.RelativeSource.Self,
            });
        }
        if (icon.Stroke > 0)
        {
            path.StrokeThickness = icon.Stroke;
            path.StrokeStartLineCap = path.StrokeEndLineCap = PenLineCap.Round;
            path.StrokeLineJoin = PenLineJoin.Round;
        }
        return new Viewbox
        {
            Width = size,
            Height = size,
            VerticalAlignment = VerticalAlignment.Center,
            HorizontalAlignment = HorizontalAlignment.Center,
            Child = new Canvas { Width = icon.Box, Height = icon.Box, Children = { path } },
        };
    }

    public static FrameworkElement Spinner(double size = 15)
    {
        // Three quarters of a circle, turning.
        var path = new System.Windows.Shapes.Path
        {
            Data = Geometry.Parse("M 12 3 A 9 9 0 1 1 3 12"),
            StrokeThickness = 3,
            RenderTransform = new RotateTransform(0, 12, 12),
        };
        path.SetBinding(Shape.StrokeProperty, new System.Windows.Data.Binding
        {
            Path = new PropertyPath(TextElement.ForegroundProperty),
            RelativeSource = System.Windows.Data.RelativeSource.Self,
        });
        if (SystemParameters.ClientAreaAnimation)
        {
            path.RenderTransform.BeginAnimation(
                RotateTransform.AngleProperty,
                new DoubleAnimation(0, 360, TimeSpan.FromSeconds(0.9)) { RepeatBehavior = RepeatBehavior.Forever });
        }
        return new Viewbox
        {
            Width = size,
            Height = size,
            VerticalAlignment = VerticalAlignment.Center,
            Child = new Canvas { Width = 24, Height = 24, Children = { path } },
        };
    }

    // Buttons

    public static Button Button(
        string label, Action action, string style = "Secondary", ButtonSize size = ButtonSize.Medium, Icon? icon = null,
        double iconSize = 14, bool busy = false, bool enabled = true, string? tooltip = null, UIElement? extra = null)
    {
        var leading = busy ? Spinner() : icon != null ? Glyph(icon, iconSize) : null;
        var button = new Button
        {
            Style = StyleOf(style),
            Content = Row(8, leading, label.Length > 0 ? Label(label) : null, extra),
            IsEnabled = enabled && !busy,
        };
        SetSize(button, size);
        button.Click += (_, _) => action();
        if (label.Length > 0) button.Named(label);
        if (tooltip != null)
        {
            button.ToolTip = tooltip;
            button.Named(tooltip);
        }
        return button;
    }

    public static Button IconButton(Icon icon, string tooltip, Action action, string style = "Secondary", double iconSize = 14) =>
        Button("", action, style, ButtonSize.Icon, icon, iconSize, tooltip: tooltip);

    public static void SetSize(ButtonBase button, ButtonSize size)
    {
        (button.Height, button.FontSize, var padding, var radius) = size switch
        {
            ButtonSize.Small => (32d, 13d, 12d, 8d),
            ButtonSize.Large => (48, 15, 24, 10),
            ButtonSize.Icon => (32, 13, 0, 8),
            _ => (40, 14, 16, 10),
        };
        if (size == ButtonSize.Icon) button.Width = 32;
        button.Padding = new Thickness(padding, 0, padding, 0);
        SetRadius(button, new CornerRadius(radius));
    }

    /// <summary>Copies text, then shows a check mark for a moment.</summary>
    public static Button CopyButton(
        AppModel model, string text, string label, string style = "Primary", ButtonSize size = ButtonSize.Small,
        string? tooltip = null, bool silent = false)
    {
        Button button = null!;
        async void Copied()
        {
            model.Copy(text, silent);
            button.Style = StyleOf("Copied");
            button.Content = Row(8, Glyph(Icon.Check, 14), Label(model.T("upload.copiedShort")));
            await Task.Delay(1800);
            button.Style = StyleOf(style);
            button.Content = Row(8, Glyph(Icon.Copy, 14), Label(label));
        }
        button = Button(label, Copied, style, size, Icon.Copy, tooltip: tooltip);
        return button;
    }

    // Small elements

    private static (string Text, string? Fill, string Border) Colors(Tone tone) => tone switch
    {
        Tone.Accent => ("Brand", "BrandSoft", "BrandBorder"),
        Tone.Success => ("Success", "SuccessSoft", "SuccessBorder"),
        Tone.Warning => ("Warning", "WarningSoft", "WarningBorder"),
        Tone.Danger => ("Danger", "DangerSoft", "DangerBorder"),
        _ => ("MutedForeground", null, "Border"),
    };

    private static Border ToneBorder(Tone tone, double radius, Thickness padding, UIElement child)
    {
        var (_, fill, outline) = Colors(tone);
        var border = new Border
        {
            BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(radius), Padding = padding, Child = child,
        }.Paint(Border.BorderBrushProperty, outline);
        return fill != null ? border.Paint(Border.BackgroundProperty, fill) : border;
    }

    public static FrameworkElement Badge(
        string label, Tone tone = Tone.Neutral, bool mono = false, Icon? icon = null, bool dot = false)
    {
        var color = Colors(tone).Text;
        FrameworkElement? marker = dot
            ? new Ellipse { Width = 7, Height = 7, VerticalAlignment = VerticalAlignment.Center }.Paint(Shape.FillProperty, color)
            : icon != null ? Glyph(icon, 11, color) : null;
        var text = Text(label, mono ? 11 : 12, FontWeights.SemiBold, color, mono).Grow();
        var badge = ToneBorder(tone, 11, new Thickness(9, 0, 9, 0), Row(6, marker, text));
        badge.Height = 22;
        badge.HorizontalAlignment = HorizontalAlignment.Left;
        badge.VerticalAlignment = VerticalAlignment.Center;
        return badge;
    }

    public static FrameworkElement KeyHint(string keys, bool onPrimary = false)
    {
        var text = Text(keys, 11, FontWeights.SemiBold, onPrimary ? "PrimaryForeground" : "FaintForeground");
        var border = new Border
        {
            Height = 19, MinWidth = 20, Padding = new Thickness(5, 0, 5, 0), CornerRadius = new CornerRadius(5),
            BorderThickness = new Thickness(1), VerticalAlignment = VerticalAlignment.Center, Child = text,
        };
        if (!onPrimary) return border.Paint(Border.BackgroundProperty, "Muted").Paint(Border.BorderBrushProperty, "Border");
        border.Background = new SolidColorBrush(Color.FromArgb(0x26, 255, 255, 255));
        border.BorderBrush = new SolidColorBrush(Color.FromArgb(0x40, 255, 255, 255));
        return border;
    }

    /// <summary>An icon in a circle.</summary>
    public static Border Round(Icon icon, double iconSize, string color, string background) =>
        new Border
        {
            Width = 52, Height = 52, CornerRadius = new CornerRadius(26), BorderThickness = new Thickness(1),
            HorizontalAlignment = HorizontalAlignment.Center, Child = Glyph(icon, iconSize, color),
        }.Paint(Border.BackgroundProperty, background).Paint(Border.BorderBrushProperty, "Border");

    /// <summary>An icon by file type; images show a thumbnail when the file is on this computer.</summary>
    public static FrameworkElement FileIcon(string category, string? path = null)
    {
        var (icon, color) = category switch
        {
            "image" => (Icon.Image, "CatImage"),
            "video" => (Icon.Video, "CatVideo"),
            "audio" => (Icon.Audio, "CatAudio"),
            "document" => (Icon.FileText, "CatDocument"),
            "archive" => (Icon.Archive, "CatArchive"),
            "code" => (Icon.Code, "CatCode"),
            _ => (Icon.File, "CatBinary"),
        };
        var tint = new Border { CornerRadius = new CornerRadius(9), Opacity = 0.1 }.Paint(Border.BackgroundProperty, color);
        var layers = new Grid { Children = { tint, Glyph(icon, 18, color) } };
        if (category == "image" && path != null) LoadThumbnail(layers, path);
        return new Border
        {
            Width = 38, Height = 38, CornerRadius = new CornerRadius(10), BorderThickness = new Thickness(1),
            VerticalAlignment = VerticalAlignment.Top, Child = layers,
        }.Paint(Border.BorderBrushProperty, "Border");
    }

    private static async void LoadThumbnail(Grid layers, string path)
    {
        try
        {
            var image = await Task.Run(() =>
            {
                var bitmap = new BitmapImage();
                bitmap.BeginInit();
                bitmap.CacheOption = BitmapCacheOption.OnLoad; // Do not keep the file open.
                bitmap.CreateOptions = BitmapCreateOptions.IgnoreColorProfile;
                bitmap.DecodePixelWidth = 114;
                bitmap.UriSource = new Uri(path);
                bitmap.EndInit();
                bitmap.Freeze();
                return bitmap;
            });
            layers.Children.Add(new Border
            {
                CornerRadius = new CornerRadius(9),
                Background = new ImageBrush(image) { Stretch = Stretch.UniformToFill },
            });
        }
        catch (Exception error) when (
            error is IOException or NotSupportedException or FileFormatException or UnauthorizedAccessException
                or ArgumentException or OverflowException or System.Runtime.InteropServices.COMException)
        {
            // Not a readable image: keep the icon.
        }
    }

    // Containers

    /// <summary>A bordered box: list row, metric, or tile.</summary>
    public static Border Box(UIElement child, double horizontal = 18, double vertical = 16, string border = "Border") =>
        new Border
        {
            CornerRadius = new CornerRadius(12), BorderThickness = new Thickness(1),
            Padding = new Thickness(horizontal, vertical, horizontal, vertical), Child = child,
        }.Paint(Border.BorderBrushProperty, border);

    public static Border Card(string? title, UIElement? actions, params UIElement?[] children) =>
        Card(title, null, actions, children);

    public static Border Card(string? title, Icon? titleIcon, UIElement? actions, UIElement?[] children)
    {
        var header = title == null
            ? null
            : Row(8, titleIcon != null ? Glyph(titleIcon, 18, "Success") : null, Heading(title).Grow(), actions);
        UIElement?[] all = [header, .. children];
        return new Border
        {
            CornerRadius = new CornerRadius(16), BorderThickness = new Thickness(1), Padding = new Thickness(23),
            VerticalAlignment = VerticalAlignment.Top, Child = Column(20, all),
        }.Paint(Border.BackgroundProperty, "Surface").Paint(Border.BorderBrushProperty, "Border");
    }

    public static Border Banner(Tone tone, params UIElement?[] children) =>
        ToneBorder(tone, 12, new Thickness(15, 13, 15, 13), Row(14, children));

    public static FrameworkElement PageHeader(string title, string subtitle, FrameworkElement? actions = null)
    {
        if (actions != null) actions.VerticalAlignment = VerticalAlignment.Bottom;
        var heading = Text(title, 30, FontWeights.ExtraBold, wrap: true);
        AutomationProperties.SetHeadingLevel(heading, AutomationHeadingLevel.Level1);
        var header = Row(
            16, Column(6, heading, Text(subtitle, 15, color: "MutedForeground", wrap: true)).Grow(), actions);
        header.Margin = new Thickness(0, 0, 0, 12);
        return header;
    }

    public static FrameworkElement EmptyState(Icon icon, string message, Button? action = null)
    {
        if (action != null) action.HorizontalAlignment = HorizontalAlignment.Center;
        var column = Column(12, Round(icon, 24, "FaintForeground", "Muted"), Hint(message).Centered(), action);
        column.Margin = new Thickness(20, 40, 20, 40);
        return column;
    }

    public static FrameworkElement LoadingState(string label)
    {
        var row = Row(8, Spinner(), Text(label, color: "MutedForeground"));
        row.HorizontalAlignment = HorizontalAlignment.Center;
        row.Margin = new Thickness(0, 24, 0, 24);
        return row;
    }

    /// <summary>The steps so far; the last one is still running.</summary>
    public static FrameworkElement ProgressSteps(AppModel model, IReadOnlyList<string> steps)
    {
        var lines = steps.Select((step, index) =>
        {
            var done = step == "complete" || index < steps.Count - 1;
            FrameworkElement marker = done ? Glyph(Icon.Check, 14, "Success") : Spinner();
            return (UIElement)Row(10, marker, Text(model.T($"progress.{step}"), 13.5, color: done ? "MutedForeground" : "Foreground"));
        });
        return Box(Column(10, [.. lines]));
    }

    // Form fields

    public static FrameworkElement Field(string label, FrameworkElement control, UIElement? error = null) =>
        Column(6, FieldLabel(label), control.Named(label), error);

    public static TextBox Entry(string value, Action<string> changed, string placeholder = "", bool mono = false)
    {
        var box = new TextBox { Text = value };
        if (mono) (box.FontFamily, box.FontSize) = (Mono, 13);
        SetPlaceholder(box, placeholder);
        SetIsEmpty(box, value.Length == 0);
        box.TextChanged += (_, _) =>
        {
            SetIsEmpty(box, box.Text.Length == 0);
            changed(box.Text);
        };
        return box;
    }

    public static PasswordBox SecretEntry(string value, Action<string> changed, string placeholder = "")
    {
        var box = new PasswordBox { Password = value };
        SetPlaceholder(box, placeholder);
        SetIsEmpty(box, value.Length == 0);
        box.PasswordChanged += (_, _) =>
        {
            SetIsEmpty(box, box.Password.Length == 0);
            changed(box.Password);
        };
        return box;
    }

    public static TextBox ReadOnly(string value)
    {
        var box = new TextBox { Text = value, IsReadOnly = true, FontFamily = Mono, FontSize = 13 };
        SetReadOnlyLook(box, true);
        SetIsEmpty(box, false);
        return box;
    }

    public static ComboBox Select(
        IReadOnlyList<(string Value, string Label)> options, string? selected, Action<string> changed, bool mono = false)
    {
        var box = new ComboBox { ItemsSource = options.Select(option => option.Label).ToList() };
        if (mono) (box.FontFamily, box.FontSize) = (Mono, 13);
        box.SelectedIndex = options.ToList().FindIndex(option => option.Value == selected);
        box.SelectionChanged += (_, _) =>
        {
            if (box.SelectedIndex >= 0) changed(options[box.SelectedIndex].Value);
        };
        return box;
    }

    public static Border Segments(
        string label, IReadOnlyList<(string Value, string Label)> options, string selected, Action<string> changed)
    {
        var row = Row(0);
        var group = Guid.NewGuid().ToString();
        foreach (var (value, title) in options)
        {
            var segment = new RadioButton
            {
                Style = StyleOf("Segment"), Content = title, GroupName = group, IsChecked = value == selected, Height = 26,
                Padding = new Thickness(9, 0, 9, 0), FontSize = 12.5,
            };
            SetRadius(segment, new CornerRadius(8));
            segment.Checked += (_, _) => changed(value);
            row.Children.Add(segment);
        }
        return new Border
        {
            CornerRadius = new CornerRadius(10), BorderThickness = new Thickness(1), Padding = new Thickness(2), Child = row,
            HorizontalAlignment = HorizontalAlignment.Left, VerticalAlignment = VerticalAlignment.Center,
        }.Paint(Border.BackgroundProperty, "Muted").Paint(Border.BorderBrushProperty, "Border").Named(label);
    }

    /// <summary>Selects a segment by position, as a click would.</summary>
    public static void SelectSegment(Border segments, int index) =>
        ((RadioButton)((Stack)segments.Child).Children[index]).IsChecked = true;

    public static CheckBox SwitchRow(string title, string description, bool on, Action<bool> changed, Icon? icon = null)
    {
        var box = new CheckBox
        {
            Style = StyleOf("Switch"), IsChecked = on,
            Content = Column(2, Row(8, icon != null ? Glyph(icon, 14, "Foreground") : null, Strong(title)), Hint(description)),
        }.Named(title);
        box.Click += (_, _) => changed(box.IsChecked == true);
        return box;
    }
}
