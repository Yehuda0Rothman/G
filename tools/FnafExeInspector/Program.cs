using System.Text.Json;\nusing System.Security.Cryptography;
using System.Text.RegularExpressions;
using CTFAK;
using CTFAK.CCN;
using CTFAK.FileReaders;
using CTFAK.Utils;

static string Hash(byte[]? bytes) =>
    Convert.ToHexString(SHA256.HashData(bytes ?? Array.Empty<byte>())).ToLowerInvariant();

static string Normalize(string value) =>
    Regex.Replace(value.ToLowerInvariant(), "[^a-z0-9]+", " ").Trim();

static object Inspect(string path)
{
    CTFAKCore.parameters = "";
    CTFAKCore.path = path;
    var reader = new ExeFileReader();
    reader.PatchMethods();
    reader.LoadGame(path);
    var game = reader.getGameData();

    var frames = game.frames.Select((frame, index) =>
    {
        var groups = frame.events?.Items ?? new List<CTFAK.CCN.Chunks.Frame.EventGroup>();
        var objectNames = frame.objects
            .Select(instance =>
            {
                if (game.frameitems.TryGetValue(instance.objectInfo, out var info))
                    return new { name = info.name ?? "", type = info.ObjectType };
                return new { name = $"<missing:{instance.objectInfo}>", type = -1 };
            })
            .OrderBy(item => item.name)
            .ToArray();

        return new
        {
            index,
            name = frame.name ?? $"Frame {index}",
            normalizedName = Normalize(frame.name ?? ""),
            width = frame.width,
            height = frame.height,
            objectInstances = frame.objects.Count,
            uniqueObjects = objectNames.Select(x => x.name).Distinct().Count(),
            eventGroups = groups.Count,
            conditions = groups.Sum(g => g.Conditions.Count),
            actions = groups.Sum(g => g.Actions.Count),
            objects = objectNames
        };
    }).ToArray();

    return new
    {
        file = Path.GetFileName(path),
        fileSize = new FileInfo(path).Length,
        app = new
        {
            game.name,
            game.author,
            game.productVersion,
            game.productBuild,
            runtimeVersion = game.runtimeVersion,
            runtimeSubversion = game.runtimeSubversion,
            windowWidth = game.header?.WindowWidth,
            windowHeight = game.header?.WindowHeight,
            frameRate = game.header?.FrameRate
        },
        frameCount = frames.Length,
        totalObjectInstances = frames.Sum(f => f.objectInstances),
        totalEventGroups = frames.Sum(f => f.eventGroups),
        totalConditions = frames.Sum(f => f.conditions),
        totalActions = frames.Sum(f => f.actions),
        imageCount = game.Images?.Items?.Count ?? 0,
        soundCount = game.Sounds?.Items?.Count ?? 0,
        fontCount = game.Fonts?.Items?.Count ?? 0,
        imageResources = game.Images?.Items?.Values
            .Select(image => new
            {
                handle = image.Handle,
                width = image.Width,
                height = image.Height,
                checksum = image.Checksum,
                sha256 = Hash(image.imageData)
            })
            .OrderBy(image => image.handle)
            .ToArray(),
        soundResources = game.Sounds?.Items
            .Select(sound => new
            {
                handle = sound.Handle,
                name = sound.Name,
                checksum = sound.Checksum,
                sha256 = Hash(sound.Data)
            })
            .OrderBy(sound => sound.handle)
            .ToArray(),
        fontResources = game.Fonts?.Items
            .Select(font => new
            {
                handle = font.Handle,
                checksum = font.Checksum,
                references = font.References
            })
            .OrderBy(font => font.handle)
            .ToArray(),
        frames
    };
}

CTFAKCore.Init();

var inputDir = args.Length > 0 ? args[0] : "merge-investigation/inputs";
var output = args.Length > 1 ? args[1] : "merge-investigation/exe-inventory.json";
var results = new List<object>();
foreach (var file in Directory.GetFiles(inputDir, "*.exe", SearchOption.TopDirectoryOnly).OrderBy(x => x))
{
    Console.WriteLine($"Inspecting {Path.GetFileName(file)}");
    try
    {
        var report = Inspect(file);
        results.Add(report);
        Console.WriteLine("  parsed");
    }
    catch (Exception ex)
    {
        results.Add(new { file = Path.GetFileName(file), status = "read_failed", error = ex.ToString() });
        Console.WriteLine($"  FAILED: {ex.GetType().Name}: {ex.Message}");
    }
}

Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(output))!);
var json = JsonSerializer.Serialize(results, new JsonSerializerOptions { WriteIndented = true });
File.WriteAllText(output, json);

var parsed = results.Where(x => x.GetType().GetProperty("frameCount") != null).ToList();
var lines = new List<string>
{
    "# FNaF World Update 3 — direct EXE inventory",
    "",
    "This report was produced by loading the original Windows executables with CTFAK 2.2.",
    "",
    "| Build | Frames | Objects placed | Event groups | Conditions | Actions | Images | Sounds | Fonts |",
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|"
};
foreach (dynamic item in results)
{
    if (item.GetType().GetProperty("frameCount") == null)
    {
        lines.Add($"| {item.file} | parser failed | — | — | — | — | — | — | — |");
        continue;
    }
    lines.Add($"| {item.file} | {item.frameCount} | {item.totalObjectInstances} | {item.totalEventGroups} | {item.totalConditions} | {item.totalActions} | {item.imageCount} | {item.soundCount} | {item.fontCount} |");
}
lines.Add("");
lines.Add("## Frame inventory");
foreach (dynamic item in parsed)
{
    lines.Add("");
    lines.Add($"### {item.file}");
    foreach (var frame in item.frames)
        lines.Add($"- {frame.index}: {frame.name} — {frame.objectInstances} instances, {frame.eventGroups} event groups, {frame.conditions} conditions, {frame.actions} actions");
}
File.WriteAllText(Path.ChangeExtension(output, ".md"), string.Join(Environment.NewLine, lines));
Console.WriteLine($"Parsed {parsed.Count} of {results.Count} executables.");
