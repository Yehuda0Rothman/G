using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using CTFAK;
using CTFAK.MFA;
using CTFAK.Memory;
using CTFAK.Utils;

static string TextValue(object? value) => value?.ToString() ?? "";

static object ReadProject(string path)
{
    var data = new MFAData();
    Settings.isMFA = true;
    // MFA projects are serialized with Unicode font names, regardless of the
    // original compiled EXE's PAME/PAMU setting. Do not inherit the EXE flag.
    var originalUnicode = Settings.Unicode;
    Settings.Unicode = true;
    try
    {
        using var reader = new ByteReader(path, FileMode.Open);
        data.Read(reader);
    }
    finally
    {
        Settings.Unicode = originalUnicode;
        Settings.isMFA = false;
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
Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(output))!);
var projects = new List<object>();
foreach (var file in Directory.GetFiles(root, "*.mfa", SearchOption.TopDirectoryOnly).OrderBy(x => x))
{
    Console.WriteLine($"Reading MFA project: {Path.GetFileName(file)}");
    try
    {
        projects.Add(ReadProject(file));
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
