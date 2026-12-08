using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using CTFAK;
using CTFAK.MFA;
using CTFAK.FileReaders;
using CTFAK.Memory;
using CTFAK.Utils;

static string TextValue(object? value) => value?.ToString() ?? "";

static Dictionary<string, long[]> FindTags(string path, string[] tags)
{
    var found = tags.ToDictionary(tag => tag, _ => new List<long>());
    using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
    // The sound bank is near the beginning of an MFA file. Scanning the first
    // 32 MiB is enough to diagnose a font-bank offset error without reading
    // the much larger image and sound payloads into memory.
    var scanLength = (int)Math.Min(stream.Length, 32L * 1024 * 1024);
    var buffer = new byte[scanLength];
    var read = stream.Read(buffer, 0, buffer.Length);
    foreach (var tag in tags)
    {
        var bytes = Encoding.ASCII.GetBytes(tag);
        for (var i = 0; i <= read - bytes.Length; i++)
        {
            var match = true;
            for (var j = 0; j < bytes.Length; j++)
                if (buffer[i + j] != bytes[j]) { match = false; break; }
            if (match) found[tag].Add(i);
        }
    }
    return found.ToDictionary(pair => pair.Key, pair => pair.Value.ToArray());
}

static object ReadProject(string path, string originalExePath)
{
    var data = new MFAData();

    // Let CTFAK inspect the PE executable and its embedded PAME/PAMU game-data
    // stream. The first bytes of a Windows EXE are always MZ, so they cannot
    // reveal the app's text encoding directly.
    var originalUnicode = Settings.Unicode;
    var originalIsMfa = Settings.isMFA;
    var originalGameType = Settings.gameType;
    var originalFusion3Seed = Settings.Fusion3Seed;
    Settings.isMFA = false;
    Settings.gameType = Settings.GameType.NORMAL;
    Settings.Fusion3Seed = false;
    CTFAKCore.parameters = "";
    CTFAKCore.path = originalExePath;
    var sourceReader = new ExeFileReader();
    sourceReader.PatchMethods();
    sourceReader.LoadGame(originalExePath);
    var sourceUnicode = Settings.Unicode;

    Settings.Unicode = sourceUnicode;
    Settings.isMFA = true;
    Settings.gameType = Settings.GameType.NORMAL;
    Settings.Fusion3Seed = false;

    using var reader = new ByteReader(path, FileMode.Open);
    try
    {
        try
        {
            data.Read(reader);
        }
        catch (Exception ex)
        {
            var offset = reader.Tell();
            var remaining = Math.Min(48, (int)(reader.Size() - offset));
            var nextBytes = reader.ReadBytes(remaining);
            var nextHex = Convert.ToHexString(nextBytes);
            var tags = FindTags(path, new[] { "ATNF", "APMS", "ASUM", "AGMI" });
            throw new InvalidDataException(
                $"MFA parse error at offset {offset}; source encoding={(sourceUnicode ? "PAMU/Unicode" : "PAME/ANSI")}; next bytes={nextHex}; tag offsets={JsonSerializer.Serialize(tags)}; inner={ex.GetType().Name}: {ex.Message}", ex);
        }
    }
    finally
    {
        Settings.Unicode = originalUnicode;
        Settings.isMFA = originalIsMfa;
        Settings.gameType = originalGameType;
        Settings.Fusion3Seed = originalFusion3Seed;
    }

    var frames = data.Frames ?? new List<MFAFrame>();
    var frameRows = frames.Select((frame, index) =>
    {
        var groups = frame.Events?.Items ?? new List<CTFAK.CCN.Chunks.Frame.EventGroup>();
        return new
        {
            index,
            handle = frame.Handle,
            name = frame.Name,
            width = frame.SizeX,
            height = frame.SizeY,
            itemCount = frame.Items?.Count ?? 0,
            instanceCount = frame.Instances?.Count ?? 0,
            eventGroups = groups.Count,
            conditions = groups.Sum(g => (int)g.NumberOfConditions),
            actions = groups.Sum(g => (int)g.NumberOfActions),
            objects = (frame.Items ?? new List<MFAObjectInfo>())
                .Select(item => new { item.Handle, item.Name, item.ObjectType })
                .ToArray()
        };
    }).ToArray();

    var globals = new
    {
        values = data.GlobalValues?.Items?.Select(x => new { x.Name, value = TextValue(x.Value) }).ToArray(),
        strings = data.GlobalStrings?.Items?.Select(x => new { x.Name, value = TextValue(x.Value) }).ToArray(),
        globalEventsBytes = data.GlobalEvents?.Length ?? 0,
        globalEventsSha256 = data.GlobalEvents == null ? "" :
            Convert.ToHexString(SHA256.HashData(data.GlobalEvents)).ToLowerInvariant(),
        extensions = data.Extensions?.Select(x => new { handle = x.Item1, name = x.Item2, filename = x.Item3, magic = x.Item4, subtype = x.Item5 }).ToArray()
    };

    var imageHandles = data.Images?.Items?.Keys.OrderBy(x => x).ToArray() ?? Array.Empty<int>();
    var soundHandles = data.Sounds?.Items?.Select(x => (int)x.Handle).OrderBy(x => x).ToArray() ?? Array.Empty<int>();
    var fontHandles = data.Fonts?.Items?.Select(x => (int)x.Handle).OrderBy(x => x).ToArray() ?? Array.Empty<int>();

    return new
    {
        file = Path.GetFileName(path),
        sizeBytes = new FileInfo(path).Length,
        status = "parsed",
        app = new
        {
            data.Name,
            data.Author,
            data.Version,
            data.MfaVersion,
            data.MfaSubversion,
            data.Product,
            data.BuildVersion,
            data.WindowX,
            data.WindowY,
            data.FrameRate
        },
        frameCount = frames.Count,
        totalObjects = frames.Sum(x => x.Items?.Count ?? 0),
        totalInstances = frames.Sum(x => x.Instances?.Count ?? 0),
        totalEventGroups = frameRows.Sum(x => x.eventGroups),
        totalConditions = frameRows.Sum(x => x.conditions),
        totalActions = frameRows.Sum(x => x.actions),
        imageCount = imageHandles.Length,
        soundCount = soundHandles.Length,
        fontCount = fontHandles.Length,
        imageHandles,
        soundHandles,
        fontHandles,
        globals,
        frames = frameRows
    };
}

CTFAKCore.Init();

var root = args.Length > 0 ? args[0] : "merge-investigation/decompiled";
var output = args.Length > 1 ? args[1] : "merge-investigation/mfa-inspection.json";
var exeRoot = args.Length > 2 ? args[2] : "merge-investigation/inputs";
Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(output))!);
var projects = new List<object>();
foreach (var file in Directory.GetFiles(root, "*.mfa", SearchOption.TopDirectoryOnly).OrderBy(x => x))
{
    var originalExe = Path.Combine(exeRoot, Path.GetFileNameWithoutExtension(file) + ".exe");
    Console.WriteLine($"Reading MFA project: {Path.GetFileName(file)}");
    try
    {
        if (!File.Exists(originalExe))
            throw new FileNotFoundException("Matching original EXE is missing.", originalExe);
        projects.Add(ReadProject(file, originalExe));
        Console.WriteLine("  OK");
    }
    catch (Exception ex)
    {
        projects.Add(new { file = Path.GetFileName(file), status = "read_failed", error = ex.ToString() });
        Console.WriteLine($"  FAILED: {ex.GetType().Name}: {ex.Message}");
    }
}

var json = JsonSerializer.Serialize(projects, new JsonSerializerOptions { WriteIndented = true });
File.WriteAllText(output, json, Encoding.UTF8);
Console.WriteLine($"Wrote {output}; parsed {projects.Count(x => x.GetType().GetProperty("status")?.GetValue(x)?.ToString() == "parsed")} project(s).");
