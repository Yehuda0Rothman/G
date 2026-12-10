#!/usr/bin/env python3
"""Build an offline FNaF event explorer from the complete text export archived in G."""
import csv, json, re, sys
from pathlib import Path

FRAME_RE=re.compile(r"^FRAME\s+(\d+)/(\d+)\s+—\s+(.*?)\s+\(index=(\d+),\s+handle=(\d+)\)\s*$")
LIST_RE=re.compile(r"^(.*?) \((\d+) items\):$")
INDEX_RE=re.compile(r"^\[(\d+)\](?::\s*(.*))?$")
OBJECT_TYPES={-7:"Player",-6:"Keyboard",-5:"Create",-4:"Timer",-3:"Game",-2:"Speaker",-1:"System",0:"Quick Backdrop",1:"Backdrop",2:"Active",3:"Text",4:"Question",5:"Score",6:"Lives",7:"Counter",8:"Rich Text",9:"Sub-application",
  # Extension class names verified against the resolved object definitions in this MFA.
  32:"Ini",33:"Easing Object",34:"Cursor",35:"Date & Time",36:"Perspective",37:"XBOX Gamepad",39:"Layer object"}
COMPARE={0:"==",1:"!=",2:"<=",3:"<",4:">=",5:">"}
PARAM_CODES={
  1:"אובייקט",2:"זמן",42:"זמן",3:"מספר קצר",4:"מספר קצר",10:"מספר קצר",11:"מספר קצר",12:"מספר קצר",17:"מספר קצר",26:"מספר קצר",31:"מספר קצר",43:"מספר קצר",57:"מספר קצר",58:"מספר קצר",60:"מספר קצר",61:"מספר קצר",
  5:"מספר שלם",25:"מספר שלם",29:"מספר שלם",34:"מספר שלם",48:"מספר שלם",56:"מספר שלם",67:"מספר שלם",70:"מספר שלם",
  6:"דגימה/צליל",7:"דגימה/צליל",35:"דגימה/צליל",36:"דגימה/צליל",9:"יצירת אובייקט",21:"יצירת אובייקט",13:"תנאי Every",
  14:"מקש",44:"מקש",15:"ביטוי",22:"ביטוי",23:"ביטוי",27:"ביטוי",28:"ביטוי",45:"ביטוי",46:"ביטוי",52:"ביטוי",53:"ביטוי",54:"ביטוי",59:"ביטוי",62:"ביטוי",
  16:"מיקום",18:"ירי",19:"אזור",24:"צבע",40:"שם קובץ",50:"ערך משתנה של אובייקט",32:"לחיצה",33:"תוכנית",55:"הרחבה (Extension)",
  38:"קבוצה",39:"מצביע לקבוצה",49:"ערך גלובלי",41:"מחרוזת",64:"מחרוזת",47:"שני מספרים קצרים",51:"שני מספרים קצרים",
  68:"מספר משתנים",69:"אירוע בן"
}

def ind(s): return len(s)-len(s.lstrip(" "))
def scalar(s):
    s=s.strip()
    if s=="[]":return []
    if s=="{}":return {}
    try:return json.loads(s)
    except Exception:return s

def parse_entry(lines,i,base):
    content=lines[i][base:].rstrip("\r\n")
    m=LIST_RE.match(content)
    if m:
        key,n=m.group(1),int(m.group(2))
        if n==0:return key,[],i+1
        value,j=parse_node(lines,i+1,base+2)
        if not isinstance(value,list) or len(value)!=n:raise ValueError(f"List mismatch at line {i+1}: {key}; expected={n}; got={len(value) if isinstance(value,list) else type(value).__name__}; sample=" + " | ".join(x.strip() for x in lines[i:min(i+24,len(lines))]))
        return key,value,j
    if ":" not in content:raise ValueError(f"Invalid field at line {i+1}: {content!r}; nearby=" + " | ".join(x.strip() for x in lines[max(0,i-3):min(len(lines),i+5)]))
    key,raw=content.split(":",1);raw=raw.strip()
    if raw:return key,scalar(raw),i+1
    j=i+1
    while j<len(lines) and not lines[j].strip():j+=1
    if j<len(lines) and ind(lines[j])>base:
        value,j=parse_node(lines,j,ind(lines[j]));return key,value,j
    return key,{},i+1

def parse_node(lines,i,base):
    """Parse either complex '[n]' items or scalar '[n]: value' entries."""
    if i>=len(lines):return {},i
    first=lines[i][base:].strip()
    if first.startswith("|"):
        parts=[];j=i
        while j<len(lines) and ind(lines[j])==base and lines[j][base:].lstrip().startswith("|"):
            value=lines[j][base:].lstrip()[1:]
            parts.append(value[1:] if value.startswith(" ") else value)
            j+=1
        return "\\n".join(parts),j
    if INDEX_RE.match(first):
        arr=[];j=i
        while j<len(lines) and ind(lines[j])==base:
            m=INDEX_RE.match(lines[j][base:].strip())
            if not m:break
            raw=m.group(2)
            j+=1
            if raw is not None:
                arr.append(scalar(raw))
                continue
            while j<len(lines) and not lines[j].strip():j+=1
            if j<len(lines) and ind(lines[j])>base:
                ci=ind(lines[j])
                if lines[j][ci:].startswith("item:"):
                    _,item,j=parse_entry(lines,j,ci)
                else:
                    item,j=parse_node(lines,j,ci)
            else:
                item=None
            arr.append(item)
        return arr,j
    obj={};j=i
    while j<len(lines):
        if not lines[j].strip():j+=1;continue
        d=ind(lines[j])
        if d<base:break
        if d>base:raise ValueError(f"Unexpected indentation at line {j+1}")
        if lines[j][base:].startswith(("FRAME ","END OF ")):break
        key,val,j2=parse_entry(lines,j,base);obj[key]=val;j=j2
    return obj,j

def find_entry(lines,label,start,base=2):
    prefix=" "*base+label
    for i in range(start,len(lines)):
        if lines[i].startswith(prefix):return parse_entry(lines,i,base)[1]
    return None

def flds(o):return (o or {}).get("fields") or {}
def tail(t):return str(t or "Unknown").split(".")[-1].split(chr(96))[0]
def objtype(v):
    try:v=int(v)
    except Exception:return "Unknown object type"
    return OBJECT_TYPES.get(v,f"ObjectType {v} (unmapped code)")

# Human-readable meanings are intentionally conservative. The MFA stores numeric
# ACE identifiers, not the editor labels. These entries are supported by ACE name
# tables from Anaconda's parser or by matching extension source code.
# For native ACEs, the name table checks systemDict[ObjectType][Num] first, then
# extensionDict[Num], matching _AceCommon.getName in Anaconda's common.pyx.
# For extension ACEs, source exporters use local zero-based codes, whereas the MFA
# stores action Num = 80 + local code and condition Num = -(80 + local code).
EVENT_MEANINGS={
    ("action",-5,0): {
        "label":"Create object",
        "confidence":"explicit",
        "evidence":"The action uses parameter P9 (Create), which explicitly stores the object-creation descriptor."
    },
    ("action",2,31): {
        "label":"Write an alterable value",
        "confidence":"high inference",
        "evidence":"Active object action with P50 (AlterableValue) plus P22 (ExpressionParameter). The object value slot and assigned expression are both present."
    },
    ("condition",2,-27): {
        "label":"Compare an alterable value",
        "confidence":"high inference",
        "evidence":"Active object condition with P50 (AlterableValue) plus P23 (ExpressionParameter), including the comparison expression/operator."
    },
    ("condition",7,-81): {
        "label":"Compare the counter with an expression",
        "confidence":"high inference",
        "evidence":"Counter condition with an ExpressionParameter comparison."
    },
    ("action",7,80): {
        "label":"Set/change the counter value",
        "confidence":"medium inference",
        "evidence":"Counter action with an ExpressionParameter. The exact operation (set/add/subtract) is not proven by the parameter schema alone."
    },
    ("action",3,88): {
        "label":"Set text from an expression",
        "confidence":"medium inference",
        "evidence":"Text object action with an ExpressionParameter. The exact formatting side effects are not encoded in this signature."
    },
    ("condition",-6,-4): {
        "label":"Test whether the mouse pointer is over an object",
        "confidence":"high inference",
        "evidence":"Keyboard/mouse object condition with P1 (ParamObject), which references the target object."
    },
    ("condition",-6,-7): {
        "label":"Test a mouse click on an object",
        "confidence":"high inference",
        "evidence":"Keyboard/mouse object condition with P32 (Click) and P1 (ParamObject)."
    },

    # Easing Object — names and local ACE order confirmed from Andos/Easing Main.h/Main.cpp.
    ("action",33,80): {
        "label":"Move object using an easing curve",
        "confidence":"source confirmed",
        "evidence":"Easing Object action index 0 is ACT_MOVEOBJ. The serialized extension action number is 80 for local action 0; its object, easing, coordinate and time parameters match the source definition.",
        "source":"https://github.com/Andos/Easing/blob/master/Main.h"
    },
    ("condition",33,-82): {
        "label":"Test whether an object is moving",
        "confidence":"source confirmed",
        "evidence":"Easing Object condition index 2 is CND_ISOBJECTMOVING; the serialized condition number is -82.",
        "source":"https://github.com/Andos/Easing/blob/master/Main.h"
    },
    ("condition",33,-83): {
        "label":"Test whether an object is paused",
        "confidence":"source confirmed",
        "evidence":"Easing Object condition index 3 is CND_ISOBJECTPAUSED; the serialized condition number is -83.",
        "source":"https://github.com/Andos/Easing/blob/master/Main.h"
    },

    # Perspective — names and local ACE order confirmed from Andos/Perspective Main.h/Main.cpp.
    ("action",36,80): {
        "label":"Set zoom value",
        "confidence":"source confirmed",
        "evidence":"Perspective action index 0 is Set Zoom Value; the serialized extension action number is 80.",
        "source":"https://github.com/Andos/Perspective/blob/master/Main.cpp"
    },
    ("action",36,81): {
        "label":"Set panorama mode",
        "confidence":"source confirmed",
        "evidence":"Perspective action index 1 is Set Panorama.",
        "source":"https://github.com/Andos/Perspective/blob/master/Main.cpp"
    },
    ("action",36,82): {
        "label":"Set perspective mode",
        "confidence":"source confirmed",
        "evidence":"Perspective action index 2 is Set Perspective.",
        "source":"https://github.com/Andos/Perspective/blob/master/Main.cpp"
    },
    ("action",36,83): {
        "label":"Set sine-wave mode",
        "confidence":"source confirmed",
        "evidence":"Perspective action index 3 is Set Sine Wave.",
        "source":"https://github.com/Andos/Perspective/blob/master/Main.cpp"
    },
    ("action",36,85): {
        "label":"Set number of waves",
        "confidence":"source confirmed",
        "evidence":"Perspective action index 5 is Set Number of Waves and takes an expression parameter.",
        "source":"https://github.com/Andos/Perspective/blob/master/Main.cpp"
    },
    ("action",36,87): {
        "label":"Set horizontal direction",
        "confidence":"source confirmed",
        "evidence":"Perspective action index 7 is Set Horizontal.",
        "source":"https://github.com/Andos/Perspective/blob/master/Main.cpp"
    },
    ("action",36,88): {
        "label":"Set vertical direction",
        "confidence":"source confirmed",
        "evidence":"Perspective action index 8 is Set Vertical.",
        "source":"https://github.com/Andos/Perspective/blob/master/Main.cpp"
    },
    ("action",36,90): {
        "label":"Set right/bottom orientation",
        "confidence":"source confirmed",
        "evidence":"Perspective action index 10 is Set Right Bottom.",
        "source":"https://github.com/Andos/Perspective/blob/master/Main.cpp"
    },

    # XBOX Gamepad — local ACE indices and names from NuclearRT's open-source exporter.
    ("action",37,80): {
        "label":"Vibrate gamepad",
        "confidence":"source mapped",
        "evidence":"XBOXGamepadExporter local action 0 is Vibrate; MFA action Num 80 maps to local action index 0.",
        "source":"https://github.com/nuclearrt/nuclearrt/blob/main/exporter/src/Exporters/Extensions/XBOXGamepadExporter.cs"
    },
    ("condition",37,-81): {
        "label":"Gamepad is connected",
        "confidence":"source mapped",
        "evidence":"XBOXGamepadExporter local condition 1 tests GamepadIsConnected; MFA condition Num -81 maps to local condition index 1.",
        "source":"https://github.com/nuclearrt/nuclearrt/blob/main/exporter/src/Exporters/Extensions/XBOXGamepadExporter.cs"
    },
    ("condition",37,-82): {
        "label":"Button A pressed",
        "confidence":"source mapped",
        "evidence":"XBOXGamepadExporter local condition 2 tests Button A; MFA condition Num -82 maps to local condition index 2.",
        "source":"https://github.com/nuclearrt/nuclearrt/blob/main/exporter/src/Exporters/Extensions/XBOXGamepadExporter.cs"
    },
    ("condition",37,-83): {
        "label":"Button B pressed",
        "confidence":"source mapped",
        "evidence":"XBOXGamepadExporter local condition 3 tests Button B; MFA condition Num -83 maps to local condition index 3.",
        "source":"https://github.com/nuclearrt/nuclearrt/blob/main/exporter/src/Exporters/Extensions/XBOXGamepadExporter.cs"
    },
    ("condition",37,-84): {
        "label":"Button X pressed",
        "confidence":"source mapped",
        "evidence":"XBOXGamepadExporter local condition 4 tests Button X; MFA condition Num -84 maps to local condition index 4.",
        "source":"https://github.com/nuclearrt/nuclearrt/blob/main/exporter/src/Exporters/Extensions/XBOXGamepadExporter.cs"
    },
    ("condition",37,-85): {
        "label":"Button Y pressed",
        "confidence":"source mapped",
        "evidence":"XBOXGamepadExporter local condition 5 tests Button Y; MFA condition Num -85 maps to local condition index 5.",
        "source":"https://github.com/nuclearrt/nuclearrt/blob/main/exporter/src/Exporters/Extensions/XBOXGamepadExporter.cs"
    },
    ("condition",37,-86): {
        "label":"Back button pressed",
        "confidence":"source mapped",
        "evidence":"XBOXGamepadExporter local condition 6 tests Button Back; MFA condition Num -86 maps to local condition index 6.",
        "source":"https://github.com/nuclearrt/nuclearrt/blob/main/exporter/src/Exporters/Extensions/XBOXGamepadExporter.cs"
    },
    ("condition",37,-88): {
        "label":"Left shoulder button pressed",
        "confidence":"source mapped",
        "evidence":"XBOXGamepadExporter local condition 8 tests the left shoulder; MFA condition Num -88 maps to local condition index 8.",
        "source":"https://github.com/nuclearrt/nuclearrt/blob/main/exporter/src/Exporters/Extensions/XBOXGamepadExporter.cs"
    },
    ("condition",37,-90): {
        "label":"Right shoulder button pressed",
        "confidence":"source mapped",
        "evidence":"XBOXGamepadExporter local condition 10 tests the right shoulder; MFA condition Num -90 maps to local condition index 10.",
        "source":"https://github.com/nuclearrt/nuclearrt/blob/main/exporter/src/Exporters/Extensions/XBOXGamepadExporter.cs"
    },
    ("condition",37,-92): {
        "label":"Start button pressed",
        "confidence":"source mapped",
        "evidence":"XBOXGamepadExporter local condition 12 tests Button Start; MFA condition Num -92 maps to local condition index 12.",
        "source":"https://github.com/nuclearrt/nuclearrt/blob/main/exporter/src/Exporters/Extensions/XBOXGamepadExporter.cs"
    },
    ("condition",37,-93): {
        "label":"D-pad Up pressed",
        "confidence":"source mapped",
        "evidence":"XBOXGamepadExporter local condition 13 tests DPad Up; MFA condition Num -93 maps to local condition index 13.",
        "source":"https://github.com/nuclearrt/nuclearrt/blob/main/exporter/src/Exporters/Extensions/XBOXGamepadExporter.cs"
    },
    ("condition",37,-94): {
        "label":"D-pad Down pressed",
        "confidence":"source mapped",
        "evidence":"XBOXGamepadExporter local condition 14 tests DPad Down; MFA condition Num -94 maps to local condition index 14.",
        "source":"https://github.com/nuclearrt/nuclearrt/blob/main/exporter/src/Exporters/Extensions/XBOXGamepadExporter.cs"
    },
    ("condition",37,-98): {
        "label":"Any gamepad button pressed",
        "confidence":"source mapped",
        "evidence":"XBOXGamepadExporter local condition 18 tests AnyButtonPressed; MFA condition Num -98 maps to local condition index 18.",
        "source":"https://github.com/nuclearrt/nuclearrt/blob/main/exporter/src/Exporters/Extensions/XBOXGamepadExporter.cs"
    },

    # Ini Object — local ACE names from NuclearRT's open-source exporter.
    ("action",32,80): {
        "label":"Set current INI group",
        "confidence":"source mapped",
        "evidence":"IniExporter local action 0 calls SetCurrentGroup; MFA action Num 80 maps to local action index 0.",
        "source":"https://github.com/nuclearrt/nuclearrt/blob/main/exporter/src/Exporters/Extensions/IniExporter.cs"
    },
    ("action",32,86): {
        "label":"Set INI file name",
        "confidence":"source mapped",
        "evidence":"IniExporter local action 6 calls SetFileName; MFA action Num 86 maps to local action index 6.",
        "source":"https://github.com/nuclearrt/nuclearrt/blob/main/exporter/src/Exporters/Extensions/IniExporter.cs"
    },
    ("action",32,87): {
        "label":"Set INI value for an item",
        "confidence":"source mapped",
        "evidence":"IniExporter local action 7 calls SetValue(item, value); MFA action Num 87 maps to local action index 7.",
        "source":"https://github.com/nuclearrt/nuclearrt/blob/main/exporter/src/Exporters/Extensions/IniExporter.cs"
    },
    ("action",32,93): {
        "label":"Delete INI group",
        "confidence":"source mapped",
        "evidence":"IniExporter local action 13 calls DeleteGroup; MFA action Num 93 maps to local action index 13.",
        "source":"https://github.com/nuclearrt/nuclearrt/blob/main/exporter/src/Exporters/Extensions/IniExporter.cs"
    },

    # Cursor Object — action names and local IDs from the Anaconda extension parser.
    ("action",34,94): {
        "label":"Set cursor shape from image name",
        "confidence":"source mapped",
        "evidence":"Anaconda KcCursor maps local action 14 to 'Set Cursor Shape->Image name'; MFA action Num 94 maps to local action index 14.",
        "source":"https://github.com/fnmwolf/Anaconda/blob/main/mmfparser/player/extensions/KcCursor.py"
    },
    ("action",34,104): {
        "label":"Set cursor shape from an Active object",
        "confidence":"source mapped",
        "evidence":"Anaconda KcCursor maps local action 24 to 'Set Cursor Shape->Set shape from Active object'; MFA action Num 104 maps to local action index 24.",
        "source":"https://github.com/fnmwolf/Anaconda/blob/main/mmfparser/player/extensions/KcCursor.py"
    },

    # Date & Time — action names and local IDs from the Anaconda extension parser.
    ("action",35,88): {
        "label":"Reset stopwatch",
        "confidence":"source mapped",
        "evidence":"Anaconda kcclock maps local action 8 to 'Reset stop watch to 00:00:00'; MFA action Num 88 maps to local action index 8.",
        "source":"https://github.com/fnmwolf/Anaconda/blob/main/mmfparser/player/extensions/kcclock.py"
    },
    ("action",35,89): {
        "label":"Start stopwatch",
        "confidence":"source mapped",
        "evidence":"Anaconda kcclock maps local action 9 to 'Start stop watch'; MFA action Num 89 maps to local action index 9.",
        "source":"https://github.com/fnmwolf/Anaconda/blob/main/mmfparser/player/extensions/kcclock.py"
    },
    ("action",35,90): {
        "label":"Pause stopwatch",
        "confidence":"source mapped",
        "evidence":"Anaconda kcclock maps local action 10 to 'Pause stop watch'; MFA action Num 90 maps to local action index 10.",
        "source":"https://github.com/fnmwolf/Anaconda/blob/main/mmfparser/player/extensions/kcclock.py"
    },

    # Common object actions available to extension objects; exact ACE names from
    # Anaconda's extensionDict fallback lookup for object types without a systemDict entry.
    ("action",36,26): {
        "label":"Hide",
        "aceName":"Hide",
        "confidence":"source mapped",
        "evidence":"Perspective has no specific systemDict entry; Anaconda's getName falls back to action extensionDict[26] = Hide. The event uses Num=26.",
        "source":"https://github.com/fnmwolf/Anaconda/blob/main/mmfparser/data/chunkloaders/actions/names.py",
        "lookupSource":"https://github.com/fnmwolf/Anaconda/blob/main/mmfparser/data/chunkloaders/common.pyx"
    },
    ("action",36,27): {
        "label":"Show",
        "aceName":"Show",
        "confidence":"source mapped",
        "evidence":"Perspective has no specific systemDict entry; Anaconda's getName falls back to action extensionDict[27] = Show. The event uses Num=27.",
        "source":"https://github.com/fnmwolf/Anaconda/blob/main/mmfparser/data/chunkloaders/actions/names.py",
        "lookupSource":"https://github.com/fnmwolf/Anaconda/blob/main/mmfparser/data/chunkloaders/common.pyx"
    },
    ("action",36,57): {
        "label":"Bring To Front",
        "aceName":"BringToFront",
        "confidence":"source mapped",
        "evidence":"Perspective has no specific systemDict entry; Anaconda's getName falls back to action extensionDict[57] = BringToFront. The event uses Num=57.",
        "source":"https://github.com/fnmwolf/Anaconda/blob/main/mmfparser/data/chunkloaders/actions/names.py",
        "lookupSource":"https://github.com/fnmwolf/Anaconda/blob/main/mmfparser/data/chunkloaders/common.pyx"
    },
    ("action",39,127): {
        "label":"Set RGB colour of layer",
        "confidence":"source mapped",
        "evidence":"Chowdren's Layer extension writer maps local action index 47 to set_rgb(layerIndex, rgbValue). CTFAK/Anaconda's extension index conversion is Num - 80, so MFA Num=127 resolves to local index 47.",
        "source":"https://github.com/fnmwolf/Anaconda/blob/main/Chowdren/chowdren/writers/extensions/Layer.py",
        "lookupSource":"https://github.com/fnmwolf/Anaconda/blob/main/mmfparser/data/chunkloaders/events.pyx"
    },
}

def load_native_ace_name_map():
    """Load a frozen, source-derived map of native Clickteam ACE names."""
    path=Path(__file__).with_name("native-ace-name-map.json")
    if not path.exists():
        return {}
    payload=json.loads(path.read_text(encoding="utf-8"))
    entries=payload.get("entries") or []
    result={}
    for entry in entries:
        key=(entry["kind"],int(entry["objectType"]),int(entry["num"]))
        if key in result:
            raise ValueError(f"Duplicate native ACE mapping: {key}")
        result[key]=entry
    return result

NATIVE_ACE_NAME_MAP=load_native_ace_name_map()

def format_ace_name(name):
    """Separate CamelCase while preserving all-uppercase identifiers."""
    value=str(name or "").replace("_"," ")
    if value.isupper():
        return value
    value=re.sub(r"(?<=[a-z0-9])(?=[A-Z])"," ",value)
    value=re.sub(r"(?<=[A-Z])(?=[A-Z][a-z])"," ",value)
    return value

def event_meaning(kind,object_type,num):
    try:
        key=(kind,int(object_type),int(num))
    except (TypeError,ValueError):
        return None
    native=NATIVE_ACE_NAME_MAP.get(key)
    if native:
        ace_name=native["aceName"]
        return {
            "label":format_ace_name(ace_name),
            "aceName":ace_name,
            "confidence":"source mapped",
            "lookup":native["lookup"],
            "evidence":(
                f"Anaconda ACE name table maps ObjectType={object_type}, Num={num} "
                f"to {ace_name} through {native['lookup']}; lookup order is "
                "systemDict[ObjectType][Num], then extensionDict[Num]."
            ),
            "source":native["source"],
            "lookupSource":native["lookupSource"]
        }
    return EVENT_MEANINGS.get(key)

def expression(e):
    f=flds(e);ot=int(f.get("ObjectType",-999));num=f.get("Num")
    l=f.get("Loader") or {};lf=flds(l);kind=tail(l.get("type"));v=lf.get("Value",lf.get("Name",lf.get("Handle")))
    value=json.dumps(v,ensure_ascii=False) if v is not None else ""
    if ot==-1 and num==0:return "number "+value
    if ot==-1 and num==3:return "string "+value
    if ot==-1 and num==23:return "decimal "+value
    return f"{objtype(ot)}, Num={num}, {kind} {value}".strip()

def param(p):
    f=flds(p);code=f.get("Code","?");l=f.get("Loader") or {};kind=tail(l.get("type"));lf=flds(l)
    if kind=="ExpressionParameter":
        exprs=(lf.get("Items") or {}).get("items") or []
        op=COMPARE.get(lf.get("Comparsion"),f"comparison {lf.get('Comparsion')}")
        return {"code":code,"codeName":PARAM_CODES.get(code,"קוד פרמטר לא ממופה"),"kind":kind,"text":(" ".join(expression(x) for x in exprs)+" "+op).strip()}
    parts=[]
    for k,v in lf.items():
        if (isinstance(v,(str,int,float,bool)) or v is None) and k!="Val1":parts.append(f"{k}={json.dumps(v,ensure_ascii=False)}")
    return {"code":code,"codeName":PARAM_CODES.get(code,"קוד פרמטר לא ממופה"),"kind":kind,"text":", ".join(parts) if parts else kind}

def map_entry_handle(entry):
    """Return the frame-object handle stored in one eventObjectMap entry."""
    if isinstance(entry,dict):
        for key in ("handle","Handle","objectHandle","ObjectHandle","itemHandle","ItemHandle"):
            if entry.get(key) is not None:
                return entry[key]
        return None
    if isinstance(entry,(str,int)) and not isinstance(entry,bool):
        return entry
    return None

def resolve_object_reference(object_info,event_object_map,definitions_by_handle):
    """Resolve ObjectInfo through eventObjectMap, then by an exact frame-object handle.

    eventObjects is deliberately not used here: it is a separate runtime list whose
    position is not the frame object's identity. Indexing it with ObjectInfo can
    silently attach an unrelated name (for example Quick Backdrop 142 instead of
    Fredbear icon).
    """
    try:
        object_index=int(object_info)
    except (TypeError,ValueError):
        return {},None,"invalid-object-info"

    map_entry=None
    if isinstance(event_object_map,dict):
        map_entry=event_object_map.get(str(object_index),event_object_map.get(object_index))
    elif isinstance(event_object_map,list) and 0<=object_index<len(event_object_map):
        map_entry=event_object_map[object_index]

    mapped_handle=map_entry_handle(map_entry)
    if mapped_handle is not None:
        definition=definitions_by_handle.get(str(mapped_handle))
        if definition:
            return definition,mapped_handle,"eventObjectMap"
        # Some map exports carry the original name even when the definition
        # table was not included. Keep it only when it came from the map entry.
        if isinstance(map_entry,dict) and (map_entry.get("name") or map_entry.get("Name")):
            return map_entry,mapped_handle,"eventObjectMap-name-only"

    # Some CTFAK MFA exports have no ObjectHandles array, so the serialized
    # eventObjectMap is empty. In that format ObjectInfo itself matches the
    # frame's MFAObjectInfo.Handle. Require an exact definition match; never
    # substitute an eventObjects list index.
    definition=definitions_by_handle.get(str(object_index))
    if definition:
        return definition,object_index,"frame-object-handle"

    return {},mapped_handle,"unresolved"

def event(e,kind,event_object_map=None,definitions_by_handle=None):
    f=flds(e);ot=int(f.get("ObjectType",-999));params=[param(p) for p in ((f.get("Items") or {}).get("items") or [])]
    object_info=f.get("ObjectInfo");mapped={};object_handle=None;resolution="not-applicable"
    if ot>=0:
        mapped,object_handle,resolution=resolve_object_reference(
            object_info,event_object_map or [],definitions_by_handle or {})
    object_name=mapped.get("Name") or mapped.get("name") or mapped.get("TypeName")
    meaning=event_meaning(kind,ot,f.get("Num"))
    search=" ".join([objtype(ot),str(object_info),str(object_name or ""),str(f.get("Num")),meaning.get("label","") if meaning else "",meaning.get("aceName","") if meaning else "",*[p["text"] for p in params]])
    return {"kind":kind,"objectType":ot,"objectTypeName":objtype(ot),"num":f.get("Num"),"meaning":meaning,"objectInfo":object_info,"objectName":object_name,"objectHandle":object_handle,"objectResolution":resolution,"parameters":params,"search":search}
def parse_frame(h,lines):
    num,total,name,index,handle=h
    mi=next((i for i,x in enumerate(lines) if x.rstrip()=="frameMetadataAndObjectLoaderDetails:"),None)
    di=next((i for i,x in enumerate(lines) if x.rstrip()=="frameObjectMapInstancesAndEvents:"),None)
    if mi is None or di is None:raise ValueError(f"Frame {num}: missing sections")
    _,meta,_=parse_entry(lines,mi,0)
    if int(num)==24:
        target=next((o for o in (meta.get("objects") or [])
                     if str(o.get("Name") or "").lower()=="byte icon 2"),None)
        if target:
            def compact_debug(value,depth=0):
                if isinstance(value,dict):
                    if depth>=6:
                        return {"type":value.get("type"),"keys":list(value.keys())[:80]}
                    return {k:compact_debug(v,depth+1) for k,v in value.items()
                            if k not in {"pngBase64","rawData"}}
                if isinstance(value,list):
                    return {
                        "length":len(value),
                        "items":[compact_debug(v,depth+1) for v in value[:80]]
                    }
                return value
            state=target.get("loaderState")
            animation_entries=(
                (((state or {}).get("fields") or {}).get("Items") or {})
                .get("entries",[])
            )
            if isinstance(animation_entries,dict):
                animation_entries=animation_entries.get("items",[])
            if not isinstance(animation_entries,list):
                animation_entries=[]
            selected_animations=[
                entry for entry in animation_entries
                if isinstance(entry,dict) and entry.get("key") in {0,22,23,32,33}
            ]
            print(
                "BYTE_ICON_2_ANIMATION_DETAILS|"+
                json.dumps({
                    "name":target.get("Name"),
                    "handle":target.get("Handle"),
                    "animationCount":len(animation_entries),
                    "selectedAnimations":selected_animations
                },ensure_ascii=False,separators=(",",":")),
                flush=True
            )
    event_map=find_entry(lines,"eventObjectMap",di+1) or []
    event_objects=find_entry(lines,"eventObjects",di+1) or []
    raw_groups=find_entry(lines,"eventGroups",di+1) or []
    raw_definitions=meta.get("objects") or []
    definitions_by_handle={str(o.get("Handle")):o for o in raw_definitions
                           if isinstance(o,dict) and o.get("Handle") is not None}
    groups=[]
    for g in raw_groups:
        cs=[event(x,"condition",event_map,definitions_by_handle) for x in (g.get("conditions") or [])]
        acts=[event(x,"action",event_map,definitions_by_handle) for x in (g.get("actions") or [])]
        groups.append({"index":g.get("groupIndex"),"conditionCount":g.get("conditionCount",len(cs)),"actionCount":g.get("actionCount",len(acts)),"conditions":cs,"actions":acts,"search":" ".join([str(g.get("groupIndex")),*[x["search"] for x in cs],*[x["search"] for x in acts]])})
    objects=[]
    for o in raw_definitions:
        objects.append({"handle":o.get("Handle"),"name":o.get("Name"),"objectType":o.get("ObjectType"),"objectTypeName":objtype(o.get("ObjectType",-999)),"loaderType":tail(o.get("loaderType"))})
    return {"number":int(num),"total":int(total),"index":int(index),"handle":int(handle),"name":name,"width":meta.get("width"),"height":meta.get("height"),"itemCount":meta.get("itemCount"),"instanceCount":meta.get("instanceCount"),"eventGroupCount":meta.get("eventGroups"),"conditionCount":meta.get("conditions"),"actionCount":meta.get("actions"),"objects":objects,"eventObjectMap":event_map,"eventObjects":event_objects,"eventGroups":groups}

def frame_stream(path):
    head=None;buf=[]
    with path.open("r",encoding="utf-8",errors="strict") as f:
        for line in f:
            m=FRAME_RE.match(line.rstrip("\r\n"))
            if m:
                if head is not None:yield parse_frame(head,buf)
                head=(m.group(1),m.group(2),m.group(3),m.group(4),m.group(5));buf=[]
            elif head is not None:buf.append(line.rstrip("\r\n"))
    if head is not None:yield parse_frame(head,buf)

def html_page(out):
    page=r'''<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FNaF World — מפענח אירועים</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#10141c;color:#edf2fa;font-family:Arial,sans-serif}header{padding:20px;background:#1a2230;border-bottom:1px solid #39465b}h1{margin:0 0 8px;font-size:24px}p{color:#b9c5d8}.metrics,.toolbar{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.metric{background:#263348;border:1px solid #455b79;border-radius:9px;padding:8px 12px}.metric b{display:block;font-size:20px}input,button{font:inherit;background:#253145;border:1px solid #526783;color:#f4f7fb;border-radius:8px;padding:10px}input{flex:1;min-width:240px}button{cursor:pointer}.layout{display:grid;grid-template-columns:310px 1fr;min-height:70vh}.sidebar{padding:12px;border-left:1px solid #344157;max-height:calc(100vh - 225px);overflow:auto}.main{padding:16px;min-width:0}.framebtn{display:block;width:100%;text-align:right;margin:5px 0}.framebtn small{display:block;color:#afbed3}.framebtn.active{background:#3c5c88}.card{background:#1a2433;border:1px solid #394b64;border-radius:10px;margin:12px 0;overflow:hidden}.cardhead{padding:12px;border-bottom:1px solid #394b64}.cardbody{padding:12px}.logic{display:grid;grid-template-columns:1fr 1fr;gap:12px}.logic section{background:#111a26;border-radius:8px;padding:10px}.logic h4{margin:0 0 8px}.when{color:#f2d58f}.then{color:#a6e5bf}.line{padding:8px;border-bottom:1px solid #2d3b50;direction:ltr;text-align:left;font:13px Consolas,monospace;overflow-wrap:anywhere}.tag{display:inline-block;border:1px solid #536781;border-radius:20px;padding:2px 7px;color:#c2d2e8;font-size:12px}.objects{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px}.obj{background:#111a26;border:1px solid #34445a;border-radius:8px;padding:8px;direction:ltr;text-align:left}.muted{color:#aab7ca}.hidden{display:none}.empty{padding:30px;text-align:center;color:#b8c5d7}@media(max-width:800px){.layout{grid-template-columns:1fr}.sidebar{max-height:240px;border:0;border-bottom:1px solid #344157}.logic{grid-template-columns:1fr}}
</style></head><body><header><h1>FNaF World Reimagined — מפענח אירועים</h1><p>כל פריימי v1.2.89. בכל קבוצת אירועים מוצגים התנאים (WHEN) והפעולות (THEN) בסדר המקורי. ObjectInfo נפתר תחילה דרך eventObjectMap ומקושר להגדרת האובייקט בפריים; כאשר המפה חסרה משתמשים רק בהתאמה מדויקת ל־Handle של הגדרת אובייקט. לא משתמשים ב־ObjectInfo כאינדקס של eventObjects. קודי פעולה ותנאי שטרם זוהו נשארים גלויים כמספרים.</p><div id="metrics" class="metrics"></div><p><a href="event-codes.csv" download style="color:#b9d8ff">הורדת קטלוג כל קודי האירועים (CSV)</a></p><div class="toolbar"><input id="search" placeholder="חפש שם פריים, אובייקט, טקסט, Num או פרמטר"><button id="clear">נקה</button></div></header><div class="layout"><aside id="frames" class="sidebar"></aside><main id="main" class="main"><div class="empty">בחר פריים או חפש מונח.</div></main></div><script src="fnaf-data.js"></script><script>
var D=window.FNAF_DATA||{frames:[]},selected=0,q='';function $(s){return document.querySelector(s)}function esc(v){return String(v==null?'':v).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function renderMetrics(){var t=D.totals;$('#metrics').innerHTML=[['פריימים',t.frames],['קודים מפוענחים',t.mappedSignatures+'/'+t.uniqueEventCodes],['הופעות מפוענחות',t.mappedOccurrences.toLocaleString('en-US')],['קבוצות אירועים',t.eventGroups],['תנאים',t.conditions],['פעולות',t.actions]].map(function(x){return '<div class="metric"><b>'+String(x[1])+'</b>'+x[0]+'</div>'}).join('')}
function frameMatches(f){if(!q)return true;return f.name.toLowerCase().includes(q)||f.objects.some(function(o){return (o.name||'').toLowerCase().includes(q)})||f.eventGroups.some(function(g){return g.search.toLowerCase().includes(q)})}
function renderFrames(){$('#frames').innerHTML=D.frames.map(function(f,i){return '<button class="framebtn '+(selected===i?'active':'')+'" data-i="'+i+'" style="'+(frameMatches(f)?'':'opacity:.35')+'"><b>'+String(f.number).padStart(2,'0')+'. '+esc(f.name)+'</b><small>'+f.objects.length+' אובייקטים · '+f.eventGroupCount+' קבוצות · '+f.conditionCount+'/'+f.actionCount+' תנאים/פעולות</small></button>'}).join('');document.querySelectorAll('.framebtn').forEach(function(b){b.onclick=function(){selected=Number(b.dataset.i);renderFrames();renderMain()}})}
function showEvent(e){var p=e.parameters.map(function(x){return 'P'+x.code+' ('+x.codeName+') '+x.kind+': '+x.text}).join(' | ');var subject=e.objectName?esc(e.objectName)+' <span class="muted">('+esc(e.objectTypeName)+')</span>':esc(e.objectTypeName);var m=e.meaning?'<br><span class="muted">פענוח '+esc(e.meaning.confidence)+': '+esc(e.meaning.label)+(e.meaning.aceName?' · ACE: '+esc(e.meaning.aceName):'')+(e.meaning.source?' · <a href="'+esc(e.meaning.source)+'" target="_blank" rel="noopener">טבלת שמות</a>':'')+'</span>':'';return '<div class="line"><b>'+subject+'</b> · '+(e.kind==='condition'?'תנאי':'פעולה')+' · Num='+e.num+' · ObjectInfo='+e.objectInfo+m+(p?'<br>'+esc(p):'')+'</div>'}
function renderMain(){var f=D.frames[selected];if(!f)return;var groups=f.eventGroups.filter(function(g){return !q||g.search.toLowerCase().includes(q)}),objects=f.objects.filter(function(o){return !q||(String(o.name)+' '+o.handle+' '+o.objectTypeName+' '+o.loaderType).toLowerCase().includes(q)});var h='<h2>'+String(f.number).padStart(2,'0')+'. '+esc(f.name)+'</h2><p>פריים '+f.index+' · handle '+f.handle+' · '+f.width+'×'+f.height+' · '+f.itemCount+' הגדרות אובייקט · '+f.instanceCount+' מופעים.</p><p><span class="tag">'+f.eventGroupCount+' קבוצות</span> <span class="tag">'+f.conditionCount+' תנאים</span> <span class="tag">'+f.actionCount+' פעולות</span></p><div class="toolbar"><button id="eventsTab">אירועים ותנאים</button><button id="objectsTab">אובייקטים</button><button id="codesTab">מילון קודי אירועים</button></div><section id="eventsView">';if(groups.length){groups.forEach(function(g){h+='<article class="card"><div class="cardhead"><b>קבוצת אירועים '+(g.index+1)+'</b> <span class="tag">'+g.conditionCount+' תנאים</span> <span class="tag">'+g.actionCount+' פעולות</span></div><div class="cardbody"><div class="logic"><section><h4 class="when">WHEN — תנאים</h4>'+(g.conditions.length?g.conditions.map(showEvent).join(''):'<span class="muted">אין תנאים</span>')+'</section><section><h4 class="then">THEN — פעולות</h4>'+(g.actions.length?g.actions.map(showEvent).join(''):'<span class="muted">אין פעולות</span>')+'</section></div></div></article>'})}else h+='<div class="empty">לא נמצאו קבוצות תואמות בפריים הזה.</div>';h+='</section><section id="objectsView" class="hidden"><div class="objects">'+objects.map(function(o){return '<div class="obj"><b>'+esc(o.name||'(ללא שם)')+'</b><div class="muted">Handle '+o.handle+' · '+esc(o.objectTypeName)+' ('+o.objectType+')<br>'+esc(o.loaderType)+'</div></div>'}).join('')+'</div></section><section id="codesView" class="hidden"><p class="muted">רשימת הקודים הייחודיים בפריים זה. הספירה היא מספר ההופעות; שם הפעולה/התנאי עצמו לא מוצג אם אין לו מיפוי מאומת.</p><div id="codesTable"></div></section>';$('#main').innerHTML=h;$('#eventsTab').onclick=function(){$('#eventsView').classList.remove('hidden');$('#objectsView').classList.add('hidden');$('#codesView').classList.add('hidden')};$('#objectsTab').onclick=function(){$('#objectsView').classList.remove('hidden');$('#eventsView').classList.add('hidden');$('#codesView').classList.add('hidden')};$('#codesTab').onclick=function(){$('#codesView').classList.remove('hidden');$('#eventsView').classList.add('hidden');$('#objectsView').classList.add('hidden')};var cat={};f.eventGroups.forEach(function(g){['conditions','actions'].forEach(function(k){(g[k]||[]).forEach(function(e){var key=k+'|'+e.objectType+'|'+e.num;var z=cat[key]||(cat[key]={kind:k==='conditions'?'תנאי':'פעולה',object:e.objectName||e.objectTypeName,num:e.num,count:0,params:{},meaning:e.meaning||null});z.count++;if(e.meaning)z.meaning=e.meaning;(e.parameters||[]).forEach(function(p){var pk=p.code+': '+p.codeName;z.params[pk]=(z.params[pk]||0)+1})})})});var rows=Object.keys(cat).map(function(k){return cat[k]}).sort(function(a,b){return a.kind.localeCompare(b.kind)||String(a.object).localeCompare(String(b.object))||Number(a.num)-Number(b.num)});$('#codesTable').innerHTML='<table style="width:100%;border-collapse:collapse;direction:rtl"><thead><tr><th>סוג</th><th>אובייקט</th><th>Num</th><th>משמעות</th><th>ACE</th><th>רמת ביטחון</th><th>מקור</th><th>הופעות</th><th>סוגי פרמטרים</th></tr></thead><tbody>'+rows.map(function(x){return '<tr><td>'+esc(x.kind)+'</td><td>'+esc(x.object)+'</td><td>'+esc(x.num)+'</td><td>'+esc(x.meaning?x.meaning.label:'טרם פוענח')+'</td><td>'+esc(x.meaning&&x.meaning.aceName?x.meaning.aceName:'—')+'</td><td>'+esc(x.meaning?x.meaning.confidence:'—')+'</td><td>'+(x.meaning&&x.meaning.source?'<a href="'+esc(x.meaning.source)+'" target="_blank" rel="noopener">מקור</a>':'—')+'</td><td>'+x.count+'</td><td>'+esc(Object.keys(x.params).join(', ')||'ללא פרמטרים')+'</td></tr>'}).join('')+'</tbody></table>'}
$('#search').addEventListener('input',function(){q=this.value.trim().toLowerCase();renderFrames();renderMain()});$('#clear').onclick=function(){$('#search').value='';q='';renderFrames();renderMain()};renderMetrics();renderFrames();renderMain();
</script></body></html>'''
    (out/"index.html").write_text(page,encoding="utf-8")

def main():
    if len(sys.argv)!=3:raise SystemExit("Usage: build_explorer.py full-readable.txt output-dir")
    src=Path(sys.argv[1]);out=Path(sys.argv[2]);out.mkdir(parents=True,exist_ok=True);frames=[]
    for f in frame_stream(src):
        frames.append(f)
        if len(frames)%10==0:print(f"PARSED_FRAMES|{len(frames)}",flush=True)
    if len(frames)!=67:raise SystemExit(f"Expected 67 frames, got {len(frames)}")
    # Diagnostic for the only unresolved signature: preserve its complete parameters
    # and surrounding event group so its meaning can be checked without guessing.
    unresolved_active_minus49=[]
    for frame in frames:
        for group in frame.get("eventGroups",[]):
            for event_item in group.get("conditions",[]):
                if event_item.get("objectType")==2 and str(event_item.get("num"))=="-49":
                    unresolved_active_minus49.append({
                        "frameNumber":frame["number"],
                        "frameName":frame["name"],
                        "groupIndex":group.get("index"),
                        "condition":event_item,
                        "allConditions":group.get("conditions",[]),
                        "allActions":group.get("actions",[])
                    })
    if unresolved_active_minus49:
        print("UNRESOLVED_ACTIVE_MINUS49_SAMPLES|"+json.dumps(unresolved_active_minus49,ensure_ascii=False,separators=(",",":")),flush=True)
    # Regression check for the known world-map mismatch: in frame 17,
    # ObjectInfo=292 must resolve to the frame definition "Fredbear icon".
    map_frame=next((f for f in frames if f["number"]==17),None)
    map_refs=[e for g in (map_frame or {}).get("eventGroups",[])
              for e in g["conditions"]+g["actions"]
              if e.get("objectType")>=0 and str(e.get("objectInfo"))=="292"]
    if map_frame and map_refs and any(e.get("objectName")!="Fredbear icon" for e in map_refs):
        wrong=sorted({str(e.get("objectName")) for e in map_refs})
        raise SystemExit(f"Object mapping regression: frame 17 ObjectInfo=292 resolved as {wrong}, expected Fredbear icon")
    if map_refs:
        print(f"OBJECT_MAPPING_REGRESSION_OK|frame=17|ObjectInfo=292|name=Fredbear icon|events={len(map_refs)}",flush=True)
    # Semantic-label tests: verify the small set of signatures currently interpreted.
    checks=[
        ("action", -1, 0, "Skip"),
        ("action", -2, 11, "Play Channel Sample"),
        ("action", -3, 2, "Jump To Frame"),
        ("action", 2, 31, "Set Alterable Value"),
        ("action", 3, 88, "Set String"),
        ("action", 7, 80, "Set Counter Value"),
        ("action", 7, 81, "Add Counter Value"),
        ("condition", -1, -3, "Compare"),
        ("condition", -3, -1, "Start Of Frame"),
        ("condition", -6, -4, "Mouse On Object"),
        ("condition", -6, -7, "Object Clicked"),
        ("condition", 2, -27, "Compare Alterable Value"),
        ("condition", 7, -81, "Compare Counter"),
        ("action", -5, 0, "Create Object"),
        ("action", 33, 80, "Move object using an easing curve"),
        ("condition", 33, -82, "Test whether an object is moving"),
        ("condition", 33, -83, "Test whether an object is paused"),
        ("action", 36, 80, "Set zoom value"),
        ("action", 36, 81, "Set panorama mode"),
        ("action", 36, 82, "Set perspective mode"),
        ("action", 36, 83, "Set sine-wave mode"),
        ("action", 36, 85, "Set number of waves"),
        ("action", 36, 87, "Set horizontal direction"),
        ("action", 36, 88, "Set vertical direction"),
        ("action", 36, 90, "Set right/bottom orientation"),
        ("action", 37, 80, "Vibrate gamepad"),
        ("condition", 37, -81, "Gamepad is connected"),
        ("condition", 37, -82, "Button A pressed"),
        ("condition", 37, -83, "Button B pressed"),
        ("condition", 37, -84, "Button X pressed"),
        ("condition", 37, -85, "Button Y pressed"),
        ("condition", 37, -86, "Back button pressed"),
        ("condition", 37, -88, "Left shoulder button pressed"),
        ("condition", 37, -90, "Right shoulder button pressed"),
        ("condition", 37, -92, "Start button pressed"),
        ("condition", 37, -93, "D-pad Up pressed"),
        ("condition", 37, -94, "D-pad Down pressed"),
        ("condition", 37, -98, "Any gamepad button pressed"),
        ("action", 32, 80, "Set current INI group"),
        ("action", 32, 86, "Set INI file name"),
        ("action", 32, 87, "Set INI value for an item"),
        ("action", 32, 93, "Delete INI group"),
        ("action", 34, 94, "Set cursor shape from image name"),
        ("action", 34, 104, "Set cursor shape from an Active object"),
        ("action", 35, 88, "Reset stopwatch"),
        ("action", 35, 89, "Start stopwatch"),
        ("action", 35, 90, "Pause stopwatch"),
        ("action", 36, 26, "Hide"),
        ("action", 36, 27, "Show"),
        ("action", 36, 57, "Bring To Front"),
        ("action", 39, 127, "Set RGB colour of layer"),
    ]
    for kind,object_type,num,label in checks:
        if (event_meaning(kind,object_type,num) or {}).get("label")!=label:
            raise SystemExit(f"Semantic mapping regression: {kind} ObjectType={object_type} Num={num}")
    print(f"SEMANTIC_MAPPING_CHECKS_OK|entries={len(checks)}|documented_hints={len(EVENT_MEANINGS)}|native_ace_entries={len(NATIVE_ACE_NAME_MAP)}",flush=True)
    print(f"SOURCE_MAPPED_EXTENSION_CODES_OK|easing={sum(1 for k in EVENT_MEANINGS if k[1]==33)}|perspective={sum(1 for k in EVENT_MEANINGS if k[1]==36)}|xbox={sum(1 for k in EVENT_MEANINGS if k[1]==37)}|ini={sum(1 for k in EVENT_MEANINGS if k[1]==32)}|cursor={sum(1 for k in EVENT_MEANINGS if k[1]==34)}|date_time={sum(1 for k in EVENT_MEANINGS if k[1]==35)}",flush=True)
    summary=(sum(f["eventGroupCount"] or 0 for f in frames),sum(f["conditionCount"] or 0 for f in frames),sum(f["actionCount"] or 0 for f in frames))
    detailed=(sum(len(f["eventGroups"]) for f in frames),sum(sum(g["conditionCount"] for g in f["eventGroups"]) for f in frames),sum(sum(g["actionCount"] for g in f["eventGroups"]) for f in frames))
    expected=(19411,42660,45320)
    if summary!=expected or detailed!=expected:raise SystemExit(f"Coverage mismatch: summary={summary}, details={detailed}, expected={expected}")
    catalogue={}
    for frame in frames:
        for group in frame["eventGroups"]:
            for kind,items in (("condition",group["conditions"]),("action",group["actions"])):
                for e in items:
                    key=(kind,str(e["objectType"]),str(e["num"]))
                    row=catalogue.setdefault(key,{"kind":kind,"objectType":e["objectType"],"objectTypeName":e["objectTypeName"],"num":e["num"],"count":0,"frames":set(),"objects":set(),"parameterTypes":{}})
                    row["count"]+=1
                    row["frames"].add(str(frame["number"]).zfill(2)+" "+frame["name"])
                    if e.get("meaning"):
                        row["meaning"]=e["meaning"]
                    if e.get("objectName"):row["objects"].add(e["objectName"])
                    for p in e["parameters"]:
                        label=str(p["code"])+": "+p["codeName"]+" ("+p["kind"]+")"
                        row["parameterTypes"][label]=row["parameterTypes"].get(label,0)+1
    code_catalogue=sorted([{"kind":v["kind"],"objectType":v["objectType"],"objectTypeName":v["objectTypeName"],"num":v["num"],"meaning":v.get("meaning"),"count":v["count"],"frames":sorted(v["frames"]),"objects":sorted(v["objects"]),"parameterTypes":v["parameterTypes"]} for v in catalogue.values()],key=lambda x:(x["kind"],str(x["objectType"]),str(x["num"])))
    mapped_rows=[row for row in code_catalogue if row.get("meaning")]
    mapped_occurrences=sum(row["count"] for row in mapped_rows)
    native_ace_rows=[row for row in code_catalogue if (row.get("meaning") or {}).get("aceName")]
    unmapped_rows=[row for row in code_catalogue if not row.get("meaning")]
    unmapped_occurrences=sum(row["count"] for row in unmapped_rows)
    if len(native_ace_rows)!=148:
        raise SystemExit(f"Native ACE mapping regression: expected 148, got {len(native_ace_rows)}")
    if len(mapped_rows)!=182 or mapped_occurrences!=87966 or len(unmapped_rows)!=1 or unmapped_occurrences!=14:
        raise SystemExit(
            "Semantic coverage regression: "
            f"mapped={len(mapped_rows)}/{len(code_catalogue)} signatures, "
            f"occurrences={mapped_occurrences}, unresolved={len(unmapped_rows)}/{unmapped_occurrences}"
        )
    print(
        f"ACE_NAME_COVERAGE_OK|native_table={len(native_ace_rows)}|"
        f"total_mapped={len(mapped_rows)}|total_signatures={len(code_catalogue)}|"
        f"mapped_occurrences={mapped_occurrences}|unmapped_signatures={len(unmapped_rows)}|"
        f"unmapped_occurrences={unmapped_occurrences}",
        flush=True
    )
    data={"version":"v1.2.89","frames":frames,"codeCatalogue":code_catalogue,"totals":{"frames":67,"objects":sum(len(f["objects"]) for f in frames),"eventGroups":summary[0],"conditions":summary[1],"actions":summary[2],"uniqueEventCodes":len(code_catalogue),"mappedSignatures":len(mapped_rows),"mappedOccurrences":mapped_occurrences,"unmappedSignatures":len(unmapped_rows),"unmappedOccurrences":unmapped_occurrences,"nativeAceNameSignatures":len(native_ace_rows)}}
    (out/"fnaf-data.js").write_text("window.FNAF_DATA="+json.dumps(data,ensure_ascii=False,separators=(",",":"))+";\n",encoding="utf-8")
    (out/"fnaf-data.json").write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding="utf-8")
    html_page(out)
    with (out/"objects.csv").open("w",encoding="utf-8-sig",newline="") as fp:
        w=csv.writer(fp);w.writerow(["frame","frame_name","handle","object_name","object_type","object_type_name","loader_type"])
        for f in frames:
            for o in f["objects"]:w.writerow([f["number"],f["name"],o["handle"],o["name"],o["objectType"],o["objectTypeName"],o["loaderType"]])
    with (out/"event-groups.csv").open("w",encoding="utf-8-sig",newline="") as fp:
        w=csv.writer(fp);w.writerow(["frame","frame_name","group","conditions","actions","search"])
        for f in frames:
            for g in f["eventGroups"]:w.writerow([f["number"],f["name"],g["index"],g["conditionCount"],g["actionCount"],g["search"]])
    with (out/"event-codes.csv").open("w",encoding="utf-8-sig",newline="") as fp:
        w=csv.writer(fp);w.writerow(["kind","object_type","object_type_name","num","meaning","ace_name","confidence","lookup","evidence","source","lookup_source","occurrences","objects","frames","parameter_types"])
        for row in code_catalogue:
            w.writerow([row["kind"],row["objectType"],row["objectTypeName"],row["num"],(row.get("meaning") or {}).get("label",""),(row.get("meaning") or {}).get("aceName",""),(row.get("meaning") or {}).get("confidence",""),(row.get("meaning") or {}).get("lookup",""),(row.get("meaning") or {}).get("evidence",""),(row.get("meaning") or {}).get("source",""),(row.get("meaning") or {}).get("lookupSource",""),row["count"],"; ".join(row["objects"]),"; ".join(row["frames"]),"; ".join(k+" × "+str(v) for k,v in row["parameterTypes"].items())])
    (out/"event-codes.json").write_text(json.dumps(code_catalogue,ensure_ascii=False,indent=2),encoding="utf-8")
    readme=f"""FNaF World Reimagined — מפענח MFA לא מקוון

פתחו את index.html בדפדפן. אין צורך באינטרנט או בהתקנה.

החבילה כוללת 67 פריימים, {data['totals']['objects']:,} הגדרות אובייקטים,
{summary[0]:,} קבוצות אירועים, {summary[1]:,} תנאים ו-{summary[2]:,} פעולות.
המציג מאפשר חיפוש לפי פריים, אובייקט, קוד Num ותוכן הפרמטרים, ומציג
את תנאי WHEN ואת פעולות THEN לפי הסדר המקורי.

fnaf-data.json מכיל את הנתונים המובנים המלאים. objects.csv ו-event-groups.csv הם אינדקסים.
event-codes.csv ו-event-codes.json מרכזים את כל צירופי סוג האירוע, ObjectType ו-Num,
עם ספירות, שמות אובייקטים, פריימים, סוגי פרמטרים ומשמעויות שזוהו או הוסקו.
כל משמעות מסומנת ברמת ביטחון ובנימוק. "explicit" פירושו שהפרמטר עצמו מציין את הפעולה;
רמות inference הן פירוש מבוסס חתימת פרמטרים ולא תווית רשמית מעורך Clickteam.
שמות ה־ACE המובנים נלקחים מטבלאות Anaconda (systemDict לפי ObjectType ו־Num, ובהיעדר התאמה extensionDict לפי Num); זו טבלת מיפוי של מפענח צד שלישי ולא תווית רשמית שאומתת ישירות בעורך Clickteam.
לפעולות ותנאים של הרחבות נעשה שימוש במקורות הקוד של ההרחבות כאשר נמצאה התאמה מדויקת.
קודים שלא נמצאה להם התאמה באף מקור נשארים "טרם פוענח"; אין להמציא להם שם.
"""
    (out/"README.txt").write_text(readme,encoding="utf-8")
    print(f"FULL_COVERAGE_OK|frames=67|objects={data['totals']['objects']}|groups={summary[0]}|conditions={summary[1]}|actions={summary[2]}",flush=True)

if __name__=="__main__":main()
