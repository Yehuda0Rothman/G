using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using CTFAK;
using CTFAK.FileReaders;
using CTFAK.Memory;
using CTFAK.MFA;
using CTFAK.MFA.MFAObjectLoaders;
using CTFAK.MMFParser.MFA.Loaders;
using CTFAK.CCN.Chunks.Banks;
using CTFAK.Core.CCN.Chunks.Banks.ImageBank;
using CTFAK.Core.CCN.Chunks.Banks.SoundBank;
using CTFAK.MMFParser.EXE.Loaders.Events.Parameters;
using CTFAK.Utils;

internal static class Program
{
sealed class ProjectInput
{
    public string FileName { get; init; } = "";
    public string ExePath { get; init; } = "";
    public MFAData Data { get; init; } = new MFAData();
    public bool Unicode { get; init; }
}

static string NormalizeName(string? value) =>
    new string((value ?? "").Where(char.IsLetterOrDigit).Select(char.ToLowerInvariant).ToArray());

static string HashBytes(byte[]? bytes) =>
    Convert.ToHexString(SHA256.HashData(bytes ?? Array.Empty<byte>()));

static string ImageKey(FusionImage image) =>
    $"{image.Width}|{image.Height}|{image.GraphicMode}|{image.Flags.flag}|{image.Transparent.ToArgb()}|{image.HotspotX}|{image.HotspotY}|{image.ActionX}|{image.ActionY}|{HashBytes(image.imageData)}";

static string SoundKey(SoundItem item) => $"{item.Name?.Trim()}|{HashBytes(item.Data)}";
static string MusicKey(MusicFile item) => $"{item.Name?.Trim()}|{HashBytes(item.Data)}";

static string FontKey(FontItem item)
{
    if (item.Value == null) return $"null|{item.Handle}";
    var fields = item.Value.GetType().GetFields(BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic)
        .OrderBy(f => f.Name)
        .Select(f => $"{f.Name}={f.GetValue(item.Value)}");
    return string.Join("|", fields);
}

static ProjectInput ReadProject(string mfaPath, string exeRoot)
{
    var exePath = Path.Combine(exeRoot, Path.GetFileNameWithoutExtension(mfaPath) + ".exe");
    if (!File.Exists(exePath))
        throw new FileNotFoundException($"Matching executable not found for {Path.GetFileName(mfaPath)}", exePath);

    Settings.Unicode = false;
    Settings.isMFA = false;
    Settings.gameType = Settings.GameType.NORMAL;
    Settings.Fusion3Seed = false;
    CTFAKCore.parameters = "";
    CTFAKCore.path = exePath;

    var sourceReader = new ExeFileReader();
    sourceReader.PatchMethods();
    sourceReader.LoadGame(exePath);
    var sourceUnicode = Settings.Unicode;

    Settings.Unicode = sourceUnicode;
    Settings.isMFA = true;
    Settings.gameType = Settings.GameType.NORMAL;
    Settings.Fusion3Seed = false;

    var data = new MFAData();
    using (var reader = new ByteReader(mfaPath, FileMode.Open))
        data.Read(reader);

    return new ProjectInput
    {
        FileName = Path.GetFileName(mfaPath),
        ExePath = exePath,
        Data = data,
        Unicode = sourceUnicode
    };
}

static Dictionary<int, int> MergeImages(AGMIBank target, AGMIBank source)
{
    var map = new Dictionary<int, int>();
    var existing = target.Items.Values
        .GroupBy(ImageKey)
        .ToDictionary(g => g.Key, g => g.First().Handle);
    var next = target.Items.Keys.DefaultIfEmpty(-1).Max() + 1;

    foreach (var pair in source.Items.OrderBy(p => p.Key))
    {
        var oldHandle = pair.Key;
        var image = pair.Value;
        var key = ImageKey(image);
        if (!existing.TryGetValue(key, out var newHandle))
        {
            newHandle = next++;
            image.Handle = newHandle;
            target.Items[newHandle] = image;
            existing[key] = newHandle;
        }
        map[oldHandle] = newHandle;
    }

    return map;
}

static Dictionary<int, int> MergeFonts(FontBank target, FontBank source)
{
    var map = new Dictionary<int, int>();
    var existing = target.Items.GroupBy(FontKey).ToDictionary(g => g.Key, g => (int)g.First().Handle);
    var next = (int)target.Items.Select(x => x.Handle).DefaultIfEmpty(0u).Max() + 1;

    foreach (var item in source.Items.OrderBy(x => x.Handle))
    {
        var oldHandle = (int)item.Handle;
        var key = FontKey(item);
        if (!existing.TryGetValue(key, out var newHandle))
        {
            newHandle = next++;
            item.Handle = (uint)newHandle;
            target.Items.Add(item);
            existing[key] = newHandle;
        }
        map[oldHandle] = newHandle;
    }

    target.Compressed = false;
    return map;
}

static Dictionary<int, int> MergeSounds(SoundBank target, SoundBank source)
{
    var map = new Dictionary<int, int>();
    var existing = target.Items.GroupBy(SoundKey).ToDictionary(g => g.Key, g => (int)g.First().Handle);
    var next = (int)target.Items.Select(x => x.Handle).DefaultIfEmpty(0u).Max() + 1;

    foreach (var item in source.Items.OrderBy(x => x.Handle))
    {
        var oldHandle = (int)item.Handle;
        var key = SoundKey(item);
        if (!existing.TryGetValue(key, out var newHandle))
        {
            newHandle = next++;
            item.Handle = (uint)newHandle;
            target.Items.Add(item);
            existing[key] = newHandle;
        }
        map[oldHandle] = newHandle;
    }

    target.IsCompressed = false;
    return map;
}

static Dictionary<int, int> MergeMusic(MusicBank target, MusicBank source)
{
    var map = new Dictionary<int, int>();
    var existing = target.Items.GroupBy(MusicKey).ToDictionary(g => g.Key, g => g.First().Handle);
    var next = target.Items.Select(x => x.Handle).DefaultIfEmpty(0).Max() + 1;

    foreach (var item in source.Items.OrderBy(x => x.Handle))
    {
        var oldHandle = item.Handle;
        var key = MusicKey(item);
        if (!existing.TryGetValue(key, out var newHandle))
        {
            newHandle = next++;
            item.Handle = newHandle;
            target.Items.Add(item);
            existing[key] = newHandle;
        }
        map[oldHandle] = newHandle;
    }

    return map;
}

static void RemapShaderImages(MFAChunks? chunks, IReadOnlyDictionary<int, int> imageMap)
{
    if (chunks == null) return;

    void Walk(object? node, int depth)
    {
        if (node == null || depth > 8) return;
        if (node is IEnumerable sequence && node is not string)
        {
            foreach (var child in sequence) Walk(child, depth + 1);
            return;
        }

        var type = node.GetType();
        if (type.Name.Contains("ShaderParameter", StringComparison.Ordinal))
        {
            var typeField = type.GetField("ValueType", BindingFlags.Instance | BindingFlags.Public);
            var valueField = type.GetField("Value", BindingFlags.Instance | BindingFlags.Public);
            if (typeField?.GetValue(node) is int valueType && valueType == 3 &&
                valueField?.GetValue(node) is int oldHandle && imageMap.TryGetValue(oldHandle, out var newHandle))
                valueField.SetValue(node, newHandle);
            return;
        }

        foreach (var field in type.GetFields(BindingFlags.Instance | BindingFlags.Public))
        {
            if (field.FieldType.IsPrimitive || field.FieldType.IsEnum || field.FieldType == typeof(string))
                continue;
            if (field.Name is "Shaders" or "LayerShaders" or "Parameters" or "Items" or "Loader")
                Walk(field.GetValue(node), depth + 1);
        }
    }

    foreach (var chunk in chunks.Items)
        if (chunk.Loader != null)
            Walk(chunk.Loader, 0);
}

static void RemapFrameResources(
    MFAFrame frame,
    IReadOnlyDictionary<int, int> imageMap,
    IReadOnlyDictionary<int, int> iconMap,
    IReadOnlyDictionary<int, int> fontMap,
    IReadOnlyDictionary<int, int> soundMap,
    IReadOnlyDictionary<int, int> musicMap,
    IReadOnlyDictionary<string, int> soundNameMap,
    IReadOnlyDictionary<string, int> musicNameMap,
    List<string> warnings)
{
    if (imageMap.TryGetValue(frame.StampHandle, out var stampHandle))
        frame.StampHandle = stampHandle;

    RemapShaderImages(frame.Chunks, imageMap);

    foreach (var item in frame.Items ?? new List<MFAObjectInfo>())
    {
        if (iconMap.TryGetValue(item.IconHandle, out var iconHandle))
            item.IconHandle = iconHandle;

        if (item.Loader is MFAAnimationObject animationObject)
        {
            foreach (var animation in animationObject.Items.Values)
                foreach (var direction in animation.Directions)
                    for (var i = 0; i < direction.Frames.Count; i++)
                        if (imageMap.TryGetValue(direction.Frames[i], out var newImage))
                            direction.Frames[i] = newImage;
        }

        if (item.Loader is MFABackdrop backdrop &&
            imageMap.TryGetValue(backdrop.Handle, out var backdropImage))
            backdrop.Handle = backdropImage;

        if (item.Loader is MFAQuickBackdrop quickBackdrop &&
            imageMap.TryGetValue(quickBackdrop.Image, out var quickImage))
            quickBackdrop.Image = quickImage;

        if (item.Loader is MFAText text &&
            fontMap.TryGetValue((int)text.Font, out var textFont))
            text.Font = (uint)textFont;

        if (item.Loader is MFACounter counter)
        {
            if (fontMap.TryGetValue((int)counter.Font, out var counterFont))
                counter.Font = (uint)counterFont;

            if (counter.Images != null)
                for (var i = 0; i < counter.Images.Count; i++)
                    if (imageMap.TryGetValue(counter.Images[i], out var counterImage))
                        counter.Images[i] = counterImage;
        }

        RemapShaderImages(item.Chunks, imageMap);
    }

    foreach (var group in frame.Events?.Items ?? new List<CTFAK.CCN.Chunks.Frame.EventGroup>())
    {
        foreach (var parameter in group.Conditions.SelectMany(x => x.Items)
                     .Concat(group.Actions.SelectMany(x => x.Items)))
        {
            if (parameter.Loader is not Sample sample) continue;

            var name = (sample.Name ?? "").Trim();
            int? mapped = null;

            if ((parameter.Code == 35 || parameter.Code == 36) &&
                musicNameMap.TryGetValue(name, out var musicByName))
                mapped = musicByName;
            else if ((parameter.Code == 35 || parameter.Code == 36) &&
                     musicMap.TryGetValue(sample.Handle, out var musicByHandle))
                mapped = musicByHandle;
            else if (soundNameMap.TryGetValue(name, out var soundByName))
                mapped = soundByName;
            else if (soundMap.TryGetValue(sample.Handle, out var soundByHandle))
                mapped = soundByHandle;
            else if (musicNameMap.TryGetValue(name, out var fallbackMusic))
                mapped = fallbackMusic;

            if (mapped.HasValue)
                sample.Handle = mapped.Value;
            else
                warnings.Add($"Unmapped sample in '{frame.Name}': code={parameter.Code}, handle={sample.Handle}, name='{name}'");
        }
    }
}

static void AddGlobalItems(MFAValueList target, MFAValueList source)
{
    foreach (var item in source.Items)
        target.Items.Add(item);
}

static object Summarize(MFAData data) => new
{
    data.Name,
    data.BuildVersion,
    frameCount = data.Frames?.Count ?? 0,
    frameHandles = (data.Frames ?? new List<MFAFrame>()).Select(x => x.Handle).ToArray(),
    objectCount = (data.Frames ?? new List<MFAFrame>()).Sum(x => x.Items?.Count ?? 0),
    instanceCount = (data.Frames ?? new List<MFAFrame>()).Sum(x => x.Instances?.Count ?? 0),
    eventGroups = (data.Frames ?? new List<MFAFrame>()).Sum(x => x.Events?.Items?.Count ?? 0),
    conditions = (data.Frames ?? new List<MFAFrame>()).Sum(x => x.Events?.Items?.Sum(g => g.Conditions?.Count ?? 0) ?? 0),
    actions = (data.Frames ?? new List<MFAFrame>()).Sum(x => x.Events?.Items?.Sum(g => g.Actions?.Count ?? 0) ?? 0),
    images = data.Images?.Items?.Count ?? 0,
    icons = data.Icons?.Items?.Count ?? 0,
    sounds = data.Sounds?.Items?.Count ?? 0,
    music = data.Music?.Items?.Count ?? 0,
    fonts = data.Fonts?.Items?.Count ?? 0
};

public static void Main(string[] args)
{
CTFAKCore.Init();

var root = args.Length > 0 ? args[0] : "merge-investigation/decompiled";
var exeRoot = args.Length > 1 ? args[1] : "merge-investigation/inputs";
var outputPath = args.Length > 2 ? args[2] : "merge-investigation/Fnaf-World-Update3-MERGED.mfa";
var reportPath = args.Length > 3 ? args[3] : "merge-investigation/merge-report.json";

var mfaFiles = Directory.GetFiles(root, "*.mfa", SearchOption.AllDirectories)
    .OrderBy(x => x, StringComparer.OrdinalIgnoreCase).ToArray();
if (mfaFiles.Length != 5)
    throw new InvalidDataException($"Expected five source projects; found {mfaFiles.Length}.");

var projects = mfaFiles.Select(x => ReadProject(x, exeRoot)).ToList();
var baseProject = projects.SingleOrDefault(p => p.FileName.Contains("xbox-controller-patch-2", StringComparison.OrdinalIgnoreCase))
    ?? throw new InvalidDataException("Xbox Controller Patch 2 v1.2.89 base project was not found.");
var merged = baseProject.Data;
var warnings = new List<string>();

var baseFrameCount = merged.Frames.Count;
var baseProjectSummaries = projects.Select(p => new { p.FileName, summary = Summarize(p.Data) }).ToArray();
var originalBaseFrameHandles = new HashSet<int>(merged.Frames.Select(x => x.Handle));
var baseFrameHandles = new HashSet<int>(originalBaseFrameHandles);
var frameNameToHandle = merged.Frames
    .GroupBy(x => NormalizeName(x.Name))
    .ToDictionary(g => g.Key, g => g.First().Handle);
var nextFrameHandle = baseFrameHandles.DefaultIfEmpty(0).Max() + 1;

var allImageMaps = new Dictionary<string, Dictionary<int, int>>(StringComparer.OrdinalIgnoreCase);
var allIconMaps = new Dictionary<string, Dictionary<int, int>>(StringComparer.OrdinalIgnoreCase);
var allFontMaps = new Dictionary<string, Dictionary<int, int>>(StringComparer.OrdinalIgnoreCase);
var allSoundMaps = new Dictionary<string, Dictionary<int, int>>(StringComparer.OrdinalIgnoreCase);
var allMusicMaps = new Dictionary<string, Dictionary<int, int>>(StringComparer.OrdinalIgnoreCase);
var importedFrames = new List<(ProjectInput Project, MFAFrame Frame,
    Dictionary<int, int> ImageMap, Dictionary<int, int> IconMap, Dictionary<int, int> FontMap,
    Dictionary<int, int> SoundMap, Dictionary<int, int> MusicMap,
    Dictionary<string, int> SoundNames, Dictionary<string, int> MusicNames,
    Dictionary<int, int> FrameMap)>();

foreach (var project in projects)
{
    if (ReferenceEquals(project, baseProject)) continue;
    var source = project.Data;

    var imageMap = MergeImages(merged.Images, source.Images);
    var iconMap = MergeImages(merged.Icons, source.Icons);
    var fontMap = MergeFonts(merged.Fonts, source.Fonts);
    var soundMap = MergeSounds(merged.Sounds, source.Sounds);
    var musicMap = MergeMusic(merged.Music, source.Music);

    allImageMaps[project.FileName] = imageMap;
    allIconMaps[project.FileName] = iconMap;
    allFontMaps[project.FileName] = fontMap;
    allSoundMaps[project.FileName] = soundMap;
    allMusicMaps[project.FileName] = musicMap;

    var soundNames = source.Sounds.Items
        .GroupBy(x => (x.Name ?? "").Trim(), StringComparer.OrdinalIgnoreCase)
        .ToDictionary(g => g.Key, g => soundMap[(int)g.First().Handle], StringComparer.OrdinalIgnoreCase);
    var musicNames = source.Music.Items
        .GroupBy(x => (x.Name ?? "").Trim(), StringComparer.OrdinalIgnoreCase)
        .ToDictionary(g => g.Key, g => musicMap[g.First().Handle], StringComparer.OrdinalIgnoreCase);

    var frameMap = new Dictionary<int, int>();
    var appended = new List<MFAFrame>();

    foreach (var frame in source.Frames)
    {
        var oldHandle = frame.Handle;
        var normalizedName = NormalizeName(frame.Name);
        if (!string.IsNullOrEmpty(normalizedName) && frameNameToHandle.TryGetValue(normalizedName, out var existingHandle))
        {
            frameMap[oldHandle] = existingHandle;
            continue;
        }

        while (baseFrameHandles.Contains(nextFrameHandle)) nextFrameHandle++;
        frame.Handle = nextFrameHandle++;
        baseFrameHandles.Add(frame.Handle);
        frameMap[oldHandle] = frame.Handle;
        frameNameToHandle[normalizedName] = frame.Handle;
        appended.Add(frame);
    }

    // Cross-version references sometimes point to a frame that is not in this
    // source build but already exists in the newer base build. Keep that valid
    // base handle; unresolved handles are reported and fail verification below.
    foreach (var frame in appended)
    {
        foreach (var group in frame.Events?.Items ?? new List<CTFAK.CCN.Chunks.Frame.EventGroup>())
        foreach (var action in group.Actions)
        {
            if (action.ObjectType != -3 || action.Num != 2) continue;
            foreach (var parameter in action.Items)
            {
                if (parameter.Code != 26 || parameter.Loader is not Short shortParameter) continue;
                var oldTarget = (int)shortParameter.Value;
                if (frameMap.TryGetValue(oldTarget, out var mappedTarget))
                    shortParameter.Value = checked((short)mappedTarget);
                else if (!originalBaseFrameHandles.Contains(oldTarget))
                    warnings.Add($"Unresolved frame target in '{frame.Name}': old handle {oldTarget}");
            }
        }

        RemapFrameResources(frame, imageMap, iconMap, fontMap, soundMap, musicMap,
            soundNames, musicNames, warnings);
    }

    AddGlobalItems(merged.GlobalValues, source.GlobalValues);
    AddGlobalItems(merged.GlobalStrings, source.GlobalStrings);
    if (source.CustomQuals != null)
    {
        merged.CustomQuals ??= new List<Tuple<string, int>>();
        foreach (var item in source.CustomQuals)
            if (!merged.CustomQuals.Any(x => x.Item1 == item.Item1 && x.Item2 == item.Item2))
                merged.CustomQuals.Add(item);
    }
    if (source.Extensions != null)
    {
        merged.Extensions ??= new List<Tuple<int, string, string, int, string>>();
        foreach (var item in source.Extensions)
            if (!merged.Extensions.Any(x => x.Equals(item)))
                merged.Extensions.Add(item);
    }

    merged.Frames.AddRange(appended);
    foreach (var frame in appended)
    {
        importedFrames.Add((project, frame, imageMap, iconMap, fontMap, soundMap, musicMap,
            soundNames, musicNames, frameMap));
    }
}

if (warnings.Any(x => x.StartsWith("Unresolved frame target", StringComparison.Ordinal)))
    throw new InvalidDataException("Merge has unresolved frame targets: " +
        string.Join(Environment.NewLine, warnings.Where(x => x.StartsWith("Unresolved frame target", StringComparison.Ordinal)).Take(30)));

var expectedFrameCount = merged.Frames.Count;
var expectedObjects = merged.Frames.Sum(x => x.Items?.Count ?? 0);
var expectedInstances = merged.Frames.Sum(x => x.Instances?.Count ?? 0);
var expectedGroups = merged.Frames.Sum(x => x.Events?.Items?.Count ?? 0);
var expectedActions = merged.Frames.Sum(x => x.Events?.Items?.Sum(g => g.Actions?.Count ?? 0) ?? 0);
var expectedConditions = merged.Frames.Sum(x => x.Events?.Items?.Sum(g => g.Conditions?.Count ?? 0) ?? 0);

Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(outputPath))!);
Settings.Unicode = baseProject.Unicode;
Settings.isMFA = true;
Settings.gameType = Settings.GameType.NORMAL;
Settings.Fusion3Seed = false;
Settings.Build = merged.BuildVersion;
using (var writer = new ByteWriter(outputPath, FileMode.Create))
    merged.Write(writer);

// Re-open the merged project and verify structural integrity.
Settings.Unicode = baseProject.Unicode;
Settings.isMFA = true;
Settings.gameType = Settings.GameType.NORMAL;
Settings.Fusion3Seed = false;
Settings.Build = merged.BuildVersion;
var verify = new MFAData();
using (var reader = new ByteReader(outputPath, FileMode.Open))
    verify.Read(reader);

var actualFrameHandles = verify.Frames.Select(x => x.Handle).ToArray();
if (actualFrameHandles.Distinct().Count() != actualFrameHandles.Length)
    throw new InvalidDataException("Merged MFA contains duplicate frame handles.");
if (verify.Frames.Count != expectedFrameCount)
    throw new InvalidDataException($"Frame count mismatch: {expectedFrameCount} -> {verify.Frames.Count}.");
if (verify.Frames.Sum(x => x.Items?.Count ?? 0) != expectedObjects)
    throw new InvalidDataException("Merged MFA changed object-definition count.");
if (verify.Frames.Sum(x => x.Instances?.Count ?? 0) != expectedInstances)
    throw new InvalidDataException("Merged MFA changed frame-instance count.");
if (verify.Frames.Sum(x => x.Events?.Items?.Count ?? 0) != expectedGroups)
    throw new InvalidDataException("Merged MFA changed event-group count.");
if (verify.Frames.Sum(x => x.Events?.Items?.Sum(g => g.Actions?.Count ?? 0) ?? 0) != expectedActions)
    throw new InvalidDataException("Merged MFA changed action count.");
if (verify.Frames.Sum(x => x.Events?.Items?.Sum(g => g.Conditions?.Count ?? 0) ?? 0) != expectedConditions)
    throw new InvalidDataException("Merged MFA changed condition count.");

var validFrameHandles = new HashSet<int>(verify.Frames.Select(x => x.Handle));
var brokenFrameLinks = new List<string>();
foreach (var frame in verify.Frames)
foreach (var action in frame.Events?.Items.SelectMany(g => g.Actions) ?? Enumerable.Empty<CTFAK.CCN.Chunks.Frame.Action>())
{
    if (action.ObjectType != -3 || action.Num != 2) continue;
    foreach (var parameter in action.Items)
    {
        if (parameter.Code == 26 && parameter.Loader is Short shortParameter &&
            !validFrameHandles.Contains(shortParameter.Value))
            brokenFrameLinks.Add($"{frame.Name} -> {shortParameter.Value}");
    }
}
if (brokenFrameLinks.Count > 0)
    throw new InvalidDataException("Merged project contains broken frame links: " + string.Join(", ", brokenFrameLinks.Take(30)));

var report = new
{
    status = "merged_mfa_verified",
    baseProject = baseProject.FileName,
    sourceProjects = projects.Select(p => p.FileName).ToArray(),
    before = baseProjectSummaries,
    after = Summarize(verify),
    importedFrameCount = verify.Frames.Count - baseFrameCount,
    importedFrames = verify.Frames.Skip(baseFrameCount).Select((f, i) => new { index = baseFrameCount + i, f.Handle, f.Name }).ToArray(),
    warnings
};
File.WriteAllText(reportPath, JsonSerializer.Serialize(report, new JsonSerializerOptions { WriteIndented = true }), Encoding.UTF8);
Console.WriteLine($"Merged MFA created and re-opened successfully: {outputPath}");
Console.WriteLine($"Frames: {verify.Frames.Count}; objects: {expectedObjects}; instances: {expectedInstances}; groups: {expectedGroups}; actions: {expectedActions}; conditions: {expectedConditions}");

}
}
