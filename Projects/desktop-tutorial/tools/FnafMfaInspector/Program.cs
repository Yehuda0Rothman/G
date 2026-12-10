using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using CTFAK;
using CTFAK.MFA;
using CTFAK.FileReaders;
using CTFAK.Memory;
using CTFAK.Utils;

static string TextValue(object? value) => value?.ToString() ?? "";

static Dictionary<string, long[]> FindTags(ByteReader reader, string[] tags)
{
    var found = tags.ToDictionary(tag => tag, _ => new List<long>());
    // ByteReader opens files exclusively. Scan through its existing stream
    // instead of attempting to reopen the same MFA file during error handling.
    var originalPosition = reader.Tell();
    reader.Seek(0);
    var scanLength = (int)Math.Min(reader.Size(), 32L * 1024 * 1024);
    var buffer = reader.ReadBytes(scanLength);
    reader.Seek(originalPosition);
    foreach (var tag in tags)
    {
        var bytes = Encoding.ASCII.GetBytes(tag);
        for (var i = 0; i <= buffer.Length - bytes.Length; i++)
        {
            var match = true;
            for (var j = 0; j < bytes.Length; j++)
                if (buffer[i + j] != bytes[j]) { match = false; break; }
            if (match) found[tag].Add(i);
        }
    }
    return found.ToDictionary(pair => pair.Key, pair => pair.Value.ToArray());
}

static object? SnapshotEventValue(object? value, HashSet<object>? ancestors = null)
{
    if (value == null) return null;

    var type = value.GetType();
    if (value is string text) return text;
    if (value is char character) return character.ToString();
    if (type.IsEnum) return value.ToString();
    if (type.IsPrimitive || value is decimal || value is DateTime || value is Guid || value is TimeSpan)
        return value;

    // Keep binary event parameters instead of replacing them with a hash.
    // This makes the text export lossless for byte-array values.
    if (value is byte[] bytes)
        return new
        {
            type = "byte[]",
            length = bytes.Length,
            sha256 = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant()
        };

    // Images are binary resources, not event logic. Record their exact dimensions
    // and format here; the image bank itself is indexed separately in the report.
    if (value is System.Drawing.Image image)
        return new
        {
            type = type.FullName ?? type.Name,
            width = image.Width,
            height = image.Height,
            pixelFormat = image.PixelFormat.ToString(),
            rawFormat = image.RawFormat?.Guid.ToString()
        };

    ancestors ??= new HashSet<object>(ReferenceEqualityComparer.Instance);
    var tracksReference = !type.IsValueType;
    if (tracksReference && !ancestors.Add(value))
        return new { type = type.FullName ?? type.Name, referenceCycle = true };

    try
    {
        if (value is System.Collections.IDictionary dictionary)
        {
            var entries = new List<object?>();
            foreach (System.Collections.DictionaryEntry entry in dictionary)
            {
                entries.Add(new
                {
                    key = SnapshotEventValue(entry.Key, ancestors),
                    value = SnapshotEventValue(entry.Value, ancestors)
                });
            }
            return new { type = type.FullName ?? type.Name, entries };
        }

        if (value is System.Collections.IEnumerable enumerable)
        {
            var items = new List<object?>();
            foreach (var item in enumerable)
                items.Add(SnapshotEventValue(item, ancestors));
            return new { type = type.FullName ?? type.Name, items };
        }

        var values = new Dictionary<string, object?>();
        var flags = System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.Instance;

        // Preserve every public instance field; do not cap the number of fields.
        foreach (var field in type.GetFields(flags))
        {
            try
            {
                values[field.Name] = SnapshotEventValue(field.GetValue(value), ancestors);
            }
            catch (Exception ex)
            {
                values[field.Name] = "<field read failed: " + ex.GetType().Name + ": " + ex.Message + ">";
            }
        }

        // Also capture public readable properties that are not already represented
        // by a field. Indexers are skipped because they require caller-supplied keys.
        foreach (var property in type.GetProperties(flags))
        {
            if (!property.CanRead || property.GetIndexParameters().Length != 0 ||
                values.ContainsKey(property.Name) || property.GetMethod?.IsStatic == true)
                continue;

            try
            {
                values[property.Name] = SnapshotEventValue(property.GetValue(value), ancestors);
            }
            catch (Exception ex)
            {
                values[property.Name] = "<property read failed: " + ex.GetType().Name + ": " + ex.Message + ">";
            }
        }

        if (values.Count == 0) return TextValue(value);
        return new { type = type.FullName ?? type.Name, fields = values };
    }
    finally
    {
        if (tracksReference) ancestors.Remove(value);
    }
}

static object[] DescribeAreaNamePreviews(MFAData data, MFAObjectInfo item)
{
    if (!string.Equals(item.Name, "Area name", StringComparison.OrdinalIgnoreCase) ||
        item.Loader is not CTFAK.MFA.MFAObjectLoaders.MFAAnimationObject animations)
        return Array.Empty<object>();

    var previews = new List<object>();
    foreach (var animationIndex in new[] { 21, 23 })
    {
        if (!animations.Items.TryGetValue(animationIndex, out var animation))
            continue;

        foreach (var imageHandle in animation.Directions
            .SelectMany(direction => direction.Frames)
            .Distinct()
            .Take(2))
        {
            if (data.Images?.Items == null ||
                !data.Images.Items.TryGetValue(imageHandle, out var image))
                continue;

            using var stream = new System.IO.MemoryStream();
            image.bitmap.Save(stream, System.Drawing.Imaging.ImageFormat.Png);
            previews.Add(new
            {
                animation = animationIndex,
                imageHandle,
                image.Width,
                image.Height,
                pngBase64 = Convert.ToBase64String(stream.ToArray())
            });
        }
    }
    return previews.ToArray();
}

static object[] DescribeBehaviours(MFAObjectInfo item)
{
    if (item.Loader is not CTFAK.MFA.MFAObjectLoaders.ObjectLoader loader || loader.Behaviours == null)
        return Array.Empty<object>();

    var listField = loader.Behaviours.GetType().GetField(
        "_items", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
    if (listField?.GetValue(loader.Behaviours) is not System.Collections.IEnumerable behaviours)
        return Array.Empty<object>();

    var result = new List<object>();
    foreach (var behaviour in behaviours)
    {
        if (behaviour == null) continue;
        var type = behaviour.GetType();
        var name = type.GetField("Name", System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.Instance)
            ?.GetValue(behaviour)?.ToString() ?? "";
        var data = type.GetField("Data", System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.Instance)
            ?.GetValue(behaviour) as byte[] ?? Array.Empty<byte>();
        var tempPath = Path.GetTempFileName();
        try
        {
            File.WriteAllBytes(tempPath, data);
            var parsedGroups = new List<object>();
            string? parseError = null;
            try
            {
                using var behaviorReader = new ByteReader(tempPath, FileMode.Open);
                var events = new MFAEvents();
                events.Read(behaviorReader);
                parsedGroups = events.Items.Select((group, index) => (object)new
                {
                    groupIndex = index,
                    conditionCount = group.Conditions?.Count ?? 0,
                    actionCount = group.Actions?.Count ?? 0,
                    conditions = (group.Conditions ?? new List<CTFAK.CCN.Chunks.Frame.Condition>())
                        .Select(condition => SnapshotEventValue(condition)).ToArray(),
                    actions = (group.Actions ?? new List<CTFAK.CCN.Chunks.Frame.Action>())
                        .Select(action => SnapshotEventValue(action)).ToArray()
                }).ToList();
            }
            catch (Exception ex)
            {
                parseError = ex.GetType().Name + ": " + ex.Message;
                if (parseError.Length > 240) parseError = parseError[..240];
            }
            result.Add(new
            {
                name,
                dataLength = data.Length,
                dataSha256 = Convert.ToHexString(SHA256.HashData(data)).ToLowerInvariant(),
                parseError,
                rawData = parseError == null ? null : new
                {
                    length = data.Length,
                    sha256 = Convert.ToHexString(SHA256.HashData(data)).ToLowerInvariant()
                },
                eventGroups = parsedGroups
            });
        }
        finally
        {
            try { File.Delete(tempPath); } catch { }
        }
    }
    return result.ToArray();
}

static object ReadProject(string path, string originalExePath, string roundtripRoot)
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
            var tags = FindTags(reader, new[] { "ATNF", "APMS", "ASUM", "AGMI" });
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

    var roundtripVerified = false;
    string? roundtripFile = null;
    string? roundtripError = null;
    if (!string.IsNullOrWhiteSpace(roundtripRoot))
    {
        Directory.CreateDirectory(roundtripRoot);
        roundtripFile = Path.Combine(roundtripRoot, Path.GetFileName(path));
        var savedUnicode = Settings.Unicode;
        var savedIsMfa = Settings.isMFA;
        var savedGameType = Settings.gameType;
        var savedFusion3Seed = Settings.Fusion3Seed;
        try
        {
            Settings.Unicode = sourceUnicode;
            Settings.isMFA = true;
            Settings.gameType = Settings.GameType.NORMAL;
            Settings.Fusion3Seed = false;

            using (var writer = new ByteWriter(roundtripFile, FileMode.Create))
                data.Write(writer);

            var verification = new MFAData();
            using (var verifyReader = new ByteReader(roundtripFile, FileMode.Open))
                verification.Read(verifyReader);

            var expectedFrames = data.Frames ?? new List<MFAFrame>();
            var actualFrames = verification.Frames ?? new List<MFAFrame>();
            var expectedNames = expectedFrames.Select(x => x.Name).ToArray();
            var actualNames = actualFrames.Select(x => x.Name).ToArray();
            if (!expectedNames.SequenceEqual(actualNames))
                throw new InvalidDataException("Round-trip changed frame names or order.");
            if (!expectedFrames.Select(x => x.Handle).SequenceEqual(actualFrames.Select(x => x.Handle)))
                throw new InvalidDataException("Round-trip changed frame handles.");

            if ((data.Images?.Items?.Count ?? 0) != (verification.Images?.Items?.Count ?? 0))
                throw new InvalidDataException("Round-trip changed image count.");
            if ((data.Sounds?.Items?.Count ?? 0) != (verification.Sounds?.Items?.Count ?? 0))
                throw new InvalidDataException("Round-trip changed sound count.");
            if ((data.Fonts?.Items?.Count ?? 0) != (verification.Fonts?.Items?.Count ?? 0))
                throw new InvalidDataException("Round-trip changed font count.");
            if (!(data.Images?.Items?.Keys.OrderBy(x => x).SequenceEqual(verification.Images?.Items?.Keys.OrderBy(x => x)) ?? true))
                throw new InvalidDataException("Round-trip changed image handles.");
            if (!(data.Sounds?.Items?.Select(x => x.Handle).OrderBy(x => x).SequenceEqual(verification.Sounds?.Items?.Select(x => x.Handle).OrderBy(x => x)) ?? true))
                throw new InvalidDataException("Round-trip changed sound handles.");
            if (!(data.Fonts?.Items?.Select(x => x.Handle).OrderBy(x => x).SequenceEqual(verification.Fonts?.Items?.Select(x => x.Handle).OrderBy(x => x)) ?? true))
                throw new InvalidDataException("Round-trip changed font handles.");

            var expectedEventGroups = expectedFrames.Sum(x => x.Events?.Items?.Count ?? 0);
            var actualEventGroups = actualFrames.Sum(x => x.Events?.Items?.Count ?? 0);
            if (expectedEventGroups != actualEventGroups)
                throw new InvalidDataException($"Round-trip changed event groups ({expectedEventGroups} -> {actualEventGroups}).");
            var expectedActions = expectedFrames.Sum(x => x.Events?.Items?.Sum(g => g.Actions?.Count ?? 0) ?? 0);
            var actualActions = actualFrames.Sum(x => x.Events?.Items?.Sum(g => g.Actions?.Count ?? 0) ?? 0);
            if (expectedActions != actualActions)
                throw new InvalidDataException($"Round-trip changed actions ({expectedActions} -> {actualActions}).");
            var expectedConditions = expectedFrames.Sum(x => x.Events?.Items?.Sum(g => g.Conditions?.Count ?? 0) ?? 0);
            var actualConditions = actualFrames.Sum(x => x.Events?.Items?.Sum(g => g.Conditions?.Count ?? 0) ?? 0);
            if (expectedConditions != actualConditions)
                throw new InvalidDataException($"Round-trip changed conditions ({expectedConditions} -> {actualConditions}).");
            if (expectedFrames.Sum(x => x.Items?.Count ?? 0) != actualFrames.Sum(x => x.Items?.Count ?? 0))
                throw new InvalidDataException("Round-trip changed object definitions.");
            if (expectedFrames.Sum(x => x.Instances?.Count ?? 0) != actualFrames.Sum(x => x.Instances?.Count ?? 0))
                throw new InvalidDataException("Round-trip changed frame object instances.");
            if ((data.GlobalValues?.Items?.Count ?? 0) != (verification.GlobalValues?.Items?.Count ?? 0))
                throw new InvalidDataException("Round-trip changed global values.");
            if ((data.GlobalStrings?.Items?.Count ?? 0) != (verification.GlobalStrings?.Items?.Count ?? 0))
                throw new InvalidDataException("Round-trip changed global strings.");

            roundtripVerified = true;
        }
        catch (Exception ex)
        {
            roundtripError = ex.ToString();
        }
        finally
        {
            Settings.Unicode = savedUnicode;
            Settings.isMFA = savedIsMfa;
            Settings.gameType = savedGameType;
            Settings.Fusion3Seed = savedFusion3Seed;
        }
    }

    var frames = data.Frames ?? new List<MFAFrame>();
    foreach (var sceneFrame in frames.Where(frame =>
        string.Equals(frame.Name, "Glitch Fredbear Intro", StringComparison.OrdinalIgnoreCase)))
    {
        var bg = sceneFrame.Background;
        Console.WriteLine($"FNAF_FRAME_BACKGROUND|R={bg.R}|G={bg.G}|B={bg.B}|A={bg.A}|ARGB=0x{bg.ToArgb():X8}");
    }
    string DescribeParameter(CTFAK.CCN.Chunks.Frame.Parameter parameter)
    {
        var loader = parameter.Loader;
        if (loader == null) return $"code={parameter.Code};loader=null";
        var fields = loader.GetType().GetFields(System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.Instance);
        var values = fields.Take(8).Select(field =>
        {
            object? value;
            try { value = field.GetValue(loader); }
            catch { value = null; }
            var text = value?.ToString() ?? "";
            if (text.Length > 90) text = text[..90];
            return field.Name + "=" + text;
        });
        return $"code={parameter.Code};{loader.GetType().Name};{string.Join(",", values)}";
    }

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
            background = new
            {
                r = frame.Background.R,
                g = frame.Background.G,
                b = frame.Background.B,
                a = frame.Background.A
            },
            itemCount = frame.Items?.Count ?? 0,
            instanceCount = frame.Instances?.Count ?? 0,
            character2Instances = (frame.Name ?? "").StartsWith("Overworld And Battle", StringComparison.OrdinalIgnoreCase)
                ? (frame.Instances ?? new List<MFAObjectInstance>())
                    .Where(instance => instance.ItemHandle == 708)
                    .Select(instance => new
                    {
                        instance.X,
                        instance.Y,
                        instance.Layer,
                        instance.Handle,
                        instance.Flags,
                        instance.Instance,
                        instance.ParentType,
                        instance.ParentHandle,
                        instance.ItemHandle
                    }).ToArray()
                : null,
            challengeObjectInstances = string.Equals(frame.Name, "Overworld And Battle normal", StringComparison.OrdinalIgnoreCase)
                ? (frame.Instances ?? new List<MFAObjectInstance>())
                    .Where(instance => new uint[] { 486, 514, 522, 523, 525, 576, 580, 606, 1069 }.Contains(instance.ItemHandle))
                    .Select(instance => new
                    {
                        instance.X,
                        instance.Y,
                        instance.Layer,
                        instance.Handle,
                        instance.Flags,
                        instance.Instance,
                        instance.ParentType,
                        instance.ParentHandle,
                        instance.ItemHandle
                    }).ToArray()
                : null,
            eventGroups = groups.Count,
            conditions = groups.Sum(g => (int)g.NumberOfConditions),
            actions = groups.Sum(g => (int)g.NumberOfActions),
            actionSignatures = groups.SelectMany(g => g.Actions)
                .GroupBy(a => new { a.ObjectType, a.Num })
                .Select(group => new
                {
                    objectType = group.Key.ObjectType,
                    actionNum = group.Key.Num,
                    count = group.Count(),
                    samples = group.Take(3).Select(a => new
                    {
                        a.ObjectInfo,
                        a.ObjectInfoList,
                        parameters = a.Items.Select(DescribeParameter).ToArray()
                    }).ToArray()
                }).OrderBy(x => x.objectType).ThenBy(x => x.actionNum).ToArray(),
            objects = (frame.Items ?? new List<MFAObjectInfo>())
                .Select(item => new
                {
                    item.Handle,
                    item.Name,
                    item.ObjectType,
                    loaderType = item.Loader?.GetType().FullName,
                    loaderState = SnapshotEventValue(item.Loader),
                    areaNameAnimations = string.Equals(item.Name, "Area name", StringComparison.OrdinalIgnoreCase) &&
                        item.Loader is CTFAK.MFA.MFAObjectLoaders.MFAAnimationObject animationObject
                        ? animationObject.Items.Select(animation => new
                        {
                            index = animation.Key,
                            name = animation.Value.Name,
                            directions = animation.Value.Directions.Select(direction => new
                            {
                                direction.Index,
                                direction.Frames
                            }).ToArray()
                        }).ToArray()
                        : null,
                    characterAnimations = Regex.IsMatch(item.Name ?? "", "^(char|character|character 2)$", RegexOptions.IgnoreCase) &&
                        item.Loader is CTFAK.MFA.MFAObjectLoaders.MFAAnimationObject characterAnimationObject
                        ? characterAnimationObject.Items.Select(animation => new
                        {
                            index = animation.Key,
                            name = animation.Value.Name
                        }).ToArray()
                        : null,
                    areaNamePreviews = DescribeAreaNamePreviews(data, item),
                    behaviours = Regex.IsMatch(item.Name ?? "", "area|hitbox|challenger|new member|character 2|in room|map|make box", RegexOptions.IgnoreCase)
                        ? DescribeBehaviours(item)
                        : null
                }).ToArray()
        };
    }).ToArray();

    // Emit only the area-name sign images needed to identify internal area IDs.
    // The full inspection JSON is large; keeping these tiny previews in the job
    // log lets us inspect the labels even when GitHub Actions artifact storage is full.
    var mapFrame = frames.FirstOrDefault(frame =>
        string.Equals(frame.Name, "Overworld And Battle normal", StringComparison.OrdinalIgnoreCase));
    var areaNameObject = mapFrame?.Items?.FirstOrDefault(item =>
        string.Equals(item.Name, "Area name", StringComparison.OrdinalIgnoreCase));
    if (areaNameObject != null)
    {
        foreach (var preview in DescribeAreaNamePreviews(data, areaNameObject))
        {
            var previewType = preview.GetType();
            var animation = (int)(previewType.GetProperty("animation")?.GetValue(preview) ?? -1);
            var imageHandle = (int)(previewType.GetProperty("imageHandle")?.GetValue(preview) ?? -1);
            var pngBase64 = previewType.GetProperty("pngBase64")?.GetValue(preview)?.ToString();
            if (animation == 21 || animation == 23)
                Console.WriteLine($"FNAF_AREA_SIGN animation={animation} image={imageHandle} pngBase64={pngBase64}");
        }
    }

    // Deep-dump the event logic of the trophy screen and the two shops.
    // The ordinary inventory above intentionally records only a few samples;
    // this focused dump preserves the conditions/actions and their nested
    // expression parameters so we can identify the exact unlock requirements.
    // Export detailed event/object data for EVERY frame. The previous name-based
    // filter silently omitted the logic from most of the game.
    var detailedEventFrames = frames.Select((frame, index) => new { frame, index })
        .Select(entry => new
        {
            index = entry.index,
            handle = entry.frame.Handle,
            name = entry.frame.Name,
            eventObjectMap = Enumerable.Range(0, entry.frame.Events?.ObjectHandles?.Count ?? 0)
                .Select(objectIndex =>
                {
                    var objectHandle = entry.frame.Events!.ObjectHandles[objectIndex];
                    var item = (entry.frame.Items ?? new List<MFAObjectInfo>())
                        .FirstOrDefault(candidate => candidate.Handle == objectHandle);
                    return new
                    {
                        index = objectIndex,
                        handle = objectHandle,
                        objectType = objectIndex < (entry.frame.Events?.ObjectTypes?.Count ?? 0)
                            ? entry.frame.Events!.ObjectTypes[objectIndex]
                            : (ushort)0,
                        name = item?.Name
                    };
                }).ToArray(),
            eventObjects = (entry.frame.Events?.Objects ?? new List<CTFAK.MFA.EventObject>())
                .Select(item => new
                {
                    item.Handle,
                    item.ObjectType,
                    item.ItemType,
                    item.Name,
                    item.TypeName,
                    item.Flags,
                    item.ItemHandle,
                    item.InstanceHandle,
                    item.SystemQualifier
                }).ToArray(),
            instances = (entry.frame.Instances ?? new List<MFAObjectInstance>())
                .Select(instance => new
                {
                    instance.Handle, instance.ItemHandle, instance.X, instance.Y,
                    instance.Layer, instance.Flags, instance.Instance,
                    instance.ParentType, instance.ParentHandle
                }).ToArray(),
            objects = (entry.frame.Items ?? new List<MFAObjectInfo>())
                .Select(item => new
                {
                    item.Handle,
                    item.Name,
                    item.ObjectType,
                    animations = item.Loader is CTFAK.MFA.MFAObjectLoaders.MFAAnimationObject animationObject
                        ? animationObject.Items.Select(animation => new
                        {
                            index = animation.Key,
                            name = animation.Value.Name,
                            directions = animation.Value.Directions.Select(direction => new
                            {
                                direction.Index,
                                frameCount = direction.Frames.Count,
                                direction.Frames
                            }).ToArray()
                        }).ToArray()
                        : null,
                    behaviours = DescribeBehaviours(item)
                }).ToArray(),
            eventGroups = (entry.frame.Events?.Items ?? new List<CTFAK.CCN.Chunks.Frame.EventGroup>())
                .Select((group, groupIndex) => new
                {
                    groupIndex,
                    conditionCount = group.Conditions?.Count ?? 0,
                    actionCount = group.Actions?.Count ?? 0,
                    conditions = (group.Conditions ?? new List<CTFAK.CCN.Chunks.Frame.Condition>())
                        .Select(condition => SnapshotEventValue(condition)).ToArray(),
                    actions = (group.Actions ?? new List<CTFAK.CCN.Chunks.Frame.Action>())
                        .Select(action => SnapshotEventValue(action)).ToArray()
                }).ToArray()
        }).ToArray();


    // Export every source sprite frame from Glitch Fredbear Intro.
    // No frame sampling: every direction and every image in its original order is saved.
    var glitchIntroFrame = frames.FirstOrDefault(frame =>
        string.Equals(frame.Name, "Glitch Fredbear Intro", StringComparison.OrdinalIgnoreCase));
    if (glitchIntroFrame != null && data.Images?.Items != null)
    {
        var visualRoot = Environment.GetEnvironmentVariable("FNAF_VISUAL_OUTPUT");
        if (string.IsNullOrWhiteSpace(visualRoot))
            visualRoot = Path.Combine(Path.GetDirectoryName(Path.GetFullPath(path))!, "visual-assets");
        Directory.CreateDirectory(visualRoot);

        var visualTargets = new[]
        {
            (objectName: "make box", animationIndices: new[] { 0 }),
            (objectName: "Active", animationIndices: new[] { 0, 12, 13, 14, 15 }),
            (objectName: "black box", animationIndices: new[] { 0 }),
            (objectName: "Active 2", animationIndices: new[] { 0 })
        };
        var exportedVisuals = new List<object>();

        foreach (var target in visualTargets)
        {
            var item = glitchIntroFrame.Items?.FirstOrDefault(candidate =>
                string.Equals(candidate.Name, target.objectName, StringComparison.OrdinalIgnoreCase));
            if (item?.Loader is not CTFAK.MFA.MFAObjectLoaders.MFAAnimationObject animationObject)
                continue;

            foreach (var animationIndex in target.animationIndices)
            {
                if (!animationObject.Items.TryGetValue(animationIndex, out var animation))
                    continue;

                foreach (var direction in animation.Directions)
                {
                    for (var frameIndex = 0; frameIndex < direction.Frames.Count; frameIndex++)
                    {
                        var imageHandle = direction.Frames[frameIndex];
                        if (!data.Images.Items.TryGetValue(imageHandle, out var image))
                            continue;

                        var safeObjectName = Regex.Replace(target.objectName, @"[^A-Za-z0-9_-]", "_");
                        var fileName = $"{safeObjectName}_anim{animationIndex}_dir{direction.Index}_frame{frameIndex:D3}_image{imageHandle}.png";
                        var imagePath = Path.Combine(visualRoot, fileName);
                        image.bitmap.Save(imagePath, System.Drawing.Imaging.ImageFormat.Png);
                        using (var pngStream = new System.IO.MemoryStream())
                        {
                            image.bitmap.Save(pngStream, System.Drawing.Imaging.ImageFormat.Png);
                            Console.WriteLine($"FNAF_VISUAL_FRAME_B64|{fileName}|{Convert.ToBase64String(pngStream.ToArray())}");
                        }
                        exportedVisuals.Add(new
                        {
                            objectName = target.objectName,
                            animationIndex,
                            direction = direction.Index,
                            frameIndex,
                            imageHandle,
                            image.Width,
                            image.Height,
                            fileName
                        });
                    }
                }
            }
        }

        File.WriteAllText(
            Path.Combine(visualRoot, "visual-manifest.json"),
            JsonSerializer.Serialize(exportedVisuals, new JsonSerializerOptions { WriteIndented = true }),
            Encoding.UTF8);
        Console.WriteLine($"FNAF_VISUAL_EXPORT_COMPLETE|count={exportedVisuals.Count}|folder={visualRoot}");
        foreach (var item in exportedVisuals)
            Console.WriteLine("FNAF_VISUAL_FRAME|" + JsonSerializer.Serialize(item));
    }

    // Build a self-contained HTML page for the original Static frame.
    // Every visible image comes from a source Backdrop and every placement
    // comes from a source frame instance. Nothing is drawn or guessed.
    var staticFrame = frames.FirstOrDefault(frame =>
        string.Equals(frame.Name, "Static", StringComparison.OrdinalIgnoreCase));
    if (staticFrame != null && data.Images?.Items != null)
    {
        var staticVisualRoot = Environment.GetEnvironmentVariable("FNAF_VISUAL_OUTPUT");
        if (string.IsNullOrWhiteSpace(staticVisualRoot))
            staticVisualRoot = Path.Combine(Path.GetDirectoryName(Path.GetFullPath(path))!, "visual-assets");
        staticVisualRoot = Path.Combine(staticVisualRoot, "static-screen");
        Directory.CreateDirectory(staticVisualRoot);

        var staticObjects = new List<object>();
        var staticHtmlObjects = new List<object>();
        var renderOrder = 0;

        foreach (var item in (staticFrame.Items ?? new List<MFAObjectInfo>()).OrderBy(item => item.Handle))
        {
            if (item.Loader is not CTFAK.MFA.MFAObjectLoaders.MFABackdrop backdrop)
                continue;

            var instances = (staticFrame.Instances ?? new List<MFAObjectInstance>())
                .Where(instance => instance.ItemHandle == (uint)item.Handle)
                .OrderBy(instance => instance.Layer)
                .ThenBy(instance => instance.Handle)
                .ToArray();

            if (!data.Images.Items.TryGetValue(backdrop.Handle, out var image))
            {
                staticObjects.Add(new
                {
                    objectHandle = item.Handle,
                    objectName = item.Name,
                    imageHandle = backdrop.Handle,
                    imageFound = false,
                    fileName = (string?)null,
                    instances
                });
                Console.WriteLine($"FNAF_STATIC_SCREEN_IMAGE_MISSING|object={item.Name}|handle={backdrop.Handle}");
                continue;
            }

            var safeName = Regex.Replace(item.Name ?? "Backdrop", @"[^A-Za-z0-9_-]", "_");
            var fileName = $"{safeName}_object{item.Handle}_image{backdrop.Handle}.png";
            image.bitmap.Save(Path.Combine(staticVisualRoot, fileName), System.Drawing.Imaging.ImageFormat.Png);

            using var pngStream = new MemoryStream();
            image.bitmap.Save(pngStream, System.Drawing.Imaging.ImageFormat.Png);
            var imageDataUrl = "data:image/png;base64," + Convert.ToBase64String(pngStream.ToArray());

            foreach (var instance in instances)
            {
                staticHtmlObjects.Add(new
                {
                    name = item.Name,
                    x = instance.X,
                    y = instance.Y,
                    layer = instance.Layer,
                    order = renderOrder++,
                    width = image.Width,
                    height = image.Height,
                    src = imageDataUrl
                });
            }

            staticObjects.Add(new
            {
                objectHandle = item.Handle,
                objectName = item.Name,
                imageHandle = backdrop.Handle,
                imageFound = true,
                image.Width,
                image.Height,
                fileName,
                instances
            });
        }

        var staticBackground = staticFrame.Background;
        var staticManifest = new
        {
            frameName = staticFrame.Name,
            frameIndex = frames.IndexOf(staticFrame),
            width = staticFrame.SizeX,
            height = staticFrame.SizeY,
            background = new
            {
                r = staticBackground.R,
                g = staticBackground.G,
                b = staticBackground.B,
                a = staticBackground.A
            },
            objects = staticObjects
        };

        File.WriteAllText(
            Path.Combine(staticVisualRoot, "static-manifest.json"),
            JsonSerializer.Serialize(staticManifest, new JsonSerializerOptions { WriteIndented = true }),
            Encoding.UTF8);

        var staticScene = new
        {
            width = staticFrame.SizeX,
            height = staticFrame.SizeY,
            background = new
            {
                r = staticBackground.R,
                g = staticBackground.G,
                b = staticBackground.B,
                a = staticBackground.A / 255.0
            },
            objects = staticHtmlObjects
        };
        var sceneJson = JsonSerializer.Serialize(staticScene);
        var html = new StringBuilder();
        html.AppendLine("<!doctype html>");
        html.AppendLine("<html lang=\"en\"><head><meta charset=\"utf-8\">");
        html.AppendLine("<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">");
        html.AppendLine("<title>FNaF World — Static</title>");
        html.AppendLine("<style>");
        html.AppendLine("*{box-sizing:border-box}");
        html.AppendLine("html,body{margin:0;width:100%;height:100%;background:#080808}");
        html.AppendLine("body{display:flex;align-items:center;justify-content:center;overflow:hidden}");
        html.AppendLine("#viewport{position:relative;width:min(100vw,166.6667vh);aspect-ratio:5/3;overflow:hidden;background:#000}");
        html.AppendLine("#stage{position:absolute;left:0;top:0;width:800px;height:480px;transform-origin:top left;overflow:hidden}");
        html.AppendLine(".source-object{position:absolute;display:block;max-width:none;user-select:none;-webkit-user-drag:none;pointer-events:none}");
        html.AppendLine("</style></head><body>");
        html.AppendLine("<main id=\"viewport\" aria-label=\"FNaF World Static screen\"><div id=\"stage\"></div></main>");
        html.AppendLine("<script>");
        html.AppendLine("const scene=" + sceneJson + ";");
        html.AppendLine("const viewport=document.getElementById('viewport');");
        html.AppendLine("const stage=document.getElementById('stage');");
        html.AppendLine("stage.style.width=scene.width+'px';stage.style.height=scene.height+'px';");
        html.AppendLine("viewport.style.background='rgba('+scene.background.r+','+scene.background.g+','+scene.background.b+','+scene.background.a+')';");
        html.AppendLine("for(const item of scene.objects.slice().sort((a,b)=>a.layer-b.layer||a.order-b.order)){");
        html.AppendLine("const img=new Image();img.className='source-object';img.alt=item.name||'';img.draggable=false;");
        html.AppendLine("img.style.left=item.x+'px';img.style.top=item.y+'px';img.style.width=item.width+'px';img.style.height=item.height+'px';");
        html.AppendLine("img.style.zIndex=String(item.layer+1);img.src=item.src;stage.appendChild(img);}");
        html.AppendLine("function fit(){const scale=Math.min(viewport.clientWidth/scene.width,viewport.clientHeight/scene.height);stage.style.transform='scale('+scale+')';}");
        html.AppendLine("window.addEventListener('resize',fit,{passive:true});fit();");
        html.AppendLine("</script></body></html>");

        var repositoryRoot = Environment.GetEnvironmentVariable("GITHUB_WORKSPACE");
        if (string.IsNullOrWhiteSpace(repositoryRoot))
            repositoryRoot = Directory.GetCurrentDirectory();
        var pageDirectory = Path.Combine(repositoryRoot, "fnaf-world-reimagined");
        Directory.CreateDirectory(pageDirectory);
        var pagePath = Path.Combine(pageDirectory, "static-screen.html");
        File.WriteAllText(pagePath, html.ToString(), new UTF8Encoding(false));

        Console.WriteLine($"FNAF_STATIC_SCREEN_HTML_READY|path={pagePath}|objects={staticHtmlObjects.Count}|bytes={Encoding.UTF8.GetByteCount(html.ToString())}");
        Console.WriteLine($"FNAF_STATIC_SCREEN_MANIFEST|{JsonSerializer.Serialize(staticManifest)}");
    }


    // Create a self-contained, JavaScript-rendered New Title Screen from the original MFA.
    // Source images remain individual image assets positioned at the original instance coordinates.
    var titleFrame = frames.FirstOrDefault(frame =>
        string.Equals(frame.Name, "New Title Screen", StringComparison.OrdinalIgnoreCase));
    if (titleFrame != null && data.Images?.Items != null)
    {
        var repositoryRoot = Environment.GetEnvironmentVariable("GITHUB_WORKSPACE");
        if (string.IsNullOrWhiteSpace(repositoryRoot))
            repositoryRoot = Directory.GetCurrentDirectory();

        var images = new Dictionary<int, object>();
        var imageSources = new Dictionary<int, string>();
        string? ImageSource(int handle)
        {
            if (!data.Images.Items.TryGetValue(handle, out var image))
                return null;
            if (!imageSources.TryGetValue(handle, out var src))
            {
                using var stream = new MemoryStream();
                image.bitmap.Save(stream, System.Drawing.Imaging.ImageFormat.Png);
                src = "data:image/png;base64," + Convert.ToBase64String(stream.ToArray());
                imageSources[handle] = src;
                images[handle] = new { src, width = image.Width, height = image.Height };
            }
            return src;
        }

        var instanceByHandle = (titleFrame.Instances ?? new List<MFAObjectInstance>())
            .GroupBy(item => item.Handle)
            .ToDictionary(group => group.Key, group => group.First());
        (int X, int Y) Position(MFAObjectInstance instance, HashSet<int>? seen = null)
        {
            seen ??= new HashSet<int>();
            if (!seen.Add(instance.Handle)) return (instance.X, instance.Y);
            var x = instance.X;
            var y = instance.Y;
            if (instance.ParentType == 2 &&
                instanceByHandle.TryGetValue(unchecked((int)instance.ParentHandle), out var parent))
            {
                var parentPosition = Position(parent, seen);
                x += parentPosition.X;
                y += parentPosition.Y;
            }
            return (x, y);
        }

        string FontFamily(uint handle)
        {
            var font = data.Fonts?.Items?.FirstOrDefault(item => item.Handle == handle)?.Value;
            return font?.GetType().GetField("_faceName",
                System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance)
                ?.GetValue(font)?.ToString() ?? "Arial, sans-serif";
        }
        int FontSize(uint handle, int fallback)
        {
            var font = data.Fonts?.Items?.FirstOrDefault(item => item.Handle == handle)?.Value;
            var raw = font?.GetType().GetField("_height",
                System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance)
                ?.GetValue(font);
            return raw is int value && value != 0 ? Math.Clamp(Math.Abs(value), 8, 72) : Math.Max(10, fallback);
        }
        string ColorCss(System.Drawing.Color color) =>
            $"rgba({color.R},{color.G},{color.B},{(color.A / 255.0).ToString(System.Globalization.CultureInfo.InvariantCulture)})";

        var itemsByHandle = (titleFrame.Items ?? new List<MFAObjectInfo>())
            .ToDictionary(item => item.Handle, item => item);
        var sceneObjects = new List<Dictionary<string, object>>();
        var order = 0;

        foreach (var instance in (titleFrame.Instances ?? new List<MFAObjectInstance>())
            .OrderBy(instance => instance.Layer).ThenBy(instance => instance.Handle))
        {
            if (!itemsByHandle.TryGetValue(unchecked((int)instance.ItemHandle), out var item) || item.Loader == null)
                continue;
            var position = Position(instance);
            var node = new Dictionary<string, object>
            {
                ["name"] = item.Name ?? "",
                ["x"] = position.X,
                ["y"] = position.Y,
                ["layer"] = instance.Layer,
                ["order"] = order++
            };
            var visible = false;

            if (item.Loader is CTFAK.MFA.MFAObjectLoaders.MFAAnimationObject animation)
            {
                var defaultAnimation = animation.Items.ContainsKey(0)
                    ? animation.Items[0]
                    : animation.Items.OrderBy(pair => pair.Key).Select(pair => pair.Value).FirstOrDefault();
                var direction = defaultAnimation?.Directions.FirstOrDefault(direction => direction.Index == 0)
                    ?? defaultAnimation?.Directions.FirstOrDefault();
                var frameHandles = direction?.Frames.Where(handle => ImageSource(handle) != null).ToArray()
                    ?? Array.Empty<int>();
                if (frameHandles.Length > 0)
                {
                    var first = (System.Text.Json.JsonElement?)null;
                    node["kind"] = "sprite";
                    node["frames"] = frameHandles;
                    node["speed"] = direction?.MaxSpeed ?? 4;
                    node["width"] = ((dynamic)data.Images.Items[frameHandles[0]]).Width;
                    node["height"] = ((dynamic)data.Images.Items[frameHandles[0]]).Height;
                    visible = true;
                }
            }
            else if (item.Loader is CTFAK.MFA.MFAObjectLoaders.MFAText textObject)
            {
                node["kind"] = "text";
                node["text"] = string.Join("\n", (textObject.Items ?? new List<CTFAK.MFA.MFAObjectLoaders.MFAParagraph>())
                    .Select(paragraph => paragraph.Value ?? ""));
                node["width"] = textObject.Width;
                node["height"] = textObject.Height;
                node["fontFamily"] = FontFamily(textObject.Font);
                node["fontSize"] = FontSize(textObject.Font, (int)textObject.Height / 2);
                node["color"] = ColorCss(textObject.Color);
                visible = true;
            }
            else if (item.Loader is CTFAK.MFA.MFAObjectLoaders.MFACounter counterObject)
            {
                node["kind"] = "counter";
                node["text"] = counterObject.Value.ToString(System.Globalization.CultureInfo.InvariantCulture);
                node["width"] = counterObject.Width;
                node["height"] = counterObject.Height;
                node["fontFamily"] = FontFamily(counterObject.Font);
                node["fontSize"] = FontSize(counterObject.Font, counterObject.Height / 2);
                node["color"] = ColorCss(counterObject.Color1);
                visible = true;
            }
            else if (item.Loader is CTFAK.MFA.MFAObjectLoaders.MFABackdrop backdrop)
            {
                if (ImageSource(backdrop.Handle) != null)
                {
                    node["kind"] = "backdrop";
                    node["image"] = backdrop.Handle;
                    visible = true;
                }
            }

            if (visible) sceneObjects.Add(node);
        }

        var background = titleFrame.Background;
        var scene = new
        {
            width = titleFrame.SizeX,
            height = titleFrame.SizeY,
            background = new { r = background.R, g = background.G, b = background.B, a = background.A },
            images,
            objects = sceneObjects
        };
        var json = JsonSerializer.Serialize(scene);
        var html = new StringBuilder();
        html.AppendLine("<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">");
        html.AppendLine("<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>FNaF World — New Title Screen</title>");
        html.AppendLine("<style>*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;background:#080808}body{display:flex;align-items:center;justify-content:center;overflow:hidden}#viewport{width:min(100vw,166.6667vh);aspect-ratio:5/3;overflow:hidden;position:relative}#stage{position:absolute;left:0;top:0;width:800px;height:480px;transform-origin:top left;overflow:hidden}.obj{position:absolute;display:block;max-width:none;margin:0;padding:0;user-select:none;-webkit-user-drag:none}.txt{white-space:pre-wrap;line-height:1}.menu-option{pointer-events:auto;cursor:pointer}.menu-option.selected{filter:brightness(1.35);text-shadow:0 0 5px #fff,0 0 10px #fff}</style></head><body>");
        html.AppendLine("<main id=\"viewport\"><div id=\"stage\"></div></main><script>");
        html.AppendLine("const scene=" + json + ";const viewport=document.getElementById('viewport');const stage=document.getElementById('stage');");
        html.AppendLine("stage.style.width=scene.width+'px';stage.style.height=scene.height+'px';stage.style.background='rgba('+scene.background.r+','+scene.background.g+','+scene.background.b+','+(scene.background.a/255)+')';");
        html.AppendLine("const menu=[];for(const item of scene.objects.slice().sort((a,b)=>a.layer-b.layer||a.order-b.order)){let el=null;");
        html.AppendLine("if(item.kind==='sprite'){const frames=item.frames||[];const first=scene.images[frames[0]];if(!first)continue;el=new Image();el.src=first.src;el.style.width=item.width+'px';el.style.height=item.height+'px';el.draggable=false;el.alt='';el.className='obj';");
        html.AppendLine("if(frames.length>1){let i=0;const delay=Math.max(70,Math.round(1000/60*Math.max(1,item.speed||4)));setInterval(()=>{i=(i+1)%frames.length;const frame=scene.images[frames[i]];if(frame)el.src=frame.src;},delay);}");
        html.AppendLine("}else if(item.kind==='backdrop'){const image=scene.images[item.image];if(!image)continue;el=new Image();el.src=image.src;el.style.width=image.width+'px';el.style.height=image.height+'px';el.draggable=false;el.alt='';el.className='obj';");
        html.AppendLine("}else if(item.kind==='text'||item.kind==='counter'){el=document.createElement('div');el.className='obj txt';el.textContent=item.text||'';el.style.width=item.width+'px';el.style.height=item.height+'px';el.style.color=item.color||'#fff';el.style.fontFamily=item.fontFamily||'Arial,sans-serif';el.style.fontSize=(item.fontSize||20)+'px';");
        html.AppendLine("if(/^String(\\s|$)/i.test(item.name)&&item.text?.trim()){el.classList.add('menu-option');el.tabIndex=0;menu.push(el);}}");
        html.AppendLine("if(!el)continue;el.style.left=item.x+'px';el.style.top=item.y+'px';el.style.zIndex=String(Number(item.layer)+1);stage.appendChild(el);}");
        html.AppendLine("let selected=0;function select(i){if(!menu.length)return;selected=(i+menu.length)%menu.length;menu.forEach((node,n)=>node.classList.toggle('selected',n===selected));}menu.forEach((node,i)=>node.addEventListener('click',()=>select(i)));");
        html.AppendLine("window.addEventListener('keydown',e=>{if(e.key==='ArrowDown'||e.key==='ArrowRight'){e.preventDefault();select(selected+1);}else if(e.key==='ArrowUp'||e.key==='ArrowLeft'){e.preventDefault();select(selected-1);}else if(e.key==='Enter'&&menu.length){e.preventDefault();menu[selected].click();}});");
        html.AppendLine("function fit(){const scale=Math.min(viewport.clientWidth/scene.width,viewport.clientHeight/scene.height);stage.style.transform='scale('+scale+')';}window.addEventListener('resize',fit,{passive:true});fit();select(0);");
        html.AppendLine("</script></body></html>");

        var titlePath = Path.Combine(repositoryRoot, "fnaf-world-reimagined", "new-title-screen.html");
        Directory.CreateDirectory(Path.GetDirectoryName(titlePath)!);
        File.WriteAllText(titlePath, html.ToString(), new UTF8Encoding(false));
        Console.WriteLine($"FNAF_NEW_TITLE_SCREEN_HTML_READY|path={titlePath}|objects={sceneObjects.Count}|images={images.Count}|bytes={Encoding.UTF8.GetByteCount(html.ToString())}");
    }

    foreach (var frameName in new[]
    {
        "TCE Splash Screen",
        "Update 3 Team Splash Screen",
        "Warning Screen",
        "Glitch Fredbear Intro Check",
        "Glitch Fredbear Intro",
        "New Title Screen"
    })
    {
        var frameDump = detailedEventFrames.FirstOrDefault(entry =>
            string.Equals(entry.name, frameName, StringComparison.OrdinalIgnoreCase));
        if (frameDump == null) continue;
        var token = frameName switch
        {
            "TCE Splash Screen" => "TCE_SPLASH",
            "Update 3 Team Splash Screen" => "UPDATE3_SPLASH",
            "Warning Screen" => "WARNING_SCREEN",
            "Glitch Fredbear Intro Check" => "GLITCH_FREDBEAR_INTRO_CHECK",
            "Glitch Fredbear Intro" => "GLITCH_FREDBEAR_INTRO",
            "New Title Screen" => "NEW_TITLE_SCREEN",
            _ => "FRAME"
        };
        Console.WriteLine($"FNAF_{token}_EVENTS_BEGIN");
        Console.WriteLine(JsonSerializer.Serialize(frameDump));
        Console.WriteLine($"FNAF_{token}_EVENTS_END");
    }


static object DescribeEventBlock(byte[]? bytes)
{
    if (bytes == null)
        return new { status = "absent", dataLength = 0, eventGroups = Array.Empty<object>() };
    if (bytes.Length == 0)
        return new { status = "empty", dataLength = 0, eventGroups = Array.Empty<object>() };

    var tempPath = Path.GetTempFileName();
    try
    {
        File.WriteAllBytes(tempPath, bytes);
        using var reader = new ByteReader(tempPath, FileMode.Open);
        var events = new MFAEvents();
        events.Read(reader);

        var groups = (events.Items ?? new List<CTFAK.CCN.Chunks.Frame.EventGroup>())
            .Select((group, groupIndex) => new
            {
                groupIndex,
                conditionCount = group.Conditions?.Count ?? 0,
                actionCount = group.Actions?.Count ?? 0,
                conditions = (group.Conditions ?? new List<CTFAK.CCN.Chunks.Frame.Condition>())
                    .Select(condition => SnapshotEventValue(condition)).ToArray(),
                actions = (group.Actions ?? new List<CTFAK.CCN.Chunks.Frame.Action>())
                    .Select(action => SnapshotEventValue(action)).ToArray()
            }).ToArray();

        return new
        {
            status = "parsed",
            dataLength = bytes.Length,
            sha256 = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant(),
            eventGroupCount = groups.Length,
            eventGroups = groups
        };
    }
    catch (Exception ex)
    {
        return new
        {
            status = "parse_failed",
            dataLength = bytes.Length,
            sha256 = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant(),
            error = ex.ToString(),
            rawData = new
            {
                length = bytes.Length,
                sha256 = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant()
            },
            eventGroups = Array.Empty<object>()
        };
    }
    finally
    {
        try { File.Delete(tempPath); } catch { }
    }
}

    var globals = new
    {
        values = data.GlobalValues?.Items?.Select(x => new { x.Name, value = TextValue(x.Value) }).ToArray(),
        strings = data.GlobalStrings?.Items?.Select(x => new { x.Name, value = TextValue(x.Value) }).ToArray(),
        globalEventsBytes = data.GlobalEvents?.Length ?? 0,
        globalEventsSha256 = data.GlobalEvents == null ? "" :
            Convert.ToHexString(SHA256.HashData(data.GlobalEvents)).ToLowerInvariant(),
        globalEvents = DescribeEventBlock(data.GlobalEvents),
        extensions = data.Extensions?.Select(x => new { handle = x.Item1, name = x.Item2, filename = x.Item3, magic = x.Item4, subtype = x.Item5 }).ToArray()
    };

    var imageHandles = data.Images?.Items?.Keys.OrderBy(x => x).ToArray() ?? Array.Empty<int>();
    var soundHandles = data.Sounds?.Items?.Select(x => (int)x.Handle).OrderBy(x => x).ToArray() ?? Array.Empty<int>();
    var fontHandles = data.Fonts?.Items?.Select(x => (int)x.Handle).OrderBy(x => x).ToArray() ?? Array.Empty<int>();

    return new
    {
        file = Path.GetFileName(path),
        sizeBytes = new FileInfo(path).Length,
        roundtripVerified,
        roundtripFile = string.IsNullOrWhiteSpace(roundtripRoot) ? null : Path.GetFileName(roundtripFile!),
        roundtripError,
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
        frames = frameRows,
        detailedEventFrames
    };
}

CTFAKCore.Init();

var root = args.Length > 0 ? args[0] : "merge-investigation/decompiled";
var output = args.Length > 1 ? args[1] : "merge-investigation/mfa-inspection.json";
var exeRoot = args.Length > 2 ? args[2] : "merge-investigation/inputs";
var roundtripRoot = args.Length > 3 ? args[3] : "";
Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(output))!);
var projects = new List<object>();
foreach (var file in Directory.GetFiles(root, "*.mfa", SearchOption.AllDirectories).OrderBy(x => x))
{
    var originalExe = Path.Combine(exeRoot, Path.GetFileNameWithoutExtension(file) + ".exe");
    Console.WriteLine($"Reading MFA project: {Path.GetFileName(file)}");
    try
    {
        if (!File.Exists(originalExe))
            throw new FileNotFoundException("Matching original EXE is missing.", originalExe);
        projects.Add(ReadProject(file, originalExe, roundtripRoot));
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
